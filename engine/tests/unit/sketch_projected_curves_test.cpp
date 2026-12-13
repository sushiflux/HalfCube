// Constraints directly on projected arcs, ellipses, ellipse arcs and splines: they are fixed curves of the solver (constants, no
// constraint kind of their own, solved together with everything else), so own geometry takes tangent, point on curve, concentric,
// equal and reference dimensions against them like against own curves. Through sketch.solve with hand-made projected geometry,
// and through model.sync on a face whose arc comes from a cylinder: a rebuild after the body changes keeps the constraints
// satisfied, and a lost arc leaves the constraint out with a warning.
#include "core/engine.hpp"
#include "generated/protocol.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <map>
#include <numbers>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

using namespace hc;

namespace {

class CaptureOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>* payload) override {
        (void)payload;
        replies.push_back(Json::parse(header));
    }
    std::vector<Json> replies;
};

class Client {
public:
    Client() : engine_(out_, EngineOptions{}) {
        call(Json{{"type", "hello"}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}});
    }
    Json call(Json msg) {
        msg["id"] = ++id_;
        engine_.receive(msg.dump(), {});
        while (engine_.runNext(false)) {
        }
        REQUIRE_FALSE(out_.replies.empty());
        return out_.replies.back();
    }
    Json sync(const Json& document) { return call(Json{{"type", "model.sync"}, {"revision", ++revision_}, {"document", document}, {"purpose", "commit"}}); }

private:
    CaptureOutput out_;
    Engine engine_;
    std::int64_t id_ = 0;
    std::int64_t revision_ = 0;
};

constexpr double kPi = std::numbers::pi;

Json mm(double v) { return Json{{"value", v}, {"unit", "mm"}}; }
Json point(const std::string& id, double x, double y) { return Json{{"id", id}, {"x", x}, {"y", y}}; }
Json line(const std::string& id, const std::string& a, const std::string& b) { return Json{{"id", id}, {"p1", a}, {"p2", b}, {"construction", false}}; }
Json circle(const std::string& id, const std::string& c, double r) { return Json{{"id", id}, {"center", c}, {"radius", r}, {"construction", false}}; }
Json constraint(const std::string& id, const std::string& kind, std::vector<std::string> refs) { return Json{{"id", id}, {"kind", kind}, {"refs", refs}}; }
Json dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, double value, bool driving = true) {
    return Json{{"id", id}, {"kind", kind}, {"refs", refs}, {"value", mm(value)}, {"driving", driving}, {"label", {{"x", 0.0}, {"y", 0.0}}}};
}
Json sketchOf(Json points, Json lines, Json circles, Json constraints) {
    return Json{{"points", std::move(points)}, {"lines", std::move(lines)}, {"circles", std::move(circles)}, {"constraints", std::move(constraints)}};
}
Json xyPlane() { return Json{{"kind", "originPlane"}, {"plane", "xy"}}; }

// Projected geometry in sketch coordinates:
//  - the arc @edge:A, radius 10 around @center:A (0, 0), counter-clockwise from (10, 0) to (0, 10);
//  - the ellipse @edge:E, radii 8 and 4 around @center:E (40, 0), major axis along u;
//  - the ellipse arc @edge:F, radii 6 and 3 around @center:F (0, -40), major axis along v, from (3, -40) to (0, -34);
//  - the cubic spline @edge:N (one Bezier span) from (40, -40) over (45, -30) and (55, -30) to (60, -40).
Json projectedGeometry() {
    Json g{{"points", Json::array({point("@center:A", 0, 0), point("@center:E", 40, 0), point("@center:F", 0, -40), point("@vertex:a1", 10, 0),
                                   point("@vertex:a2", 0, 10), point("@vertex:f1", 3, -40), point("@vertex:f2", 0, -34), point("@vertex:n1", 40, -40),
                                   point("@vertex:n2", 60, -40)})},
           {"lines", Json::array()},
           {"circles", Json::array()},
           {"arcs", Json::array({{{"id", "@edge:A"}, {"center", "@center:A"}, {"start", "@vertex:a1"}, {"end", "@vertex:a2"}, {"radius", 10.0}}})}};
    g["ellipses"] = Json::array({{{"id", "@edge:E"}, {"center", "@center:E"}, {"majorAxis", {{"x", 1.0}, {"y", 0.0}}}, {"majorRadius", 8.0}, {"minorRadius", 4.0}}});
    g["ellipseArcs"] = Json::array({{{"id", "@edge:F"},
                                     {"center", "@center:F"},
                                     {"start", "@vertex:f1"},
                                     {"end", "@vertex:f2"},
                                     {"majorAxis", {{"x", 0.0}, {"y", 1.0}}},
                                     {"majorRadius", 6.0},
                                     {"minorRadius", 3.0}}});
    g["splines"] = Json::array({{{"id", "@edge:N"},
                                 {"degree", 3},
                                 {"poles", Json::array({{{"x", 40.0}, {"y", -40.0}}, {{"x", 45.0}, {"y", -30.0}}, {{"x", 55.0}, {"y", -30.0}}, {{"x", 60.0}, {"y", -40.0}}})},
                                 {"knots", Json::array({0.0, 1.0})},
                                 {"mults", Json::array({4, 4})},
                                 {"start", "@vertex:n1"},
                                 {"end", "@vertex:n2"}}});
    return g;
}

Json solve(Client& c, const Json& sketch, const Json& projected) {
    const Json r = c.call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", xyPlane()}, {"projected", projected}, {"diagnose", true}});
    INFO(r.dump());
    REQUIRE(r["type"] == "sketchSolveResult");
    return r;
}

std::pair<double, double> at(const Json& solved, std::string_view id) {
    for (const Json& p : solved["points"])
        if (p["id"] == std::string(id)) return {p["x"].get<double>(), p["y"].get<double>()};
    FAIL("no solved point " << id);
    return {0.0, 0.0};
}

double radiusOf(const Json& solved, std::string_view id) {
    for (const Json& c : solved["circles"])
        if (c["id"] == std::string(id)) return c["radius"].get<double>();
    FAIL("no solved circle " << id);
    return 0.0;
}

// Distance of (px, py) from the infinite line through a and b.
double lineDistance(std::pair<double, double> a, std::pair<double, double> b, double px, double py) {
    const double dx = b.first - a.first, dy = b.second - a.second;
    return std::abs(dx * (py - a.second) - dy * (px - a.first)) / std::hypot(dx, dy);
}

// The ellipse residual: half the sum of the focal distances minus the major radius.
double ellipseResidual(double cx, double cy, double ux, double uy, double a, double b, double px, double py) {
    const double f = std::sqrt(a * a - b * b);
    return 0.5 * (std::hypot(px - cx - f * ux, py - cy - f * uy) + std::hypot(px - cx + f * ux, py - cy + f * uy)) - a;
}

// The nearest distance of (px, py) from the Bezier spline of projectedGeometry (dense sampling, then a local refinement).
double splineDistance(double px, double py) {
    const auto value = [](double t) {
        const double s = 1.0 - t;
        const double b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t;
        return std::pair<double, double>{b0 * 40 + b1 * 45 + b2 * 55 + b3 * 60, b0 * -40 + b1 * -30 + b2 * -30 + b3 * -40};
    };
    double best = 1e9, bestT = 0.0;
    for (int i = 0; i <= 20000; ++i) {
        const double t = i / 20000.0;
        const auto [x, y] = value(t);
        if (const double d = std::hypot(x - px, y - py); d < best) best = d, bestT = t;
    }
    for (double step = 1.0 / 20000.0; step > 1e-14; step *= 0.5)
        for (const double t : {bestT - step, bestT + step}) {
            if (t < 0.0 || t > 1.0) continue;
            const auto [x, y] = value(t);
            if (const double d = std::hypot(x - px, y - py); d < best) best = d, bestT = t;
        }
    return best;
}

} // namespace

TEST_CASE("projected curves: a line tangent to a projected arc, a circle concentric and equal to it, a point on it") {
    Client c;
    const Json g = projectedGeometry();
    const Json sketch = sketchOf(Json::array({point("p1", -5, 13), point("p2", 20, 12), point("q1", 3, 2), point("q2", 12, 5), point("q3", 6, 9)}),
                                 Json::array({line("l1", "p1", "p2")}), Json::array({circle("c1", "q1", 4)}),
                                 Json::array({constraint("k1", "tangent", {"l1", "@edge:A"}), constraint("k2", "horizontal", {"l1"}),
                                              constraint("k3", "concentric", {"c1", "@edge:A"}), constraint("k4", "equal", {"c1", "@edge:A"}),
                                              constraint("k5", "pointOnCurve", {"q2", "@edge:A"}), constraint("k6", "midpoint", {"q3", "@edge:A"}),
                                              dimension("d1", "radius", {"@edge:A"}, 1.0, false)}));
    const Json r = solve(c, sketch, g);
    CHECK(r["status"] == "solved");
    CHECK_FALSE(r.contains("problem"));
    // The tangent line runs at the arc's radius from its centre: horizontal, so y = 10 (the nearer of +-10).
    CHECK(at(r, "p1").second == doctest::Approx(10.0).epsilon(1e-9));
    CHECK(at(r, "p2").second == doctest::Approx(10.0).epsilon(1e-9));
    CHECK(lineDistance(at(r, "p1"), at(r, "p2"), 0.0, 0.0) == doctest::Approx(10.0).epsilon(1e-9));
    // Concentric and equal: the circle's centre on the arc's centre, its radius the arc's.
    CHECK(std::abs(at(r, "q1").first) <= 1e-9);
    CHECK(std::abs(at(r, "q1").second) <= 1e-9);
    CHECK(radiusOf(r, "c1") == doctest::Approx(10.0).epsilon(1e-9));
    const auto [qx, qy] = at(r, "q2");
    CHECK(std::hypot(qx, qy) == doctest::Approx(10.0).epsilon(1e-9));
    // The middle of the quarter arc: at 45 degrees.
    CHECK(at(r, "q3").first == doctest::Approx(10.0 / std::sqrt(2.0)).epsilon(1e-9));
    CHECK(at(r, "q3").second == doctest::Approx(10.0 / std::sqrt(2.0)).epsilon(1e-9));
    // The reference radius of the projected arc is measured, never solved for.
    CHECK(r["reference"]["d1"].get<double>() == doctest::Approx(10.0).epsilon(1e-12));
    // Projected geometry never comes back as solved geometry, and every own constraint holds.
    for (const Json& p : r["points"]) CHECK(p["id"].get<std::string>().front() != '@');
    for (const char* k : {"k1", "k2", "k3", "k4", "k5", "k6"}) CHECK(r["constraints"][k] == "ok");
}

TEST_CASE("projected curves: an own arc equal to and tangent with a projected arc, and the arc's end as a joint") {
    Client c;
    const Json g = projectedGeometry();
    // An own arc from the projected arc's end (0, 10) on: tangent there (a joint, the shared point by coincident) and of the same radius.
    Json sketch = sketchOf(Json::array({point("r0", 2, 22), point("r1", 0.5, 10.5), point("r2", 9, 18)}), Json::array(), Json::array(),
                           Json::array({constraint("k1", "coincident", {"r1", "@vertex:a2"}), constraint("k2", "tangent", {"@edge:A", "x1"}),
                                        constraint("k3", "equal", {"x1", "@edge:A"})}));
    sketch["arcs"] = Json::array({{{"id", "x1"}, {"center", "r0"}, {"start", "r2"}, {"end", "r1"}, {"construction", false}}});
    const Json r = solve(c, sketch, g);
    CHECK(r["status"] == "solved");
    // Tangent at (0, 10) with radius 10: the centre lies on the line through both centres, at (0, 20) (outside) or (0, 0) (inside, the
    // same circle, which the start position does not lead to).
    const auto [cx, cy] = at(r, "r0");
    CHECK(std::abs(cx) <= 1e-7);
    CHECK(cy == doctest::Approx(20.0).epsilon(1e-9));
    const auto [sx, sy] = at(r, "r2");
    CHECK(std::hypot(sx - cx, sy - cy) == doctest::Approx(10.0).epsilon(1e-9));
}

TEST_CASE("projected curves: a point on a projected ellipse, ellipse arc and spline, a line tangent to the ellipse and at the spline's end") {
    Client c;
    const Json g = projectedGeometry();
    const Json sketch =
        sketchOf(Json::array({point("q1", 50, 3), point("q2", 4, -37), point("q3", 50, -31), point("p1", 30, 5), point("p2", 50, 5.5), point("p3", 40.2, -40.1),
                              point("p4", 43, -33), point("q4", 37, 2)}),
                 Json::array({line("l1", "p1", "p2"), line("l2", "p3", "p4")}), Json::array({circle("c1", "q4", 2)}),
                 Json::array({constraint("k1", "pointOnCurve", {"q1", "@edge:E"}), constraint("k2", "pointOnCurve", {"q2", "@edge:F"}),
                              constraint("k3", "pointOnCurve", {"q3", "@edge:N"}), constraint("k4", "tangent", {"l1", "@edge:E"}), constraint("k5", "horizontal", {"l1"}),
                              constraint("k6", "coincident", {"p3", "@vertex:n1"}), constraint("k7", "tangent", {"l2", "@edge:N"}),
                              constraint("k8", "concentric", {"c1", "@edge:E"}), dimension("d1", "majorRadius", {"@edge:E"}, 1.0, false),
                              dimension("d2", "minorRadius", {"@edge:F"}, 1.0, false)}));
    const Json r = solve(c, sketch, g);
    CHECK(r["status"] == "solved");
    CHECK_FALSE(r.contains("problem"));
    for (const char* k : {"k1", "k2", "k3", "k4", "k5", "k6", "k7", "k8"}) CHECK(r["constraints"][k] == "ok");
    // Concentric with the ellipse; its radii measured as reference dimensions.
    CHECK(at(r, "q4").first == doctest::Approx(40.0).epsilon(1e-9));
    CHECK(std::abs(at(r, "q4").second) <= 1e-9);
    CHECK(r["reference"]["d1"].get<double>() == doctest::Approx(8.0).epsilon(1e-12));
    CHECK(r["reference"]["d2"].get<double>() == doctest::Approx(3.0).epsilon(1e-12));
    const auto [x1, y1] = at(r, "q1");
    CHECK(std::abs(ellipseResidual(40, 0, 1, 0, 8, 4, x1, y1)) <= 1e-9);
    const auto [x2, y2] = at(r, "q2");
    CHECK(std::abs(ellipseResidual(0, -40, 0, 1, 6, 3, x2, y2)) <= 1e-9);
    const auto [x3, y3] = at(r, "q3");
    CHECK(splineDistance(x3, y3) <= 1e-8);
    // Horizontal and tangent to the ellipse (radii 8 along u, 4 along v): y = 4, the nearer side.
    CHECK(at(r, "p1").second == doctest::Approx(4.0).epsilon(1e-9));
    CHECK(at(r, "p2").second == doctest::Approx(4.0).epsilon(1e-9));
    // At the spline's start (40, -40) the line runs along its first leg, towards (45, -30).
    const auto [ax, ay] = at(r, "p3");
    const auto [bx, by] = at(r, "p4");
    CHECK(std::abs(ax - 40.0) <= 1e-9);
    CHECK(std::abs(ay + 40.0) <= 1e-9);
    CHECK(std::abs((bx - ax) * 10.0 - (by - ay) * 5.0) / std::hypot(bx - ax, by - ay) <= 1e-8);
}

TEST_CASE("projected curves: a rational spline and an ellipse whose radii nearly meet stay out of the solver; their constraints are lost") {
    Client c;
    Json g = projectedGeometry();
    g["splines"][0]["weights"] = Json::array({1.0, 2.0, 2.0, 1.0});
    g["ellipses"][0]["minorRadius"] = 8.0 - 1e-7;
    const Json sketch = sketchOf(Json::array({point("q1", 50, 3), point("q3", 50, -31), point("q4", 12, 5)}), Json::array(), Json::array(),
                                 Json::array({constraint("k1", "pointOnCurve", {"q1", "@edge:E"}), constraint("k3", "pointOnCurve", {"q3", "@edge:N"}),
                                              constraint("k4", "pointOnCurve", {"q4", "@edge:A"})}));
    const Json r = solve(c, sketch, g);
    // Solved without them, named as lost (a warning, never a broken sketch); the arc still takes its constraint.
    CHECK(r["status"] == "solved");
    REQUIRE(r.contains("problem"));
    CHECK(r["problem"]["code"] == "projected_lost");
    CHECK(r["problem"]["refs"] == Json::array({"k1", "k3", "@edge:E", "@edge:N"}));
    CHECK(r["constraints"]["k1"] == "lost");
    CHECK(r["constraints"]["k3"] == "lost");
    CHECK(r["constraints"]["k4"] == "ok");
    const auto [x, y] = at(r, "q4");
    CHECK(std::hypot(x, y) == doctest::Approx(10.0).epsilon(1e-9));
}

TEST_CASE("projected curves: a driving dimension or constraint on projected curves alone is refused, a reference dimension measures") {
    Client c;
    const Json g = projectedGeometry();
    const Json driving = sketchOf(Json::array(), Json::array(), Json::array(), Json::array({dimension("d1", "radius", {"@edge:A"}, 12.0)}));
    const Json refused = c.call(Json{{"type", "sketch.solve"}, {"sketch", driving}, {"plane", xyPlane()}, {"projected", g}});
    INFO(refused.dump());
    CHECK(refused["type"] == "error");
    CHECK(refused["message"].get<std::string>().find("refers only to fixed references") != std::string::npos);
    const Json reference = sketchOf(Json::array(), Json::array(), Json::array(),
                                    Json::array({dimension("d1", "radius", {"@edge:A"}, 1.0, false), dimension("d2", "diameter", {"@edge:A"}, 1.0, false)}));
    const Json r = solve(c, reference, g);
    CHECK(r["reference"]["d1"].get<double>() == doctest::Approx(10.0).epsilon(1e-12));
    CHECK(r["reference"]["d2"].get<double>() == doctest::Approx(20.0).epsilon(1e-12));
}

TEST_CASE("projected curves: projected curves no constraint names leave the solution of the own geometry exactly as without them") {
    // The unknowns keep their order in the parameter block, so an under-determined sketch lands on the same values to the last bit.
    Client c;
    Json sketch = sketchOf(Json::array({point("p1", 1, 2), point("p2", 30, 7), point("p3", 25, 30), point("r0", 10, 10), point("r1", 15, 10), point("r2", 10, 15)}),
                           Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3")}), Json::array(),
                           Json::array({constraint("k1", "coincident", {"p1", "@vertex:a1"}), dimension("d1", "distance", {"l1"}, 25.0),
                                        constraint("k2", "perpendicular", {"l1", "l2"}), constraint("k3", "coincident", {"r1", "p2"})}));
    sketch["arcs"] = Json::array({{{"id", "x1"}, {"center", "r0"}, {"start", "r1"}, {"end", "r2"}, {"construction", false}}});
    Json onlyPoints = projectedGeometry();
    onlyPoints["arcs"] = Json::array();
    onlyPoints.erase("ellipses");
    onlyPoints.erase("ellipseArcs");
    onlyPoints.erase("splines");
    const Json without = solve(c, sketch, onlyPoints);
    const Json with = solve(c, sketch, projectedGeometry());
    REQUIRE(without["status"] == "solved");
    REQUIRE(with["status"] == "solved");
    CHECK(with["points"] == without["points"]);
    CHECK(with["dof"] == without["dof"]);
}

namespace {

Json body(const std::string& id, const std::string& createdBy) { return Json{{"id", id}, {"name", id}, {"createdBy", createdBy}, {"visible", true}}; }

Json originSketch(const std::string& id, const Json& sketch) {
    return Json{{"id", id}, {"type", "sketch"}, {"name", id}, {"component", "root"}, {"visible", true}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"sketch", sketch}};
}

Json faceSketch(const std::string& id, const std::string& face, const Json& sketch) {
    return Json{{"id", id},
                {"type", "sketch"},
                {"name", id},
                {"component", "root"},
                {"visible", true},
                {"plane", {{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", face}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}}},
                {"sketch", sketch}};
}

Json extrude(const std::string& id, const std::string& sketch, const std::string& region, double distance, const std::string& operation) {
    return Json{{"id", id},      {"type", "extrude"}, {"name", id},       {"component", "root"},   {"profile", {{"sketch", sketch}, {"region", region}}},
                {"extent", "oneSide"}, {"distance", mm(distance)}, {"operation", operation}, {"body", "b1"}};
}

// A fully determined rectangle 60 x 40 with its corner at the origin (the box), and a circle of radius r around the fixed (60, 40).
Json rectangle() {
    return sketchOf(Json::array({point("p1", 0, 0), point("p2", 60, 0), point("p3", 60, 40), point("p4", 0, 40)}),
                    Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")}), Json::array(),
                    Json::array({constraint("k1", "horizontal", {"l1"}), constraint("k2", "horizontal", {"l3"}), constraint("k3", "vertical", {"l2"}),
                                 constraint("k4", "vertical", {"l4"}), dimension("d1", "distance", {"l1"}, 60.0), dimension("d2", "distance", {"l2"}, 40.0),
                                 constraint("k5", "coincident", {"p1", "@origin"})}));
}
Json cornerDisc(double r) {
    return sketchOf(Json::array({point("q1", 60, 40)}), Json::array(), Json::array({circle("c1", "q1", r)}),
                    Json::array({constraint("k10", "fix", {"q1"}), dimension("d10", "radius", {"c1"}, r)}));
}

// The box 60 x 40 x 10 notched at the corner (60, 40) by a cylinder of radius r (joined, 20 high), and the sketch f5 on its top face.
Json notchedBox(double r, const Json& sketch, bool withCylinder = true) {
    Json timeline = Json::array({originSketch("f1", rectangle()), extrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody")});
    if (withCylinder) {
        timeline.push_back(originSketch("f3", cornerDisc(r)));
        timeline.push_back(extrude("f4", "f3", "c1", 20, "join"));
    }
    timeline.push_back(faceSketch("f5", "f2:end", sketch));
    return Json{{"format", 1},
                {"documentId", "doc-projected-curves"},
                {"settings", {{"lengthUnit", "mm"}}},
                {"nextId", 100},
                {"parameters", Json::array()},
                {"components", Json::array({{{"id", "root"}, {"name", "Teil"}, {"bodies", Json::array({body("b1", "f2")})}}})},
                {"timeline", timeline}};
}

const Json& stepOf(const Json& r, std::string_view id) {
    for (const Json& s : r["steps"])
        if (s["featureId"] == std::string(id)) return s;
    FAIL("no step " << id);
    return r;
}

} // namespace

TEST_CASE("projected curves through model.sync: constraints on the face's arc hold after the body changes, and a lost arc is a warning") {
    Client c;
    // The top face's outline has the quarter arc of the cylinder around (60, 40). Own geometry: a circle concentric with it with half
    // its radius, and a horizontal line tangent to it.
    const Json first = c.sync(notchedBox(10, sketchOf(Json::array(), Json::array(), Json::array(), Json::array())));
    const Json& p0 = stepOf(first, "f5")["projected"];
    REQUIRE(p0["arcs"].size() == 1);
    const std::string arc = p0["arcs"][0]["id"].get<std::string>();
    // Ids unique in the whole document (the box and the cylinder use p1 ... p4, q1, c1, k1 ... k10, d1, d2, d10).
    const Json sketch = sketchOf(Json::array({point("g1", 50, 30), point("g2", 20, 26), point("g3", 45, 27)}), Json::array({line("m9", "g2", "g3")}),
                                 Json::array({circle("c9", "g1", 3)}),
                                 Json::array({constraint("k91", "concentric", {"c9", arc}), constraint("k92", "tangent", {"m9", arc}), constraint("k93", "horizontal", {"m9"}),
                                              dimension("d91", "radius", {arc}, 1.0, false)}));
    for (const double r : {10.0, 12.5, 7.0}) {
        INFO("cylinder radius " << r);
        const Json doc = notchedBox(r, sketch);
        const Json res = c.sync(doc);
        INFO(res.dump().substr(0, 1500));
        REQUIRE(res["type"] == "modelResult");
        const Json& s = stepOf(res, "f5");
        INFO(s.dump());
        CHECK(s["state"] == "ok");
        REQUIRE(s["projected"]["arcs"].size() == 1);
        CHECK(s["projected"]["arcs"][0]["id"] == arc);  // the arc keeps its name: the constraints follow it
        // The solved own geometry follows the new arc.
        const Json solved = c.call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", doc["timeline"][4]["plane"]}, {"frame", s["frame"]},
                                        {"projected", s["projected"]}, {"diagnose", true}});
        INFO(solved.dump());
        REQUIRE(solved["type"] == "sketchSolveResult");
        CHECK(solved["status"] == "solved");
        CHECK(at(solved, "g1").first == doctest::Approx(60.0).epsilon(1e-9));
        CHECK(at(solved, "g1").second == doctest::Approx(40.0).epsilon(1e-9));
        CHECK(at(solved, "g2").second == doctest::Approx(40.0 - r).epsilon(1e-9));
        CHECK(solved["reference"]["d91"].get<double>() == doctest::Approx(r).epsilon(1e-9));
    }
    // Without the cylinder the face has no arc: the constraints on it are left out and named, the sketch still solves.
    const Json lost = c.sync(notchedBox(10, sketch, false));
    REQUIRE(lost["type"] == "modelResult");
    const Json& s = stepOf(lost, "f5");
    INFO(s.dump());
    CHECK(s["state"] == "warning");
    CHECK(s["problem"]["code"] == "projected_lost");
    CHECK(s["problem"]["refs"] == Json::array({"k91", "k92", "d91", arc}));
}
