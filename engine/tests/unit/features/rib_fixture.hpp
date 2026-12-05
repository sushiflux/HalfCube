// Documents and readers shared by the tests of the rib and the web (rib_test.cpp, rib_naming_test.cpp): an L bracket and a U channel
// as the model, sketches of lines and arcs on the xz plane, the rib and web steps, and a few exact areas to compare volumes with.
#pragma once

#include "features/naming_fixture.hpp"
#include "timeline_support.hpp"

#include <cmath>
#include <numbers>
#include <string>
#include <utility>
#include <vector>

namespace hc::testing::ribfx {

using namespace hc::testing;
using namespace hc::testing::naming;

inline constexpr double kBracket = (60.0 * 5.0 + 5.0 * 55.0) * 20.0;  // floor 60 x 5 and wall 5 x 55 on it, 20 deep in y (-10 to 10)
inline constexpr double kThickness = 3.0;
inline constexpr double kPi = std::numbers::pi;

// ------------------------------------------------------------------------------------------------ documents

inline Json fixedPoints(const std::vector<std::pair<std::string, std::pair<double, double>>>& points, Json& list) {
    Json constraints = Json::array();
    for (const auto& [id, at] : points) {
        list.push_back(point(id, at.first, at.second));
        constraints.push_back(constraint("k" + id, "fix", {id}));
    }
    return constraints;
}

// A sketch on the xz origin plane (u = +X, v = +Z, normal -Y) of one line l1 from (x0, z0) to (x1, z1).
inline Json lineSketch(const std::string& id, double x0, double z0, double x1, double z1, const std::string& prefix = "") {
    Json points = Json::array();
    Json constraints = fixedPoints({{prefix + "p1", {x0, z0}}, {prefix + "p2", {x1, z1}}}, points);
    return sketchStep(id, Json{{"points", points}, {"lines", Json::array({line(prefix + "l1", prefix + "p1", prefix + "p2")})}, {"circles", Json::array()}, {"constraints", constraints}}, "xz");
}

// Two lines l1 and l2 (a web or a chain: l2 starts where l1 ends when given so).
inline Json twoLines(const std::string& id, std::pair<double, double> a, std::pair<double, double> b, std::pair<double, double> c, std::pair<double, double> d) {
    Json points = Json::array();
    Json constraints = fixedPoints({{"p1", a}, {"p2", b}, {"p3", c}, {"p4", d}}, points);
    return sketchStep(id,
                      Json{{"points", points}, {"lines", Json::array({line("l1", "p1", "p2"), line("l2", "p3", "p4")})}, {"circles", Json::array()}, {"constraints", constraints}},
                      "xz");
}

// An arc a1 about (cx, cz) counter-clockwise from the start to the end point, on the xz plane.
inline Json arcSketch(const std::string& id, std::pair<double, double> centre, std::pair<double, double> start, std::pair<double, double> end) {
    Json points = Json::array();
    Json constraints = fixedPoints({{"pc", centre}, {"pa", start}}, points);
    // The end point is given by its angle alone: fixing it too repeats the radius the start already fixes (sketch_redundant).
    points.push_back(point("pe", end.first, end.second));
    Json arcs = Json::array({Json{{"id", "a1"}, {"center", "pc"}, {"start", "pa"}, {"end", "pe"}, {"construction", false}}});
    return sketchStep(id, Json{{"points", points}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", constraints}, {"arcs", arcs}}, "xz");
}

inline Json curveRef(const std::string& sketch, const std::string& curve) { return Json{{"kind", "sketchCurve"}, {"sketch", sketch}, {"curve", curve}}; }

inline Json wallStep(const std::string& id, const std::string& type, const std::string& sketch, const std::vector<std::string>& curves, double thickness, const std::string& side,
              const std::string& direction, double depth = 0.0, const std::string& body = "b1") {
    Json refs = Json::array();
    for (const std::string& c : curves) refs.push_back(curveRef(sketch, c));
    Json s{{"id", id},         {"type", type},        {"name", id},         {"component", "root"}, {"curves", refs},
           {"thickness", mm(thickness)}, {"side", side}, {"direction", direction}, {"body", body}};
    if (depth > 0.0) s["depth"] = mm(depth);
    return s;
}
inline Json ribStep(const std::string& id, const std::string& sketch, const std::string& curve, double thickness = kThickness, const std::string& side = "symmetric",
             const std::string& direction = "inPlane", double depth = 0.0) {
    return wallStep(id, "rib", sketch, {curve}, thickness, side, direction, depth);
}

// The L bracket: the xz sketch f1 (floor 0..60 x 0..5, wall 0..5 x 0..60) extruded 20 symmetrically in y into b1 (f2).
inline Json bracketDocument(const Json& steps = Json::array()) {
    Json points = Json::array();
    Json constraints = fixedPoints({{"q1", {0, 0}}, {"q2", {60, 0}}, {"q3", {60, 5}}, {"q4", {5, 5}}, {"q5", {5, 60}}, {"q6", {0, 60}}}, points);
    Json lines = Json::array();
    for (int i = 1; i <= 6; ++i) lines.push_back(line("m" + std::to_string(i), "q" + std::to_string(i), "q" + std::to_string(i % 6 + 1)));
    Json extrude = profileExtrude("f2", "f1", "m1,m2,m3,m4,m5,m6", 20, "newBody", "b1");
    extrude["extent"] = "symmetric";
    Json timeline = Json::array({sketchStep("f1", Json{{"points", points}, {"lines", lines}, {"circles", Json::array()}, {"constraints", constraints}}, "xz"), extrude});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

// A U channel: the xz sketch f1 (base 60 x 5 with walls 5 thick up to z = 40, the gap x 5..55) extruded 20 symmetrically in y.
inline Json channelDocument(const Json& steps = Json::array()) {
    Json points = Json::array();
    Json constraints = fixedPoints({{"q1", {0, 0}}, {"q2", {60, 0}}, {"q3", {60, 40}}, {"q4", {55, 40}}, {"q5", {55, 5}}, {"q6", {5, 5}}, {"q7", {5, 40}}, {"q8", {0, 40}}},
                                   points);
    Json lines = Json::array();
    for (int i = 1; i <= 8; ++i) lines.push_back(line("m" + std::to_string(i), "q" + std::to_string(i), "q" + std::to_string(i % 8 + 1)));
    Json extrude = profileExtrude("f2", "f1", "m1,m2,m3,m4,m5,m6,m7,m8", 20, "newBody", "b1");
    extrude["extent"] = "symmetric";
    Json timeline = Json::array({sketchStep("f1", Json{{"points", points}, {"lines", lines}, {"circles", Json::array()}, {"constraints", constraints}}, "xz"), extrude});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

// A sketch on a body face whose up direction is +Z (the generic helper's up is +Y, which lies in the plane of a face looking along Y).
inline Json faceSketchUp(const std::string& id, const std::string& bodyId, const std::string& face, const Json& sketch, double ux, double uy, double uz) {
    Json s = faceSketchStep(id, bodyId, face, sketch);
    s["plane"]["up"] = Json{{"x", ux}, {"y", uy}, {"z", uz}};
    return s;
}

// ------------------------------------------------------------------------------------------------ reading

inline double added(const Reply& r, double before = kBracket) { return volumeOf(r, "b1") - before; }
inline std::string codeOf(const Reply& r, std::string_view step) { return problemOf(r, step); }

struct Spot {
    double x, z;
};
inline Spot circumcentre(Spot a, Spot b, Spot c) {
    const double d = 2.0 * (a.x * (b.z - c.z) + b.x * (c.z - a.z) + c.x * (a.z - b.z));
    const double a2 = a.x * a.x + a.z * a.z, b2 = b.x * b.x + b.z * b.z, c2 = c.x * c.x + c.z * c.z;
    return {(a2 * (b.z - c.z) + b2 * (c.z - a.z) + c2 * (a.z - b.z)) / d, (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d};
}

// The area of a polygon (shoelace).
inline double areaOf(const std::vector<Spot>& p) {
    double s = 0.0;
    for (std::size_t i = 0; i < p.size(); ++i) {
        const Spot& a = p[i];
        const Spot& b = p[(i + 1) % p.size()];
        s += a.x * b.z - b.x * a.z;
    }
    return std::abs(s) / 2.0;
}

// The points of a counter-clockwise arc about c from the angle t0 to t1.
inline void arcPoints(std::vector<Spot>& out, Spot c, double r, double t0, double t1, int n = 4000) {
    for (int i = 0; i <= n; ++i) {
        const double t = t0 + (t1 - t0) * i / n;
        out.push_back({c.x + r * std::cos(t), c.z + r * std::sin(t)});
    }
}


} // namespace hc::testing::ribfx
