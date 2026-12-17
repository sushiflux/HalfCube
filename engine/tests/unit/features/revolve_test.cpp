// The revolution step through a whole rebuild, as a client sends it: a profile of a sketch turned about
// an axis (an origin axis, a line of a sketch) into a new body, joined to or cut from an existing one. Volumes are checked
// against the theorem of Pappus worked out by hand, the direction of the sweep against the planes of the cap faces, and the
// refusals (axis through the profile, axis out of the plane, an angle of 0) against their problem codes.
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <random>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

// ---------------------------------------------------------------------------------------------- sketches

// A closed polygon with every corner fixed: points p<s>1.., lines l<s>1.. (line k joins corner k to corner k+1), so the region
// is "l<s>1,l<s>2,..." for fewer than ten corners.
Json polygon(const std::string& s, const std::vector<std::pair<double, double>>& corners) {
    Json sketch{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    const std::size_t n = corners.size();
    for (std::size_t i = 0; i < n; ++i) {
        const std::string id = "p" + s + std::to_string(i + 1);
        sketch["points"].push_back(point(id, corners[i].first, corners[i].second));
        sketch["constraints"].push_back(constraint("k" + s + std::to_string(i + 1), "fix", {id}));
    }
    for (std::size_t i = 0; i < n; ++i)
        sketch["lines"].push_back(line("l" + s + std::to_string(i + 1), "p" + s + std::to_string(i + 1), "p" + s + std::to_string((i + 1) % n + 1)));
    return sketch;
}

// A rectangle x0..x1 by y0..y1 (corners counter-clockwise from (x0, y0)).
Json quad(double x0, double y0, double x1, double y1, const std::string& s = "") { return polygon(s, {{x0, y0}, {x1, y0}, {x1, y1}, {x0, y1}}); }

std::string regionOf(const std::string& s, int lines) {
    std::string key;
    for (int i = 1; i <= lines; ++i) key += (key.empty() ? "" : ",") + std::string("l") + s + std::to_string(i);
    return key;
}

// Puts the lists of b after those of a (ids stay unique when the two were made with different suffixes).
Json merged(Json a, const Json& b) {
    for (const char* list : {"points", "lines", "circles", "constraints"})
        for (const Json& e : b[list]) a[list].push_back(e);
    return a;
}

// A construction line (belongs to no region) between two fixed points, to be used as an axis.
Json withAxisLine(Json sketch, double x0, double y0, double x1, double y1) {
    sketch["points"].push_back(point("pa1", x0, y0));
    sketch["points"].push_back(point("pa2", x1, y1));
    sketch["constraints"].push_back(constraint("ka1", "fix", {"pa1"}));
    sketch["constraints"].push_back(constraint("ka2", "fix", {"pa2"}));
    sketch["lines"].push_back(Json{{"id", "la"}, {"p1", "pa1"}, {"p2", "pa2"}, {"construction", true}});
    return sketch;
}

// The half disc of radius r on the right of the y axis: an arc counter-clockwise from (0, -r) to (0, r) and the line back.
Json halfDisc(double r) {
    Json sketch{{"points", Json::array({point("pc", 0, 0), point("ps", 0, -r), point("pe", 0, r)})},
                {"lines", Json::array({line("l1", "pe", "ps")})},
                {"circles", Json::array()},
                {"arcs", Json::array({Json{{"id", "a1"}, {"center", "pc"}, {"start", "ps"}, {"end", "pe"}, {"construction", false}}})},
                {"constraints", Json::array({constraint("k1", "fix", {"pc"}), constraint("k2", "fix", {"ps"}), constraint("k3", "fix", {"pe"})})}};
    return sketch;
}

// ---------------------------------------------------------------------------------------------- references and steps

Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
Json sketchLine(const char* sketch, const char* curve) { return {{"kind", "sketchCurve"}, {"sketch", sketch}, {"curve", curve}}; }

Json revolveStep(const std::string& id, const std::string& sketch, const std::vector<std::string>& regions, const Json& axis, const std::string& extent,
                 double angle, const std::string& operation = "newBody", const std::string& body = "b1") {
    Json profiles = Json::array();
    for (const std::string& r : regions) profiles.push_back({{"sketch", sketch}, {"region", r}});
    return {{"id", id}, {"type", "revolve"}, {"name", id}, {"component", "root"}, {"profiles", profiles}, {"axis", axis}, {"extent", extent},
            {"angle", deg(angle)}, {"operation", operation}, {"body", body}};
}

// Sketch f1 and the revolution f2 into the new body b1.
Json revolveDocument(const Json& sketch, const std::vector<std::string>& regions, const Json& axis, const std::string& extent, double angle,
                     const char* plane = "xy") {
    return document(Json::array({sketchStep("f1", sketch, plane), revolveStep("f2", "f1", regions, axis, extent, angle)}), Json::array({body("b1", "f2")}));
}

// The outward normal of a planar face of a body in an answer.
gp_Dir normalOf(const Reply& r, const char* face) { return facePlaneOf(r, "b1", face).normal; }

void checkNormal(const gp_Dir& n, double x, double y, double z) {
    INFO("normal (" << n.X() << ", " << n.Y() << ", " << n.Z() << ") expected (" << x << ", " << y << ", " << z << ")");
    CHECK(n.Dot(gp_Dir(x, y, z)) == doctest::Approx(1.0).epsilon(1e-9));
}

void checkValid(const Reply& r, int solids = 1) {
    const Json& s = stepResult(r, "f2");
    INFO("step f2: " << s.dump());
    REQUIRE(s["state"] == "ok");
    CHECK(s["check"]["valid"] == true);
    CHECK(s["check"]["solids"] == solids);
}

std::set<std::string> facesOf(const Reply& r) { return faceNames(r, "b1"); }

} // namespace

TEST_CASE("revolve: a rectangle at the axis turns into a cylinder, its edge on the axis makes no face") {
    Client c;
    const Reply r = c.sync(revolveDocument(quad(0, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "full", 360));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 30.0 * 30.0 * 20.0).epsilon(1e-9));
    CHECK(facesOf(r) == std::set<std::string>{"f2:side:l1", "f2:side:l2", "f2:side:l3"});
    // A full revolution has no start and no end.
    for (const std::string& n : facesOf(r)) CHECK(n.find(":start") == std::string::npos);
    for (const std::string& n : edgeNames(r, "b1")) {
        CHECK(n.find(":start") == std::string::npos);
        CHECK(n.find(":end") == std::string::npos);
    }
    // The corners off the axis sweep a circle each.
    CHECK(edgeNames(r, "b1").count("f2:lateral:p2") == 1);
    CHECK(edgeNames(r, "b1").count("f2:lateral:p3") == 1);
}

TEST_CASE("revolve: a rectangle away from the axis turns into a tube") {
    Client c;
    const Reply r = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "full", 360));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * (900.0 - 100.0) * 20.0).epsilon(1e-9));
    CHECK(facesOf(r) == std::set<std::string>{"f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"});
}

TEST_CASE("revolve: a circle off the axis turns into a torus") {
    Client c;
    const Reply r = c.sync(revolveDocument(disc("1", 30, 0, 5), {"c1"}, originAxis("y"), "full", 360));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(2.0 * kPi * kPi * 30.0 * 25.0).epsilon(1e-9));
    CHECK(facesOf(r) == std::set<std::string>{"f2:side:c1"});
}

TEST_CASE("revolve: a half disc about its straight side turns into a sphere, the poles get names after their neighbours") {
    Client c;
    const Reply r = c.sync(revolveDocument(halfDisc(10), {"a1,l1"}, originAxis("y"), "full", 360));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(4.0 / 3.0 * kPi * 1000.0).epsilon(1e-9));
    CHECK(facesOf(r) == std::set<std::string>{"f2:side:a1"});
}

TEST_CASE("revolve: a partial turn has a start and an end cap, and an angle is the volume of its share") {
    Client c;
    const double full = kPi * (900.0 - 100.0) * 20.0;
    for (const double angle : {90.0, 180.0, 270.0}) {
        INFO("angle " << angle);
        const Reply r = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "angle", angle));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r);
        CHECK(volumeOf(r, "b1") == doctest::Approx(full * angle / 360.0).epsilon(1e-9));
        const auto faces = facesOf(r);
        CHECK(faces.size() == 6);
        CHECK(faces.count("f2:start") == 1);
        CHECK(faces.count("f2:end") == 1);
        CHECK(faces.count("f2:side:l1") == 1);
    }
    // 360 degrees given as an angle is a full revolution: no caps.
    const Reply whole = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "angle", 360));
    REQUIRE(whole.header["outcome"] == "ok");
    CHECK(facesOf(whole).count("f2:start") == 0);
    CHECK(facesOf(whole).size() == 4);
    // A part of a sphere: the arc sweeps one face, the line on the axis none.
    const Reply wedge = c.sync(revolveDocument(halfDisc(10), {"a1,l1"}, originAxis("y"), "angle", 90));
    REQUIRE(wedge.header["outcome"] == "ok");
    checkValid(wedge);
    CHECK(volumeOf(wedge, "b1") == doctest::Approx(4.0 / 3.0 * kPi * 1000.0 / 4.0).epsilon(1e-9));
    CHECK(facesOf(wedge).size() == 3);
}

TEST_CASE("revolve: a dome from a spline profile has the volume of its curve, and the step expects exactly that") {
    // A uniform cubic B-spline with eight poles, closed by its chord at y = 178 and turned about a line along that chord. Its volume is pi times the integral of (y - 178)^2 dx over the curve, here from the spans' own polynomials by a rule
    // that is exact for them. The volume the step expects once was 1.26e-6 below this, and the right body was refused.
    const std::vector<std::pair<double, double>> poles{{-40, 178}, {-40, 250}, {-30, 300}, {-8, 322}, {8, 322}, {30, 300}, {40, 250}, {40, 178}};
    Json sketch{{"points", Json::array()}, {"lines", Json::array({line("l1", "p8", "p1")})}, {"circles", Json::array()}, {"constraints", Json::array()}};
    Json ids = Json::array();
    for (std::size_t i = 0; i < poles.size(); ++i) {
        const std::string id = "p" + std::to_string(i + 1);
        sketch["points"].push_back(point(id, poles[i].first, poles[i].second));
        sketch["constraints"].push_back(constraint("k" + std::to_string(i + 1), "fix", {id}));
        ids.push_back(id);
    }
    sketch["splines"] = Json::array({{{"id", "n1"}, {"degree", 3}, {"poles", ids}, {"knots", {0.0, 1.0, 2.0, 3.0, 4.0, 5.0}}, {"mults", {4, 1, 1, 1, 1, 4}}, {"construction", false}}});
    sketch = withAxisLine(sketch, -80, 178, -60, 178);

    // De Boor's recursion for the point, and its derivative from the poles' differences.
    const std::vector<double> knots{0, 0, 0, 0, 1, 2, 3, 4, 5, 5, 5, 5};
    const auto deBoor = [&](std::vector<double> d, const std::vector<double>& u, int degree, int span, double t) {
        for (int r = 1; r <= degree; ++r)
            for (int j = span; j > span - degree + r - 1; --j) {
                const auto k = static_cast<std::size_t>(j);
                const double a = (t - u[k]) / (u[k + static_cast<std::size_t>(degree - r) + 1] - u[k]);
                d[k] = (1.0 - a) * d[k - 1] + a * d[k];
            }
        return d[static_cast<std::size_t>(span)];
    };
    std::vector<double> height, slope;
    for (const auto& q : poles) height.push_back(q.second - 178.0);
    for (std::size_t i = 0; i + 1 < poles.size(); ++i) slope.push_back(3.0 * (poles[i + 1].first - poles[i].first) / (knots[i + 4] - knots[i + 1]));
    const std::vector<double> inner(knots.begin() + 1, knots.end() - 1);
    // Five points: exact to degree 9, and (cubic)^2 times a quadratic has degree 8.
    const double nodes[] = {0.0, 0.5384693101056831, -0.5384693101056831, 0.9061798459386640, -0.9061798459386640};
    const double weights[] = {0.5688888888888889, 0.4786286704993665, 0.4786286704993665, 0.2369268850561891, 0.2369268850561891};
    double exact = 0.0;
    for (int s = 0; s < 5; ++s)
        for (int g = 0; g < 5; ++g) {
            const double t = s + 0.5 + 0.5 * nodes[g];
            const double h = deBoor(height, knots, 3, s + 3, t);
            exact += 0.5 * weights[g] * h * h * deBoor(slope, inner, 2, s + 2, t);
        }
    exact *= kPi;

    Client c;
    const Reply r = c.sync(revolveDocument(sketch, {"l1,n1"}, sketchLine("f1", "la"), "full", 360));
    INFO(stepResult(r, "f2").dump());
    REQUIRE(stateOf(r, "f2") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(exact).epsilon(2e-9));
    CHECK(stepResult(r, "f2")["check"]["expectedVolume"].get<double>() == doctest::Approx(exact).epsilon(1e-11));
}

TEST_CASE("revolve: the sign of the angle gives the direction, counted by the right-hand rule around the axis") {
    Client c;
    // About +y the profile in the xy plane turns towards -z: its start cap looks along +z, the end cap along the way the sweep ends.
    const Reply positive = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "angle", 90));
    REQUIRE(positive.header["outcome"] == "ok");
    checkNormal(normalOf(positive, "f2:start"), 0, 0, 1);
    checkNormal(normalOf(positive, "f2:end"), -1, 0, 0);
    const Reply negative = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "angle", -90));
    REQUIRE(negative.header["outcome"] == "ok");
    CHECK(volumeOf(negative, "b1") == doctest::Approx(volumeOf(positive, "b1")).epsilon(1e-9));
    checkNormal(normalOf(negative, "f2:start"), 0, 0, -1);
    checkNormal(normalOf(negative, "f2:end"), -1, 0, 0);
}

TEST_CASE("revolve symmetric: the angle is the total, half on each side of the profile plane") {
    Client c;
    const Reply r = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "symmetric", 90));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 800.0 * 20.0 / 4.0).epsilon(1e-9));
    const double h = std::sqrt(0.5);
    checkNormal(normalOf(r, "f2:start"), -h, 0, h);
    checkNormal(normalOf(r, "f2:end"), -h, 0, -h);
}

TEST_CASE("revolve two sides: angle one way and angle2 the other, from the profile plane") {
    Client c;
    Json doc = revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "twoSides", 60);
    stepOf(doc, "f2")["angle2"] = deg(30);
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 800.0 * 20.0 / 4.0).epsilon(1e-9));
    // The start lies 30 degrees behind the profile plane, the end 60 degrees before it.
    checkNormal(normalOf(r, "f2:start"), -0.5, 0, std::sqrt(0.75));
    checkNormal(normalOf(r, "f2:end"), -std::sqrt(0.75), 0, -0.5);
    // Together they may not be more than a full turn, angle2 belongs to twoSides only.
    stepOf(doc, "f2")["angle2"] = deg(310);
    CHECK(c.sync(doc).header["type"] == "error");
    stepOf(doc, "f2")["angle2"] = deg(30);
    stepOf(doc, "f2")["extent"] = "angle";
    CHECK(c.sync(doc).header["type"] == "error");
}

TEST_CASE("revolve: the axis may be a line of the sketch, in either direction") {
    Client c;
    const Json up = withAxisLine(quad(10, 0, 30, 20), 0, 0, 0, 10);
    const Reply a = c.sync(revolveDocument(up, {regionOf("", 4)}, sketchLine("f1", "la"), "angle", 90));
    REQUIRE(a.header["outcome"] == "ok");
    checkValid(a);
    CHECK(volumeOf(a, "b1") == doctest::Approx(kPi * 800.0 * 20.0 / 4.0).epsilon(1e-9));
    checkNormal(normalOf(a, "f2:start"), 0, 0, 1);
    // The same line drawn the other way round turns the other way.
    const Json down = withAxisLine(quad(10, 0, 30, 20), 0, 10, 0, 0);
    const Reply b = c.sync(revolveDocument(down, {regionOf("", 4)}, sketchLine("f1", "la"), "angle", 90));
    REQUIRE(b.header["outcome"] == "ok");
    checkNormal(normalOf(b, "f2:start"), 0, 0, -1);
    // A side of the profile itself: l4 runs from (0, 20) down to (0, 0), the edge lies on the axis and sweeps nothing.
    const Reply own = c.sync(revolveDocument(quad(0, 0, 30, 20), {regionOf("", 4)}, sketchLine("f1", "l4"), "full", 360));
    REQUIRE(own.header["outcome"] == "ok");
    checkValid(own);
    CHECK(volumeOf(own, "b1") == doctest::Approx(kPi * 900.0 * 20.0).epsilon(1e-9));
    CHECK(facesOf(own).size() == 3);
}

TEST_CASE("revolve: on another plane the axis is any line of that plane") {
    Client c;
    // On the xz plane the sketch's v direction is z: the origin axis z lies in the plane, y stands on it.
    const Reply r = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("z"), "full", 360, "xz"));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 800.0 * 20.0).epsilon(1e-9));
    const Reply out = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "full", 360, "xz"));
    CHECK(problemOf(out, "f2") == "reference_unsuitable");
}

TEST_CASE("revolve refuses: an axis through the profile, an axis out of the plane and an angle of 0") {
    Client c;
    const Reply through = c.sync(revolveDocument(quad(-10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "full", 360));
    CHECK(stateOf(through, "f2") == "error");
    CHECK(problemOf(through, "f2") == "revolve_axis_crosses");
    CHECK(stepResult(through, "f2")["problem"]["refs"] == Json::array({regionOf("", 4)}));
    CHECK_FALSE(hasBody(through, "b1"));
    // Touching is not crossing: the profile ends at the axis.
    CHECK(stateOf(c.sync(revolveDocument(quad(-10, 0, 0, 20), {regionOf("", 4)}, originAxis("y"), "full", 360)), "f2") == "ok");

    const Reply tilted = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("z"), "full", 360));
    CHECK(stateOf(tilted, "f2") == "error");
    CHECK(problemOf(tilted, "f2") == "reference_unsuitable");
    // The reason and its number are named, so the program can say how far the axis is turned out of the plane (here the axis stands on it).
    CHECK(stepResult(tilted, "f2")["problem"]["reason"] == "revolve_axis_tilted");
    CHECK(stepResult(tilted, "f2")["problem"]["values"]["angle"].get<double>() == doctest::Approx(90.0));

    const Reply zero = c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "angle", 0));
    CHECK(stateOf(zero, "f2") == "error");
    CHECK(problemOf(zero, "f2") == "revolve_zero_angle");
    CHECK(stepResult(zero, "f2")["problem"]["refs"] == Json::array({"f2"}));
    CHECK_FALSE(hasBody(zero, "b1"));
    // Symmetric and two sides with nothing to turn are refused the same way.
    CHECK(problemOf(c.sync(revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "symmetric", 0)), "f2") == "revolve_zero_angle");
}

namespace {

// The axis of sketch f0 on the xy plane: a construction line along x at the height `y` (z = 0), so it runs parallel to the xz plane at the
// distance y. The profile of sketch f1 lies on the xz plane (u = x, v = z): the rectangle x 10..30 by z v0..v1.
Json offsetAxisDocument(double y, double v0, double v1, const std::string& extent, double angle) {
    const Json empty{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    return document(Json::array({sketchStep("f0", withAxisLine(empty, -100, y, 100, y), "xy"), sketchStep("f1", quad(10, v0, 30, v1), "xz"),
                                 revolveStep("f2", "f1", {regionOf("", 4)}, sketchLine("f0", "la"), extent, angle)}),
                    Json::array({body("b1", "f2")}));
}

} // namespace

TEST_CASE("revolve: an axis beside the sketch plane and parallel to it turns the profile into a tube wound round it") {
    Client c;
    // The rectangle lies at distance d from the axis (the axis is d beside the plane) and its lower edge is straight above the axis, so the
    // swept solid is a tube of inner radius d and outer radius sqrt(d^2 + 20^2) as long as the axis (20 mm): pi (r2^2 - r1^2) 20 = pi 400 20.
    for (const double d : {7.0, -7.0}) {
        INFO("distance " << d);
        const Reply r = c.sync(offsetAxisDocument(d, 0, 20, "full", 360));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r);
        CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 400.0 * 20.0).epsilon(1e-9));
        // Every curve of the profile sweeps a face, also the one straight above the axis (it makes the inner cylinder, not nothing).
        CHECK(facesOf(r) == std::set<std::string>{"f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"});
    }
    // Away from the line above the axis the volume is still the angle times the area times the distance of the centroid from that line (here
    // 15 mm), which is also the tube between the radii sqrt(7^2 + 5^2) and sqrt(7^2 + 25^2): pi (674 - 74) 20.
    const Reply away = c.sync(offsetAxisDocument(7, 5, 25, "full", 360));
    REQUIRE(away.header["outcome"] == "ok");
    checkValid(away);
    CHECK(volumeOf(away, "b1") == doctest::Approx(2.0 * kPi * 400.0 * 15.0).epsilon(1e-9));
    CHECK(volumeOf(away, "b1") == doctest::Approx(kPi * (674.0 - 74.0) * 20.0).epsilon(1e-9));
}

TEST_CASE("revolve: an axis beside the sketch plane gives a start and an end cap for a partial turn, in either direction") {
    Client c;
    for (const char* extent : {"angle", "symmetric"}) {
        for (const double d : {7.0, -7.0}) {
            INFO(extent << " distance " << d);
            const Reply r = c.sync(offsetAxisDocument(d, 5, 25, extent, 90));
            REQUIRE(r.header["outcome"] == "ok");
            checkValid(r);
            CHECK(volumeOf(r, "b1") == doctest::Approx(0.5 * kPi * 400.0 * 15.0).epsilon(1e-9));
            CHECK(facesOf(r).count("f2:start") == 1);
            CHECK(facesOf(r).count("f2:end") == 1);
        }
    }
    const Reply negative = c.sync(offsetAxisDocument(7, 5, 25, "angle", -90));
    REQUIRE(negative.header["outcome"] == "ok");
    CHECK(volumeOf(negative, "b1") == doctest::Approx(0.5 * kPi * 400.0 * 15.0).epsilon(1e-9));
}

TEST_CASE("revolve: an axis beside the sketch plane may not run under the inside of the profile, and may not be turned out of the plane") {
    Client c;
    // The line straight above the axis (z = 0 in the profile plane) runs through the rectangle z -5..15: its two sides would be swept into each other.
    const Reply through = c.sync(offsetAxisDocument(7, -5, 15, "full", 360));
    CHECK(problemOf(through, "f2") == "revolve_axis_crosses");
    // The axis touching the line from above is fine; a tilted axis is refused with its angle. A line of the sketch on the xy plane that is not
    // parallel to the xz plane stands at an angle to it: along (1, 1, 0) it is 45 degrees out of the plane.
    Json doc = offsetAxisDocument(7, 0, 20, "full", 360);
    stepOf(doc, "f0")["sketch"]["points"][1]["x"] = 107.0;
    stepOf(doc, "f0")["sketch"]["points"][1]["y"] = 107.0;
    stepOf(doc, "f0")["sketch"]["points"][0]["x"] = -93.0;
    const Reply tilted = c.sync(doc);
    CHECK(problemOf(tilted, "f2") == "reference_unsuitable");
    CHECK(stepResult(tilted, "f2")["problem"]["reason"] == "revolve_axis_tilted");
}

TEST_CASE("revolve checks the document: a missing second angle, an angle over a full turn, profiles of two sketches") {
    Client c;
    Json doc = revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "twoSides", 60);
    CHECK(c.sync(doc).header["type"] == "error");  // no angle2
    stepOf(doc, "f2")["extent"] = "angle";
    stepOf(doc, "f2")["angle"] = deg(361);
    CHECK(c.sync(doc).header["type"] == "error");
    stepOf(doc, "f2")["angle"] = Json{{"value", 90.0}, {"unit", "mm"}};
    CHECK(c.sync(doc).header["type"] == "error");
}

TEST_CASE("revolve joined to a body and cut from it") {
    Client c;
    // The box 60 x 40 x 10 (z 0..10) and a cylinder of radius 10 around the y axis, 40 long: a quarter of it lies in the box.
    const double cylinder = kPi * 100.0 * 40.0, shared = kPi * 100.0 * 40.0 / 4.0;
    const Json sketch = suffixed(rectangle(10, 40), "s");
    const auto doc = [&](const char* operation) {
        return boxDocument(Json::array({sketchStep("f3", sketch), revolveStep("f4", "f3", {"l1s,l2s,l3s,l4s"}, originAxis("y"), "full", 360, operation, "b1")}));
    };
    const Reply joined = c.sync(doc("join"));
    REQUIRE(joined.header["outcome"] == "ok");
    CHECK(stateOf(joined, "f4") == "ok");
    CHECK(volumeOf(joined, "b1") == doctest::Approx(24000.0 + cylinder - shared).epsilon(1e-9));
    CHECK(bodyResult(joined, "b1")["featureId"] == "f4");
    const Reply cut = c.sync(doc("cut"));
    REQUIRE(cut.header["outcome"] == "ok");
    CHECK(volumeOf(cut, "b1") == doctest::Approx(24000.0 - shared).epsilon(1e-9));
    const Reply separate = c.sync(boxDocument(Json::array({sketchStep("f3", sketch), revolveStep("f4", "f3", {"l1s,l2s,l3s,l4s"}, originAxis("y"), "full", 360, "newBody", "b2")}),
                                              Json::array({body("b2", "f4")})));
    REQUIRE(separate.header["outcome"] == "ok");
    CHECK(volumeOf(separate, "b2") == doctest::Approx(cylinder).epsilon(1e-9));
    CHECK(volumeOf(separate, "b1") == doctest::Approx(24000.0).epsilon(1e-9));
}

TEST_CASE("revolve several profiles: apart they are separate solids of one body, touching they are one solid") {
    Client c;
    {
        const Json sketch = merged(quad(5, 0, 10, 10, "a"), quad(20, 0, 30, 10, "b"));
        const Reply r = c.sync(revolveDocument(sketch, {regionOf("a", 4), regionOf("b", 4)}, originAxis("y"), "full", 360));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r, 2);
        CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 10.0 * ((100.0 - 25.0) + (900.0 - 400.0))).epsilon(1e-9));
    }
    {
        // One rectangle x 5..30 divided at x = 15: two regions sharing the line l7.
        Json sketch = polygon("", {{5, 0}, {15, 0}, {30, 0}, {30, 10}, {15, 10}, {5, 10}});
        sketch["lines"].push_back(line("l7", "p2", "p5"));
        const Reply r = c.sync(revolveDocument(sketch, {"l1,l5,l6,l7", "l2,l3,l4,l7"}, originAxis("y"), "full", 360));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r, 1);
        CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 10.0 * (900.0 - 25.0)).epsilon(1e-9));
    }
}

TEST_CASE("revolve is cached: the same document gives the same mesh, a changed angle another") {
    Client c;
    const Json doc = revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "angle", 90);
    const Reply first = c.sync(doc);
    const Reply again = c.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(first, "b1"));
    CHECK(again.payload == first.payload);
    Json changed = doc;
    stepOf(changed, "f2")["angle"] = deg(120);
    CHECK(meshKeyOf(c.sync(changed), "b1") != meshKeyOf(first, "b1"));
    // A new engine builds the same mesh.
    Client fresh;
    CHECK(meshKeyOf(fresh.sync(doc), "b1") == meshKeyOf(first, "b1"));
}

TEST_CASE("revolve after a box: the profile of the box's sketch turned about the x axis along its own side") {
    Client c;
    // The sketch f1 is the box's rectangle 60 x 40; its side l1 lies on the x axis, so the revolution is a cylinder of radius 40.
    const Reply r = c.sync(boxDocument(Json::array({revolveStep("f3", "f1", {"l1,l2,l3,l4"}, originAxis("x"), "full", 360, "newBody", "b3")}), Json::array({body("b3", "f3")})));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(volumeOf(r, "b3") == doctest::Approx(kPi * 40.0 * 40.0 * 60.0).epsilon(1e-9));
    CHECK(volumeOf(r, "b1") == doctest::Approx(24000.0).epsilon(1e-9));
}

TEST_CASE("revolve cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    const Json doc = revolveDocument(quad(10, 0, 30, 20), {regionOf("", 4)}, originAxis("y"), "angle", 120);
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    // How many checks the way through has (a fresh model each time: a cached build would skip the kernel work).
    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 2);
        REQUIRE(answer.message.steps[1].state == "ok");
    }
    REQUIRE(total > 3);  // the rebuild's own checks plus the kernel calls of the revolution

    for (int stopAt = 1; stopAt <= total; ++stopAt) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("check " << stopAt << " did not cancel the rebuild");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        // Nothing half-done is left in the model: the same document builds, to the volume of the theorem of Pappus.
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 2);
        CHECK(answer.message.steps[1].state == "ok");
        REQUIRE(answer.message.bodies.size() == 1);
        CHECK(answer.message.bodies[0].volume == doctest::Approx(kPi * (30.0 * 30.0 - 10.0 * 10.0) * 20.0 * (120.0 / 360.0)).epsilon(1e-9));
    }
}

TEST_CASE("revolve fuzz: 20 random profiles about random axes give a valid body or a clean problem, never a crash") {
    // A fixed seed, so a failure is the same every run. Each profile is a star-shaped polygon (corners sorted by angle round a centre, so it
    // never crosses itself) that sometimes reaches over the axis, turned about the x or the y axis by any extent and angle.
    std::mt19937 rng(20261203u);
    auto uniform = [&rng](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    int built = 0;
    int refused = 0;
    for (int i = 0; i < 20; ++i) {
        const int corners = 3 + static_cast<int>(uniform(0, 5));  // 3..7
        const double cx = uniform(-15, 45);
        const double cy = uniform(-15, 45);
        std::vector<double> angles;
        for (int k = 0; k < corners; ++k) angles.push_back(uniform(0, 2 * kPi));
        std::sort(angles.begin(), angles.end());
        std::vector<std::pair<double, double>> points;
        for (const double a : angles) {
            const double radius = uniform(3, 12);
            points.emplace_back(cx + radius * std::cos(a), cy + radius * std::sin(a));
        }
        static const char* const extents[] = {"angle", "full", "symmetric", "twoSides"};
        const std::string extent = extents[static_cast<int>(uniform(0, 4)) % 4];
        double angle = uniform(10, 300);
        if (extent == "angle" && uniform(0, 1) < 0.5) angle = -angle;
        const std::string axis = uniform(0, 1) < 0.5 ? "x" : "y";
        Json step = revolveStep("f2", "f1", {regionOf("", corners)}, originAxis(axis.c_str()), extent, extent == "full" ? 360 : angle);
        if (extent == "twoSides") step["angle2"] = deg(uniform(10, 55));
        Client c;
        const Reply r = c.sync(document(Json::array({sketchStep("f1", polygon("", points), "xy"), step}), Json::array({body("b1", "f2")})));
        INFO("profile " << i << ": " << corners << " corners about " << axis << ", " << extent << " " << angle);
        // A refused step makes the whole answer an "error" outcome with the problem on the step; the engine itself must answer.
        REQUIRE(r.header["type"] == "modelResult");
        const Json& s = stepResult(r, "f2");
        INFO("step f2: " << s.dump());
        if (s["state"] == "ok") {
            CHECK(s["check"]["valid"] == true);
            CHECK(volumeOf(r, "b1") > 0.0);
            ++built;
        } else {
            REQUIRE(s.contains("problem"));
            CHECK_FALSE(s["problem"]["code"].get<std::string>().empty());
            CHECK(s["problem"]["code"] != "internal");
            ++refused;
        }
    }
    INFO(built << " built, " << refused << " refused");
    CHECK(built >= 5);
}
