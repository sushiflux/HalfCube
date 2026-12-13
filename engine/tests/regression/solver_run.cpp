// Catalogue cases to protocol sketches and back: the mapping of the catalogue's solver-neutral vocabulary onto the constraint
// kinds of sketch.solve, and the reading of the answer in the catalogue's terms (case ids, radians).
//
// Where the protocol says a thing differently, the converter adds helper elements and constraints and keeps the case's own ids for
// the answer:
//  - an element with fixed:true, and the constraint fix with coordinates: the protocol's fix holds a point where it is, so the
//    point starts at the coordinates and a fix constraint "fix/<point>" (not a constraint of the case, never named in an answer)
//    holds it.
//  - horizontal or vertical between two points: a construction line between them (no unknown, no profile) and the constraint on it.
//  - tangent_at and curvature name one point of each curve: a coincident constraint "<id>/1" between the two points, then the
//    constraint of the curves; the engine finds the joint through the coincidence.
//  - a rational B-spline of three poles (weights 1, w, 1) is a conic (rho = w / (1 + w)).
//  - tangent_at_knot (a line touching a spline at an inner knot) has no constraint of the protocol: the case is not run.
#include "solver_catalogue.hpp"

#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <numbers>
#include <set>
#include <sstream>
#include <stdexcept>

namespace hc::regression {

namespace {

constexpr double kRadPerDeg = std::numbers::pi / 180.0;

Json readJsonFile(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) throw std::runtime_error("cannot read " + path);
    std::stringstream ss;
    ss << in.rdbuf();
    return Json::parse(ss.str());
}

std::string str(const Json& j, const char* key) { return j.at(key).get<std::string>(); }

bool isDimension(const std::string& type) {
    static const std::set<std::string> kinds{"distance", "distance_point_line", "distance_x", "distance_y", "length", "angle", "angle_line", "radius", "diameter", "arc_length"};
    return kinds.count(type) > 0;
}

// The constraints of the protocol that one case constraint becomes, with the case id the answer maps each back to ("" = none).
struct Converted {
    Json sketch;
    std::map<std::string, std::string> owner;  // protocol constraint id -> case constraint id
    std::string unsupported;
};

Json quantity(double v, const char* unit) { return Json{{"value", v}, {"unit", unit}}; }

Json geometricConstraint(const std::string& id, const std::string& kind, std::vector<std::string> refs) {
    return Json{{"id", id}, {"kind", kind}, {"refs", std::move(refs)}};
}

Json dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, double value, const char* unit, bool driving) {
    return Json{{"id", id}, {"kind", kind}, {"refs", std::move(refs)}, {"value", quantity(value, unit)}, {"driving", driving}, {"label", {{"x", 0.0}, {"y", 0.0}}}};
}

Converted convert(const Json& caseDef, const EffectiveState& state, const Geometry* previous) {
    Converted out;
    Json points = Json::array(), lines = Json::array(), circles = Json::array(), arcs = Json::array(), splines = Json::array(), conics = Json::array(),
         constraints = Json::array();

    // Where each point starts: the geometry of the step before, else the case; a fixed point and a point under an enabled fix at the
    // place the case names.
    std::map<std::string, std::array<double, 2>> start;
    std::map<std::string, double> startRadius;
    for (const Json& e : caseDef.at("elements")) {
        const std::string id = str(e, "id");
        const std::string type = str(e, "type");
        if (type == "point") {
            start[id] = {e.at("x").get<double>(), e.at("y").get<double>()};
            if (previous && !e.value("fixed", false)) {
                const auto it = previous->points.find(id);
                if (it != previous->points.end()) start[id] = it->second;
            }
        } else if (type == "circle") {
            startRadius[id] = e.at("radius").get<double>();
            if (previous) {
                const auto it = previous->radii.find(id);
                if (it != previous->radii.end()) startRadius[id] = it->second;
            }
        }
    }
    for (const EffectiveConstraint& c : state)
        if (c.enabled && c.driving && c.def.at("type") == "fix") start[str(c.def, "point")] = {c.x.value_or(0.0), c.y.value_or(0.0)};

    std::set<std::string> fixedPoints;
    for (const Json& e : caseDef.at("elements")) {
        const std::string id = str(e, "id");
        const std::string type = str(e, "type");
        if (type == "point") {
            points.push_back(Json{{"id", id}, {"x", start[id][0]}, {"y", start[id][1]}});
            if (e.value("fixed", false)) fixedPoints.insert(id);
        } else if (type == "line") {
            lines.push_back(Json{{"id", id}, {"p1", str(e, "p1")}, {"p2", str(e, "p2")}, {"construction", false}});
        } else if (type == "circle") {
            circles.push_back(Json{{"id", id}, {"center", str(e, "center")}, {"radius", startRadius[id]}, {"construction", false}});
        } else if (type == "arc") {
            arcs.push_back(Json{{"id", id}, {"center", str(e, "center")}, {"start", str(e, "start")}, {"end", str(e, "end")}, {"construction", false}});
        } else if (type == "bspline") {
            const Json& weights = e.at("weights");
            const bool rational = std::any_of(weights.begin(), weights.end(), [](const Json& w) { return std::abs(w.get<double>() - 1.0) > 1e-12; });
            if (!rational) {
                Json mults = Json::array();
                for (const Json& m : e.at("mult")) mults.push_back(m.get<std::int64_t>());
                Json spline{{"id", id}, {"degree", e.at("degree")}, {"poles", e.at("poles")}, {"knots", e.at("knots")}, {"mults", mults}, {"construction", false}};
                if (e.value("periodic", false)) spline["periodic"] = true;
                splines.push_back(spline);
            } else if (e.at("poles").size() == 3 && e.at("degree") == 2 && !e.value("periodic", false)) {
                const double w = weights[1].get<double>();
                conics.push_back(Json{{"id", id}, {"start", e.at("poles")[0]}, {"apex", e.at("poles")[1]}, {"end", e.at("poles")[2]}, {"rho", {{"value", w / (1.0 + w)}}}, {"construction", false}});
            } else {
                out.unsupported = "the rational spline " + id + " is neither a plain B-spline nor a conic";
            }
        }
    }
    for (const std::string& id : fixedPoints) {
        const std::string fixId = "fix/" + id;
        constraints.push_back(geometricConstraint(fixId, "fix", {id}));
        out.owner[fixId] = "";
    }

    for (const EffectiveConstraint& c : state) {
        if (!c.enabled) continue;
        const Json& d = c.def;
        const std::string type = str(d, "type");
        const auto owned = [&](const std::string& id) { out.owner[id] = c.id; };
        const auto add = [&](Json j) {
            owned(str(j, "id"));
            constraints.push_back(std::move(j));
        };
        const auto helperId = [&](int n) { return c.id + "/" + std::to_string(n); };
        if (isDimension(type)) {
            const std::string id = c.id;
            if (type == "distance") add(dimension(id, "distance", {str(d, "p1"), str(d, "p2")}, c.value, "mm", c.driving));
            else if (type == "distance_point_line") add(dimension(id, "distance", {str(d, "point"), str(d, "line")}, c.value, "mm", c.driving));
            else if (type == "distance_x") add(dimension(id, "distanceX", {str(d, "p1"), str(d, "p2")}, c.value, "mm", c.driving));
            else if (type == "distance_y") add(dimension(id, "distanceY", {str(d, "p1"), str(d, "p2")}, c.value, "mm", c.driving));
            else if (type == "length") add(dimension(id, "distance", {str(d, "line")}, c.value, "mm", c.driving));
            else if (type == "angle") add(dimension(id, "angle", {str(d, "l1"), str(d, "l2")}, c.value / kRadPerDeg, "deg", c.driving));
            else if (type == "angle_line") add(dimension(id, "angle", {"@axisU", str(d, "line")}, c.value / kRadPerDeg, "deg", c.driving));
            else if (type == "radius") add(dimension(id, "radius", {str(d, "curve")}, c.value, "mm", c.driving));
            else if (type == "diameter") add(dimension(id, "diameter", {str(d, "curve")}, c.value, "mm", c.driving));
            else add(dimension(id, "arcLength", {str(d, "arc")}, c.value, "mm", c.driving));
            continue;
        }
        if (type == "horizontal" || type == "vertical") {
            std::string line;
            if (d.contains("line")) {
                line = str(d, "line");
            } else {
                // Two points: a construction line between them carries the constraint.
                line = "hv/" + c.id;
                lines.push_back(Json{{"id", line}, {"p1", str(d, "p1")}, {"p2", str(d, "p2")}, {"construction", true}});
            }
            add(geometricConstraint(c.id, type, {line}));
        } else if (type == "coincident") {
            add(geometricConstraint(c.id, "coincident", {str(d, "p1"), str(d, "p2")}));
        } else if (type == "point_on_curve") {
            add(geometricConstraint(c.id, "pointOnCurve", {str(d, "point"), str(d, "curve")}));
        } else if (type == "tangent") {
            add(geometricConstraint(c.id, "tangent", {str(d, "a"), str(d, "b")}));
        } else if (type == "tangent_at") {
            add(geometricConstraint(helperId(1), "coincident", {str(d, "p1"), str(d, "p2")}));
            add(geometricConstraint(c.id, "tangent", {str(d, "a"), str(d, "b")}));
        } else if (type == "curvature") {
            add(geometricConstraint(helperId(1), "coincident", {str(d, "p1"), str(d, "p2")}));
            add(geometricConstraint(c.id, "curvature", {str(d, "a"), str(d, "b")}));
        } else if (type == "equal") {
            add(geometricConstraint(c.id, "equal", {str(d, "a"), str(d, "b")}));
        } else if (type == "parallel" || type == "perpendicular") {
            add(geometricConstraint(c.id, type, {str(d, "l1"), str(d, "l2")}));
        } else if (type == "fix") {
            add(geometricConstraint(c.id, "fix", {str(d, "point")}));
        } else if (type == "midpoint") {
            add(geometricConstraint(c.id, "midpoint", {str(d, "point"), str(d, d.contains("line") ? "line" : "arc")}));
        } else if (type == "concentric") {
            add(geometricConstraint(c.id, "concentric", {str(d, "a"), str(d, "b")}));
        } else if (type == "collinear") {
            add(geometricConstraint(c.id, "collinear", {str(d, "l1"), str(d, "l2")}));
        } else if (type == "symmetric") {
            add(geometricConstraint(c.id, "symmetric", {str(d, "p1"), str(d, "p2"), str(d, d.contains("line") ? "line" : "center")}));
        } else if (type == "tangent_at_knot") {
            out.unsupported = "constraint " + c.id + " (tangent_at_knot): the protocol's tangent joins curves at their ends, not a line at an inner knot of a spline";
        } else {
            out.unsupported = "constraint " + c.id + " has the type " + type + ", which the converter does not know";
        }
    }
    out.sketch = Json{{"points", points}, {"lines", lines}, {"circles", circles}, {"constraints", constraints}};
    if (!arcs.empty()) out.sketch["arcs"] = arcs;
    if (!splines.empty()) out.sketch["splines"] = splines;
    if (!conics.empty()) out.sketch["conics"] = conics;
    return out;
}

Json listOf(const Json& j, const char* key) { return j.contains(key) ? j.at(key) : Json::array(); }

std::vector<std::string> mapIds(const Json& list, const Converted& conv) {
    std::vector<std::string> ids;
    if (!list.is_array()) return ids;
    for (const Json& j : list) {
        const std::string id = j.get<std::string>();
        const auto it = conv.owner.find(id);
        const std::string caseId = it == conv.owner.end() ? id : it->second;
        if (!caseId.empty() && std::find(ids.begin(), ids.end(), caseId) == ids.end()) ids.push_back(caseId);
    }
    return ids;
}

StepResult readAnswer(const Json& caseDef, const Converted& conv, const Json& answer, double wallMs) {
    StepResult r;
    r.wallMs = wallMs;
    if (answer.value("type", "") != "sketchSolveResult") {
        r.status = "Failed";
        r.engineStatus = "error";
        r.problem = answer.value("code", "error") + ": " + answer.value("message", "");
        return r;
    }
    r.engineStatus = answer.value("status", "");
    r.engineMs = answer.value("timeMs", 0.0);
    r.refused = r.engineStatus == "redundant";
    r.status = r.engineStatus == "solved" ? "Success" : r.refused ? "Converged" : "Failed";
    if (answer.contains("problem") && answer["problem"].is_object()) r.problem = answer["problem"].value("code", "");
    r.hasDof = answer.contains("dof");
    r.dof = answer.value("dof", 0);
    r.conflicting = mapIds(listOf(answer, "conflicting"), conv);
    r.redundant = mapIds(listOf(answer, "redundant"), conv);
    r.partiallyRedundant = mapIds(listOf(answer, "partiallyRedundant"), conv);
    for (const Json& p : listOf(answer, "points")) r.geometry.points[str(p, "id")] = {p.at("x").get<double>(), p.at("y").get<double>()};
    for (const Json& c : listOf(answer, "circles")) r.geometry.radii[str(c, "id")] = c.at("radius").get<double>();
    // An arc has no stored radius; the engine defines it as |start - centre|.
    for (const Json& e : caseDef.at("elements"))
        if (e.at("type") == "arc") {
            const auto c = r.geometry.points.at(str(e, "center")), s = r.geometry.points.at(str(e, "start"));
            r.geometry.radii[str(e, "id")] = std::hypot(s[0] - c[0], s[1] - c[1]);
        }
    // Reference dimensions: the engine reports angles in degrees, everything else in mm (a diameter as a diameter).
    if (answer.contains("reference") && answer["reference"].is_object())
        for (const auto& [id, value] : answer["reference"].items()) {
            const auto it = conv.owner.find(id);
            if (it == conv.owner.end()) continue;
            double v = value.get<double>();
            for (const Json& c : caseDef.at("constraints"))
                if (str(c, "id") == it->second && (c.at("type") == "angle" || c.at("type") == "angle_line")) v *= kRadPerDeg;
            r.driven[it->second] = v;
        }
    return r;
}

} // namespace

EffectiveState effectiveState(const Json& caseDef, std::size_t stepIndex) {
    EffectiveState state;
    for (const Json& c : caseDef.at("constraints")) {
        EffectiveConstraint e;
        e.id = str(c, "id");
        e.def = c;
        e.enabled = c.value("enabled", true);
        e.driving = c.value("driving", true);
        e.value = c.value("value", 0.0);
        if (c.contains("x")) e.x = c["x"].get<double>();
        if (c.contains("y")) e.y = c["y"].get<double>();
        state.push_back(std::move(e));
    }
    const auto find = [&](const std::string& id) -> EffectiveConstraint& {
        for (EffectiveConstraint& e : state)
            if (e.id == id) return e;
        throw std::runtime_error("a step names the unknown constraint " + id);
    };
    if (!caseDef.contains("steps")) return state;
    const Json& steps = caseDef["steps"];
    for (std::size_t k = 1; k <= stepIndex && k <= steps.size(); ++k) {
        const Json& s = steps[k - 1];
        if (s.contains("disable"))
            for (const Json& id : s["disable"]) find(id.get<std::string>()).enabled = false;
        if (s.contains("enable"))
            for (const Json& id : s["enable"]) find(id.get<std::string>()).enabled = true;
        if (s.contains("set"))
            for (const auto& [id, v] : s["set"].items()) {
                EffectiveConstraint& e = find(id);
                if (v.is_number()) {
                    e.value = v.get<double>();
                } else {
                    if (v.contains("value")) e.value = v["value"].get<double>();
                    if (v.contains("x")) e.x = v["x"].get<double>();
                    if (v.contains("y")) e.y = v["y"].get<double>();
                }
            }
    }
    return state;
}

std::vector<Json> loadCatalogue(const std::string& dir) {
    const Json doc = readJsonFile(dir + "/cases.json");
    std::vector<Json> cases;
    for (const Json& c : doc.at("cases")) {
        if (c.contains("file")) {
            Json full = readJsonFile(dir + "/" + str(c, "file"));
            full["id"] = c["id"];
            cases.push_back(std::move(full));
        } else {
            cases.push_back(c);
        }
    }
    return cases;
}

Json initialSketch(const Json& caseDef) {
    const Converted conv = convert(caseDef, effectiveState(caseDef, 0), nullptr);
    if (!conv.unsupported.empty()) throw std::runtime_error(conv.unsupported);
    return conv.sketch;
}

CaseResult runCase(Harness& harness, const Json& caseDef) {
    CaseResult result;
    const std::size_t stepCount = caseDef.contains("steps") ? caseDef["steps"].size() : 0;
    for (std::size_t k = 0; k <= stepCount; ++k) {
        const EffectiveState state = effectiveState(caseDef, k);
        const Geometry* previous = k > 0 ? &result.steps[k - 1].geometry : nullptr;
        const Converted conv = convert(caseDef, state, previous);
        if (!conv.unsupported.empty()) {
            result.unsupported = conv.unsupported;
            result.steps.clear();
            return result;
        }
        Json drag;
        if (k > 0 && caseDef["steps"][k - 1].contains("drag")) {
            const Json& d = caseDef["steps"][k - 1]["drag"];
            drag = Json{{"points", Json::array({Json{{"id", d.at("point")}, {"x", d.at("x")}, {"y", d.at("y")}}})}};
        }
        const Json answer = harness.solve(conv.sketch, drag);
        // Debugging aid: HC_SOLVER_DUMP=<case id> prints every request and answer of that case.
        if (const char* dump = std::getenv("HC_SOLVER_DUMP"); dump && str(caseDef, "id") == dump)
            std::cerr << "step " << k << " request: " << conv.sketch.dump() << "\nstep " << k << " answer: " << answer.dump() << "\n";
        
        StepResult step = readAnswer(caseDef, conv, answer, harness.wallMs());
        result.totalEngineMs += step.engineMs;
        result.steps.push_back(std::move(step));
    }
    return result;
}

} // namespace hc::regression
