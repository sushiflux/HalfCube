#include "model/drawing_sketches.hpp"

#include "core/errors.hpp"

#include <algorithm>
#include <cmath>
#include <initializer_list>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <string_view>
#include <utility>
#include <variant>
#include <vector>

namespace hc::model {

namespace {

constexpr double kReach = static_cast<double>(protocol::kMaxModelExtentMm);
constexpr double kTiedReach = static_cast<double>(protocol::kMaxProjectedReachMm);
constexpr std::string_view kEdge = "@edge:";
constexpr std::string_view kVertex = "@vertex:";
constexpr std::string_view kCentre = "@center:";

[[noreturn]] void bad(const std::string& message) { throw EngineError(protocol::err::kBadDocument, message); }

std::string at(const std::string& list, std::size_t i) { return list + "[" + std::to_string(i) + "]"; }

// What each kind of constraint and dimension refers to, in this order: P a point, L a line, C a circle, A an arc. A kind that is missing here is none of a sketch on a sheet.
const std::map<std::string_view, std::vector<std::string_view>>& takenRefs() {
    static const std::map<std::string_view, std::vector<std::string_view>> kinds{
        {"coincident", {"PP"}},
        {"pointOnCurve", {"PL", "PC", "PA"}},
        {"horizontal", {"L"}},
        {"vertical", {"L"}},
        {"parallel", {"LL"}},
        {"perpendicular", {"LL"}},
        {"equal", {"LL", "CC", "CA", "AC", "AA"}},
        {"tangent", {"LL", "LC", "LA", "CL", "CC", "CA", "AL", "AC", "AA"}},
        {"midpoint", {"PL", "PA"}},
        {"concentric", {"CC", "CA", "AC", "AA"}},
        {"collinear", {"LL"}},
        {"symmetric", {"PPL", "PPP", "LLL", "CCL", "AAL"}},
        {"fix", {"P", "L", "C", "A"}},
        {"distance", {"L", "PP", "PL", "PC", "PA", "LP", "CP", "AP", "LL", "LC", "LA", "CL", "CC", "CA", "AL", "AC", "AA"}},
        {"distanceX", {"PP"}},
        {"distanceY", {"PP"}},
        {"angle", {"LL"}},
        {"diameter", {"C", "A"}},
        {"radius", {"C", "A"}},
    };
    return kinds;
}

// Everything a constraint can name, and the point each round curve has its centre at.
struct Names {
    std::map<std::string, char> kinds{{"@origin", 'P'}, {"@axisU", 'L'}, {"@axisV", 'L'}};
    std::map<std::string, std::string> centres;
    // The two points of each line of the sketch, the smaller id first.
    std::map<std::string, std::pair<std::string, std::string>> ends;
};

std::string centreOfRef(const std::string& id) { return std::string(kCentre) + id.substr(kEdge.size()); }

// @edge: or @vertex:, then r and a number; letters may stand between them.
bool isRefId(const std::string& id) {
    std::string_view rest = id;
    if (rest.starts_with(kEdge)) rest.remove_prefix(kEdge.size());
    else if (rest.starts_with(kVertex)) rest.remove_prefix(kVertex.size());
    else return false;
    if (!rest.starts_with('r')) return false;
    rest.remove_prefix(1);
    const auto digit = std::find_if(rest.begin(), rest.end(), [](char ch) { return ch < 'a' || ch > 'z'; });
    return digit != rest.end() && std::all_of(digit, rest.end(), [](char ch) { return ch >= '0' && ch <= '9'; });
}

// An id of a point, a curve or a constraint: not empty, and without what the engine and the references keep for themselves.
bool isElementId(const std::string& id) { return !id.empty() && id.front() != '@' && id.find_first_of(".[]~*#+,|") == std::string::npos; }

double radiusOf(const protocol::DrawingSketchArcPlace& arc) { return std::hypot(arc.start.u - arc.centre.u, arc.start.v - arc.centre.v); }

struct CheckPlace {
    const std::string& path;

    void reach(std::initializer_list<const protocol::DrawingViewPoint*> points) const {
        for (const auto* p : points)
            if (!(std::abs(p->u) <= kTiedReach && std::abs(p->v) <= kTiedReach)) bad(path + " lies more than " + std::to_string(protocol::kMaxProjectedReachMm) + " mm away.");
    }

    char operator()(const protocol::DrawingSketchPointPlace& p) const {
        reach({&p.at});
        return 'P';
    }
    char operator()(const protocol::DrawingSketchLinePlace& p) const {
        reach({&p.a, &p.b});
        if (p.a.u == p.b.u && p.a.v == p.b.v) bad(path + " is a line without a length.");
        return 'L';
    }
    char operator()(const protocol::DrawingSketchCirclePlace& p) const {
        reach({&p.centre});
        if (!(p.radius > 0.0 && p.radius <= kTiedReach)) bad(path + ".radius is " + protocol::describeJson(p.radius) + ", which is no radius.");
        return 'C';
    }
    char operator()(const protocol::DrawingSketchArcPlace& p) const {
        reach({&p.centre, &p.start, &p.end});
        const double radius = radiusOf(p);
        if (!(radius > 0.0 && radius <= kTiedReach)) bad(path + " is an arc with the radius " + protocol::describeJson(radius) + " mm.");
        return 'A';
    }
};

// The edges and corners of the model the sketch is tied to.
void checkRefs(const std::vector<protocol::DrawingSketchRef>& refs, const std::string& path, Names& names) {
    if (refs.empty() || refs.size() > protocol::kMaxDrawingSketchRefs)
        bad(path + " holds " + std::to_string(refs.size()) + " entries; it has from 1 to " + std::to_string(protocol::kMaxDrawingSketchRefs) + ".");
    for (std::size_t i = 0; i < refs.size(); ++i) {
        const auto& r = refs[i];
        const std::string where = at(path, i);
        if (!isRefId(r.id)) bad(where + ".id is \"" + r.id + "\"; it is @edge: or @vertex:, then r and a number.");
        const bool edge = r.id.starts_with(kEdge);
        if (edge != std::holds_alternative<protocol::DrawingEdgeAnchor>(r.anchor) || edge == std::holds_alternative<protocol::DrawingSketchPointPlace>(r.was))
            bad(where + ": the id, the anchor and the place are not all of an edge or all of a corner.");
        const char kind = std::visit(CheckPlace{where + ".was"}, r.was);
        if (!names.kinds.emplace(r.id, kind).second) bad(where + ".id is \"" + r.id + "\", which another one has already.");
        if (kind != 'C' && kind != 'A') continue;
        const std::string centre = centreOfRef(r.id);
        names.kinds.emplace(centre, 'P');
        names.centres.emplace(r.id, centre);
    }
}

void checkValue(const protocol::Dimension& d, const std::string& path) {
    const double value = d.value.value;
    if (d.number) bad(path + ".number: a dimension of a sketch on a sheet has none.");
    if (d.value.expression) bad(path + ".value has a formula; a sketch on a sheet has none.");
    if (d.value.unit != (d.kind == "angle" ? "deg" : "mm")) bad(path + ".value has the unit " + d.value.unit + ".");
    if (!(std::abs(value) <= kReach)) bad(path + ".value is " + protocol::describeJson(value) + "; it is at most " + std::to_string(protocol::kMaxModelExtentMm) + ".");
    if (d.driving && !(value > 0.0) && (d.kind == "distance" || d.kind == "diameter" || d.kind == "radius")) bad(path + ".value is not above 0.");
    if (!d.reverse) return;
    if (d.kind != "angle" || d.reverse->size() != 2) bad(path + ".reverse belongs to an angle and has two entries.");
    if (d.driving && !(value >= 0.0 && value <= 180.0)) bad(path + ".value is " + protocol::describeJson(value) + "; an angle between two rays lies from 0 to 180 degrees.");
}

void checkConstraint(const protocol::SketchConstraint& constraint, const std::string& path, const Names& names) {
    const auto& [kind, refs] = std::visit([](const auto& c) { return std::pair<const std::string&, const std::vector<std::string>&>(c.kind, c.refs); }, constraint);
    const auto taken = takenRefs().find(kind);
    if (taken == takenRefs().end()) bad(path + ".kind is " + kind + ", which a sketch on a sheet does not have.");
    std::string found;
    for (const std::string& r : refs) {
        const auto it = names.kinds.find(r);
        if (it == names.kinds.end()) bad(path + ".refs names \"" + r + "\", which the sketch does not have.");
        found += it->second;
    }
    if (std::find(taken->second.begin(), taken->second.end(), found) == taken->second.end()) bad(path + ".refs are not what the kind " + kind + " goes with.");
    const auto* dimension = std::get_if<protocol::Dimension>(&constraint);
    if ((!dimension || dimension->driving) && std::all_of(refs.begin(), refs.end(), [](const std::string& r) { return r.starts_with('@'); }))
        bad(path + ".refs names nothing of the sketch that can move.");
    if (kind == "tangent" && refs[0] == refs[1]) bad(path + ".refs names one curve twice.");
    if (kind == "concentric" && names.centres.at(refs[0]) == names.centres.at(refs[1])) bad(path + ".refs have the same centre already.");
    if (kind == "collinear") {
        const auto a = names.ends.find(refs[0]), b = names.ends.find(refs[1]);
        if (a != names.ends.end() && b != names.ends.end() && a->second == b->second) bad(path + ".refs run through the same two points already.");
    }
    if (kind == "symmetric" && std::any_of(refs.begin(), refs.begin() + 2, [](const std::string& r) { return r == "@axisU" || r == "@axisV"; }))
        bad(path + ".refs names an axis as a mirrored line.");
    if (dimension) checkValue(*dimension, path);
    else if (std::get<protocol::GeometricConstraint>(constraint).sidesExpression) bad(path + " has a formula; a sketch on a sheet has none.");
}

// The lists only a sketch of the timeline has.
void checkLists(const protocol::SketchData& s, const std::string& path) {
    for (const auto& [name, there] : {std::pair{"forms", s.forms.has_value()}, {"shapeCounts", s.shapeCounts.has_value()}, {"steps", s.steps.has_value()},
                                      {"ellipses", s.ellipses.has_value()}, {"ellipseArcs", s.ellipseArcs.has_value()}, {"splines", s.splines.has_value()},
                                      {"conics", s.conics.has_value()}, {"texts", s.texts.has_value()}, {"patterns", s.patterns.has_value()}})
        if (there) bad(path + "." + name + ": a sketch on a sheet does not have this list.");
}

} // namespace

void checkSheetSketch(const protocol::DrawingSheetSketch& x, const std::string& path) {
    const protocol::SketchData& s = x.sketch;
    const std::string in = path + ".sketch";
    checkLists(s, in);
    const std::size_t count = s.points.size() + s.lines.size() + s.circles.size() + (s.arcs ? s.arcs->size() : 0);
    if (count > protocol::kMaxDrawingSketchGeometry)
        bad(in + " has " + std::to_string(count) + " points and curves; on a sheet it has at most " + std::to_string(protocol::kMaxDrawingSketchGeometry) + ".");
    if (s.constraints.size() > protocol::kMaxDrawingSketchConstraints)
        bad(in + ".constraints holds " + std::to_string(s.constraints.size()) + " entries; on a sheet a sketch has at most " + std::to_string(protocol::kMaxDrawingSketchConstraints) + ".");
    if (s.points.empty()) bad(in + ".points must not be empty.");
    if (s.arcs && s.arcs->empty()) bad(in + ".arcs must not be empty.");
    if (x.refs && !x.view) bad(path + ".refs goes with a sketch on a view only.");

    Names names;
    if (x.refs) checkRefs(*x.refs, path + ".refs", names);
    std::set<std::string> ids;
    const auto claim = [&](const std::string& id, const std::string& where) {
        if (!isElementId(id)) bad(where + ".id is \"" + id + "\", which is no id of a part of a sketch.");
        if (!ids.insert(id).second) bad(where + ".id is \"" + id + "\", which another part of the sketch has already.");
    };
    const std::uint32_t most = x.view ? protocol::kMaxModelExtentMm : protocol::kMaxDrawingPaperMm;
    const double reach = static_cast<double>(most);
    std::map<std::string, const protocol::SketchPoint*> points;
    const auto onPoints = [&](const std::string& where, const std::vector<std::string>& used) {
        for (const std::string& id : used)
            if (!points.count(id)) bad(where + " uses the point \"" + id + "\", which the sketch does not have.");
        if (std::set<std::string>(used.begin(), used.end()).size() < used.size()) bad(where + " uses one point twice.");
    };
    for (std::size_t i = 0; i < s.points.size(); ++i) {
        const auto& p = s.points[i];
        const std::string where = at(in + ".points", i);
        claim(p.id, where);
        if (!(std::abs(p.x) <= reach && std::abs(p.y) <= reach)) bad(where + " lies more than " + std::to_string(most) + " mm away.");
        names.kinds.emplace(p.id, 'P');
        points.emplace(p.id, &p);
    }
    for (std::size_t i = 0; i < s.lines.size(); ++i) {
        const auto& l = s.lines[i];
        const std::string where = at(in + ".lines", i);
        claim(l.id, where);
        onPoints(where, {l.p1, l.p2});
        if (l.role && *l.role == "centerline" && !l.construction) bad(where + " is a centre line and no construction line.");
        names.kinds.emplace(l.id, 'L');
        names.ends.emplace(l.id, std::minmax(l.p1, l.p2));
    }
    for (std::size_t i = 0; i < s.circles.size(); ++i) {
        const auto& c = s.circles[i];
        const std::string where = at(in + ".circles", i);
        claim(c.id, where);
        onPoints(where, {c.center});
        if (!(c.radius > 0.0 && c.radius <= reach)) bad(where + ".radius is " + protocol::describeJson(c.radius) + "; it is above 0 and at most " + std::to_string(most) + " mm.");
        names.kinds.emplace(c.id, 'C');
        names.centres.emplace(c.id, c.center);
    }
    for (std::size_t i = 0; s.arcs && i < s.arcs->size(); ++i) {
        const auto& a = (*s.arcs)[i];
        const std::string where = at(in + ".arcs", i);
        claim(a.id, where);
        onPoints(where, {a.center, a.start, a.end});
        const auto &centre = *points.at(a.center), &start = *points.at(a.start);
        const double radius = std::hypot(start.x - centre.x, start.y - centre.y);
        if (!(radius > 0.0 && radius <= kReach)) bad(where + " has the radius " + protocol::describeJson(radius) + "; it is above 0 and at most " + std::to_string(protocol::kMaxModelExtentMm) + " mm.");
        names.kinds.emplace(a.id, 'A');
        names.centres.emplace(a.id, a.center);
    }
    std::set<std::string> used;
    for (std::size_t i = 0; i < s.constraints.size(); ++i) {
        const std::string where = at(in + ".constraints", i);
        claim(std::visit([](const auto& c) { return c.id; }, s.constraints[i]), where);
        checkConstraint(s.constraints[i], where, names);
        std::visit([&](const auto& c) { used.insert(c.refs.begin(), c.refs.end()); }, s.constraints[i]);
    }
    if (!x.refs) return;
    for (std::size_t i = 0; i < x.refs->size(); ++i) {
        const std::string& id = (*x.refs)[i].id;
        const auto centre = names.centres.find(id);
        if (!used.count(id) && !(centre != names.centres.end() && used.count(centre->second))) bad(at(path + ".refs", i) + " is used by nothing in the sketch.");
    }
}

} // namespace hc::model
