#include "model/document.hpp"

#include "core/errors.hpp"
#include "features/feature.hpp"
#include "file/surface_pictures.hpp"
#include "generated/branding.hpp"
#include "model/animations.hpp"
#include "model/drawings.hpp"
#include "model/joints.hpp"
#include "model/links.hpp"
#include "model/occurrences.hpp"
#include "model/sketch_plane.hpp"
#include "sketch/sketch_solver.hpp"

#include <algorithm>
#include <array>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <map>
#include <numbers>
#include <set>
#include <type_traits>
#include <variant>

namespace hc::model {

namespace err = protocol::err;

namespace {

[[noreturn]] void bad(const std::string& message) { throw EngineError(err::kBadDocument, message); }

std::string at(const std::string& path, std::size_t i) { return path + "[" + std::to_string(i) + "]"; }

// The characters the engine builds the names of region pieces, crossings and text outlines from (<curve>[<from>~<to>],
// <a>*<b>#k, <text>.<k>, a vertex told apart as <name>+<n>, the key's "," and "|"). An element id with one of them could
// be taken for such a name (a line "l2[a~b]" for a piece of "l2", a point "t3.0" for an outline of "t3"), so the ids of
// points, curves, texts and patterns never contain them; @ starts the fixed references and the projected geometry. The ids
// the app writes are a kind letter and a number.
constexpr const char* kNameCharacters = ".[]~*#+,|";

void checkElementId(const std::string& id, const std::string& where) {
    if (sketch::isReserved(id)) bad(where + " has the id \"" + id + "\", which starts with @; that is kept for the fixed references.");
    if (const std::size_t k = id.find_first_of(kNameCharacters); k != std::string::npos)
        bad(where + " has the id \"" + id + "\" with the character \"" + id[k] +
            "\"; the ids of points, curves, texts and patterns never contain . [ ] ~ * # + , | (the engine names pieces of regions, crossings and text "
            "outlines with them).");
}

protocol::Vec3 vec(Vec3d v) {
    protocol::Vec3 r;
    r.x = v.x;
    r.y = v.y;
    r.z = v.z;
    return r;
}

// Kind of an element id inside one sketch (fixed references included). A centre line is a Line.
enum class Kind { None, Point, Line, Circle, Arc, Ellipse, EllipseArc, Spline, Conic, Text };

Kind kindOf(const sketch::Sketch& s, const std::string& id) {
    if (s.isPoint(id)) return Kind::Point;
    if (s.isLine(id)) return Kind::Line;
    if (s.circle(id)) return Kind::Circle;
    if (s.arc(id)) return Kind::Arc;
    if (s.ellipse(id)) return Kind::Ellipse;
    if (s.ellipseArc(id)) return Kind::EllipseArc;
    if (s.spline(id)) return Kind::Spline;
    if (s.conic(id)) return Kind::Conic;
    if (s.text(id)) return Kind::Text;
    return Kind::None;
}

const char* kindName(Kind k) {
    switch (k) {
    case Kind::Point: return "a point";
    case Kind::Line: return "a line";
    case Kind::Circle: return "a circle";
    case Kind::Arc: return "an arc";
    case Kind::Ellipse: return "an ellipse";
    case Kind::EllipseArc: return "an ellipse arc";
    case Kind::Spline: return "a spline";
    case Kind::Conic: return "a conic";
    case Kind::Text: return "a text";
    case Kind::None: return "nothing";
    }
    return "nothing";
}

bool isCurve(Kind k) {
    return k == Kind::Line || k == Kind::Circle || k == Kind::Arc || k == Kind::Ellipse || k == Kind::EllipseArc || k == Kind::Spline || k == Kind::Conic;
}
// A circle or an arc: what a radius, a diameter, an equal radius and the rim of a distance take.
bool isRound(Kind k) { return k == Kind::Circle || k == Kind::Arc; }
// An ellipse or an ellipse arc: what pointOnCurve, equal, concentric and the radii of an ellipse take (an ellipse arc as its whole
// ellipse).
bool isElliptic(Kind k) { return k == Kind::Ellipse || k == Kind::EllipseArc; }

// A constraint names projected geometry of a kind it cannot take: the face's edge of that name is now of another kind (a
// line became an arc, a circle a line). The constraint is left out like one whose projected geometry is missing.
struct KindChanged {
    std::string ref;
};

// Refuses a constraint because of the kind of its references: left out when one of them is projected geometry (the face
// changed it), otherwise the document is wrong.
[[noreturn]] void wrongKind(const std::string& message, const std::vector<std::string>& refs) {
    for (const std::string& r : refs)
        if (isProjectedId(r)) throw KindChanged{r};
    bad(message);
}

// The kind every reference of a converted constraint needs (None: not checked here).
std::vector<Kind> neededKinds(const sketch::Constraint& c) {
    using T = sketch::ConstraintType;
    switch (c.type) {
    case T::Coincident:
    case T::DistanceX:
    case T::DistanceY: return {Kind::Point, Kind::Point};
    case T::Horizontal:
    case T::Vertical:
    case T::LineAngle: return {Kind::Line};
    case T::Parallel:
    case T::Perpendicular:
    case T::EqualLength:
    case T::DistanceLineLine:
    case T::LineLineAngle: return {Kind::Line, Kind::Line};
    case T::PointOnLine:
    case T::DistancePointLine: return {Kind::Point, Kind::Line};
    case T::PointOnCircle:
    case T::DistancePointCircle: return {Kind::Point, Kind::Circle};
    case T::EqualRadius:
    case T::DistanceCircleCircle: return {Kind::Circle, Kind::Circle};
    case T::DistanceCircleLine: return {Kind::Circle, Kind::Line};
    case T::Radius:
    case T::Diameter: return {Kind::Circle};
    case T::Distance: return c.refs.size() == 1 ? std::vector<Kind>{Kind::Line} : std::vector<Kind>{Kind::Point, Kind::Point};
    default: return {};
    }
}

constexpr double kMaxExtent = static_cast<double>(protocol::kMaxModelExtentMm);

std::string number(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

[[noreturn]] void beyondCount(const std::string& what, const std::string& where, std::size_t actual, std::uint32_t allowed, const std::string& kind) {
    throw EngineError(err::kLimitExceeded, where + " has " + std::to_string(actual) + " " + kind + "; a sketch may have at most " + std::to_string(allowed) + ".")
        .withLimit(LimitInfo{what, static_cast<double>(actual), static_cast<double>(allowed)});
}

double angleValue(const protocol::Quantity& q, const std::string& where) {
    if (q.unit != "deg") bad(where + " is an angle and needs the unit deg, got " + q.unit + ".");
    return q.value * std::numbers::pi / 180.0;
}

// True when the sketch uses one of the lists of protocol 9 (arcs ... patterns, ellipse arcs).
bool hasCurveLists(const protocol::SketchData& d) {
    const auto some = [](const auto& list) { return list && !list->empty(); };
    return some(d.arcs) || some(d.ellipses) || some(d.ellipseArcs) || some(d.splines) || some(d.conics) || some(d.texts) || some(d.patterns);
}

// Numbers of a text outline segment after its code (TextContour.path), or 0 for a code that is none.
std::size_t segmentNumbers(double code) {
    if (code == 0.0 || code == 1.0) return 2;
    if (code == 2.0) return 4;
    if (code == 3.0) return 6;
    return 0;
}

// Segments (codes 1, 2, 3) of a text outline, counted while its structure holds; a broken path is refused when the sketch
// is read (readSketch), so the count only has to be cheap and never read past the end.
std::size_t segmentCount(const std::vector<double>& path) {
    std::size_t n = 0;
    for (std::size_t i = 0; i < path.size();) {
        const std::size_t numbers = segmentNumbers(path[i]);
        if (numbers == 0 || i + numbers >= path.size()) break;
        if (path[i] != 0.0) ++n;
        i += numbers + 1;
    }
    return n;
}

// The equations of the patterns of a sketch, counted against maxSketchConstraints: per pattern 2 for every point of its
// sources (by the kind of each source) times its instances that are not suppressed. Sources that are no element count 0;
// readSketch refuses them.
std::size_t patternEquations(const protocol::SketchData& d) {
    if (!d.patterns || d.patterns->empty()) return 0;
    std::map<std::string, std::size_t> points;
    for (const auto& p : d.points) points.emplace(p.id, std::size_t{1});
    for (const auto& l : d.lines) points.emplace(l.id, std::size_t{2});
    for (const auto& c : d.circles) points.emplace(c.id, std::size_t{1});
    if (d.arcs)
        for (const auto& a : *d.arcs) points.emplace(a.id, std::size_t{3});
    if (d.ellipses)
        for (const auto& e : *d.ellipses) points.emplace(e.id, std::size_t{3});
    if (d.ellipseArcs)
        for (const auto& e : *d.ellipseArcs) points.emplace(e.id, std::size_t{5});
    if (d.splines)
        for (const auto& sp : *d.splines) points.emplace(sp.id, sp.poles.size());
    if (d.conics)
        for (const auto& c : *d.conics) points.emplace(c.id, std::size_t{3});
    if (d.texts)
        for (const auto& t : *d.texts) points.emplace(t.id, std::size_t{2});
    std::size_t n = 0;
    for (const auto& pattern : *d.patterns) {
        std::size_t sourcePoints = 0;
        for (const std::string& source : pattern.sources)
            if (const auto it = points.find(source); it != points.end()) sourcePoints += it->second;
        const auto present = static_cast<std::size_t>(
            std::count_if(pattern.instances.begin(), pattern.instances.end(), [](const auto& i) { return !i.suppressed.value_or(false); }));
        n += 2 * sourcePoints * present;
    }
    return n;
}

// The rows a polygon and a curvature constraint stand for beyond the one every constraint counts, see maxSketchConstraints:
// a polygon of n lines counts 2n - 1 (n corners on its circle, n - 1 equal sides), a curvature constraint 2 (the tangent and the
// curvature row). A polygon with fewer references than it needs counts only once here; reading it refuses it. The solver
// (validateCounts) and the application (model-limits.ts) count the same.
std::size_t bundleEquations(const protocol::SketchData& d) {
    std::size_t n = 0;
    for (const auto& k : d.constraints) {
        const auto* g = std::get_if<protocol::GeometricConstraint>(&k);
        if (!g) continue;
        if (g->kind == "polygon" && g->refs.size() > 1) n += 2 * (g->refs.size() - 1) - 2;
        if (g->kind == "curvature") n += 1;
    }
    return n;
}

// The equations an offset dimension stands for beyond the one every constraint counts, see maxSketchConstraints: once per reference
// (2 per pair of source and copy), plus 2 for every copy that is a line or an arc. Why: planOffset (sketch_relations.cpp) gives such a
// pair up to 4 rows (parallel or concentric, the value, a normal of the source at each end of the copy where the chain is open or runs
// on smoothly); which of them it needs depends on the geometry, so the count takes the most a pair can have. The solver
// (validateCounts) and the application (model-limits.ts) count the same.
std::size_t offsetEquations(const protocol::SketchData& d) {
    std::set<std::string> ended;
    for (const auto& l : d.lines) ended.insert(l.id);
    if (d.arcs)
        for (const auto& a : *d.arcs) ended.insert(a.id);
    std::size_t n = 0;
    for (const auto& k : d.constraints) {
        const auto* dim = std::get_if<protocol::Dimension>(&k);
        if (!dim || dim->kind != "offset") continue;
        if (dim->refs.size() > 1) n += dim->refs.size() - 1;
        for (std::size_t r = 1; r < dim->refs.size(); r += 2)
            if (ended.count(dim->refs[r])) n += 2;
    }
    return n;
}

} // namespace

double lengthValue(const protocol::Quantity& q, const std::string& where) {
    if (q.unit != "mm") bad(where + " is a length and needs the unit mm, got " + q.unit + ".");
    return q.value;
}

void checkModelExtent(double mm, const std::string& where) {
    if (!std::isfinite(mm)) bad(where + " is not a finite number.");
    if (std::abs(mm) > kMaxExtent)
        throw EngineError(err::kLimitExceeded, where + " is " + number(mm) + " mm; every length and coordinate may be at most " + number(kMaxExtent) + " mm (" +
                                                   number(kMaxExtent / 1000.0) + " m) in absolute value.")
            .withLimit(LimitInfo{"modelExtent", std::abs(mm), kMaxExtent});
}

void checkSketchLimits(const protocol::SketchData& data, const std::string& path) {
    // A sketch without the lists of protocol 9 is counted and named exactly as before.
    const bool curves = hasCurveLists(data);
    // The places of a pattern (the sources' place included, suppressed ones too), as the app counts them: count1 x count2 for a
    // rectangular pattern, count1 for a circular one. A pattern with one redundancy among its relations makes the solver's
    // diagnosis one decomposition of every copy together, which cannot be cancelled while it runs (1,500 copies of a circle
    // took 43.9 s); the limit keeps it short.
    if (data.patterns)
        for (std::size_t i = 0; i < data.patterns->size(); ++i) {
            const auto& pt = (*data.patterns)[i];
            const double count2 = pt.kind == "rectangular" ? static_cast<double>(pt.count2.value_or(1)) : 1.0;
            const double places = static_cast<double>(pt.count1) * count2;
            if (places > static_cast<double>(protocol::kMaxPatternInstances))
                throw EngineError(err::kLimitExceeded, at(path + ".patterns", i) + " (" + pt.id + ") has " + number(places) + " places" +
                                                           (pt.kind == "rectangular" ? " (count1 x count2)" : " (count1)") + "; a pattern may have at most " +
                                                           std::to_string(protocol::kMaxPatternInstances) + ".")
                    .withLimit(LimitInfo{"patternInstances", places, static_cast<double>(protocol::kMaxPatternInstances)});
        }
    const std::size_t equations = data.constraints.size() + offsetEquations(data) + bundleEquations(data) + patternEquations(data);
    if (equations > protocol::kMaxSketchConstraints)
        beyondCount("sketchConstraints", path + ".constraints", equations, protocol::kMaxSketchConstraints,
                    data.patterns && !data.patterns->empty() ? "constraints, dimensions and pattern equations" : "constraints and dimensions");
    const auto sizeOf = [](const auto& list) { return list ? list->size() : std::size_t{0}; };
    std::size_t geometry = data.points.size() + data.lines.size() + data.circles.size() + sizeOf(data.arcs) + sizeOf(data.ellipses) +
                           sizeOf(data.ellipseArcs) + sizeOf(data.splines) + sizeOf(data.conics);
    if (data.texts)
        for (const auto& t : *data.texts)
            for (const auto& c : t.contours) geometry += segmentCount(c.path);
    if (geometry > protocol::kMaxSketchGeometry)
        beyondCount("sketchGeometry", path, geometry, protocol::kMaxSketchGeometry,
                    curves ? "points, curves and text outline segments" : "points, lines and circles");
    for (std::size_t i = 0; i < data.points.size(); ++i) {
        const auto& p = data.points[i];
        const std::string where = at(path + ".points", i);
        checkModelExtent(p.x, where + ".x (" + p.id + ")");
        checkModelExtent(p.y, where + ".y (" + p.id + ")");
    }
    for (std::size_t i = 0; i < data.circles.size(); ++i)
        checkModelExtent(data.circles[i].radius, at(path + ".circles", i) + ".radius (" + data.circles[i].id + ")");
    for (std::size_t i = 0; i < data.constraints.size(); ++i) {
        const auto* d = std::get_if<protocol::Dimension>(&data.constraints[i]);
        if (!d) continue;
        const std::string where = at(path + ".constraints", i) + ".value.value (" + d->id + ", " + d->kind + ")";
        // Angles are no lengths; they only have to be finite. A length dimension with another unit fails in toSketch.
        if (d->value.unit == "mm") checkModelExtent(d->value.value, where);
        else if (!std::isfinite(d->value.value)) bad(where + " is not a finite number.");
    }
    if (!curves) return;
    // Values of the lists of protocol 9: knots are mm of chord length, text outlines mm in the text frame (the anchor plus
    // the outline is checked when the sketch is read, where the anchor point is known), heights and spacings mm.
    const auto finite = [](double v, const std::string& where) {
        if (!std::isfinite(v)) bad(where + " is not a finite number.");
    };
    if (data.splines)
        for (std::size_t i = 0; i < data.splines->size(); ++i) {
            const auto& sp = (*data.splines)[i];
            for (std::size_t k = 0; k < sp.knots.size(); ++k)
                checkModelExtent(sp.knots[k], at(at(path + ".splines", i) + ".knots", k) + " (" + sp.id + ")");
        }
    if (data.conics)
        for (std::size_t i = 0; i < data.conics->size(); ++i)
            finite((*data.conics)[i].rho.value, at(path + ".conics", i) + ".rho.value (" + (*data.conics)[i].id + ")");
    if (data.texts)
        for (std::size_t i = 0; i < data.texts->size(); ++i) {
            const auto& t = (*data.texts)[i];
            const std::string where = at(path + ".texts", i);
            checkModelExtent(t.advance, where + ".advance (" + t.id + ")");
            if (t.height.unit == "mm") checkModelExtent(t.height.value, where + ".height.value (" + t.id + ")");
            for (std::size_t c = 0; c < t.contours.size(); ++c) {
                const auto& p = t.contours[c].path;
                for (std::size_t k = 0; k < p.size(); ++k) checkModelExtent(p[k], at(at(where + ".contours", c) + ".path", k) + " (" + t.id + ")");
            }
        }
    if (data.patterns)
        for (std::size_t i = 0; i < data.patterns->size(); ++i) {
            const auto& pt = (*data.patterns)[i];
            const std::string where = at(path + ".patterns", i);
            for (const auto& [name, q] : {std::pair{"spacing1", &pt.spacing1}, std::pair{"spacing2", &pt.spacing2}})
                if (*q && (*q)->unit == "mm") checkModelExtent((*q)->value, where + "." + name + ".value (" + pt.id + ")");
            for (const auto& [name, q] : {std::pair{"direction1", &pt.direction1}, std::pair{"direction2", &pt.direction2}, std::pair{"angle", &pt.angle}})
                if (*q) finite((*q)->value, where + "." + name + ".value (" + pt.id + ")");
        }
}

Frame frameOf(const protocol::PlaneRef& plane) {
    if (const auto* p = std::get_if<protocol::OriginPlaneRef>(&plane)) return frameOf(*p);
    throw EngineError(err::kInternal, "A sketch on a body face or a construction plane has no fixed frame; model.sync resolves it from the step before it.");
}

Frame frameOf(const protocol::OriginPlaneRef& p) {
    if (p.plane == "xz") return {{0, 0, 0}, {1, 0, 0}, {0, 0, 1}, {0, -1, 0}};
    if (p.plane == "yz") return {{0, 0, 0}, {0, 1, 0}, {0, 0, 1}, {1, 0, 0}};
    return {{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
}

protocol::PlaneFrame toProtocol(const Frame& f) {
    protocol::PlaneFrame r;
    r.origin = vec(f.origin);
    r.u = vec(f.u);
    r.v = vec(f.v);
    r.normal = vec(f.normal);
    return r;
}

namespace {

// Reads and checks the lists of protocol 9 (arcs, ellipses, splines, conics, texts, patterns) into s, after its points,
// lines and circles. Every failure is bad_document naming the path. Ids of these
// lists are unique among each other and against every other element of the sketch (duplicates among points, lines,
// circles and constraints are found by the solver, with its messages, as before). Curves use own points only.
void readCurveLists(const protocol::SketchData& data, const std::string& path, sketch::Sketch& s) {
    if (!hasCurveLists(data)) return;
    std::set<std::string> ids;
    for (const auto& p : data.points) ids.insert(p.id);
    for (const auto& l : data.lines) ids.insert(l.id);
    for (const auto& c : data.circles) ids.insert(c.id);
    for (const auto& k : data.constraints) ids.insert(std::visit([](const auto& x) { return x.id; }, k));
    const auto claim = [&](const std::string& id, const std::string& where) {
        if (id.empty()) bad(where + " has an empty id.");
        checkElementId(id, where);
        if (!ids.insert(id).second) bad(where + " has the id \"" + id + "\", which another element of the sketch already has.");
    };
    // The own points by id (projected geometry is added after these lists).
    std::map<std::string, const sketch::Point*> points;
    for (const sketch::Point& p : s.points) points.emplace(p.id, &p);
    const auto point = [&](const std::string& id, const std::string& where, const char* role) -> const sketch::Point& {
        if (sketch::isReserved(id))
            bad(where + " has its " + role + " at \"" + id + "\"; curves use points of their own sketch (tie them to fixed references with a constraint).");
        const auto it = points.find(id);
        if (it == points.end()) bad(where + " has its " + role + " at \"" + id + "\", which is no point of the sketch.");
        return *it->second;
    };
    const auto distance = [](const sketch::Point& a, const sketch::Point& b) { return std::hypot(b.x - a.x, b.y - a.y); };
    const auto three = [](const std::string& a, const std::string& b, const std::string& c) { return a != b && a != c && b != c; };

    if (data.arcs)
        for (std::size_t i = 0; i < data.arcs->size(); ++i) {
            const auto& a = (*data.arcs)[i];
            const std::string where = at(path + ".arcs", i) + " (" + a.id + ")";
            claim(a.id, where);
            const sketch::Point& center = point(a.center, where, "center");
            const sketch::Point& start = point(a.start, where, "start");
            point(a.end, where, "end");
            if (!three(a.center, a.start, a.end)) bad(where + " needs three different points as center, start and end.");
            const double radius = distance(center, start);
            if (!(radius > 0.0)) bad(where + ": start lies on the centre; an arc needs a radius greater than 0 mm.");
            s.arcs.push_back({a.id, a.center, a.start, a.end, radius, a.construction, false});
        }

    if (data.ellipses)
        for (std::size_t i = 0; i < data.ellipses->size(); ++i) {
            const auto& e = (*data.ellipses)[i];
            const std::string where = at(path + ".ellipses", i) + " (" + e.id + ")";
            claim(e.id, where);
            const sketch::Point& center = point(e.center, where, "center");
            const sketch::Point& majorEnd = point(e.majorEnd, where, "majorEnd");
            const sketch::Point& minorEnd = point(e.minorEnd, where, "minorEnd");
            if (!three(e.center, e.majorEnd, e.minorEnd)) bad(where + " needs three different points as center, majorEnd and minorEnd.");
            const double major = distance(center, majorEnd), minor = distance(center, minorEnd);
            if (!(minor > 0.0)) bad(where + ": minorEnd lies on the centre; the minor radius must be greater than 0 mm.");
            if (!(major > minor))
                bad(where + ": the major radius (|majorEnd - center| = " + number(major) + " mm) must be greater than the minor radius (|minorEnd - center| = " +
                    number(minor) + " mm); equal radii are a circle.");
            s.ellipses.push_back({e.id, e.center, e.majorEnd, e.minorEnd, e.construction});
        }

    // Ellipse arcs: the whole ellipse as for an ellipse, then start and end, all five points different.
    if (data.ellipseArcs)
        for (std::size_t i = 0; i < data.ellipseArcs->size(); ++i) {
            const auto& e = (*data.ellipseArcs)[i];
            const std::string where = at(path + ".ellipseArcs", i) + " (" + e.id + ")";
            claim(e.id, where);
            const sketch::Point& center = point(e.center, where, "center");
            const sketch::Point& majorEnd = point(e.majorEnd, where, "majorEnd");
            const sketch::Point& minorEnd = point(e.minorEnd, where, "minorEnd");
            point(e.start, where, "start");
            point(e.end, where, "end");
            const std::set<std::string> five{e.center, e.majorEnd, e.minorEnd, e.start, e.end};
            if (e.start == e.end) bad(where + " starts and ends at the same point \"" + e.start + "\"; a whole ellipse is an ellipse, not an ellipse arc.");
            if (five.size() != 5) bad(where + " needs five different points as center, majorEnd, minorEnd, start and end.");
            const double major = distance(center, majorEnd), minor = distance(center, minorEnd);
            if (!(minor > 0.0)) bad(where + ": minorEnd lies on the centre; the minor radius must be greater than 0 mm.");
            if (!(major > minor))
                bad(where + ": the major radius (|majorEnd - center| = " + number(major) + " mm) must be greater than the minor radius (|minorEnd - center| = " +
                    number(minor) + " mm); equal radii are a circle.");
            s.ellipseArcs.push_back({e.id, e.center, e.majorEnd, e.minorEnd, e.start, e.end, e.construction});
        }

    if (data.splines)
        for (std::size_t i = 0; i < data.splines->size(); ++i) {
            const auto& sp = (*data.splines)[i];
            const std::string where = at(path + ".splines", i) + " (" + sp.id + ")";
            claim(sp.id, where);
            if (sp.degree < 2 || sp.degree > 5) bad(where + " has the degree " + std::to_string(sp.degree) + "; a spline has the degree 2 to 5.");
            const int degree = static_cast<int>(sp.degree);
            const bool periodic = sp.periodic.value_or(false);
            if (sp.poles.size() < 2) bad(where + " has " + std::to_string(sp.poles.size()) + " poles; a spline needs at least 2.");
            for (std::size_t k = 0; k < sp.poles.size(); ++k) point(sp.poles[k], where, ("poles[" + std::to_string(k) + "]").c_str());
            if (sp.knots.size() < 2 || sp.knots.size() != sp.mults.size())
                bad(where + " has " + std::to_string(sp.knots.size()) + " knots and " + std::to_string(sp.mults.size()) +
                    " multiplicities; it needs at least 2 knots and one multiplicity per knot.");
            for (std::size_t k = 0; k < sp.knots.size(); ++k) {
                if (!std::isfinite(sp.knots[k])) bad(where + ".knots[" + std::to_string(k) + "] is not a finite number.");
                if (k > 0 && !(sp.knots[k] > sp.knots[k - 1])) bad(where + ".knots must be strictly increasing; knots[" + std::to_string(k) + "] is not greater than the one before.");
            }
            // Ranges first, so the sum below cannot overflow.
            const std::size_t last = sp.mults.size() - 1;
            for (std::size_t k = 0; k <= last; ++k) {
                const std::int64_t m = sp.mults[k];
                const bool end = !periodic && (k == 0 || k == last);
                if (end ? m != sp.degree + 1 : (m < 1 || m > sp.degree))
                    bad(where + ".mults[" + std::to_string(k) + "] is " + std::to_string(m) + "; " +
                        (end ? "an open spline is clamped, its first and last multiplicity are degree + 1 (" + std::to_string(sp.degree + 1) + ")."
                             : "a multiplicity is 1 to the degree (" + std::to_string(sp.degree) + ")" +
                                   (periodic ? " in a periodic spline." : " inside an open spline.")));
            }
            std::int64_t sum = 0;
            for (const std::int64_t m : sp.mults) sum += m;
            const auto poles = static_cast<std::int64_t>(sp.poles.size());
            if (periodic) {
                if (sp.mults.front() != sp.mults.back()) bad(where + ": a periodic spline has the same first and last multiplicity.");
                if (sum - sp.mults.back() != poles)
                    bad(where + ": in a periodic spline the multiplicities without the last add up to the number of poles (" + std::to_string(poles) + "), got " +
                        std::to_string(sum - sp.mults.back()) + ".");
            } else if (sum != poles + sp.degree + 1) {
                bad(where + ": in an open spline the multiplicities add up to poles + degree + 1 (" + std::to_string(poles + sp.degree + 1) + "), got " +
                    std::to_string(sum) + ".");
            }
            sketch::Spline out{sp.id, degree, sp.poles, sp.knots, {}, periodic, {}, sp.startTangent.has_value(), sp.endTangent.has_value(), sp.construction};
            for (const std::int64_t m : sp.mults) out.mults.push_back(static_cast<int>(m));
            if ((sp.startTangent || sp.endTangent) && (!sp.fit || periodic))
                bad(where + ": startTangent and endTangent belong to an open fit point spline only.");
            if (sp.fit) {
                if (sp.degree != 3) bad(where + " is a fit point spline (fit) of degree " + std::to_string(sp.degree) + "; fit point splines have the degree 3.");
                std::vector<const std::string*> atKnot(sp.knots.size(), nullptr);
                for (std::size_t k = 0; k < sp.fit->size(); ++k) {
                    const auto& f = (*sp.fit)[k];
                    const std::string fw = where + ".fit[" + std::to_string(k) + "]";
                    point(f.point, fw, "point");
                    if (f.knot < 0 || static_cast<std::uint64_t>(f.knot) >= sp.knots.size())
                        bad(fw + " names the knot " + std::to_string(f.knot) + "; the spline has the knots 0 to " + std::to_string(sp.knots.size() - 1) + ".");
                    const auto knot = static_cast<std::size_t>(f.knot);
                    if (atKnot[knot]) bad(fw + " is a second fit point at the knot " + std::to_string(knot) + "; every knot has exactly one.");
                    atKnot[knot] = &f.point;
                    out.fit.push_back({f.point, knot});
                }
                for (std::size_t k = 0; k < atKnot.size(); ++k)
                    if (!atKnot[k]) bad(where + " has no fit point at the knot " + std::to_string(k) + "; every knot of a fit point spline has exactly one.");
                if (!periodic && (*atKnot.front() != sp.poles.front() || *atKnot.back() != sp.poles.back()))
                    bad(where + ": the fit points at the first and the last knot of an open spline are its first and last pole (the same point ids).");
            }
            s.splines.push_back(std::move(out));
        }

    if (data.conics)
        for (std::size_t i = 0; i < data.conics->size(); ++i) {
            const auto& c = (*data.conics)[i];
            const std::string where = at(path + ".conics", i) + " (" + c.id + ")";
            claim(c.id, where);
            point(c.start, where, "start");
            point(c.apex, where, "apex");
            point(c.end, where, "end");
            if (!three(c.start, c.apex, c.end)) bad(where + " needs three different points as start, apex and end.");
            if (!(c.rho.value > 0.0 && c.rho.value < 1.0)) bad(where + ".rho.value is " + number(c.rho.value) + "; rho lies between 0 and 1 (both excluded).");
            s.conics.push_back({c.id, c.start, c.apex, c.end, c.rho.value, c.construction});
        }

    if (data.texts)
        for (std::size_t i = 0; i < data.texts->size(); ++i) {
            const auto& t = (*data.texts)[i];
            const std::string where = at(path + ".texts", i) + " (" + t.id + ")";
            claim(t.id, where);
            const sketch::Point& anchor = point(t.anchor, where, "anchor");
            point(t.direction, where, "direction");
            if (t.anchor == t.direction) bad(where + " needs two different points as anchor and direction.");
            if (!(t.advance > 0.0)) bad(where + ".advance is " + number(t.advance) + "; it must be greater than 0 mm.");
            if (!(lengthValue(t.height, where + ".height") > 0.0)) bad(where + ".height.value must be greater than 0 mm.");
            if (t.contours.empty()) bad(where + " has no outline; a text has at least one (contours).");
            sketch::Text out{t.id, t.anchor, t.direction, t.advance, {}, t.construction};
            double farthest = 0.0;  // largest distance of an outline coordinate from the anchor, mm
            for (std::size_t c = 0; c < t.contours.size(); ++c) {
                const std::vector<double>& p = t.contours[c].path;
                const std::string cw = where + ".contours[" + std::to_string(c) + "].path";
                if (p.size() < 3 || p[0] != 0.0) bad(cw + " must start with the code 0 and the start point (0 x y).");
                sketch::TextContour contour{p[1], p[2], {}};
                for (std::size_t k = 3; k < p.size();) {
                    const double code = p[k];
                    const std::size_t numbers = segmentNumbers(code);
                    if (numbers == 0 || code == 0.0)
                        bad(cw + "[" + std::to_string(k) + "] is " + number(code) + "; after the start a segment code is 1 (line), 2 (quadratic) or 3 (cubic).");
                    if (k + numbers >= p.size())
                        bad(cw + "[" + std::to_string(k) + "]: the segment code " + number(code) + " needs " + std::to_string(numbers) + " numbers, the path ends before.");
                    const double* v = &p[k + 1];
                    sketch::TextSegment seg;
                    if (code == 1.0) seg = {sketch::SegmentKind::Line, 0, 0, 0, 0, v[0], v[1]};
                    else if (code == 2.0) seg = {sketch::SegmentKind::Quadratic, v[0], v[1], 0, 0, v[2], v[3]};
                    else seg = {sketch::SegmentKind::Cubic, v[0], v[1], v[2], v[3], v[4], v[5]};
                    contour.segments.push_back(seg);
                    k += numbers + 1;
                }
                if (contour.segments.empty()) bad(cw + " has a start point but no segment.");
                for (std::size_t k = 1; k < p.size(); ++k) farthest = std::max(farthest, std::abs(p[k]));
                out.contours.push_back(std::move(contour));
            }
            // The outline in sketch coordinates lies within the anchor plus the farthest coordinate in each axis (the text is
            // only moved and turned, never stretched). The codes (0 to 3) are taken along, which can only make the bound larger.
            const double reach = std::max(std::abs(anchor.x), std::abs(anchor.y)) + std::sqrt(2.0) * farthest;
            checkModelExtent(reach, where + ": its outlines around the anchor reach");
            s.texts.push_back(std::move(out));
        }

    if (data.patterns) {
        // Every copy of every pattern, so a source can be told from a copy whatever the order of the patterns.
        std::map<std::string, std::string> copyOf;  // copy id -> pattern id
        for (const auto& pt : *data.patterns)
            for (const auto& inst : pt.instances)
                for (const std::string& c : inst.copies) copyOf.emplace(c, pt.id);
        std::set<std::string> copies;  // seen so far, to find an element that is a copy twice
        for (std::size_t i = 0; i < data.patterns->size(); ++i) {
            const auto& pt = (*data.patterns)[i];
            const std::string where = at(path + ".patterns", i) + " (" + pt.id + ")";
            claim(pt.id, where);
            sketch::Pattern out;
            out.id = pt.id;
            out.sources = pt.sources;
            out.count1 = pt.count1;
            out.count2 = pt.count2.value_or(1);
            if (out.count1 < 1 || out.count2 < 1) bad(where + ": count1 and count2 are at least 1.");
            const auto absent = [&](bool present, const char* field, const char* why) {
                if (present) bad(where + "." + field + " belongs to " + why + ".");
            };
            const auto needed = [&](bool present, const char* field) {
                if (!present) bad(where + "." + field + " is missing; a " + pt.kind + " pattern needs it.");
            };
            if (pt.kind == "rectangular") {
                out.kind = sketch::PatternKind::Rectangular;
                absent(pt.center.has_value(), "center", "circular patterns only");
                absent(pt.angle.has_value(), "angle", "circular patterns only");
                needed(pt.direction1.has_value(), "direction1");
                needed(pt.spacing1.has_value(), "spacing1");
                out.direction1 = angleValue(*pt.direction1, where + ".direction1");
                out.spacing1 = lengthValue(*pt.spacing1, where + ".spacing1");
                if (out.count2 > 1) {
                    needed(pt.direction2.has_value(), "direction2");
                    needed(pt.spacing2.has_value(), "spacing2");
                    out.direction2 = angleValue(*pt.direction2, where + ".direction2");
                    out.spacing2 = lengthValue(*pt.spacing2, where + ".spacing2");
                } else {
                    absent(pt.direction2.has_value(), "direction2", "rectangular patterns with count2 greater than 1 only");
                    absent(pt.spacing2.has_value(), "spacing2", "rectangular patterns with count2 greater than 1 only");
                }
            } else {
                out.kind = sketch::PatternKind::Circular;
                for (const auto& [present, field] : {std::pair{pt.count2.has_value(), "count2"}, std::pair{pt.direction1.has_value(), "direction1"},
                                                     std::pair{pt.spacing1.has_value(), "spacing1"}, std::pair{pt.direction2.has_value(), "direction2"},
                                                     std::pair{pt.spacing2.has_value(), "spacing2"}})
                    absent(present, field, "rectangular patterns only");
                needed(pt.center.has_value(), "center");
                needed(pt.angle.has_value(), "angle");
                // An own point or the origin (turning about the origin needs no point of its own).
                if (*pt.center != sketch::kOrigin) point(*pt.center, where, "center");
                out.center = *pt.center;
                if (pt.angle->unit != "deg") bad(where + ".angle is an angle and needs the unit deg, got " + pt.angle->unit + ".");
                if (!(pt.angle->value > 0.0 && pt.angle->value <= 360.0))
                    bad(where + ".angle.value is " + number(pt.angle->value) + "; the total angle is greater than 0 and at most 360 degrees.");
                out.angle = angleValue(*pt.angle, where + ".angle");
            }
            if (pt.sources.empty()) bad(where + " has no sources.");
            std::set<std::string> sources;
            std::vector<Kind> sourceKinds;
            for (std::size_t k = 0; k < pt.sources.size(); ++k) {
                const std::string& id = pt.sources[k];
                const std::string sw = where + ".sources[" + std::to_string(k) + "]";
                const Kind kind = sketch::isReserved(id) ? Kind::None : kindOf(s, id);
                if (kind == Kind::None) bad(sw + " names \"" + id + "\", which is no point, curve or text of the sketch.");
                if (!sources.insert(id).second) bad(sw + " names \"" + id + "\" a second time.");
                if (const auto it = copyOf.find(id); it != copyOf.end())
                    bad(sw + " names \"" + id + "\", which is a copy of the pattern \"" + it->second + "\"; a copy is never a source.");
                sourceKinds.push_back(kind);
            }
            std::set<std::vector<std::int64_t>> indices;
            for (std::size_t n = 0; n < pt.instances.size(); ++n) {
                const auto& inst = pt.instances[n];
                const std::string iw = where + ".instances[" + std::to_string(n) + "]";
                const auto& idx = inst.index;
                const bool fits = out.kind == sketch::PatternKind::Rectangular
                                      ? idx.size() == 2 && idx[0] >= 0 && idx[0] < out.count1 && idx[1] >= 0 && idx[1] < out.count2 && (idx[0] != 0 || idx[1] != 0)
                                      : idx.size() == 1 && idx[0] >= 1 && idx[0] < out.count1;
                if (!fits)
                    bad(iw + ".index does not fit the pattern: " +
                        (out.kind == sketch::PatternKind::Rectangular ? std::string("[i, j] with 0 <= i < count1, 0 <= j < count2, not [0, 0]")
                                                                      : std::string("[i] with 1 <= i < count1")) + ".");
                if (!indices.insert(idx).second) bad(iw + ".index names a position a second time.");
                const bool suppressed = inst.suppressed.value_or(false);
                if (suppressed ? !inst.copies.empty() : inst.copies.size() != pt.sources.size())
                    bad(iw + ".copies: " + (suppressed ? std::string("a suppressed instance has no copies") : "one copy per source (" + std::to_string(pt.sources.size()) + ")") +
                        ", got " + std::to_string(inst.copies.size()) + ".");
                sketch::PatternInstance o{idx, inst.copies, suppressed};
                for (std::size_t k = 0; k < inst.copies.size(); ++k) {
                    const std::string& id = inst.copies[k];
                    const std::string cw = iw + ".copies[" + std::to_string(k) + "]";
                    const Kind kind = sketch::isReserved(id) ? Kind::None : kindOf(s, id);
                    if (kind == Kind::None) bad(cw + " names \"" + id + "\", which is no point, curve or text of the sketch.");
                    if (kind != sourceKinds[k])
                        bad(cw + " names \"" + id + "\" (" + kindName(kind) + "), the copy of \"" + pt.sources[k] + "\" (" + kindName(sourceKinds[k]) + "); a copy is of the kind of its source.");
                    if (kind == Kind::Line && s.line(id)->centerline != s.line(pt.sources[k])->centerline)
                        bad(cw + " names \"" + id + "\"; the copy of a centre line is a centre line and the copy of another line is none.");
                    if (!copies.insert(id).second) bad(cw + " names \"" + id + "\", which is already a copy; an element is the copy in one instance at most.");
                }
                out.instances.push_back(std::move(o));
            }
            s.patterns.push_back(std::move(out));
        }
    }
}

// Checks the references of an offset dimension (sketch::ConstraintType::Offset): pairs of source and copy of one role
// (line - line, or two of circle and arc), each id once, copies own curves of the sketch; the value greater than 0 and the
// dimension driving. A projected source of another kind than the face had (an edge that became an arc) leaves the dimension
// out like every constraint on changed projected geometry (wrongKind).
void readOffset(const sketch::Sketch& s, const sketch::Constraint& c, const std::string& label) {
    if (!c.driving) bad(label + " is a reference dimension; an offset dimension is always driving.");
    if (!(c.value > 0.0)) bad(label + " has the value " + number(c.value) + " mm; an offset is greater than 0 mm.");
    if (c.refs.size() < 2 || c.refs.size() % 2 != 0)
        bad(label + " needs pairs of source and copy (an even number of references, at least 2), got " + std::to_string(c.refs.size()) + ".");
    std::set<std::string> seen;
    for (std::size_t n = 0; n < c.refs.size(); n += 2) {
        const std::string& source = c.refs[n];
        const std::string& copy = c.refs[n + 1];
        const std::string pair = label + " pair " + std::to_string(n / 2) + " (refs[" + std::to_string(n) + "], refs[" + std::to_string(n + 1) + "])";
        for (const std::string* id : {&source, &copy})
            if (!seen.insert(*id).second) bad(label + " names \"" + *id + "\" a second time; every curve is in one pair of an offset dimension at most.");
        if (sketch::isReserved(copy))
            bad(pair + " has the copy \"" + copy + "\", which is fixed; the copy of an offset is an own curve of the sketch.");
        const Kind a = kindOf(s, source);
        const Kind b = kindOf(s, copy);
        const bool fits = (a == Kind::Line && b == Kind::Line) || (isRound(a) && isRound(b));
        if (!fits)
            wrongKind(pair + " needs a line and a line, or two of circle and arc, got " + kindName(a) + " (\"" + source + "\") and " + kindName(b) + " (\"" + copy + "\").",
                      {source, copy});
    }
}

// Checks the parts of a parameter the engine knows nothing else about: its comment is at most maxParameterCommentChars
// characters long (Unicode code points: every byte of the UTF-8 text that does not continue a character).
void checkParameterComment(const protocol::Parameter& p, const std::string& where) {
    if (!p.comment) return;
    const std::size_t chars = static_cast<std::size_t>(
        std::count_if(p.comment->begin(), p.comment->end(), [](char ch) { return (static_cast<unsigned char>(ch) & 0xC0u) != 0x80u; }));
    if (chars > protocol::kMaxParameterCommentChars)
        bad(where + " has " + std::to_string(chars) + " characters; a comment has at most " + std::to_string(protocol::kMaxParameterCommentChars) + ".");
}

// Checks the physical materials and appearances of the document and the ids the bodies name. Nothing is computed from them: the engine
// only refuses what is wrong (a density outside 0 .. maxMaterialDensity, a colour that is not #rrggbb, a range outside 0 .. 1, an id that
// names nothing). The ids are claimed like every other id of the document.
bool isHexColour(const std::string& s) {
    if (s.size() != 7 || s[0] != '#') return false;
    return std::all_of(s.begin() + 1, s.end(), [](char ch) { return std::isxdigit(static_cast<unsigned char>(ch)) != 0; });
}

// The characters of a name in Unicode code points: every byte of the UTF-8 text that does not continue a character.
std::size_t codePoints(const std::string& text) {
    return static_cast<std::size_t>(std::count_if(text.begin(), text.end(), [](char ch) { return (static_cast<unsigned char>(ch) & 0xC0u) != 0x80u; }));
}

// The tree of the components: root first and without a parent, every other component below a known one, no circle, at most
// maxComponentDepth levels below root. The twin of the application's check (app/src/document/components.ts, componentProblems).
void checkComponentTree(const protocol::HalfCubeDocument& doc) {
    std::map<std::string, const protocol::Component*> byId;
    for (const auto& c : doc.components) byId.emplace(c.id, &c);
    if (!byId.count("root")) bad("document.components has no component \"root\"; every document has its top component root.");
    if (doc.components.front().id != "root") bad("document.components[0] is \"" + doc.components.front().id + "\"; the top component root stands first.");
    for (std::size_t i = 0; i < doc.components.size(); ++i) {
        const auto& c = doc.components[i];
        const std::string where = at("document.components", i) + " (" + c.id + ")";
        if (c.id == "root") {
            if (c.parent) bad(where + " is the top component and lies in no other one, but names the parent \"" + *c.parent + "\".");
            continue;
        }
        // The way up to root: each step is one level, so a circle ends at the limit as well.
        std::set<std::string> seen{c.id};
        std::uint32_t depth = 1;
        for (const protocol::Component* up = &c; up->parent && *up->parent != "root"; ++depth) {
            const auto it = byId.find(*up->parent);
            if (it == byId.end()) bad(where + " lies in the component \"" + *up->parent + "\", which the document does not have.");
            if (!seen.insert(*up->parent).second) bad(where + " lies in itself: the parents of the components form a circle through \"" + *up->parent + "\".");
            up = it->second;
        }
        if (depth > protocol::kMaxComponentDepth)
            bad(where + " lies " + std::to_string(depth) + " levels below root; at most " + std::to_string(protocol::kMaxComponentDepth) + " are allowed.");
    }
}

// The places of the bodies of each step (Body.place): all or none of them, each number from 0 to their count - 1 once, and there when
// the bodies lie in several components. The step kinds hand their results to the bodies in the order of the component lists, so a list that
// gives another order than the places would swap bodies without a word; it is refused.
void checkBodyPlaces(const protocol::HalfCubeDocument& doc) {
    struct Listed {
        const protocol::Body* body;
        std::size_t component;
        std::string where;
    };
    std::map<std::string, std::vector<Listed>> bySteps;
    for (std::size_t i = 0; i < doc.components.size(); ++i)
        for (std::size_t j = 0; j < doc.components[i].bodies.size(); ++j) {
            const auto& b = doc.components[i].bodies[j];
            bySteps[b.createdBy].push_back({&b, i, at(at("document.components", i) + ".bodies", j) + " (" + b.id + ")"});
        }
    for (const auto& [step, listed] : bySteps) {
        const auto placed = std::count_if(listed.begin(), listed.end(), [](const Listed& l) { return l.body->place.has_value(); });
        if (placed == 0) {
            if (std::any_of(listed.begin(), listed.end(), [&](const Listed& l) { return l.component != listed.front().component; }))
                bad(listed.front().where + " has no place, but the bodies of step \"" + step + "\" lie in several components; each of them needs its place then.");
            continue;
        }
        std::set<std::int64_t> used;
        for (const Listed& l : listed) {
            if (!l.body->place) bad(l.where + " has no place, but another body of step \"" + step + "\" has one; either all of them have it or none.");
            const std::int64_t place = *l.body->place;
            if (place < 0 || place >= static_cast<std::int64_t>(listed.size()))
                bad(l.where + " has the place " + std::to_string(place) + ", but step \"" + step + "\" has " + std::to_string(listed.size()) + " bodies; the places count from 0.");
            if (!used.insert(place).second) bad(l.where + " has the place " + std::to_string(place) + ", which another body of step \"" + step + "\" has already.");
        }
        for (std::size_t k = 0; k < listed.size(); ++k)
            if (*listed[k].body->place != static_cast<std::int64_t>(k))
                bad(listed[k].where + " has the place " + std::to_string(*listed[k].body->place) + " but stands at position " + std::to_string(k) + " among the bodies of step \"" + step +
                    "\" in the component lists; the engine is sent the bodies in the order of their places.");
    }
}

void checkMaterialName(const std::string& name, const std::string& id, const std::string& where) {
    const std::size_t chars = codePoints(name);
    if (chars > protocol::kMaxMaterialNameChars)
        bad(where + ".name (" + id + ") has " + std::to_string(chars) + " characters; a name has at most " + std::to_string(protocol::kMaxMaterialNameChars) + ".");
}

// Pictures, clear coat and glow of an appearance: their ranges and the format they need. The pictures are collected for the limits all of them share.
void checkSurface(const protocol::HalfCubeDocument& doc, const protocol::Appearance& a, const std::string& where, std::vector<const protocol::SurfacePicture*>& pictures) {
    if (!a.texture && !a.clearcoat && !a.glow) return;
    if (doc.format < static_cast<std::int64_t>(protocol::kDocumentFormatSurfaces))
        bad(where + " (" + a.id + ") has pictures, a clear coat or a glow, which belong to the format version " + std::to_string(protocol::kDocumentFormatSurfaces) +
            ", but the document has the version " + std::to_string(doc.format) + ".");
    const auto range = [&](double v, double from, double to, const char* field) {
        if (!(v >= from && v <= to)) bad(where + field + " (" + a.id + ") is outside its range.");
    };
    if (a.clearcoat) range(*a.clearcoat, 0.0, 1.0, ".clearcoat");
    if (a.glow) {
        if (!isHexColour(a.glow->color)) bad(where + ".glow.color (" + a.id + ") is \"" + a.glow->color + "\"; a colour is written #rrggbb.");
        range(a.glow->strength, 0.0, protocol::kMaxGlowStrength, ".glow.strength");
    }
    if (!a.texture) return;
    const auto& t = *a.texture;
    range(t.tileWidth, 0.1, protocol::kMaxTextureTileMm, ".texture.tileWidth");
    range(t.tileHeight, 0.1, protocol::kMaxTextureTileMm, ".texture.tileHeight");
    range(t.rotation, -360.0, 360.0, ".texture.rotation");
    if (t.relief) range(*t.relief, 0.0, protocol::kMaxTextureReliefMm, ".texture.relief");
    if (t.strength) range(*t.strength, 0.0, 1.0, ".texture.strength");
    if (t.relief.has_value() != t.height.has_value()) bad(where + ".texture (" + a.id + ") has a height picture without a relief or a relief without a height picture.");
    const auto own = file::picturesOf(t);
    if (own.empty()) bad(where + ".texture (" + a.id + ") has no picture.");
    pictures.insert(pictures.end(), own.begin(), own.end());
}

void checkMaterials(const protocol::HalfCubeDocument& doc, features::DocumentScan& scan) {
    // The lists first: everything below walks them, and a list of any length is refused before it is walked.
    if (doc.appearances && doc.appearances->size() > protocol::kMaxMaterialEntries)
        bad("document.appearances has " + std::to_string(doc.appearances->size()) + " entries; a document has at most " + std::to_string(protocol::kMaxMaterialEntries) + " appearances.");
    if (doc.materials && doc.materials->size() > protocol::kMaxMaterialEntries)
        bad("document.materials has " + std::to_string(doc.materials->size()) + " entries; a document has at most " + std::to_string(protocol::kMaxMaterialEntries) + " materials.");
    std::set<std::string> appearances;
    std::vector<const protocol::SurfacePicture*> pictures;
    if (doc.appearances) {
        for (std::size_t i = 0; i < doc.appearances->size(); ++i) {
            const auto& a = (*doc.appearances)[i];
            const std::string where = at("document.appearances", i);
            scan.claim(a.id, where);
            appearances.insert(a.id);
            checkMaterialName(a.name, a.id, where);
            if (!isHexColour(a.baseColor)) bad(where + ".baseColor (" + a.id + ") is \"" + a.baseColor + "\"; a colour is written #rrggbb.");
            if (!(a.metalness >= 0.0 && a.metalness <= 1.0)) bad(where + ".metalness (" + a.id + ") is outside 0 to 1.");
            if (!(a.roughness >= 0.0 && a.roughness <= 1.0)) bad(where + ".roughness (" + a.id + ") is outside 0 to 1.");
            checkSurface(doc, a, where, pictures);
        }
    }
    if (const auto issue = file::checkSurfacePictures(pictures)) bad("document.appearances: " + issue->message);
    std::set<std::string> materials;
    if (doc.materials) {
        for (std::size_t i = 0; i < doc.materials->size(); ++i) {
            const auto& m = (*doc.materials)[i];
            const std::string where = at("document.materials", i);
            scan.claim(m.id, where);
            materials.insert(m.id);
            checkMaterialName(m.name, m.id, where);
            if (!(m.density > 0.0 && m.density <= static_cast<double>(protocol::kMaxMaterialDensity)))
                bad(where + ".density (" + m.id + ") is outside the range above 0 and at most " + std::to_string(protocol::kMaxMaterialDensity) + " g/cm^3.");
            if (m.appearance && !appearances.count(*m.appearance))
                bad(where + ".appearance (" + m.id + ") names \"" + *m.appearance + "\", which is no appearance of document.appearances.");
        }
    }
    for (std::size_t i = 0; i < doc.components.size(); ++i)
        for (std::size_t j = 0; j < doc.components[i].bodies.size(); ++j) {
            const auto& b = doc.components[i].bodies[j];
            const std::string where = at(at("document.components", i) + ".bodies", j);
            if (b.material && !materials.count(*b.material))
                bad(where + ".material (" + b.id + ") names \"" + *b.material + "\", which is no material of document.materials.");
            if (b.appearance && !appearances.count(*b.appearance))
                bad(where + ".appearance (" + b.id + ") names \"" + *b.appearance + "\", which is no appearance of document.appearances.");
            if (b.faceAppearances)
                for (std::size_t k = 0; k < b.faceAppearances->size(); ++k) {
                    const auto& f = (*b.faceAppearances)[k];
                    if (!appearances.count(f.appearance))
                        bad(at(where + ".faceAppearances", k) + ".appearance (" + b.id + ") names \"" + f.appearance + "\", which is no appearance of document.appearances.");
                }
        }
}

// The offsets of the exploded view set by hand, on parts and on bodies: the format they need and the model extent. Nothing is computed from them.
void checkExplodeOffsets(const protocol::HalfCubeDocument& doc) {
    const auto check = [&](const std::optional<protocol::Vec3>& offset, const std::string& where) {
        if (!offset) return;
        if (doc.format < static_cast<std::int64_t>(protocol::kDocumentFormatExplode))
            bad(where + " belongs to the format version " + std::to_string(protocol::kDocumentFormatExplode) + ", but the document has the version " + std::to_string(doc.format) + ".");
        checkModelExtent(offset->x, where + ".x");
        checkModelExtent(offset->y, where + ".y");
        checkModelExtent(offset->z, where + ".z");
    };
    if (doc.occurrences)
        for (std::size_t i = 0; i < doc.occurrences->size(); ++i) check((*doc.occurrences)[i].explode, at("document.occurrences", i) + ".explode");
    for (std::size_t i = 0; i < doc.components.size(); ++i)
        for (std::size_t j = 0; j < doc.components[i].bodies.size(); ++j) check(doc.components[i].bodies[j].explode, at(at("document.components", i) + ".bodies", j) + ".explode");
}

// ------------------------------------------------------------------------------------------------ projected curves for the solver

// Projected arcs, ellipses, ellipse arcs and splines as fixed curves of the solver (sketch.hpp, "Fixed geometry"): every value is a
// constant, own geometry is tied to them with the ordinary constraints. A curve the solver's rules for its kind would refuse (a radius
// beyond the fixed reach, an ellipse whose radii nearly meet, a rational spline or one of a degree or knot layout the sketch's own
// splines cannot have) stays out: it still bounds regions and is drawn, and a constraint on it is left out like one on missing
// projected geometry (projected_lost). The checks repeat the solver's (validate, validateSpline in sketch_solver.cpp) so a projection
// never makes the whole sketch fail.
class FixedCurves {
public:
    FixedCurves(const protocol::ProjectedGeometry& g, sketch::Sketch& s, std::set<std::string>& ids) : g_(g), s_(s), ids_(ids) {
        for (const auto& p : g.points) at_.emplace(p.id, std::array<double, 2>{p.x, p.y});
    }

    void add() {
        for (const auto& a : g_.arcs) {
            if (!within(a.radius) || !(a.radius > 0.0)) continue;
            s_.arcs.push_back({a.id, a.center, a.start, a.end, a.radius, false, true});
            ids_.insert(a.id);
        }
        if (g_.ellipses)
            for (const auto& e : *g_.ellipses) {
                if (!axisEnds(e.id, e.center, e.majorAxis, e.majorRadius, e.minorRadius)) continue;
                sketch::Ellipse k;
                k.id = e.id;
                k.center = e.center;
                k.majorEnd = std::string(sketch::kMajorEndPrefix) + e.id;
                k.minorEnd = std::string(sketch::kMinorEndPrefix) + e.id;
                k.fixed = true;
                s_.ellipses.push_back(std::move(k));
                ids_.insert(e.id);
            }
        if (g_.ellipseArcs)
            for (const auto& e : *g_.ellipseArcs) {
                if (e.start == e.end || !at_.count(e.start) || !at_.count(e.end)) continue;
                if (!axisEnds(e.id, e.center, e.majorAxis, e.majorRadius, e.minorRadius)) continue;
                sketch::EllipseArc k;
                k.id = e.id;
                k.center = e.center;
                k.majorEnd = std::string(sketch::kMajorEndPrefix) + e.id;
                k.minorEnd = std::string(sketch::kMinorEndPrefix) + e.id;
                k.start = e.start;
                k.end = e.end;
                k.fixed = true;
                s_.ellipseArcs.push_back(std::move(k));
                ids_.insert(e.id);
            }
        if (g_.splines)
            for (const auto& sp : *g_.splines) {
                if (!takesSpline(sp)) continue;
                sketch::Spline k;
                k.id = sp.id;
                k.degree = static_cast<int>(sp.degree);
                k.periodic = sp.periodic.value_or(false);
                k.knots = sp.knots;
                for (const auto m : sp.mults) k.mults.push_back(static_cast<int>(m));
                k.fixed = true;
                for (std::size_t i = 0; i < sp.poles.size(); ++i) {
                    // An open spline starts and ends at its projected points (clamped: its first and last pole), as for regions.
                    if (!k.periodic && i == 0) k.poles.push_back(*sp.start);
                    else if (!k.periodic && i + 1 == sp.poles.size()) k.poles.push_back(*sp.end);
                    else {
                        const std::string id = std::string(sketch::kPolePrefix) + sp.id + ":" + std::to_string(i);
                        helpers_.push_back({id, sp.poles[i].x, sp.poles[i].y, true});
                        k.poles.push_back(id);
                    }
                }
                s_.splines.push_back(std::move(k));
                ids_.insert(sp.id);
            }
        // The helper points after every other point (own, then projected), so the points before them keep their place in the block.
        s_.points.insert(s_.points.end(), helpers_.begin(), helpers_.end());
    }

private:
    static bool within(double v) { return std::isfinite(v) && std::abs(v) <= static_cast<double>(protocol::kMaxProjectedReachMm); }

    // The fixed points at the ends of the major and minor axis (the minor end a quarter turn counter-clockwise from the major end, as
    // for own ellipses); false when the ellipse is one the solver would refuse.
    bool axisEnds(const std::string& id, const std::string& center, const protocol::Vec2& axis, double major, double minor) {
        // Twice the solver's least gap between the radii (kMinEllipseGap), so the radii measured from the points still keep it.
        constexpr double kGap = 2e-6;
        const auto c = at_.find(center);
        const double len = std::hypot(axis.x, axis.y);
        if (c == at_.end() || !(len > 0.0) || !(minor > 0.0) || !(major - minor >= kGap)) return false;
        const double dx = axis.x / len, dy = axis.y / len;
        const auto [cx, cy] = c->second;
        const sketch::Point m{std::string(sketch::kMajorEndPrefix) + id, cx + dx * major, cy + dy * major, true};
        const sketch::Point n{std::string(sketch::kMinorEndPrefix) + id, cx - dy * minor, cy + dx * minor, true};
        if (!within(m.x) || !within(m.y) || !within(n.x) || !within(n.y)) return false;
        helpers_.push_back(m);
        helpers_.push_back(n);
        return true;
    }

    // The rules of the sketch's own splines (validateSpline), without weights: degree 2 to 5, clamped open or periodic, strictly
    // increasing knots within the model extent, poles within the fixed reach.
    bool takesSpline(const protocol::ProjectedSpline& sp) const {
        if (sp.weights && std::any_of(sp.weights->begin(), sp.weights->end(), [](double w) { return w != 1.0; })) return false;
        const bool periodic = sp.periodic.value_or(false);
        if (sp.degree < 2 || sp.degree > 5 || sp.poles.size() < 2 || sp.knots.size() < 2 || sp.knots.size() != sp.mults.size()) return false;
        if (!periodic && (!sp.start || !sp.end || !at_.count(*sp.start) || !at_.count(*sp.end))) return false;
        for (std::size_t k = 0; k < sp.knots.size(); ++k) {
            if (!std::isfinite(sp.knots[k]) || std::abs(sp.knots[k]) > static_cast<double>(protocol::kMaxModelExtentMm)) return false;
            if (k > 0 && !(sp.knots[k] > sp.knots[k - 1])) return false;
        }
        std::int64_t sum = 0;
        for (std::size_t k = 0; k < sp.mults.size(); ++k) {
            const std::int64_t m = sp.mults[k];
            const bool end = !periodic && (k == 0 || k + 1 == sp.mults.size());
            if (end ? m != sp.degree + 1 : (m < 1 || m > sp.degree)) return false;
            sum += m;
        }
        const auto poles = static_cast<std::int64_t>(sp.poles.size());
        if (periodic ? (sp.mults.front() != sp.mults.back() || sum - sp.mults.back() != poles) : sum != poles + sp.degree + 1) return false;
        return std::all_of(sp.poles.begin(), sp.poles.end(), [](const protocol::Vec2& p) { return within(p.x) && within(p.y); });
    }

    const protocol::ProjectedGeometry& g_;
    sketch::Sketch& s_;
    std::set<std::string>& ids_;
    std::map<std::string, std::array<double, 2>> at_;
    std::vector<sketch::Point> helpers_;
};

} // namespace

sketch::Sketch toSketch(const protocol::SketchData& data, const std::string& path) { return readSketch(data, path, nullptr).sketch; }

SketchInput readSketch(const protocol::SketchData& data, const std::string& path, const protocol::ProjectedGeometry* projected) {
    using T = sketch::ConstraintType;
    // First: the reading below looks elements up by id, which takes time with the square of their number.
    checkSketchLimits(data, path);
    SketchInput input;
    sketch::Sketch& s = input.sketch;
    for (std::size_t i = 0; i < data.points.size(); ++i) {
        const auto& p = data.points[i];
        checkElementId(p.id, at(path + ".points", i));
        s.points.push_back({p.id, p.x, p.y, false});
    }
    for (std::size_t i = 0; i < data.lines.size(); ++i) {
        const auto& l = data.lines[i];
        checkElementId(l.id, at(path + ".lines", i));
        for (const std::string* end : {&l.p1, &l.p2})
            if (sketch::isReserved(*end))
                bad(at(path + ".lines", i) + " (" + l.id + ") ends at \"" + *end +
                    "\"; lines and circles use points of their own sketch (tie them to projected geometry with a constraint).");
        const bool centerline = l.role && *l.role == "centerline";
        if (centerline && !l.construction)
            bad(at(path + ".lines", i) + " (" + l.id + ") is a centre line (role centerline) and must be a construction line (construction true).");
        s.lines.push_back({l.id, l.p1, l.p2, l.construction, false, centerline});
    }
    for (std::size_t i = 0; i < data.circles.size(); ++i) {
        const auto& c = data.circles[i];
        checkElementId(c.id, at(path + ".circles", i));
        if (sketch::isReserved(c.center))
            bad(at(path + ".circles", i) + " (" + c.id + ") has its centre at \"" + c.center +
                "\"; lines and circles use points of their own sketch (tie them to projected geometry with a constraint).");
        s.circles.push_back({c.id, c.center, c.radius, c.construction, false});
    }
    // The lists of protocol 9, after lines and circles and before the projected geometry: own arcs come before projected
    // ones, so a sketch without them keeps exactly the parameters of the solver it always had.
    readCurveLists(data, path, s);
    // Projected geometry after the sketch's own elements, as constants of the solver (the order of the parameters is fixed:
    // own elements in list order, then the projected lists, each sorted by id, then the helper points of fixed ellipses and splines).
    std::set<std::string> projectedIds;
    if (projected) {
        for (const auto& p : projected->points) {
            s.points.push_back({p.id, p.x, p.y, true});
            projectedIds.insert(p.id);
        }
        for (const auto& l : projected->lines) {
            s.lines.push_back({l.id, l.p1, l.p2, false, true});
            projectedIds.insert(l.id);
        }
        for (const auto& c : projected->circles) {
            s.circles.push_back({c.id, c.center, c.radius, false, true});
            projectedIds.insert(c.id);
        }
        // Every projected arc bounds regions (input.arcs); the solver takes it, and the ellipses, ellipse arcs and splines it can,
        // as fixed curves.
        for (const auto& a : projected->arcs) input.arcs.push_back({a.id, a.center, a.start, a.end, a.radius});
        FixedCurves(*projected, s, projectedIds).add();
    }

    for (std::size_t i = 0; i < data.constraints.size(); ++i) {
        const std::string where = at(path + ".constraints", i);
        const std::vector<std::string> refs = std::visit([](const auto& x) { return x.refs; }, data.constraints[i]);
        const std::string id = std::visit([](const auto& x) { return x.id; }, data.constraints[i]);
        // Projected geometry the face does not have (any more), or a projected curve the solver does not take (FixedCurves): the
        // constraint is left out, never re-attached. One of a kind the constraint cannot take is left out below (wrongKind).
        const auto lose = [&](const std::string& r) {
            if (std::find(input.lostRefs.begin(), input.lostRefs.end(), r) == input.lostRefs.end()) input.lostRefs.push_back(r);
        };
        bool lost = false;
        for (const std::string& r : refs) {
            if (!isProjectedId(r) || projectedIds.count(r)) continue;
            lost = true;
            lose(r);
        }
        if (lost) {
            input.lostConstraints.push_back(id);
            continue;
        }
        try {
            sketch::Constraint c;
            // A text is never a reference of a constraint or dimension (its anchor and direction points are).
            for (std::size_t n = 0; n < refs.size(); ++n)
                if (s.text(refs[n]))
                    bad(where + " (" + id + ") refers to the text \"" + refs[n] + "\" (refs[" + std::to_string(n) +
                        "]); a text is never a reference of a constraint, its anchor and direction points are.");
            if (const auto* g = std::get_if<protocol::GeometricConstraint>(&data.constraints[i])) {
                c.id = g->id;
                c.refs = g->refs;
                const std::string& k = g->kind;
                const std::string label = where + " (" + g->id + ", " + k + ")";
                const auto refKind = [&](std::size_t n) {
                    if (c.refs.size() <= n) bad(label + " needs " + std::to_string(n + 1) + " references, got " + std::to_string(c.refs.size()) + ".");
                    return kindOf(s, c.refs[n]);
                };
                if (k == "coincident") c.type = T::Coincident;
                else if (k == "horizontal") c.type = T::Horizontal;
                else if (k == "vertical") c.type = T::Vertical;
                else if (k == "parallel") c.type = T::Parallel;
                else if (k == "perpendicular") c.type = T::Perpendicular;
                else if (k == "fix") c.type = T::Fix;
                else if (k == "pointOnCurve") {
                    const Kind curve = refKind(1);
                    if (curve == Kind::Line) c.type = T::PointOnLine;
                    else if (curve == Kind::Circle) c.type = T::PointOnCircle;
                    else if (curve == Kind::Arc) c.type = T::PointOnArc;
                    else if (isElliptic(curve)) c.type = T::PointOnEllipse;  // an ellipse arc: on its whole ellipse
                    else if (curve == Kind::Spline || curve == Kind::Conic) c.type = T::PointOnSpline;
                    else
                        wrongKind(label + " needs a curve (line, circle, arc, ellipse, ellipse arc, spline, conic) as reference 2, got \"" + c.refs[1] + "\" (" + kindName(curve) + ").",
                                  {c.refs[1]});
                } else if (k == "equal") {
                    const Kind a = refKind(0);
                    const Kind b = refKind(1);
                    if (a == Kind::Line && b == Kind::Line) c.type = T::EqualLength;
                    else if (a == Kind::Circle && b == Kind::Circle) c.type = T::EqualRadius;
                    else if (isRound(a) && isRound(b)) c.type = T::EqualArc;  // at least one of them an arc
                    else if (isElliptic(a) && isElliptic(b)) c.type = T::EqualEllipse;
                    else
                        wrongKind(label + " needs two lines, two of circle and arc, or two of ellipse and ellipse arc, got " + kindName(a) + " (\"" + c.refs[0] + "\") and " + kindName(b) +
                                      " (\"" + c.refs[1] + "\").",
                                  c.refs);
                } else if (k == "tangent") {
                    const Kind a = refKind(0);
                    const Kind b = refKind(1);
                    if (!isCurve(a) || !isCurve(b))
                        wrongKind(label + " needs two curves (line, circle, arc, ellipse, ellipse arc, spline, conic), got " + kindName(a) + " (\"" + c.refs[0] + "\") and " + kindName(b) +
                                      " (\"" + c.refs[1] + "\").",
                                  c.refs);
                    if (c.refs[0] == c.refs[1]) bad(label + " names \"" + c.refs[0] + "\" twice; a tangency needs two curves.");
                    c.type = T::Tangent;
                    // A line first, as the solver takes a tangency of a line and a curve.
                    if (b == Kind::Line && a != Kind::Line) std::swap(c.refs[0], c.refs[1]);
                } else if (k == "midpoint") {
                    const Kind p = refKind(0);
                    const Kind curve = refKind(1);
                    if (p == Kind::Point && curve == Kind::Line) c.type = T::Midpoint;
                    else if (p == Kind::Point && curve == Kind::Arc) c.type = T::MidpointArc;
                    else
                        wrongKind(label + " needs a point and a line or an arc, got " + kindName(p) + " (\"" + c.refs[0] + "\") and " + kindName(curve) + " (\"" + c.refs[1] +
                                      "\").",
                                  c.refs);
                } else if (k == "concentric") {
                    const Kind a = refKind(0);
                    const Kind b = refKind(1);
                    const auto centred = [](Kind x) { return x == Kind::Circle || x == Kind::Arc || isElliptic(x); };
                    if (!centred(a) || !centred(b))
                        wrongKind(label + " needs two of circle, arc, ellipse and ellipse arc, got " + kindName(a) + " (\"" + c.refs[0] + "\") and " + kindName(b) + " (\"" + c.refs[1] +
                                      "\").",
                                  c.refs);
                    const auto centreOf = [&](const std::string& r) -> std::string {
                        if (const auto* ci = s.circle(r)) return ci->center;
                        if (const auto* a2 = s.arc(r)) return a2->center;
                        if (const auto* ea = s.ellipseArc(r)) return ea->center;
                        return s.ellipse(r)->center;
                    };
                    if (centreOf(c.refs[0]) == centreOf(c.refs[1]))
                        bad(label + ": both have the centre point \"" + centreOf(c.refs[0]) + "\"; they are concentric already.");
                    c.type = T::Concentric;
                } else if (k == "collinear") {
                    const Kind a = refKind(0);
                    const Kind b = refKind(1);
                    if (a != Kind::Line || b != Kind::Line)
                        wrongKind(label + " needs two lines, got " + kindName(a) + " (\"" + c.refs[0] + "\") and " + kindName(b) + " (\"" + c.refs[1] + "\").", c.refs);
                    c.type = T::Collinear;
                } else if (k == "symmetric") {
                    const Kind a = refKind(0);
                    const Kind b = refKind(1);
                    const Kind m = refKind(2);
                    if (a == Kind::Point && b == Kind::Point) {
                        if (m == Kind::Line) c.type = T::Symmetric;
                        else if (m == Kind::Point) c.type = T::SymmetricPoint;
                        else wrongKind(label + " needs a line or a point as reference 3, got \"" + c.refs[2] + "\" (" + kindName(m) + ").", {c.refs[2]});
                    } else if (isCurve(a) && isCurve(b)) {
                        if (a != b)
                            wrongKind(label + " mirrors a curve onto one of the same kind, got " + kindName(a) + " (\"" + c.refs[0] + "\") and " + kindName(b) + " (\"" +
                                          c.refs[1] + "\").",
                                      c.refs);
                        if (a == Kind::Spline) {
                            const sketch::Spline* x = s.spline(c.refs[0]);
                            const sketch::Spline* y = s.spline(c.refs[1]);
                            if (x->poles.size() != y->poles.size() || x->knots.size() != y->knots.size())
                                bad(label + " mirrors the spline \"" + c.refs[0] + "\" onto \"" + c.refs[1] + "\"; both need the same number of poles and of knots.");
                        }
                        if (m != Kind::Line) wrongKind(label + " mirrors curves about a line; reference 3 is \"" + c.refs[2] + "\" (" + kindName(m) + ").", {c.refs[2]});
                        c.type = T::SymmetricCurves;
                    } else {
                        wrongKind(label + " needs two points or two curves of the same kind, then a line (or for points a point), got " + kindName(a) + " (\"" + c.refs[0] +
                                      "\") and " + kindName(b) + " (\"" + c.refs[1] + "\").",
                                  c.refs);
                    }
                } else if (k == "curvature") {
                    // Two curves with ends that meet at one end point. Only what says nothing is refused here; what the
                    // solver cannot map as the sketch stands (no shared end point, a circle, an ellipse, a closed spline) is the
                    // problem sketch_unsupported of the sketch, and a line with a curved curve its conflict.
                    if (c.refs.size() != 2) bad(label + " needs two curves, got " + std::to_string(c.refs.size()) + " references.");
                    const Kind a = refKind(0);
                    const Kind b = refKind(1);
                    if (!isCurve(a) || !isCurve(b))
                        wrongKind(label + " needs two curves (line, arc, ellipse arc, spline, conic), got " + kindName(a) + " (\"" + c.refs[0] + "\") and " + kindName(b) +
                                      " (\"" + c.refs[1] + "\").",
                                  c.refs);
                    if (c.refs[0] == c.refs[1]) bad(label + " names \"" + c.refs[0] + "\" twice; curvature continuity joins two curves.");
                    if (a == Kind::Line && b == Kind::Line)
                        wrongKind(label + " joins two lines (\"" + c.refs[0] + "\" and \"" + c.refs[1] + "\"), which have no curvature; to make them run on in one line, use collinear.",
                                  c.refs);
                    c.type = T::Curvature;
                } else if (k == "polygon") {
                    // The circle the corners lie on, then the sides as a closed chain of own lines in order.
                    if (c.refs.size() < 4)
                        bad(label + " needs a circle and at least three lines, got " + std::to_string(c.refs.size()) + " references.");
                    const Kind circle = refKind(0);
                    if (circle != Kind::Circle)
                        wrongKind(label + " needs the circle its corners lie on as reference 1, got \"" + c.refs[0] + "\" (" + kindName(circle) + ").", {c.refs[0]});
                    const std::size_t n = c.refs.size() - 1;
                    std::set<std::string> sides;
                    for (std::size_t j = 1; j <= n; ++j) {
                        const std::string& side = c.refs[j];
                        const std::string which = label + " refs[" + std::to_string(j) + "] (\"" + side + "\")";
                        const sketch::Line* l = sketch::isReserved(side) ? nullptr : s.line(side);
                        if (!l) bad(which + " is " + (sketch::isReserved(side) ? std::string("fixed geometry") : std::string(kindName(kindOf(s, side)))) + "; the sides of a polygon are own lines of the sketch.");
                        if (!sides.insert(side).second) bad(which + " names a line a second time; every side of a polygon is a line of its own.");
                    }
                    for (std::size_t j = 1; j <= n; ++j) {
                        const std::size_t next = j == n ? 1 : j + 1;
                        const sketch::Line* l = s.line(c.refs[j]);
                        const sketch::Line* following = s.line(c.refs[next]);
                        if (l->p2 != following->p1)
                            bad(label + " is no closed chain: refs[" + std::to_string(j) + "] (\"" + c.refs[j] + "\") ends at \"" + l->p2 + "\", but refs[" +
                                std::to_string(next) + "] (\"" + c.refs[next] + "\") starts at \"" + following->p1 +
                                "\"; each side starts where the one before it ends, and the last one ends where the first one starts.");
                    }
                    // A closed chain that passes one corner twice (two loops through one point) is no polygon.
                    std::set<std::string> corners;
                    for (std::size_t j = 1; j <= n; ++j) {
                        const sketch::Line* l = s.line(c.refs[j]);
                        if (!corners.insert(l->p1).second)
                            bad(label + " refs[" + std::to_string(j) + "] (\"" + c.refs[j] + "\") starts at \"" + l->p1 +
                                "\", where another side starts too; a polygon passes each corner once.");
                    }
                    c.type = T::Polygon;
                } else {
                    bad(label + " has the unknown kind \"" + k + "\".");
                }
            } else {
                const auto& d = std::get<protocol::Dimension>(data.constraints[i]);
                c.id = d.id;
                c.refs = d.refs;
                c.driving = d.driving;
                const std::string& k = d.kind;
                const std::string value = where + ".value (" + d.id + ", " + k + ")";
                if (k == "distance") {
                    c.value = lengthValue(d.value, value);
                    const std::string label = where + " (" + d.id + ", distance)";
                    if (c.refs.size() == 1) {
                        c.type = T::Distance;
                        if (kindOf(s, c.refs[0]) != Kind::Line) wrongKind(label + " with one reference needs a line, got \"" + c.refs[0] + "\".", c.refs);
                    } else if (c.refs.size() == 2) {
                        // What was clicked is what is measured: a circle as reference is its rim, its centre is a point.
                        const Kind a = kindOf(s, c.refs[0]);
                        const Kind b = kindOf(s, c.refs[1]);
                        // An arc is measured like its whole circle (its rim).
                        const auto order = [&] { std::swap(c.refs[0], c.refs[1]); };  // the engine wants the point or circle first
                        if (a == Kind::Point && b == Kind::Point) c.type = T::Distance;
                        else if (a == Kind::Point && b == Kind::Line) c.type = T::DistancePointLine;
                        else if (a == Kind::Line && b == Kind::Point) { c.type = T::DistancePointLine; order(); }
                        else if (a == Kind::Line && b == Kind::Line) c.type = T::DistanceLineLine;
                        else if (a == Kind::Point && isRound(b)) c.type = T::DistancePointCircle;
                        else if (isRound(a) && b == Kind::Point) { c.type = T::DistancePointCircle; order(); }
                        else if (isRound(a) && b == Kind::Line) c.type = T::DistanceCircleLine;
                        else if (a == Kind::Line && isRound(b)) { c.type = T::DistanceCircleLine; order(); }
                        else if (isRound(a) && isRound(b)) c.type = T::DistanceCircleCircle;
                        else
                            wrongKind(label + " needs two of point, line and circle (or arc), got " + kindName(a) + " (\"" + c.refs[0] + "\") and " + kindName(b) + " (\"" +
                                          c.refs[1] + "\").",
                                      c.refs);
                    } else {
                        bad(label + " needs one reference (a line) or two (point, line or circle), got " + std::to_string(c.refs.size()) + ".");
                    }
                } else if (k == "distanceX") {
                    c.type = T::DistanceX;
                    c.value = lengthValue(d.value, value);
                } else if (k == "distanceY") {
                    c.type = T::DistanceY;
                    c.value = lengthValue(d.value, value);
                } else if (k == "angle") {
                    c.type = T::LineLineAngle;
                    c.value = angleValue(d.value, value);
                    if (d.reverse) {
                        // The angle between two rays, one along each line, reversed where the flag says so.
                        if (d.reverse->size() != 2)
                            bad(where + ".reverse (" + d.id + ", angle) needs two flags, one per reference, got " + std::to_string(d.reverse->size()) + ".");
                        c.rays = true;
                        c.reverse1 = (*d.reverse)[0];
                        c.reverse2 = (*d.reverse)[1];
                    }
                } else if (k == "diameter") {
                    c.type = T::Diameter;
                    c.value = lengthValue(d.value, value);
                } else if (k == "radius") {
                    c.type = T::Radius;
                    c.value = lengthValue(d.value, value);
                } else if (k == "arcLength") {
                    c.type = T::ArcLength;
                    c.value = lengthValue(d.value, value);
                } else if (k == "majorRadius") {
                    c.type = T::MajorRadius;
                    c.value = lengthValue(d.value, value);
                } else if (k == "minorRadius") {
                    c.type = T::MinorRadius;
                    c.value = lengthValue(d.value, value);
                } else if (k == "offset") {
                    c.type = T::Offset;
                    c.value = lengthValue(d.value, value);
                    readOffset(s, c, where + " (" + d.id + ", offset)");
                } else {
                    bad(where + " (" + d.id + ") has the unknown kind \"" + k + "\".");
                }
                if (d.reverse && k != "angle") bad(where + ".reverse (" + d.id + ", " + k + ") belongs to angle dimensions only.");
                if ((c.type == T::Diameter || c.type == T::Radius) && !c.refs.empty() && !isRound(kindOf(s, c.refs[0])))
                    wrongKind(where + " (" + d.id + ", " + k + ") needs a circle or an arc, got \"" + c.refs[0] + "\".", {c.refs[0]});
                if (c.type == T::ArcLength && !c.refs.empty() && kindOf(s, c.refs[0]) != Kind::Arc)
                    wrongKind(where + " (" + d.id + ", arcLength) needs an arc, got \"" + c.refs[0] + "\".", {c.refs[0]});
                if ((c.type == T::MajorRadius || c.type == T::MinorRadius) && !c.refs.empty() && !isElliptic(kindOf(s, c.refs[0])))
                    wrongKind(where + " (" + d.id + ", " + k + ") needs an ellipse or an ellipse arc, got \"" + c.refs[0] + "\".", {c.refs[0]});
            }
            // A projected reference of a kind this constraint cannot take (checked here, before the solver refuses it). A projected
            // arc counts as its circle wherever a circle is needed, as an own arc does (the solver takes it as its whole circle).
            const std::vector<Kind> needed = neededKinds(c);
            for (std::size_t n = 0; n < needed.size() && n < c.refs.size(); ++n) {
                if (!isProjectedId(c.refs[n])) continue;
                const Kind got = kindOf(s, c.refs[n]);
                if (got != needed[n] && !(needed[n] == Kind::Circle && got == Kind::Arc)) throw KindChanged{c.refs[n]};
            }
            s.constraints.push_back(std::move(c));
        } catch (const KindChanged& changed) {
            input.lostConstraints.push_back(id);
            lose(changed.ref);
        }
    }
    // The values the patterns copy, counted from the sources once they are read (sketch_relations.hpp).
    try {
        sketch::checkPatternValues(s);
    } catch (const sketch::SketchLimitError& e) {
        throw EngineError(err::kLimitExceeded, path + ".patterns: " + e.what()).withLimit(e.limit());
    }
    // The largest connected group the solver would get (sketch_solver.hpp, checkSolverGroups), so model.sync refuses it before the rebuild.
    try {
        sketch::checkSolverGroups(s);
    } catch (const sketch::SketchLimitError& e) {
        throw EngineError(err::kLimitExceeded, path + ": " + e.what()).withLimit(e.limit());
    }
    return input;
}

void checkDocument(const protocol::HalfCubeDocument& doc) { checkDocument(doc, features::builtinRegistry()); }

void checkDocument(const protocol::HalfCubeDocument& doc, const features::Registry& registry) {
    if (doc.format > protocol::kDocumentFormat)
        throw EngineError(err::kUnsupportedDocument, "The document has the format version " + std::to_string(doc.format) +
                                                         "; this engine reads format " + std::to_string(protocol::kDocumentFormat) +
                                                         " and older. Update " + std::string(branding::kName) + " to open it.");
    features::DocumentScan scan(doc);
    for (std::size_t i = 0; i < doc.parameters.size(); ++i) {
        const auto& p = doc.parameters[i];
        const std::string where = at("document.parameters", i) + ".value.value (" + p.id + ")";
        if (p.value.unit == "mm") checkModelExtent(p.value.value, where);
        else if (!std::isfinite(p.value.value)) bad(where + " is not a finite number.");
        checkParameterComment(p, at("document.parameters", i) + ".comment (" + p.id + ")");
    }
    std::set<std::string> components;
    for (std::size_t i = 0; i < doc.components.size(); ++i) {
        const auto& c = doc.components[i];
        scan.claim(c.id, at("document.components", i));
        components.insert(c.id);
    }
    if (doc.occurrences)
        for (std::size_t i = 0; i < doc.occurrences->size(); ++i) scan.claim((*doc.occurrences)[i].id, at("document.occurrences", i));
    if (doc.joints)
        for (std::size_t i = 0; i < doc.joints->size(); ++i) scan.claim((*doc.joints)[i].id, at("document.joints", i));
    claimAnimationIds(doc, scan);
    claimDrawingIds(doc, scan);
    checkComponentTree(doc);
    checkMaterials(doc, scan);
    checkExplodeOffsets(doc);
    checkAnimations(doc);
    checkDrawings(doc);

    // body id -> creating step, from the component lists
    for (std::size_t i = 0; i < doc.components.size(); ++i)
        for (std::size_t j = 0; j < doc.components[i].bodies.size(); ++j) {
            const auto& b = doc.components[i].bodies[j];
            scan.claim(b.id, at(at("document.components", i) + ".bodies", j));
            scan.listBody(b.id, b.createdBy);
        }
    checkBodyPlaces(doc);

    // Each step in timeline order: its id and component here, the rest by its kind.
    for (std::size_t i = 0; i < doc.timeline.size(); ++i) {
        const std::string where = at("document.timeline", i);
        const protocol::Feature& f = doc.timeline[i];
        const std::string& id = features::idOf(f);
        scan.claim(id, where);
        // A step id is part of the names the engine builds: "<step>:<part>" for faces, "<name>@<step>.<place>" for copies of a pattern or
        // mirror, "#k" for pieces. With one of these characters in it, two steps could build the same name (pattern "f1" place 1.1 and
        // pattern "f1.1" place 1 both give "@f1.1.1") or a name could not be built at all.
        if (const auto pos = id.find_first_of(".:@#"); pos != std::string::npos)
            bad(where + " has the id \"" + id + "\" with the character '" + id.substr(pos, 1) + "'; a step id holds none of . : @ # (they are part of the names the engine builds).");
        const std::string& component = features::componentOf(f);
        if (!components.count(component)) bad(where + " (" + id + ") belongs to the unknown component \"" + component + "\".");
        registry.of(f).check(f, scan, where);
        scan.stepDone(id, features::typeOf(f));
    }
    for (const auto& [body, creator] : scan.listedBodies())
        if (!scan.created(body))
            bad("document.components lists the body \"" + body + "\" as created by \"" + creator + "\", but no extrusion in the timeline creates it.");
    if (doc.rollbackBefore) {
        const auto& timeline = doc.timeline;
        const bool known = std::any_of(timeline.begin(), timeline.end(), [&](const protocol::Feature& f) { return features::idOf(f) == *doc.rollbackBefore; });
        if (!known)
            bad("document.rollbackBefore names \"" + *doc.rollbackBefore +
                "\", which is no step of the timeline; the rollback marker stands before a step of the document.");
    }
    checkOccurrences(doc, registry);
    // After the occurrences: the ways to the parts walk through the spaces they make.
    checkJoints(doc);
    checkLinks(doc);
}

} // namespace hc::model
