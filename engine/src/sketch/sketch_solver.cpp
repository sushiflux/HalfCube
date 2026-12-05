#include "sketch/sketch_solver.hpp"

#include "generated/protocol.hpp"
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_curves.hpp"
#include "sketch/sketch_explain.hpp"
#include "sketch/sketch_system.hpp"

#include <Eigen/Core>
#include <boost/version.hpp>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <numbers>
#include <optional>
#include <set>
#include <stdexcept>
#include <utility>

namespace hc::sketch {

namespace detail {

bool isStandardReference(const std::string& id) { return id == kOrigin || id == kAxisU || id == kAxisV; }

namespace {

// The end points of a curve that has ends (a line, an arc, an ellipse arc, an open spline, a conic); empty for circles, ellipses,
// periodic splines and the fixed axes.
std::vector<std::string> endsOf(const Sketch& s, const std::string& id) {
    if (const Line* l = s.line(id)) return {l->p1, l->p2};
    if (const Arc* a = s.arc(id)) return {a->start, a->end};
    if (const EllipseArc* e = s.ellipseArc(id)) return {e->start, e->end};
    if (const Spline* sp = s.spline(id)) return sp->periodic ? std::vector<std::string>{} : std::vector<std::string>{sp->poles.front(), sp->poles.back()};
    if (const Conic* c = s.conic(id)) return {c->start, c->end};
    return {};
}

bool usesReserved(const Sketch& s) {
    for (const Constraint& c : s.constraints)
        if (c.driving)
            for (const std::string& r : c.refs)
                if (isStandardReference(r)) return true;
    return false;
}

// Constants a fix constraint adds: two coordinates per point, the radius of a circle; for an arc its centre, radius and both
// angles, for an ellipse its centre, focus and minor radius (an ellipse arc also its two angles), for a spline or conic the points
// that determine it.
std::size_t fixParameters(const Sketch& s, const Constraint& c) {
    if (c.refs.empty()) return 0;
    const std::string& r = c.refs[0];
    if (s.point(r)) return 2;
    if (s.line(r)) return 4;
    if (s.circle(r)) return 3;
    if (s.arc(r)) return 5;
    if (s.ellipse(r)) return 5;
    if (s.ellipseArc(r)) return 7;
    if (const Spline* sp = s.spline(r)) return 2 * determiningSplinePoints(*sp).size();
    if (s.conic(r)) return 6;
    return 0;
}

} // namespace

JoinedPoints::JoinedPoints(const Sketch& s) {
    for (const Constraint& k : s.constraints)
        if (k.type == ConstraintType::Coincident && k.driving && k.refs.size() == 2) join(k.refs[0], k.refs[1]);
}

bool JoinedPoints::same(const std::string& a, const std::string& b) { return a == b || find(a) == find(b); }

std::string JoinedPoints::find(const std::string& id) {
    std::string root = id;
    for (auto it = parent_.find(root); it != parent_.end() && it->second != root; it = parent_.find(root)) root = it->second;
    // Path compression: every id on the way points at the root.
    for (std::string at = id; at != root;) {
        std::string& up = parent_.at(at);
        at = std::exchange(up, root);
    }
    return root;
}

void JoinedPoints::join(const std::string& a, const std::string& b) {
    const std::string ra = find(a), rb = find(b);
    if (ra == rb) return;
    parent_.emplace(ra, ra);
    parent_.emplace(rb, rb);
    parent_[ra] = rb;
}

std::optional<TangentJoint> tangentJoint(const Sketch& s, const Constraint& c) {
    if (c.type != ConstraintType::Tangent || c.refs.size() != 2) return std::nullopt;
    if (s.line(c.refs[0]) && s.line(c.refs[1])) return std::nullopt;  // two lines are never tangent
    return curveJoint(s, c.refs[0], c.refs[1]);
}

std::optional<TangentJoint> curveJoint(const Sketch& s, const std::string& first, const std::string& second) {
    const std::vector<std::string> e1 = endsOf(s, first), e2 = endsOf(s, second);
    if (e1.empty() || e2.empty()) return std::nullopt;
    // The rule (sketch_system.hpp): the same point; else a coincident constraint between an end of each, the first in sketch order;
    // else the first end of `first` (start, then end) with the first end of `second` that a chain of coincident constraints joins to it.
    // Rules 1 and 2 are the joints of sketches from before chains were followed, which therefore keep theirs.
    for (const std::string& a : e1)
        for (const std::string& b : e2)
            if (a == b) return TangentJoint{a, a};
    const auto in = [](const std::vector<std::string>& v, const std::string& x) { return std::find(v.begin(), v.end(), x) != v.end(); };
    for (const Constraint& k : s.constraints) {
        if (k.type != ConstraintType::Coincident || !k.driving || k.refs.size() != 2) continue;
        if (in(e1, k.refs[0]) && in(e2, k.refs[1])) return TangentJoint{k.refs[0], k.refs[1]};
        if (in(e1, k.refs[1]) && in(e2, k.refs[0])) return TangentJoint{k.refs[1], k.refs[0]};
    }
    JoinedPoints joined(s);
    for (const std::string& a : e1)
        for (const std::string& b : e2)
            if (joined.same(a, b)) return TangentJoint{a, b};
    return std::nullopt;
}

std::optional<double> lockedLineAngle(const Sketch& s, const Constraint& c) {
    if ((c.type != ConstraintType::Parallel && c.type != ConstraintType::Perpendicular) || c.refs.size() != 2) return std::nullopt;
    const auto direction = [&s](const std::string& id) -> std::optional<std::array<double, 2>> {
        if (id == kAxisU) return std::array<double, 2>{1.0, 0.0};
        if (id == kAxisV) return std::array<double, 2>{0.0, 1.0};
        const Line* l = s.line(id);
        if (!l) return std::nullopt;
        const Point* a = s.point(l->p1);
        const Point* b = s.point(l->p2);
        if (!a || !b) return std::nullopt;
        return std::array<double, 2>{b->x - a->x, b->y - a->y};
    };
    const std::optional<std::array<double, 2>> u = direction(c.refs[0]), v = direction(c.refs[1]);
    if (!u || !v) return std::nullopt;
    const auto& [ux, uy] = *u;
    const auto& [vx, vy] = *v;
    if (!(std::hypot(ux, uy) >= kMinDirectionLength) || !(std::hypot(vx, vy) >= kMinDirectionLength)) return std::nullopt;
    const double phi = std::atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    if (c.type == ConstraintType::Perpendicular) return phi >= 0.0 ? std::numbers::pi / 2.0 : -std::numbers::pi / 2.0;
    return std::abs(phi) <= std::numbers::pi / 2.0 ? 0.0 : std::numbers::pi;
}

// The parameters of the block in their order (sketch_system.hpp). A sketch with only points, lines, circles and arcs gets exactly the
// parameters it always had.
std::size_t countParameters(const Sketch& s, const RelationPlan& plan, std::size_t dragTargets) {
    // The drag targets (two constants each) come last, so they never shift the order of the other parameters.
    std::size_t n = (usesReserved(s) ? 6 : 0) + 2 * s.points.size() + s.circles.size() + 3 * s.arcs.size() + 2 * dragTargets;
    n += 3 * s.ellipses.size();
    n += 5 * s.ellipseArcs.size();  // focus 1 x, y, minor radius, start and end angle
    for (const Spline& sp : s.splines) {
        n += sp.poles.size() + sp.knots.size();
        if (sp.isFit() && !sp.periodic && !(sp.freeStart && sp.freeEnd)) ++n;  // the zero of the natural end equations
    }
    n += 5 * s.conics.size();
    n += s.texts.size();
    for (const Constraint& c : s.constraints) {
        if (!c.driving) continue;
        if (hasValue(c.type)) ++n;
        if (tangentJoint(s, c)) ++n;  // the locked angle (0 or pi) of the tangency at the shared point
        if (lockedLineAngle(s, c)) ++n;  // the locked angle of a parallel or perpendicular between two lines
        // The locked angle of the tangent row of a curvature constraint; its curvature row reads existing parameters only.
        if (c.type == ConstraintType::Curvature && curvatureJoint(s, c).form == CurvatureForm::Row) ++n;
        if (c.type == ConstraintType::Fix) n += fixParameters(s, c);
        if (c.type == ConstraintType::PointOnSpline) ++n;  // the curve parameter u of the point, a hidden unknown
        if (c.type == ConstraintType::MidpointArc) n += 2;  // the middle angle (a hidden unknown) and the constant 1 of its equation
    }
    n += relationParameters(s, plan);
    return n;
}

} // namespace detail

namespace {

using Clock = std::chrono::steady_clock;
using detail::isStandardReference;
using detail::PlanegcsModel;

// Every length and coordinate of the model lies within this many mm of the origin in each axis (see the protocol).
constexpr double kMaxExtent = static_cast<double>(protocol::kMaxModelExtentMm);
// Fixed geometry (the projected edges of a body face) is exempt from kMaxExtent in sketch coordinates: the face lies within the
// extent in world coordinates, but the frame origin is the model origin moved onto the face, so its points reach up to sqrt(3)
// times the extent in the sketch. Only this wider bound keeps values the solver cannot work with away from it.
constexpr double kMaxFixedReach = static_cast<double>(protocol::kMaxProjectedReachMm);
// An ellipse whose radii come closer than this (mm) has no major axis any more.
constexpr double kMinEllipseGap = 1e-6;

std::string mmText(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

// True for what never moves: the fixed references and fixed geometry.
bool isFixedRef(const Sketch& s, const std::string& id) {
    if (isStandardReference(id)) return true;
    if (const Point* p = s.point(id)) return p->fixed;
    if (const Line* l = s.line(id)) return l->fixed;
    if (const Circle* c = s.circle(id)) return c->fixed;
    return false;
}

std::size_t expectedRefs(ConstraintType t) {
    switch (t) {
    case ConstraintType::Horizontal:
    case ConstraintType::Vertical:
    case ConstraintType::LineAngle:
    case ConstraintType::Radius:
    case ConstraintType::Diameter:
    case ConstraintType::ArcLength:
    case ConstraintType::MajorRadius:
    case ConstraintType::MinorRadius:
    case ConstraintType::Fix: return 1;
    case ConstraintType::Symmetric:
    case ConstraintType::SymmetricPoint:
    case ConstraintType::SymmetricCurves: return 3;
    default: return 2;
    }
}

// Lengths and coordinates must be finite and within the model extent; checked before planegcs sees a value, because
// huge values make the solver and later the geometry kernel and the mesher hang or crash.
void needExtent(double v, const std::string& what) {
    if (!std::isfinite(v)) throw SketchError(what + " is not a finite number.");
    if (std::abs(v) > kMaxExtent)
        throw SketchLimitError(what + " is " + mmText(v) + " mm; every length and coordinate may be at most " + mmText(kMaxExtent) + " mm (" +
                                   mmText(kMaxExtent / 1000.0) + " m) in absolute value.",
                               "modelExtent", std::abs(v), kMaxExtent);
}

// A coordinate or radius of fixed geometry: finite and within kMaxFixedReach (not kMaxExtent, see there).
void needFixedReach(double v, const std::string& what) {
    if (!std::isfinite(v)) throw SketchError(what + " is not a finite number.");
    if (std::abs(v) > kMaxFixedReach)
        throw SketchLimitError(what + " is " + mmText(v) + " mm; fixed geometry may reach at most " + mmText(kMaxFixedReach) + " mm in sketch coordinates.",
                               "modelExtent", std::abs(v), kMaxFixedReach);
}

// Points of a source element of a pattern, by its kind (as the document counts pattern equations against the limit).
std::size_t sourcePoints(const Sketch& s, const std::string& id) {
    if (s.point(id) || s.circle(id)) return 1;
    if (s.line(id) || s.text(id)) return 2;
    if (s.arc(id) || s.ellipse(id) || s.conic(id)) return 3;
    if (s.ellipseArc(id)) return 5;
    if (const Spline* sp = s.spline(id)) return sp->poles.size();
    return 0;
}

// The size limits of the protocol, checked before anything walks the lists element by element. The sketch's own elements and
// its fixed geometry (projected from a body face) are counted apart, each against its own limit of the same size. Ellipses,
// splines and conics count like lines, every segment of a text outline as one curve, every equation of a pattern like a constraint.
} // namespace

void checkPatternValues(const Sketch& s) {
    const std::optional<PatternValuesOverrun> o = patternValuesOverrun(s);
    if (!o) return;
    const Pattern& p = s.patterns[o->pattern];
    LimitInfo limit{"patternValues", static_cast<double>(o->total), static_cast<double>(protocol::kMaxPatternCopiedValues)};
    limit.pattern = p.id;
    limit.perPlace = static_cast<std::int64_t>(o->perPlace);
    limit.maxPlaces = static_cast<std::int64_t>(o->maxPlaces);
    throw SketchLimitError("The patterns of the sketch copy " + std::to_string(o->total) + " values into the solver; a sketch may have at most " +
                               std::to_string(protocol::kMaxPatternCopiedValues) + ". Pattern \"" + p.id + "\" copies " + std::to_string(o->perPlace) +
                               " values a place and may have at most " + std::to_string(o->maxPlaces) + " places with the other patterns as they are.",
                           std::move(limit));
}

namespace {

void validateCounts(const Sketch& s) {
    // The places of a pattern, counted as the document and the app count them (see checkSketchLimits): before the equations,
    // so a pattern too large is named as such.
    for (const Pattern& p : s.patterns) {
        const double places = static_cast<double>(p.count1) * (p.kind == PatternKind::Rectangular ? static_cast<double>(p.count2) : 1.0);
        if (places > static_cast<double>(protocol::kMaxPatternInstances))
            throw SketchLimitError("Pattern \"" + p.id + "\" has " + mmText(places) + " places; a pattern may have at most " +
                                       std::to_string(protocol::kMaxPatternInstances) + ".",
                                   "patternInstances", places, static_cast<double>(protocol::kMaxPatternInstances));
    }
    checkPatternValues(s);
    std::size_t patternEquations = 0;
    for (const Pattern& p : s.patterns) {
        std::size_t points = 0;
        for (const std::string& source : p.sources) points += sourcePoints(s, source);
        const auto present = static_cast<std::size_t>(std::count_if(p.instances.begin(), p.instances.end(), [](const PatternInstance& i) { return !i.suppressed; }));
        patternEquations += 2 * points * present;
    }
    // An offset dimension counts once per reference (2 per pair of source and copy) plus 2 for every copy that is an own line or an
    // arc (the most rows planOffset gives a pair: a normal at each end of the copy), as the document counts it. A polygon
    // counts its rows, 2n - 1 for n lines (n corners on the circle, n - 1 equal sides), a curvature constraint 2 (tangent and
    // curvature); both are counted once with the constraints, the rest here.
    std::size_t extraEquations = 0;
    for (const Constraint& c : s.constraints) {
        if (c.type == ConstraintType::Polygon && c.refs.size() > 1) extraEquations += 2 * (c.refs.size() - 1) - 2;
        if (c.type == ConstraintType::Curvature) extraEquations += 1;
        if (c.type != ConstraintType::Offset) continue;
        if (c.refs.size() > 1) extraEquations += c.refs.size() - 1;
        for (std::size_t r = 1; r < c.refs.size(); r += 2) {
            const Line* l = s.line(c.refs[r]);
            if ((l && !l->fixed) || s.arc(c.refs[r])) extraEquations += 2;
        }
    }
    const std::size_t constraints = s.constraints.size() + extraEquations + patternEquations;
    if (constraints > protocol::kMaxSketchConstraints)
        throw SketchLimitError("The sketch has " + std::to_string(constraints) + (patternEquations > 0 ? " constraints, dimensions and pattern equations" : " constraints and dimensions") +
                                   "; a sketch may have at most " + std::to_string(protocol::kMaxSketchConstraints) + ".",
                               "sketchConstraints", static_cast<double>(constraints), static_cast<double>(protocol::kMaxSketchConstraints));
    const auto fixedCount = [](const auto& list) {
        return static_cast<std::size_t>(std::count_if(list.begin(), list.end(), [](const auto& e) { return e.fixed; }));
    };
    const std::size_t fixed = fixedCount(s.points) + fixedCount(s.lines) + fixedCount(s.circles);
    std::size_t geometry = s.points.size() + s.lines.size() + s.circles.size() + s.arcs.size() + s.ellipses.size() + s.ellipseArcs.size() + s.splines.size() +
                           s.conics.size() - fixed;
    for (const Text& t : s.texts)
        for (const TextContour& c : t.contours) geometry += c.segments.size();
    if (geometry > protocol::kMaxSketchGeometry)
        throw SketchLimitError("The sketch has " + std::to_string(geometry) + " points, lines and circles; a sketch may have at most " +
                                   std::to_string(protocol::kMaxSketchGeometry) + ".",
                               "sketchGeometry", static_cast<double>(geometry), static_cast<double>(protocol::kMaxSketchGeometry));
    if (fixed > protocol::kMaxProjectedGeometry)
        throw SketchLimitError("The sketch has " + std::to_string(fixed) + " points, lines and circles of fixed (projected) geometry; a sketch may have at most " +
                                   std::to_string(protocol::kMaxProjectedGeometry) + ".",
                               "projectedGeometry", static_cast<double>(fixed), static_cast<double>(protocol::kMaxProjectedGeometry));
}

// Constraint types whose value is a length in mm (the others carry an angle in rad or no value).
bool isLength(ConstraintType t) {
    switch (t) {
    case ConstraintType::Distance:
    case ConstraintType::DistanceX:
    case ConstraintType::DistanceY:
    case ConstraintType::Radius:
    case ConstraintType::Diameter:
    case ConstraintType::DistancePointLine:
    case ConstraintType::DistanceLineLine:
    case ConstraintType::DistancePointCircle:
    case ConstraintType::DistanceCircleLine:
    case ConstraintType::DistanceCircleCircle:
    case ConstraintType::ArcLength:
    case ConstraintType::MajorRadius:
    case ConstraintType::MinorRadius:
    case ConstraintType::Offset: return true;
    default: return false;
    }
}

// Length dimensions whose driving value must be greater than 0 (DistanceX and DistanceY are signed).
bool isPositive(ConstraintType t) { return isLength(t) && t != ConstraintType::DistanceX && t != ConstraintType::DistanceY; }

// The structure of a spline (the document checks the same when it reads, with the path; this guards direct callers).
void validateSpline(const Sketch& s, const Spline& sp) {
    const std::string w = "Spline \"" + sp.id + "\"";
    if (sp.degree < 2 || sp.degree > 5) throw SketchError(w + " has the degree " + std::to_string(sp.degree) + "; a spline has the degree 2 to 5.");
    if (sp.poles.size() < 2) throw SketchError(w + " needs at least 2 poles.");
    for (const std::string& p : sp.poles)
        if (!s.point(p)) throw SketchError(w + " refers to \"" + p + "\", which is no point of the sketch.");
    if (sp.knots.size() < 2 || sp.knots.size() != sp.mults.size()) throw SketchError(w + " needs at least 2 knots and one multiplicity per knot.");
    for (std::size_t k = 0; k < sp.knots.size(); ++k) {
        needExtent(sp.knots[k], w + ", knot " + std::to_string(k));
        if (k > 0 && !(sp.knots[k] > sp.knots[k - 1])) throw SketchError(w + " needs strictly increasing knots.");
    }
    long sum = 0;
    for (std::size_t k = 0; k < sp.mults.size(); ++k) {
        const int m = sp.mults[k];
        const bool end = !sp.periodic && (k == 0 || k + 1 == sp.mults.size());
        if (end ? m != sp.degree + 1 : (m < 1 || m > sp.degree)) throw SketchError(w + " has the multiplicity " + std::to_string(m) + " at knot " + std::to_string(k) + ".");
        sum += m;
    }
    const long poles = static_cast<long>(sp.poles.size());
    if (sp.periodic ? (sp.mults.front() != sp.mults.back() || sum - sp.mults.back() != poles) : sum != poles + sp.degree + 1)
        throw SketchError(w + ": its multiplicities do not fit its " + std::to_string(poles) + " poles.");
    if ((sp.freeStart || sp.freeEnd) && (!sp.isFit() || sp.periodic)) throw SketchError(w + ": free ends belong to an open fit point spline only.");
    if (!sp.isFit()) return;
    if (sp.degree != 3) throw SketchError(w + " is a fit point spline of degree " + std::to_string(sp.degree) + "; fit point splines have the degree 3.");
    std::vector<const std::string*> atKnot(sp.knots.size(), nullptr);
    for (const SplineFit& f : sp.fit) {
        if (!s.point(f.point)) throw SketchError(w + " has the fit point \"" + f.point + "\", which is no point of the sketch.");
        if (f.knot >= sp.knots.size() || atKnot[f.knot]) throw SketchError(w + " needs exactly one fit point per knot.");
        atKnot[f.knot] = &f.point;
    }
    if (std::any_of(atKnot.begin(), atKnot.end(), [](const std::string* p) { return p == nullptr; })) throw SketchError(w + " needs exactly one fit point per knot.");
    if (!sp.periodic && (*atKnot.front() != sp.poles.front() || *atKnot.back() != sp.poles.back()))
        throw SketchError(w + ": the fit points at its first and last knot are its first and last pole.");
    // A closed fit point spline passes through one point at its first and its last knot: the
    // same point id, so the curve is closed exactly and smooth where it closes.
    if (sp.periodic && *atKnot.front() != *atKnot.back())
        throw SketchError(w + " is closed (periodic); its fit points at the first and the last knot must be the same point, got \"" + *atKnot.front() +
                          "\" and \"" + *atKnot.back() + "\".");
}

// Every position of a pattern has an instance (suppressed or with copies), so the pattern is complete.
void validatePattern(const Sketch& s, const Pattern& p) {
    const std::string w = "Pattern \"" + p.id + "\"";
    if (p.sources.empty()) throw SketchError(w + " has no sources.");
    for (const std::string& id : p.sources)
        if (!s.point(id) && !s.line(id) && !s.circle(id) && !s.arc(id) && !s.ellipse(id) && !s.ellipseArc(id) && !s.spline(id) && !s.conic(id) && !s.text(id))
            throw SketchError(w + " names the source \"" + id + "\", which is no element of the sketch.");
    if (p.count1 < 1 || p.count2 < 1) throw SketchError(w + " needs count1 and count2 of at least 1.");
    if (p.kind == PatternKind::Circular) {
        if (p.center != kOrigin && !s.point(p.center)) throw SketchError(w + " turns about \"" + p.center + "\", which is no point of the sketch.");
        if (!(p.angle > 0.0 && p.angle <= 2.0 * std::numbers::pi + 1e-12)) throw SketchError(w + " needs a total angle greater than 0 and at most a full turn.");
    } else {
        needExtent(p.spacing1, w + ", spacing1");
        needExtent(p.spacing2, w + ", spacing2");
    }
    const std::int64_t positions = p.kind == PatternKind::Rectangular ? p.count1 * p.count2 - 1 : p.count1 - 1;
    std::set<std::vector<std::int64_t>> seen;
    for (const PatternInstance& inst : p.instances) {
        const auto& idx = inst.index;
        const bool fits = p.kind == PatternKind::Rectangular
                              ? idx.size() == 2 && idx[0] >= 0 && idx[0] < p.count1 && idx[1] >= 0 && idx[1] < p.count2 && (idx[0] != 0 || idx[1] != 0)
                              : idx.size() == 1 && idx[0] >= 1 && idx[0] < p.count1;
        if (!fits || !seen.insert(idx).second) throw SketchError(w + " has an instance whose index does not fit the pattern or repeats one.");
        if (inst.suppressed ? !inst.copies.empty() : inst.copies.size() != p.sources.size())
            throw SketchError(w + " has an instance with " + std::to_string(inst.copies.size()) + " copies for " + std::to_string(p.sources.size()) + " sources.");
    }
    if (static_cast<std::int64_t>(p.instances.size()) != positions)
        throw SketchError(w + " has " + std::to_string(p.instances.size()) + " instances for " + std::to_string(positions) +
                          " positions; every position after the sources has one, a removed copy as a suppressed instance.");
}

void validate(const Sketch& s) {
    validateCounts(s);
    std::set<std::string> ids;
    const auto claim = [&ids](const std::string& id, const char* kind, bool fixed) {
        if (id.empty()) throw SketchError(std::string("A ") + kind + " of the sketch has an empty id.");
        if (isReserved(id) && (!fixed || isStandardReference(id)))
            throw SketchError("The " + std::string(kind) + " id \"" + id + "\" starts with @, which is kept for the fixed references.");
        if (!ids.insert(id).second) throw SketchError("The id \"" + id + "\" is used twice in the sketch.");
    };
    const auto finite = [](double v, const std::string& what) {
        if (!std::isfinite(v)) throw SketchError(what + " is not a finite number.");
    };
    for (const Point& p : s.points) {
        claim(p.id, "point", p.fixed);
        const auto check = p.fixed ? needFixedReach : needExtent;
        check(p.x, "The x coordinate of point \"" + p.id + "\"");
        check(p.y, "The y coordinate of point \"" + p.id + "\"");
    }
    const auto needPoint = [&s](const std::string& id, const std::string& owner) {
        if (!s.point(id)) throw SketchError(owner + " refers to \"" + id + "\", which is no point of the sketch.");
    };
    for (const Line& l : s.lines) {
        claim(l.id, "line", l.fixed);
        needPoint(l.p1, "Line \"" + l.id + "\"");
        needPoint(l.p2, "Line \"" + l.id + "\"");
        if (l.fixed && !(s.point(l.p1)->fixed && s.point(l.p2)->fixed)) throw SketchError("The fixed line \"" + l.id + "\" needs fixed end points.");
        if (l.p1 == l.p2) throw SketchError("Line \"" + l.id + "\" starts and ends at the same point \"" + l.p1 + "\".");
    }
    for (const Circle& c : s.circles) {
        claim(c.id, "circle", c.fixed);
        needPoint(c.center, "Circle \"" + c.id + "\"");
        if (c.fixed && !s.point(c.center)->fixed) throw SketchError("The fixed circle \"" + c.id + "\" needs a fixed centre.");
        (c.fixed ? needFixedReach : needExtent)(c.radius, "The radius of circle \"" + c.id + "\"");
        if (!(c.radius > 0.0)) throw SketchError("Circle \"" + c.id + "\" needs a radius greater than 0 mm.");
    }
    for (const Arc& a : s.arcs) {
        // Own arcs only: the projected arcs of a body face never reach the solver.
        claim(a.id, "arc", false);
        needPoint(a.center, "Arc \"" + a.id + "\"");
        needPoint(a.start, "Arc \"" + a.id + "\"");
        needPoint(a.end, "Arc \"" + a.id + "\"");
        needExtent(a.radius, "The radius of arc \"" + a.id + "\"");
        if (!(a.radius > 0.0)) throw SketchError("Arc \"" + a.id + "\" needs a radius greater than 0 mm.");
    }
    for (const Ellipse& e : s.ellipses) {
        claim(e.id, "ellipse", false);
        for (const std::string* p : {&e.center, &e.majorEnd, &e.minorEnd}) needPoint(*p, "Ellipse \"" + e.id + "\"");
        if (e.center == e.majorEnd || e.center == e.minorEnd || e.majorEnd == e.minorEnd)
            throw SketchError("Ellipse \"" + e.id + "\" needs three different points as center, majorEnd and minorEnd.");
        const EllipseShape shape = ellipseShape(s, e);
        if (!(shape.b > 0.0) || !(shape.a - shape.b >= kMinEllipseGap))
            throw SketchError("Ellipse \"" + e.id + "\" needs a major radius greater than its minor radius, and a minor radius greater than 0 mm (got " +
                              mmText(shape.a) + " mm and " + mmText(shape.b) + " mm).");
    }
    for (const EllipseArc& e : s.ellipseArcs) {
        claim(e.id, "ellipse arc", false);
        for (const std::string* p : {&e.center, &e.majorEnd, &e.minorEnd, &e.start, &e.end}) needPoint(*p, "Ellipse arc \"" + e.id + "\"");
        const std::set<std::string> five{e.center, e.majorEnd, e.minorEnd, e.start, e.end};
        if (five.size() != 5) throw SketchError("Ellipse arc \"" + e.id + "\" needs five different points as center, majorEnd, minorEnd, start and end.");
        const EllipseShape shape = ellipseShape(s, e);
        if (!(shape.b > 0.0) || !(shape.a - shape.b >= kMinEllipseGap))
            throw SketchError("Ellipse arc \"" + e.id + "\" needs a major radius greater than its minor radius, and a minor radius greater than 0 mm (got " +
                              mmText(shape.a) + " mm and " + mmText(shape.b) + " mm).");
    }
    for (const Spline& sp : s.splines) {
        claim(sp.id, "spline", false);
        validateSpline(s, sp);
    }
    for (const Conic& c : s.conics) {
        claim(c.id, "conic", false);
        for (const std::string* p : {&c.start, &c.apex, &c.end}) needPoint(*p, "Conic \"" + c.id + "\"");
        if (c.start == c.apex || c.start == c.end || c.apex == c.end) throw SketchError("Conic \"" + c.id + "\" needs three different points as start, apex and end.");
        if (!(c.rho > 0.0 && c.rho < 1.0)) throw SketchError("Conic \"" + c.id + "\" needs rho between 0 and 1 (both excluded), got " + mmText(c.rho) + ".");
    }
    for (const Text& t : s.texts) {
        claim(t.id, "text", false);
        needPoint(t.anchor, "Text \"" + t.id + "\"");
        needPoint(t.direction, "Text \"" + t.id + "\"");
        if (t.anchor == t.direction) throw SketchError("Text \"" + t.id + "\" needs two different points as anchor and direction.");
        needExtent(t.advance, "The advance of text \"" + t.id + "\"");
        if (!(t.advance > 0.0)) throw SketchError("Text \"" + t.id + "\" needs an advance greater than 0 mm.");
    }
    for (const Pattern& p : s.patterns) {
        claim(p.id, "pattern", false);
        validatePattern(s, p);
    }
    std::set<std::string> constraintIds;
    for (const Constraint& c : s.constraints) {
        if (c.id.empty()) throw SketchError("A constraint of the sketch has an empty id.");
        if (ids.count(c.id) || !constraintIds.insert(c.id).second) throw SketchError("The id \"" + c.id + "\" is used twice in the sketch.");
        const std::size_t want = expectedRefs(c.type);
        const bool lineLength = c.type == ConstraintType::Distance && c.refs.size() == 1;
        // An offset dimension names pairs of source and copy (planOffset checks them).
        const bool offsetPairs = c.type == ConstraintType::Offset && c.refs.size() >= 2 && c.refs.size() % 2 == 0;
        if (c.type == ConstraintType::Offset && !offsetPairs)
            throw SketchError("Dimension \"" + c.id + "\" (offset) needs pairs of source and copy (an even number of references, at least 2), got " +
                              std::to_string(c.refs.size()) + ".");
        // A polygon names its circle and then its lines (the document checks the chain when it reads it).
        const bool polygonChain = c.type == ConstraintType::Polygon && c.refs.size() >= 4;
        if (c.type == ConstraintType::Polygon && !polygonChain)
            throw SketchError("Constraint \"" + c.id + "\" (polygon) needs a circle and at least three lines, got " + std::to_string(c.refs.size()) + " references.");
        if (c.refs.size() != want && !lineLength && !offsetPairs && !polygonChain)
            throw SketchError("Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") needs " + std::to_string(want) + " references, got " +
                              std::to_string(c.refs.size()) + ".");
        // Only fixed references: nothing could move to satisfy it. A reference dimension only measures (after solving, never
        // seen by planegcs), so it may sit on fixed geometry alone, e.g. the length of a projected edge.
        if ((c.driving || !hasValue(c.type)) && std::all_of(c.refs.begin(), c.refs.end(), [&s](const std::string& r) { return isFixedRef(s, r); }))
            throw SketchError("Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") refers only to fixed references (" + c.refs.front() +
                              "); it needs at least one element of the sketch that can move, or it must be a reference dimension.");
        for (std::size_t i = 0; i < c.refs.size(); ++i) {
            if (isReserved(c.refs[i]) && !isStandardReference(c.refs[i]) && !isFixedRef(s, c.refs[i]))
                throw SketchError("Constraint \"" + c.id + "\" refers to \"" + c.refs[i] +
                                  "\"; the fixed references are @origin, @axisU, @axisV and the fixed geometry of the sketch.");
            if (s.text(c.refs[i]) || s.pattern(c.refs[i]))
                throw SketchError("Constraint \"" + c.id + "\" refers to \"" + c.refs[i] + "\"; a text or a pattern is never the reference of a constraint.");
        }
        if (isLength(c.type)) needExtent(c.value, "The value of dimension \"" + c.id + "\" (" + nameOf(c.type) + ")");
        else if (hasValue(c.type)) finite(c.value, "The value of constraint \"" + c.id + "\"");
        if (isPositive(c.type) && c.driving && !(c.value > 0.0))
            throw SketchError("Dimension \"" + c.id + "\" (" + nameOf(c.type) + ") needs a value greater than 0 mm, got " + std::to_string(c.value) + ".");
        if (c.rays && c.type != ConstraintType::LineLineAngle)
            throw SketchError("Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") has ray directions; only an angle between two lines can have them.");
        if (c.rays && c.driving && !(c.value >= 0.0 && c.value <= std::numbers::pi))
            throw SketchError("Dimension \"" + c.id + "\" (angle) measures between two rays and needs a value from 0 to 180 degrees.");
        if (!c.driving && !hasValue(c.type))
            throw SketchError("Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") cannot be a reference dimension; only dimensions can.");
        if (c.type == ConstraintType::Offset) {
            if (!c.driving) throw SketchError("Dimension \"" + c.id + "\" (offset) is a reference dimension; an offset dimension is always driving.");
            planOffset(s, c);  // throws for pairs that are no line - line or two of circle and arc
        }
        // A curve with itself, two lines and references that are no curves are refused as the document refuses them.
        if (c.type == ConstraintType::Curvature) (void)detail::curvatureJoint(s, c);
    }
}

void validateDrag(const Sketch& s, const std::vector<DragTarget>& drag) {
    std::set<std::string> seen;
    for (const DragTarget& d : drag) {
        if (!s.point(d.point)) throw SketchError("The drag target refers to \"" + d.point + "\", which is no point of the sketch.");
        if (!seen.insert(d.point).second) throw SketchError("The point \"" + d.point + "\" is dragged twice.");
        if (!std::isfinite(d.x) || !std::isfinite(d.y)) throw SketchError("The drag target of point \"" + d.point + "\" is not a finite position.");
        needExtent(d.x, "The x coordinate of the drag target of point \"" + d.point + "\"");
        needExtent(d.y, "The y coordinate of the drag target of point \"" + d.point + "\"");
    }
}

// Ids of the elements a constraint or pattern refers to directly (fixed references left out): a pattern names its sources and
// copies.
void addRefs(const Sketch& s, const std::string& id, std::set<std::string>& out) {
    for (const Constraint& c : s.constraints)
        if (c.id == id)
            for (const std::string& r : c.refs)
                if (!isReserved(r)) out.insert(r);
    if (const Pattern* p = s.pattern(id)) {
        out.insert(p->sources.begin(), p->sources.end());
        for (const PatternInstance& i : p->instances) out.insert(i.copies.begin(), i.copies.end());
    }
}

// The first point or curve of solved geometry that reaches beyond the model extent, or nothing. Every value of the input
// is within it, but a solution can still leave it (a chain of dimensions that adds up); such a sketch is not solved,
// so neither the geometry kernel nor the document ever sees geometry beyond the limit. Fixed geometry never moves and is exempt
// (kMaxFixedReach); own geometry tied to it is held to the extent like all own geometry.
std::optional<ExtentOverrun> overrun(const Sketch& g) {
    for (const Point& p : g.points) {
        if (p.fixed) continue;
        const double reach = std::max(std::abs(p.x), std::abs(p.y));
        if (!(reach <= kMaxExtent)) return ExtentOverrun{p.id, reach};
    }
    const auto rim = [&](const std::string& id, const std::string& center, double radius) -> std::optional<ExtentOverrun> {
        const Point* m = g.point(center);
        if (!m) return std::nullopt;
        const double reach = std::max(std::abs(m->x), std::abs(m->y)) + std::abs(radius);
        if (!(reach <= kMaxExtent)) return ExtentOverrun{id, reach};
        return std::nullopt;
    };
    for (const Circle& c : g.circles)
        if (!c.fixed)
            if (auto o = rim(c.id, c.center, c.radius)) return o;
    for (const Arc& a : g.arcs)
        if (auto o = rim(a.id, a.center, a.radius)) return o;
    for (const Ellipse& e : g.ellipses)
        if (auto o = rim(e.id, e.center, ellipseShape(g, e).a)) return o;
    for (const EllipseArc& e : g.ellipseArcs)
        if (auto o = rim(e.id, e.center, ellipseShape(g, e).a)) return o;
    for (const Text& t : g.texts) {
        double farthest = 0.0;
        for (const TextContour& c : t.contours) {
            farthest = std::max({farthest, std::abs(c.startX), std::abs(c.startY)});
            for (const TextSegment& seg : c.segments)
                farthest = std::max({farthest, std::abs(seg.c1x), std::abs(seg.c1y), std::abs(seg.c2x), std::abs(seg.c2y), std::abs(seg.x), std::abs(seg.y)});
        }
        if (auto o = rim(t.id, t.anchor, std::sqrt(2.0) * farthest)) return o;
    }
    return std::nullopt;
}

// The first ellipse (or ellipse arc) of solved geometry whose radii met (no major axis any more), or nothing.
std::optional<std::string> degenerateEllipse(const Sketch& g) {
    const auto degenerate = [](const EllipseShape& shape) {
        return !std::isfinite(shape.a) || !std::isfinite(shape.b) || !(shape.a - shape.b >= kMinEllipseGap) || !(shape.b > 0.0);
    };
    for (const Ellipse& e : g.ellipses)
        if (degenerate(ellipseShape(g, e))) return e.id;
    for (const EllipseArc& e : g.ellipseArcs)
        if (degenerate(ellipseShape(g, e))) return e.id;
    return std::nullopt;
}

// One cancel point between two solver phases. Nothing of planegcs runs while it is checked, so throwing here leaves no
// half-updated state behind: the planegcs system is a local that its destructor clears.
void checkCancelled(const SolveOptions& options) {
    throwIfCancelled(options.cancelled, "Solving the sketch");
}

// ------------------------------------------------------------------------------------------------ turned offset copies

// The radius of a circle or arc of the sketch (an arc's stored radius is planegcs' own parameter, read back), or nothing.
std::optional<double> roundRadius(const Sketch& g, const std::string& id) {
    if (const Circle* c = g.circle(id)) return c->radius;
    if (const Arc* a = g.arc(id)) return a->radius;
    return std::nullopt;
}

// A line of the sketch or a fixed axis as start point and direction, or nothing.
std::optional<std::array<double, 4>> lineAt(const Sketch& g, const std::string& id) {
    if (id == kAxisU) return std::array<double, 4>{0.0, 0.0, 1.0, 0.0};
    if (id == kAxisV) return std::array<double, 4>{0.0, 0.0, 0.0, 1.0};
    const Line* l = g.line(id);
    if (!l) return std::nullopt;
    const Point* a = g.point(l->p1);
    const Point* b = g.point(l->p2);
    if (!a || !b) return std::nullopt;
    return std::array<double, 4>{a->x, a->y, b->x - a->x, b->y - a->y};
}

// -1, 0 or +1.
int signOf(double v) { return (v > 0.0) - (v < 0.0); }

// The smallest radius in mm an offset copy keeps (the solver works to about 1e-10 mm; a radius below this is a circle that collapsed).
constexpr double kMinRadius = 1e-9;

// The side of the copy against its source and their relative direction, as signs: for lines the side of the copy's start point
// (cross product with the source direction) and the sign of the dot product of the two directions; for circles and arcs whether
// the copy is outside (+1) or inside (-1) of its source, and the sign of its radius. Nothing for a pair of other kinds.
struct PairSigns {
    bool lines = false;
    int side = 0;
    int direction = 0;  // lines: dot product of the directions; circles and arcs: the sign of the copy's radius
};

std::optional<PairSigns> pairSigns(const Sketch& g, const std::string& source, const std::string& copy) {
    if (const auto k = lineAt(g, copy)) {
        const auto q = lineAt(g, source);
        if (!q) return std::nullopt;
        const auto& [qx, qy, qdx, qdy] = *q;
        const auto& [kx, ky, kdx, kdy] = *k;
        return PairSigns{true, signOf(qdx * (ky - qy) - qdy * (kx - qx)), signOf(qdx * kdx + qdy * kdy)};
    }
    const std::optional<double> rk = roundRadius(g, copy), rq = roundRadius(g, source);
    if (!rk || !rq) return std::nullopt;
    return PairSigns{false, signOf(*rk - *rq), std::isfinite(*rk) ? signOf(*rk) : -1};
}

// The first copy of an offset dimension that the solution turns over against the input, or nothing. The solver's rows for an offset
// are unsigned (the distance of a point from a line, a radius difference whose direction is planned once at the input, normals), so a
// value larger than the room a copy has is solved by turning the copy over: a radius below zero (the arc jumps through its centre), a
// line on the other side of its source, or a line copy running backwards where an inside offset is wider than the shape. Such a
// solution is no offset any more; the dimension is named as conflicting instead (a copy that sat exactly on its source or had no
// length at the input has no side or direction to keep, and is held only to a positive radius).
} // namespace

std::optional<OffsetTurned> turnedOffset(const Sketch& input, const Sketch& solved) {
    for (const Constraint& c : input.constraints) {
        if (c.type != ConstraintType::Offset || !c.driving) continue;
        for (std::size_t n = 0; n + 1 < c.refs.size(); n += 2) {
            const std::string& source = c.refs[n];
            const std::string& copy = c.refs[n + 1];
            const std::optional<PairSigns> before = pairSigns(input, source, copy), after = pairSigns(solved, source, copy);
            if (!before || !after) continue;
            if (!after->lines && after->direction <= 0) return OffsetTurned{c.id, copy, OffsetTurn::Radius};
            // A radius that met zero within rounding (an inside offset exactly the source radius) is no circle either.
            if (!after->lines && !(*roundRadius(solved, copy) > kMinRadius)) return OffsetTurned{c.id, copy, OffsetTurn::Radius};
            if (before->side != 0 && after->side != before->side) return OffsetTurned{c.id, copy, OffsetTurn::Side};
            if (after->lines && before->direction != 0 && after->direction != before->direction) return OffsetTurned{c.id, copy, OffsetTurn::Direction};
        }
    }
    return std::nullopt;
}

namespace {

// The first own (not fixed) circle or arc whose solved radius is not above 0, or nothing. planegcs keeps radii as plain unknowns and
// can take them through zero; such geometry would be refused as a broken document by the next request.
std::optional<std::string> nonPositiveRadius(const Sketch& g) {
    for (const Circle& c : g.circles)
        if (!c.fixed && !(c.radius > 0.0)) return c.id;
    for (const Arc& a : g.arcs)
        if (!a.fixed && !(a.radius > 0.0)) return a.id;
    return std::nullopt;
}

} // namespace

std::optional<Collapsed> collapsedCurve(const Sketch& input, const Sketch& solved) {
    // The same tolerance the solution is measured with (unsatisfiedBy): below it a size is one planegcs reached by shrinking the curve,
    // not one that was drawn or dimensioned (a dimension needs a value the measuring tells apart from 0).
    constexpr double tol = kSatisfiedTolerance;
    const auto gap = [](const Sketch& g, const std::string& a, const std::string& b) {
        const Point* p = g.point(a);
        const Point* q = g.point(b);
        return p && q ? std::hypot(q->x - p->x, q->y - p->y) : 0.0;
    };
    // Lists of the solution keep the order and ids of the input (readBack writes values only).
    for (std::size_t i = 0; i < solved.lines.size() && i < input.lines.size(); ++i) {
        const Line& l = solved.lines[i];
        if (!l.fixed && gap(input, l.p1, l.p2) > tol && !(gap(solved, l.p1, l.p2) > tol)) return Collapsed{l.id, "the line " + l.id + " to a length of 0 mm"};
    }
    for (std::size_t i = 0; i < solved.circles.size() && i < input.circles.size(); ++i) {
        const Circle& c = solved.circles[i];
        if (!c.fixed && input.circles[i].radius > tol && !(c.radius > tol)) return Collapsed{c.id, "the circle " + c.id + " to a radius of 0 mm"};
    }
    for (std::size_t i = 0; i < solved.arcs.size() && i < input.arcs.size(); ++i) {
        const Arc& a = solved.arcs[i];
        if (a.fixed) continue;
        if (input.arcs[i].radius > tol && !(a.radius > tol)) return Collapsed{a.id, "the arc " + a.id + " to a radius of 0 mm"};
        if (gap(input, a.start, a.end) > tol && !(gap(solved, a.start, a.end) > tol)) return Collapsed{a.id, "the arc " + a.id + " to nothing (its ends meet)"};
    }
    for (std::size_t i = 0; i < solved.ellipses.size() && i < input.ellipses.size(); ++i) {
        const Ellipse& e = solved.ellipses[i];
        if (ellipseShape(input, input.ellipses[i]).b > tol && !(ellipseShape(solved, e).b > tol))
            return Collapsed{e.id, "the ellipse " + e.id + " to a minor radius of 0 mm"};
    }
    for (std::size_t i = 0; i < solved.ellipseArcs.size() && i < input.ellipseArcs.size(); ++i) {
        const EllipseArc& e = solved.ellipseArcs[i];
        if (ellipseShape(input, input.ellipseArcs[i]).b > tol && !(ellipseShape(solved, e).b > tol))
            return Collapsed{e.id, "the ellipse arc " + e.id + " to a minor radius of 0 mm"};
        if (gap(input, e.start, e.end) > tol && !(gap(solved, e.start, e.end) > tol)) return Collapsed{e.id, "the ellipse arc " + e.id + " to nothing (its ends meet)"};
    }
    return std::nullopt;
}

std::optional<Unsatisfied> unsatisfiedBy(const Sketch& g) {
    const ResidualReport report = checkConstraints(g);
    std::set<std::string> unmet;
    Unsatisfied u;
    for (const auto& [key, residual] : report.residuals) {
        if (residual <= kSatisfiedTolerance) continue;  // NaN is unmet too
        unmet.insert(key);
        if (u.worst.empty() || !(residual <= u.residual)) {
            u.worst = key;
            u.residual = residual;
        }
    }
    if (unmet.empty()) return std::nullopt;
    for (const Constraint& c : g.constraints)
        if (unmet.count(c.id)) u.constraints.push_back(c.id);
    for (const Pattern& p : g.patterns)
        if (unmet.count(p.id)) u.constraints.push_back(p.id);
    return u;
}

namespace {

// Checks of the solved geometry that the solver itself cannot make: the offset copies, the radii, the model extent, the ellipses,
// whether every constraint is really met and whether a curve collapsed (collapsedCurve, last: a collapse that also leaves a constraint
// unmet, as a perpendicular on a line without length, is named by that constraint). A failed check resets the geometry to the input and marks the result failed, or conflicting
// for an offset copy that would turn over (the dimension is named) and for constraints the solution does not meet (named).
void checkSolved(const Sketch& input, SolveResult& r) {
    if (auto t = turnedOffset(input, r.geometry)) {
        r.conflicting = {t->constraint};
        r.offsetTurned = std::move(t);
        r.geometry = input;
        r.status = SolveStatus::Conflicting;
        return;
    }
    if (auto n = nonPositiveRadius(r.geometry)) {
        r.nonPositiveRadius = std::move(n);
    } else if (auto o = overrun(r.geometry)) {
        r.extent = std::move(o);
    } else if (auto e = degenerateEllipse(r.geometry)) {
        r.degenerate = std::move(e);
    } else if (auto u = unsatisfiedBy(r.geometry)) {
        // planegcs reported a solution that does not meet these constraints: they cannot hold together with the rest as the solver
        // found it, so they are named as in any other conflict. Only internal equations of curves: no constraint to name, failed.
        r.conflicting = u->constraints;
        r.status = r.conflicting.empty() ? SolveStatus::Failed : SolveStatus::Conflicting;
        r.unsatisfied = std::move(u);
        r.geometry = input;
        return;
    } else if (auto k = collapsedCurve(input, r.geometry)) {
        r.collapsed = std::move(k);
    } else {
        return;
    }
    r.geometry = input;
    r.status = SolveStatus::Failed;
}

} // namespace

const char* nameOf(SolveStatus s) {
    switch (s) {
    case SolveStatus::Solved: return "solved";
    case SolveStatus::Failed: return "failed";
    case SolveStatus::Conflicting: return "conflicting";
    case SolveStatus::Redundant: return "redundant";
    }
    return "failed";
}

const char* nameOf(OffsetTurn t) {
    switch (t) {
    case OffsetTurn::Radius: return "radius";
    case OffsetTurn::Side: return "side";
    case OffsetTurn::Direction: return "direction";
    }
    return "radius";
}

const char* nameOf(EntityState s) {
    switch (s) {
    case EntityState::Under: return "under";
    case EntityState::Full: return "full";
    case EntityState::Over: return "over";
    }
    return "under";
}

namespace detail {

// ------------------------------------------------------------------------------------------------ the planegcs model

PlanegcsModel::PlanegcsModel(const Sketch& s, const RelationPlan& plan, const std::vector<DragTarget>& dragged)
    : sketch_(s), plan_(plan), params_(countParameters(s, plan, dragged.size())) {
    sys.debugMode = GCS::NoDebug;
    if (usesReserved(s)) {
        // Fixed references first, as constants: origin, end of the u axis, end of the v axis.
        GCS::Point origin(constant(0.0), constant(0.0));
        GCS::Point uEnd(constant(1.0), constant(0.0));
        GCS::Point vEnd(constant(0.0), constant(1.0));
        points_[std::string(kOrigin)] = origin;
        GCS::Line u, v;
        u.p1 = origin;
        u.p2 = uEnd;
        v.p1 = origin;
        v.p2 = vEnd;
        lines_[std::string(kAxisU)] = u;
        lines_[std::string(kAxisV)] = v;
    }
    for (const Point& p : s.points) {
        double* x = params_.add(p.x);
        double* y = params_.add(p.y);
        // A fixed point is no unknown (as FreeCAD's FixParameters).
        if (!p.fixed) {
            unknowns_.push_back(x);
            unknowns_.push_back(y);
        }
        points_[p.id] = GCS::Point(x, y);
    }
    for (const Line& l : s.lines) {
        GCS::Line g;
        g.p1 = points_.at(l.p1);
        g.p2 = points_.at(l.p2);
        lines_[l.id] = g;
    }
    for (const Circle& c : s.circles) {
        GCS::Circle g;
        g.center = points_.at(c.center);
        // The radius of fixed geometry is a constant, like the coordinates of a fixed point.
        g.rad = c.fixed ? constant(c.radius) : unknown(c.radius);
        circles_[c.id] = g;
    }
    for (const Arc& a : s.arcs) {
        // As FreeCAD's Sketch::addArc: start, end and centre points plus radius, start and end angle are
        // parameters, tied together by the arc rules (tag 0). Counter-clockwise: end angle > start angle.
        GCS::Arc g;
        g.center = points_.at(a.center);
        g.start = points_.at(a.start);
        g.end = points_.at(a.end);
        const double cx = *g.center.x, cy = *g.center.y;
        const double startAngle = std::atan2(*g.start.y - cy, *g.start.x - cx);
        double endAngle = std::atan2(*g.end.y - cy, *g.end.x - cx);
        if (endAngle <= startAngle) endAngle += 2.0 * std::numbers::pi;
        g.rad = unknown(a.radius);
        g.startAngle = unknown(startAngle);
        g.endAngle = unknown(endAngle);
        arcs_[a.id] = g;
    }
    for (const Arc& a : s.arcs) sys.addConstraintArcRules(arcs_.at(a.id), 0, true);
    addCurves();
    for (std::size_t i = 0; i < plan.equations.size(); ++i)
        if (!plan.equations[i].pattern) mirrorEquations_[plan.equations[i].owner].push_back(i);
    for (std::size_t i = 0; i < s.constraints.size(); ++i) {
        const Constraint& c = s.constraints[i];
        if (!c.driving) continue;  // reference dimensions never reach planegcs
        addConstraint(c, i, static_cast<int>(i) + 1);
        ++solverConstraints;
    }
    addPatterns();
    // Temporary constraints of a drag, as FreeCAD's Sketch::initMove: the point is pulled to a constant target in
    // the soft second subsystem (negative tag), which is solved after the real constraints.
    for (const DragTarget& d : dragged) {
        double* tx = constant(d.x);
        double* ty = constant(d.y);
        dragTargets_.emplace_back(tx, ty);
        GCS::Point target(tx, ty);
        sys.addConstraintP2PCoincident(target, points_.at(d.point), GCS::DefaultTemporaryConstraint, true);
    }
    if (params_.size() != params_.limit())
        throw std::logic_error("sketch solver: " + std::to_string(params_.size()) + " parameters created, " + std::to_string(params_.limit()) + " counted");
    sys.declareUnknowns(unknowns_);
}

void PlanegcsModel::readBack(Sketch& out) const {
    for (Point& p : out.points) {
        const GCS::Point& g = points_.at(p.id);
        p.x = *g.x;
        p.y = *g.y;
    }
    for (Circle& c : out.circles) c.radius = *circles_.at(c.id).rad;
    for (Arc& a : out.arcs) a.radius = *arcs_.at(a.id).rad;
}

std::vector<std::string> PlanegcsModel::idsOfTags(const GCS::VEC_I& tags) const {
    const std::set<int> unique(tags.begin(), tags.end());
    const std::size_t constraints = sketch_.constraints.size();
    std::vector<std::string> ids;
    for (int t : unique) {
        if (t < 1) continue;
        const auto k = static_cast<std::size_t>(t);
        if (k <= constraints) ids.push_back(sketch_.constraints[k - 1].id);
        else if (k - constraints <= sketch_.patterns.size()) ids.push_back(sketch_.patterns[k - constraints - 1].id);
    }
    return ids;
}

void PlanegcsModel::diagnosis(SolveResult& r) const {
    GCS::VEC_I conflicting, redundant, partial;
    sys.getConflicting(conflicting);
    sys.getRedundant(redundant);
    sys.getPartiallyRedundant(partial);
    // A curvature constraint between a line and an arc, ellipse arc or conic can never hold: it has no
    // row in planegcs and is named here, in sketch order with the rest.
    for (const std::string& id : impossibleCurvature_)
        for (std::size_t i = 0; i < sketch_.constraints.size(); ++i)
            if (sketch_.constraints[i].id == id) conflicting.push_back(static_cast<int>(i) + 1);
    r.dof = sys.dofsNumber();
    r.conflicting = idsOfTags(conflicting);
    r.redundant = idsOfTags(redundant);
    r.partiallyRedundant = idsOfTags(partial);
    r.relationRedundant.clear();
    // With full rank, planegcs counts dofs = parameters - non-redundant rows, and an internal
    // group of arc rules that depend on each other (two arcs forming a full circle) is never resolved, so that count is one row too
    // many (-1). Without a conflict the rank is full here, so the true count is 0; a conflicting sketch keeps the count of planegcs.
    if (r.conflicting.empty() && r.dof < 0) r.dof = 0;
    if (!r.conflicting.empty() || plan_.equations.empty()) return;
    // The row selection of the plan (sketch_relations.hpp) gives planegcs no redundancy among the equations of
    // mirrors and patterns. Should planegcs still name only mirrors and patterns as redundant (a configuration the selection did
    // not foresee), the redundancy is consistent by construction: it is tolerated and listed apart (relationRedundant). A
    // constraint of the user that repeats what a mirror or pattern fixes is still reported: as redundant when planegcs picked it,
    // or, when planegcs picked the relation, because it sits in the redundant group.
    std::set<std::string> relations;
    for (const RelationEquation& e : plan_.equations) relations.insert(ownerId(sketch_, e));
    const auto isRelation = [&relations](const std::string& id) { return relations.count(id) > 0; };
    std::vector<std::string> userRedundant, userPartial, relationIds;
    for (const std::string& id : r.redundant) (isRelation(id) ? relationIds : userRedundant).push_back(id);
    for (const std::string& id : r.partiallyRedundant)
        if (!isRelation(id)) userPartial.push_back(id);
    if (relationIds.empty()) return;
    if (userRedundant.empty() && userPartial.empty()) {
        r.relationRedundant = relationIds;
        r.redundant.clear();
        r.partiallyRedundant.clear();
        return;
    }
    // A user constraint takes part in the redundancy: it is the one to remove.
    r.redundant = userRedundant.empty() ? userPartial : userRedundant;
    std::vector<std::string> rest;
    for (const std::string& id : r.partiallyRedundant)
        if (std::find(r.redundant.begin(), r.redundant.end(), id) == r.redundant.end()) rest.push_back(id);
    for (const std::string& id : relationIds)
        if (std::find(rest.begin(), rest.end(), id) == rest.end()) rest.push_back(id);
    r.partiallyRedundant = rest;
}

// Which points, radii and hidden curve parameters can still move, from the parameters planegcs names as dependent (as FreeCAD's
// per-element colouring). A system without any constraint has an empty diagnosis matrix: everything is free.
void PlanegcsModel::freedom(SolveResult& r) const {
    r.freePoints.clear();
    r.freeRadii.clear();
    r.freeCurves.clear();
    r.diagnosed = true;
    const bool all = sys.isEmptyDiagnoseMatrix() || solverConstraints == 0;
    GCS::VEC_pD dependent;
    sys.getDependentParams(dependent);
    const std::set<double*> free(dependent.begin(), dependent.end());
    const auto isFree = [&](double* p) { return all || free.count(p) > 0; };
    for (const Point& p : sketch_.points) {
        if (p.fixed) continue;
        const GCS::Point& g = points_.at(p.id);
        if (isFree(g.x) || isFree(g.y)) r.freePoints.insert(p.id);
    }
    for (const Circle& c : sketch_.circles)
        if (!c.fixed && isFree(circles_.at(c.id).rad)) r.freeRadii.insert(c.id);
    for (const Arc& a : sketch_.arcs) {
        const GCS::Arc& g = arcs_.at(a.id);
        if (isFree(g.rad) || isFree(g.startAngle) || isFree(g.endAngle)) r.freeCurves.insert(a.id);
    }
    for (const Ellipse& e : sketch_.ellipses) {
        const GCS::Ellipse& g = ellipses_.at(e.id);
        if (isFree(g.focus1.x) || isFree(g.focus1.y) || isFree(g.radmin)) r.freeCurves.insert(e.id);
    }
    for (const EllipseArc& e : sketch_.ellipseArcs) {
        const GCS::ArcOfEllipse& g = ellipseArcs_.at(e.id);
        if (isFree(g.focus1.x) || isFree(g.focus1.y) || isFree(g.radmin) || isFree(g.startAngle) || isFree(g.endAngle)) r.freeCurves.insert(e.id);
    }
}

GCS::Line& PlanegcsModel::L(const Constraint& c, std::size_t i) {
    const auto it = lines_.find(c.refs[i]);
    if (it == lines_.end()) throw SketchError(refName(c) + "a line as reference " + std::to_string(i + 1) + ", got \"" + c.refs[i] + "\".");
    return it->second;
}

GCS::Point& PlanegcsModel::Pt(const Constraint& c, std::size_t i) {
    const auto it = points_.find(c.refs[i]);
    if (it == points_.end()) throw SketchError(refName(c) + "a point as reference " + std::to_string(i + 1) + ", got \"" + c.refs[i] + "\".");
    return it->second;
}

GCS::Circle& PlanegcsModel::C(const Constraint& c, std::size_t i) {
    if (const auto it = circles_.find(c.refs[i]); it != circles_.end()) return it->second;
    if (const auto it = arcs_.find(c.refs[i]); it != arcs_.end()) return it->second;
    throw SketchError(refName(c) + "a circle as reference " + std::to_string(i + 1) + ", got \"" + c.refs[i] + "\".");
}

void PlanegcsModel::needRound(const Constraint& c, std::size_t i) const {
    throw SketchError("Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") needs a circle or arc as reference " + std::to_string(i + 1) + ", got \"" +
                      c.refs[i] + "\".");
}

void PlanegcsModel::fixPoint(GCS::Point& p, int tag) {
    sys.addConstraintCoordinateX(p, constant(*p.x), tag, true);
    sys.addConstraintCoordinateY(p, constant(*p.y), tag, true);
}

namespace {

// Absolute direction of a fixed axis against +u (rad).
double axisAngle(const std::string& id) { return id == kAxisV ? std::numbers::pi / 2.0 : 0.0; }

} // namespace

void PlanegcsModel::addLineAngle(const Constraint& c, double value, int tag) {
    GCS::Line& l1 = L(c, 0);
    GCS::Line& l2 = L(c, 1);
    const bool fixed1 = c.refs[0] == kAxisU || c.refs[0] == kAxisV, fixed2 = c.refs[1] == kAxisU || c.refs[1] == kAxisV;
    // Against a fixed axis the angle is the absolute direction of the other line: the 6-argument
    // addConstraintP2PAngle (keeps the tag) with the axis direction as its offset.
    if (fixed1) sys.addConstraintP2PAngle(l2.p1, l2.p2, constant(value), axisAngle(c.refs[0]), tag, true);
    else if (fixed2) sys.addConstraintP2PAngle(l1.p1, l1.p2, constant(-value), axisAngle(c.refs[1]), tag, true);
    else sys.addConstraintL2LAngle(l1, l2, constant(value), tag, true);
}

void PlanegcsModel::addConstraint(const Constraint& c, std::size_t index, int tag) {
    switch (c.type) {
    case ConstraintType::Coincident: sys.addConstraintP2PCoincident(Pt(c, 0), Pt(c, 1), tag, true); return;
    case ConstraintType::Horizontal: sys.addConstraintHorizontal(L(c, 0), tag, true); return;
    case ConstraintType::Vertical: sys.addConstraintVertical(L(c, 0), tag, true); return;
    case ConstraintType::Parallel:
    case ConstraintType::Perpendicular:
        // Two lines: an angle row locked to the nearer of the two angles (lockedLineAngle). planegcs' products only for a line without
        // a direction to measure.
        if (const std::optional<double> locked = lockedLineAngle(sketch_, c)) addLineAngle(c, *locked, tag);
        else if (c.type == ConstraintType::Parallel) sys.addConstraintParallel(L(c, 0), L(c, 1), tag, true);
        else sys.addConstraintPerpendicular(L(c, 0), L(c, 1), tag, true);
        return;
    case ConstraintType::PointOnLine: sys.addConstraintPointOnLine(Pt(c, 0), L(c, 1), tag, true); return;
    case ConstraintType::PointOnCircle: sys.addConstraintPointOnCircle(Pt(c, 0), C(c, 1), tag, true); return;
    case ConstraintType::EqualLength: sys.addConstraintEqualLength(L(c, 0), L(c, 1), tag, true); return;
    case ConstraintType::EqualRadius: sys.addConstraintEqualRadius(C(c, 0), C(c, 1), tag, true); return;
    case ConstraintType::Fix: {
        // Holds the element where it is now: coordinate constraints with this tag, so a conflict names the fixing.
        const std::string& r = c.refs[0];
        if (auto p = points_.find(r); p != points_.end() && sketch_.point(r)) fixPoint(p->second, tag);
        else if (auto l = lines_.find(r); l != lines_.end() && sketch_.line(r)) {
            fixPoint(l->second.p1, tag);
            fixPoint(l->second.p2, tag);
        } else if (auto ci = circles_.find(r); ci != circles_.end()) {
            fixPoint(ci->second.center, tag);
            sys.addConstraintCircleRadius(ci->second, constant(*ci->second.rad), tag, true);
        } else {
            fixCurve(c, tag);
        }
        return;
    }
    case ConstraintType::Tangent: addTangent(c, tag); return;
    case ConstraintType::Distance:
        if (c.refs.size() == 1) {
            GCS::Line& l = L(c, 0);
            sys.addConstraintP2PDistance(l.p1, l.p2, constant(c.value), tag, true);
        } else {
            sys.addConstraintP2PDistance(Pt(c, 0), Pt(c, 1), constant(c.value), tag, true);
        }
        return;
    case ConstraintType::DistanceX: sys.addConstraintDifference(Pt(c, 0).x, Pt(c, 1).x, constant(c.value), tag, true); return;
    case ConstraintType::DistanceY: sys.addConstraintDifference(Pt(c, 0).y, Pt(c, 1).y, constant(c.value), tag, true); return;
    case ConstraintType::LineAngle: {
        GCS::Line& l = L(c, 0);
        // The 6-argument overload keeps the tag; the 5-argument one drops it and the conflict could not be named.
        sys.addConstraintP2PAngle(l.p1, l.p2, constant(c.value), 0.0, tag, true);
        return;
    }
    case ConstraintType::LineLineAngle:
        // Between rays: the angle of the line directions differs from the angle of the rays by half a turn when exactly
        // one of the two rays runs against its line.
        addLineAngle(c, c.value + (c.rays && c.reverse1 != c.reverse2 ? std::numbers::pi : 0.0), tag);
        return;
    case ConstraintType::DistancePointLine: sys.addConstraintP2LDistance(Pt(c, 0), L(c, 1), constant(c.value), tag, true); return;
    case ConstraintType::DistanceLineLine: sys.addConstraintP2LDistance(L(c, 0).p1, L(c, 1), constant(c.value), tag, true); return;
    // An arc is measured like its whole circle (its rim).
    case ConstraintType::DistancePointCircle: sys.addConstraintP2CDistance(Pt(c, 0), C(c, 1), constant(c.value), tag, true); return;
    case ConstraintType::DistanceCircleLine: sys.addConstraintC2LDistance(C(c, 0), L(c, 1), constant(c.value), tag, true); return;
    case ConstraintType::DistanceCircleCircle: sys.addConstraintC2CDistance(C(c, 0), C(c, 1), constant(c.value), tag, true); return;
    case ConstraintType::Radius:
        if (auto a = arcs_.find(c.refs[0]); a != arcs_.end()) sys.addConstraintArcRadius(a->second, constant(c.value), tag, true);
        else if (auto ci = circles_.find(c.refs[0]); ci != circles_.end()) sys.addConstraintCircleRadius(ci->second, constant(c.value), tag, true);
        else needRound(c, 0);
        return;
    case ConstraintType::Diameter:
        // The value is a constant: as an unknown, planegcs' equality reduction would drop the factor 0.5.
        if (auto a = arcs_.find(c.refs[0]); a != arcs_.end()) sys.addConstraintArcDiameter(a->second, constant(c.value), tag, true);
        else if (auto ci = circles_.find(c.refs[0]); ci != circles_.end()) sys.addConstraintCircleDiameter(ci->second, constant(c.value), tag, true);
        else needRound(c, 0);
        return;
    case ConstraintType::Midpoint: {
        GCS::Line& l = L(c, 1);
        sys.addConstraintP2PSymmetric(l.p1, l.p2, Pt(c, 0), tag, true);
        return;
    }
    case ConstraintType::Collinear: {
        GCS::Line& l1 = L(c, 0);
        L(c, 1);
        // Both points of the second line on the first; a point both lines share lies on it anyway (its equation would be zero).
        const auto ends = [&](const std::string& id) -> std::vector<std::string> {
            if (id == kAxisU || id == kAxisV) return {std::string(kOrigin), id + "#end"};
            const Line* l = sketch_.line(id);
            return {l->p1, l->p2};
        };
        const std::vector<std::string> first = ends(c.refs[0]), second = ends(c.refs[1]);
        GCS::Line& l2 = lines_.at(c.refs[1]);
        int added = 0;
        for (std::size_t k = 0; k < 2; ++k) {
            if (std::find(first.begin(), first.end(), second[k]) != first.end()) continue;
            sys.addConstraintPointOnLine(k == 0 ? l2.p1 : l2.p2, l1, tag, true);
            ++added;
        }
        if (added == 0) throw SketchError("Constraint \"" + c.id + "\" (collinear) needs two different lines, got \"" + c.refs[0] + "\" and \"" + c.refs[1] + "\".");
        return;
    }
    case ConstraintType::Symmetric:
        // A point that is its own mirror image lies on the axis.
        if (c.refs[0] == c.refs[1]) sys.addConstraintPointOnLine(Pt(c, 0), L(c, 2), tag, true);
        else sys.addConstraintP2PSymmetric(Pt(c, 0), Pt(c, 1), L(c, 2), tag, true);
        return;
    case ConstraintType::SymmetricPoint:
        // Degenerate cases as the equivalent coincidence: the same point twice lies on the centre, a point that is the
        // centre has its partner there too.
        if (c.refs[0] == c.refs[1]) sys.addConstraintP2PCoincident(Pt(c, 0), Pt(c, 2), tag, true);
        else if (c.refs[2] == c.refs[0] || c.refs[2] == c.refs[1]) sys.addConstraintP2PCoincident(Pt(c, 0), Pt(c, 1), tag, true);
        else sys.addConstraintP2PSymmetric(Pt(c, 0), Pt(c, 1), Pt(c, 2), tag, true);
        return;
    case ConstraintType::SymmetricCurves: addMirror(index, tag); return;
    case ConstraintType::MidpointArc:
    case ConstraintType::Concentric:
    case ConstraintType::PointOnArc:
    case ConstraintType::PointOnEllipse:
    case ConstraintType::PointOnSpline:
    case ConstraintType::EqualArc:
    case ConstraintType::EqualEllipse:
    case ConstraintType::ArcLength:
    case ConstraintType::MajorRadius:
    case ConstraintType::MinorRadius: addCurveConstraint(c, tag); return;
    case ConstraintType::Offset: addOffset(c, tag); return;
    // Curvature and polygon (curvature_constraint.hpp; sketch_curves.cpp).
    case ConstraintType::Curvature: addCurvature(c, tag); return;
    case ConstraintType::Polygon: addPolygon(c, tag); return;
    }
}

} // namespace detail

namespace {

// The fit points of a dragged spline that stay where they are: every other fit point of a fit point spline one of whose fit
// points is dragged (without holding them the others drift by 3 to 5 mm). They are
// pulled to their own positions with the same soft drag mechanics, after the dragged points.
std::vector<DragTarget> heldFitPoints(const Sketch& s, const std::vector<DragTarget>& dragged) {
    std::set<std::string> taken;
    for (const DragTarget& d : dragged) taken.insert(d.point);
    std::vector<DragTarget> held;
    for (const Spline& sp : s.splines) {
        if (!sp.isFit()) continue;
        const bool moved = std::any_of(sp.fit.begin(), sp.fit.end(), [&](const SplineFit& f) {
            return std::any_of(dragged.begin(), dragged.end(), [&](const DragTarget& d) { return d.point == f.point; });
        });
        if (!moved) continue;
        for (const SplineFit& f : sp.fit) {
            const Point* p = s.point(f.point);
            if (p->fixed || !taken.insert(f.point).second) continue;
            held.push_back({f.point, p->x, p->y});
        }
    }
    return held;
}

// The answer for a sketch the solver cannot map as it stands (SketchUnsupported): not solved, geometry as sent, nothing
// diagnosed.
void markUnsupported(const Sketch& sketch, const SketchUnsupported& e, SolveResult& r) {
    r = SolveResult{};
    r.geometry = sketch;
    r.status = SolveStatus::Failed;
    r.unsupported = Unsupported{e.what(), e.refs()};
}

// Rejects a solution that puts a point on a spline or conic beyond an end of the curve (planegcs leaves the curve parameter
// unbounded and extends the last polynomial piece there): the constraint is named as conflicting and the input stays.
bool rejectBeyondEnd(const Sketch& input, const PlanegcsModel& m, SolveResult& r) {
    std::optional<BeyondEnd> beyond = m.beyondEnd();
    if (!beyond) return false;
    r.status = SolveStatus::Conflicting;
    r.conflicting = {beyond->constraint};
    r.beyondEnd = std::move(beyond);
    r.geometry = input;
    return true;
}

// With SolveOptions::explain and a sketch that planegcs found redundant or conflicting, the smallest set
// of the other constraints that repeat or contradict the explained one. Not for a conflict the solver named after solving (a point
// beyond the end of its curve, a turned offset copy): that is no dependency among the equations.
// A conflict found by measuring the solution (unsatisfied) is explained by solving instead of diagnosing: planegcs saw no dependency.
// failures (not for a drag step, whose failure can be the drag's own): a sketch whose solve failed although planegcs named nothing and
// no constraint was found unmet. Either the solve found no solution (a vertical next to a horizontal against an angle dimension of 89.7
// degrees: the rows are 0.3 degrees apart at the drawn geometry, so planegcs sees no dependency), or its solution collapsed a curve,
// took a radius through 0 or turned an ellipse into a circle (horizontal and vertical on one line are met by a line without length).
// When the sketch without the explained constraint solves and a smallest set of the others fails together with it, that is a conflict
// like any other: status Conflicting, the set and the explained constraint in conflicting (sketch order), the set in explained;
// geometry and diagnosis stay those of the input. Only with explain: the rebuild of a document asks no question and keeps the status
// Failed.
void explainIfAsked(const Sketch& sketch, const SolveOptions& options, SolveResult& r, bool failures) {
    if (options.explain.empty() || r.unsupported || r.beyondEnd || r.offsetTurned) return;
    if (r.status == SolveStatus::Failed) {
        if (!failures || r.unsatisfied || r.extent) return;
        std::optional<std::vector<std::string>> found = explainDependency(sketch, options.explain, r.status, options, true);
        if (!found) return;
        const std::set<std::string> named(found->begin(), found->end());
        r.conflicting.clear();
        for (const Constraint& c : sketch.constraints)
            if (c.id == options.explain || named.count(c.id)) r.conflicting.push_back(c.id);
        r.status = SolveStatus::Conflicting;
        r.explained = std::move(found);
        // The curve that collapsed or turned is what the conflict did; the answer is the conflict (these are set with Failed only).
        r.collapsed.reset();
        r.degenerate.reset();
        r.nonPositiveRadius.reset();
        return;
    }
    if (r.status != SolveStatus::Redundant && r.status != SolveStatus::Conflicting) return;
    r.explained = explainDependency(sketch, options.explain, r.status, options, r.unsatisfied.has_value());
}

// Bisections of a drag step that took a point on a spline or conic beyond an end of its curve: the drag stops where the point
// reaches the end, to within 2^-12 of the step (a step of 10 mm: about 2.5 micrometres of pointer travel).
constexpr int kEndBisections = 12;

// The steps of a drag (see solveDrag) on one system built here. Throws SketchUnsupported before anything is solved.
void dragSteps(const Sketch& sketch, const SolveOptions& options, SolveResult& r, DragOutcome& outcome) {
    const RelationPlan plan = planRelations(sketch);
    checkCancelled(options);

    // Fixed points are no unknowns and never move; they get no constraint.
    std::vector<DragTarget> active;
    for (const DragTarget& d : options.drag)
        if (!sketch.point(d.point)->fixed) active.push_back(d);
    const std::size_t pulled = active.size();
    for (const DragTarget& h : heldFitPoints(sketch, active)) active.push_back(h);

    PlanegcsModel m(sketch, plan, active);
    checkCancelled(options);
    r.parameterCount = m.parameterCount();
    r.unknownCount = m.unknownCount();
    r.solverConstraintCount = m.solverConstraints;
    if (!m.hasUnknowns()) {
        r.status = SolveStatus::Solved;
        r.dof = 0;
        r.diagnosed = true;
        return;
    }
    // The diagnosis of this request. The temporary constraints are no rows of planegcs' Jacobian (GCS.cpp: only tag >= 0 and
    // driving), but its test of a redundant group solves every driving constraint except the chosen ones, the drag targets included
    // (GCS.cpp, the redundant solving in identifyConflictingRedundantConstraints). A partly redundant group (three fixed points of an
    // ellipse, a text with fixed anchor and direction) then fails that test whenever a target is out of reach, and planegcs names the
    // group as conflicting.
    m.sys.initSolution(GCS::DogLeg);
    m.diagnosis(r);
    checkCancelled(options);
    if (!r.conflicting.empty()) {
        // A conflict found only because a drag target is out of reach is none: the sketch is diagnosed again without the targets
        // (a second system, built only in this case). When that one is free of conflicts and redundancy, its diagnosis holds and
        // the drag goes on; the real constraints still win over the targets, so fixed points stay where they are.
        PlanegcsModel plain(sketch, plan);
        checkCancelled(options);
        SolveResult second;
        plain.sys.initSolution(GCS::DogLeg);
        plain.diagnosis(second);
        checkCancelled(options);
        if (second.conflicting.empty() && second.redundant.empty()) {
            r.dof = second.dof;
            r.conflicting.clear();
            r.redundant.clear();
            r.partiallyRedundant = std::move(second.partiallyRedundant);
            r.relationRedundant = std::move(second.relationRedundant);
        }
    }
    if (!r.conflicting.empty()) {
        r.status = SolveStatus::Conflicting;
    } else if (!r.redundant.empty()) {
        r.status = SolveStatus::Redundant;
    } else {
        double longest = 0.0;
        for (std::size_t i = 0; i < pulled; ++i) {
            const Point* p = sketch.point(active[i].point);
            longest = std::max(longest, std::hypot(active[i].x - p->x, active[i].y - p->y));
        }
        const double stepLength = options.maxDragStepMm > 0.0 ? options.maxDragStepMm : 1.0;
        // Clamped as a double first: casting an infinite or NaN quotient to int is undefined behaviour.
        const int maxSteps = std::max(1, options.maxDragSteps);
        const double wanted = std::ceil(longest / stepLength);
        const int steps = std::isfinite(wanted) ? static_cast<int>(std::clamp(wanted, 1.0, static_cast<double>(maxSteps))) : maxSteps;
        const auto aim = [&](double t) {
            for (std::size_t i = 0; i < active.size(); ++i) {
                const Point* p = sketch.point(active[i].point);
                m.setDragTarget(i, p->x + (active[i].x - p->x) * t, p->y + (active[i].y - p->y) * t);
            }
        };
        // One solve towards the targets at t from the state of the last initSolution: keeps the solution when there is one and
        // every point on a spline or conic stays within its curve (true), otherwise leaves the parameters at that state (false:
        // beyond an end; nothing: no solution).
        const auto tryStep = [&](double t, bool init) -> std::optional<bool> {
            aim(t);
            if (init) m.sys.initSolution(GCS::DogLeg);
            checkCancelled(options);
            if (m.sys.solve(true, GCS::DogLeg) != GCS::Success) return std::nullopt;
            m.sys.applySolution();
            if (!m.beyondEnd()) return true;
            m.sys.undoSolution();
            return false;
        };
        r.status = SolveStatus::Solved;
        double reached = 0.0;
        for (int k = 1; k <= steps; ++k) {
            checkCancelled(options);
            const double t = static_cast<double>(k) / steps;
            const std::optional<bool> step = tryStep(t, k > 1);
            if (step && *step) {
                reached = t;
                ++outcome.steps;
                continue;
            }
            // The first step is the only one that can leave the sketch exactly as sent without a solution; a later failure keeps
            // the last good step.
            outcome.complete = false;
            if (!step) break;
            // The step took a point on a spline or conic beyond an end of its curve: the drag stops where the point reaches the
            // end. Bisection between the last good target and this one, each try starting from the last good state.
            double lo = reached, hi = t;
            for (int b = 0; b < kEndBisections; ++b) {
                const double mid = 0.5 * (lo + hi);
                const std::optional<bool> part = tryStep(mid, true);
                if (part && *part) {
                    lo = mid;
                    ++outcome.steps;
                } else {
                    hi = mid;
                }
            }
            // Not a bit of the way keeps the point on its curve: the drag is refused and names the constraint.
            if (outcome.steps == 0) {
                aim(t);
                m.sys.initSolution(GCS::DogLeg);
                if (m.sys.solve(true, GCS::DogLeg) == GCS::Success) {
                    m.sys.applySolution();
                    rejectBeyondEnd(sketch, m, r);
                }
            }
            break;
        }
        if (r.status == SolveStatus::Conflicting) {
            outcome.steps = 0;
        } else if (outcome.steps == 0) {
            r.status = SolveStatus::Failed;
        } else {
            m.readBack(r.geometry);
            checkSolved(sketch, r);
            if (r.status == SolveStatus::Failed) outcome.complete = false;
            if (r.collapsed) outcome.steps = 0;
            // A drag that would turn an offset copy over, or whose solution does not meet a constraint, is refused as a whole (geometry
            // as sent), like one that cannot move at all.
            if (r.status == SolveStatus::Conflicting) {
                outcome.complete = false;
                outcome.steps = 0;
            }
        }
    }
    if (options.diagnose && options.freedom && r.status != SolveStatus::Failed) m.freedom(r);
}

// A drag step (see the header): diagnose once, then pull the points to their targets in steps of at most
// maxDragStepMm. All steps run on one system; after each solved step initSolution starts the next one from the
// solution (planegcs resets to the state of its last initSolution at every solve) and keeps the diagnosis.
SolveResult solveDrag(const Sketch& sketch, const SolveOptions& options) {
    const auto t0 = Clock::now();
    checkCancelled(options);
    validate(sketch);
    validateDrag(sketch, options.drag);
    SolveResult r;
    r.geometry = sketch;
    DragOutcome outcome;
    try {
        dragSteps(sketch, options, r, outcome);
    } catch (const SketchUnsupported& e) {
        markUnsupported(sketch, e, r);
        outcome = DragOutcome{};
        outcome.complete = false;
    }

    for (const DragTarget& d : options.drag) {
        const Point* before = sketch.point(d.point);
        const Point* after = r.geometry.point(d.point);
        DragPointOutcome o;
        o.point = d.point;
        o.error = std::hypot(d.x - after->x, d.y - after->y);
        o.moved = std::hypot(after->x - before->x, after->y - before->y) > 1e-9;
        outcome.points.push_back(std::move(o));
    }
    r.drag = std::move(outcome);
    explainIfAsked(sketch, options, r, false);
    for (const Constraint& c : sketch.constraints)
        if (!c.driving) r.reference[c.id] = measure(r.geometry, c);
    r.timeMs = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    return r;
}

// The solve without drag (see solve()). Throws SketchUnsupported before anything is solved.
void solveOnce(const Sketch& sketch, const SolveOptions& options, SolveResult& r) {
    const RelationPlan plan = planRelations(sketch);
    checkCancelled(options);
    bool unknowns = false;
    {
        PlanegcsModel m(sketch, plan);
        checkCancelled(options);
        r.parameterCount = m.parameterCount();
        r.unknownCount = m.unknownCount();
        r.solverConstraintCount = m.solverConstraints;
        unknowns = m.hasUnknowns();
        if (!unknowns) {
            r.status = SolveStatus::Solved;  // nothing can move
            r.dof = 0;
            r.diagnosed = true;
        } else {
            // As FreeCAD: diagnose with DogLeg in initSolution; refuse to solve conflicting or redundant sketches.
            m.sys.initSolution(GCS::DogLeg);
            m.diagnosis(r);
            checkCancelled(options);
            if (!r.conflicting.empty()) {
                r.status = SolveStatus::Conflicting;
            } else if (!r.redundant.empty()) {
                r.status = SolveStatus::Redundant;
            } else if (m.sys.solve(true, GCS::DogLeg) == GCS::Success) {
                checkCancelled(options);
                m.sys.applySolution();
                if (!rejectBeyondEnd(sketch, m, r)) {
                    m.readBack(r.geometry);
                    r.status = SolveStatus::Solved;
                    checkSolved(sketch, r);
                }
            } else {
                r.status = SolveStatus::Failed;
            }
            // Not solved: the states belong to the given geometry, diagnosed above.
            if (r.status != SolveStatus::Solved && options.diagnose && options.freedom) m.freedom(r);
        }
    }
    if (r.status == SolveStatus::Solved && unknowns && options.diagnose) {
        // planegcs diagnoses at the parameter values present in initSolution; the degrees of freedom and the free
        // parameters of the solved sketch are therefore diagnosed on a second system built from the solved geometry.
        PlanegcsModel m(r.geometry, plan);
        checkCancelled(options);
        m.sys.initSolution(GCS::DogLeg);
        m.diagnosis(r);
        if (options.freedom) m.freedom(r);
    }
}

} // namespace

SolveResult solve(const Sketch& sketch, const SolveOptions& options) {
    if (!options.drag.empty()) return solveDrag(sketch, options);
    const auto t0 = Clock::now();
    checkCancelled(options);
    validate(sketch);
    // Proposals that would add a conflict, a redundancy or a partial redundancy are left out first; the
    // sketch without them is the one solved and answered.
    std::optional<ProposalOutcome> proposals;
    if (!options.proposals.empty()) proposals = checkProposals(sketch, options.proposals, options);
    const Sketch& target = proposals ? proposals->kept : sketch;
    SolveResult r;
    r.geometry = target;
    try {
        solveOnce(target, options, r);
    } catch (const SketchUnsupported& e) {
        markUnsupported(target, e, r);
    }
    checkCancelled(options);
    explainIfAsked(target, options, r, true);
    if (proposals) {
        r.dropped = std::move(proposals->dropped);
        r.proposalsCut = proposals->cut;
    }
    for (const Constraint& c : target.constraints)
        if (!c.driving) r.reference[c.id] = measure(r.geometry, c);
    r.timeMs = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    return r;
}

std::map<std::string, EntityState> entityStates(const Sketch& sketch, const SolveResult& r) {
    std::set<std::string> over;
    for (const std::string& id : r.conflicting) addRefs(sketch, id, over);
    std::map<std::string, EntityState> states;
    const auto anyFree = [&](std::initializer_list<const std::string*> ids) {
        return std::any_of(ids.begin(), ids.end(), [&](const std::string* id) { return r.freePoints.count(*id) > 0; });
    };
    const auto state = [&](const std::string& id, bool free) {
        return over.count(id) ? EntityState::Over : free ? EntityState::Under : EntityState::Full;
    };
    for (const Point& p : sketch.points) states[p.id] = state(p.id, r.freePoints.count(p.id) > 0);
    for (const Line& l : sketch.lines) states[l.id] = state(l.id, r.freePoints.count(l.p1) || r.freePoints.count(l.p2));
    for (const Circle& c : sketch.circles) states[c.id] = state(c.id, r.freePoints.count(c.center) || r.freeRadii.count(c.id));
    // Ellipses, splines, conics and texts: determined when all their points and hidden parameters are (a spline with its poles and fit points).
    for (const Arc& a : sketch.arcs) states[a.id] = state(a.id, anyFree({&a.center, &a.start, &a.end}) || r.freeCurves.count(a.id));
    for (const Ellipse& e : sketch.ellipses) states[e.id] = state(e.id, anyFree({&e.center, &e.majorEnd, &e.minorEnd}) || r.freeCurves.count(e.id));
    for (const EllipseArc& e : sketch.ellipseArcs)
        states[e.id] = state(e.id, anyFree({&e.center, &e.majorEnd, &e.minorEnd, &e.start, &e.end}) || r.freeCurves.count(e.id));
    for (const Spline& sp : sketch.splines) {
        bool free = std::any_of(sp.poles.begin(), sp.poles.end(), [&](const std::string& p) { return r.freePoints.count(p) > 0; });
        free = free || std::any_of(sp.fit.begin(), sp.fit.end(), [&](const SplineFit& f) { return r.freePoints.count(f.point) > 0; });
        states[sp.id] = state(sp.id, free);
    }
    for (const Conic& c : sketch.conics) states[c.id] = state(c.id, anyFree({&c.start, &c.apex, &c.end}));
    for (const Text& t : sketch.texts) states[t.id] = state(t.id, anyFree({&t.anchor, &t.direction}));
    return states;
}

std::string eigenVersion() {
    return std::to_string(EIGEN_WORLD_VERSION) + "." + std::to_string(EIGEN_MAJOR_VERSION) + "." + std::to_string(EIGEN_MINOR_VERSION);
}

std::string boostVersion() {
    return std::to_string(BOOST_VERSION / 100000) + "." + std::to_string(BOOST_VERSION / 100 % 1000) + "." + std::to_string(BOOST_VERSION % 100);
}

} // namespace hc::sketch
