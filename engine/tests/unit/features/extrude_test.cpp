// The extended extrusion through a whole rebuild, as a client sends it: a taper (rectangle, circle, slot,
// L shape, a rectangle with a hole, a free-form spline), two sides, a start offset, up to a plane or a face, several regions, and
// cut and intersect with other bodies. Volumes are compared with closed forms worked out by hand (the area of a profile whose
// material is offset inwards by d is A0 - P d + c d^2, integrated over the height), never with what the engine measured.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
double tanOf(double degrees) { return std::tan(degrees * kPi / 180.0); }

// ---------------------------------------------------------------------------------------------- sketches

// A closed polygon with every corner fixed: points p<s>1.., lines l<s>1.. (line k joins corner k to corner k+1).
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

std::string regionOf(const std::string& s, int lines) {
    std::string key;
    for (int i = 1; i <= lines; ++i) key += (key.empty() ? "" : ",") + std::string("l") + s + std::to_string(i);
    return key;
}

Json merged(Json a, const Json& b) {
    for (const char* list : {"points", "lines", "circles", "constraints"})
        for (const Json& e : b[list]) a[list].push_back(e);
    if (b.contains("arcs")) {
        if (!a.contains("arcs")) a["arcs"] = Json::array();
        for (const Json& e : b["arcs"]) a["arcs"].push_back(e);
    }
    return a;
}

// A slot: two lines (l1 bottom, l2 top) and two half circles (a1 right, a2 left) around the centres (+-a/2, 0), radius r.
Json slot(double a, double r) {
    Json s{{"points", Json::array({point("c1", -a / 2, 0), point("c2", a / 2, 0), point("s1", -a / 2, -r), point("s2", a / 2, -r), point("e2", a / 2, r), point("e1", -a / 2, r)})},
           {"lines", Json::array({line("l1", "s1", "s2"), line("l2", "e2", "e1")})},
           {"circles", Json::array()},
           {"arcs", Json::array({Json{{"id", "a1"}, {"center", "c2"}, {"start", "s2"}, {"end", "e2"}, {"construction", false}},
                                 Json{{"id", "a2"}, {"center", "c1"}, {"start", "e1"}, {"end", "s1"}, {"construction", false}}})},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"c1", "c2", "s1", "s2", "e2", "e1"}) s["constraints"].push_back(constraint("kk" + std::to_string(++k), "fix", {p}));
    return s;
}

// A closed periodic cubic spline through eight poles on a circle of radius r (a smooth convex curve, region "n1").
Json blob(double r) {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    Json poles = Json::array();
    for (int i = 0; i < 8; ++i) {
        const double a = 2.0 * kPi * i / 8.0;
        const std::string id = "q" + std::to_string(i + 1);
        s["points"].push_back(point(id, r * std::cos(a), r * std::sin(a)));
        s["constraints"].push_back(constraint("kq" + std::to_string(i + 1), "fix", {id}));
        poles.push_back(id);
    }
    s["splines"] = Json::array({{{"id", "n1"},
                                 {"degree", 3},
                                 {"poles", poles},
                                 {"knots", {0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0}},
                                 {"mults", {1, 1, 1, 1, 1, 1, 1, 1, 1}},
                                 {"periodic", true},
                                 {"construction", false}}});
    return s;
}

// ---------------------------------------------------------------------------------------------- steps

// An extrusion of a profile with the given extent and extra fields.
Json extrudeStep(const std::string& id, const std::string& sketch, const std::string& region, const std::string& extent, double distance, const Json& extra = Json::object(),
                 const std::string& operation = "newBody", const std::string& body = "b1") {
    Json s = profileExtrude(id, sketch, region, distance, operation, body);
    s["extent"] = extent;
    for (auto it = extra.begin(); it != extra.end(); ++it) s[it.key()] = it.value();
    return s;
}

// Sketch f1 and the extrusion f2 into the new body b1.
Json oneDocument(const Json& sketch, const std::string& region, const std::string& extent, double distance, const Json& extra = Json::object()) {
    return document(Json::array({sketchStep("f1", sketch), extrudeStep("f2", "f1", region, extent, distance, extra)}), Json::array({body("b1", "f2")}));
}

Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
Json faceOf(const char* b, const char* f) { return {{"kind", "bodyFace"}, {"face", {{"body", b}, {"face", f}}}}; }

void checkValid(const Reply& r, const char* step = "f2", int solids = 1) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    CHECK(s["check"]["valid"] == true);
    CHECK(s["check"]["solids"] == solids);
}

gp_Dir normalOf(const Reply& r, const char* face, const char* b = "b1") { return facePlaneOf(r, b, face).normal; }

void checkNormal(const gp_Dir& n, double x, double y, double z) {
    INFO("normal (" << n.X() << ", " << n.Y() << ", " << n.Z() << ") expected (" << x << ", " << y << ", " << z << ")");
    CHECK(n.Dot(gp_Dir(x, y, z)) == doctest::Approx(1.0).epsilon(1e-9));
}

// The volume of a profile whose material is offset by d = z t at height z: A0 L - P t L^2 / 2 + c t^2 L^3 / 3 for the area law
// A(d) = A0 - P d + c d^2 (see the header of features/extrude_taper.hpp).
double tapered(double a0, double p, double c, double length, double t) { return a0 * length - p * t * length * length / 2.0 + c * t * t * length * length * length / 3.0; }

double rectangleVolume(double w, double h, double length, double t) { return tapered(w * h, 2.0 * (w + h), 4.0, length, t); }

std::set<std::string> facesOf(const Reply& r, const char* b = "b1") { return faceNames(r, b); }

} // namespace

// ================================================================================================ taper

TEST_CASE("extrude taper: a rectangle leans in or out, every wall tilted by the angle, in closed form") {
    Client c;
    for (const double angle : {5.0, 20.0, 45.0, -5.0, -20.0}) {
        INFO("taper " << angle);
        const Reply r = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "oneSide", 10, {{"taper", deg(angle)}}));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r);
        CHECK(volumeOf(r, "b1") == doctest::Approx(rectangleVolume(60, 40, 10, tanOf(angle))).epsilon(1e-9));
        CHECK(facesOf(r) == std::set<std::string>{"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"});
        // The wall at y = 0 leans towards +y as it rises: its outward normal points down and out, tilted up by the angle for a
        // positive taper (the outward normal of a widening wall points up).
        const double a = angle * kPi / 180.0;
        checkNormal(normalOf(r, "f2:side:l1"), 0, -std::cos(a), std::sin(a));
        checkNormal(normalOf(r, "f2:start"), 0, 0, -1);
        checkNormal(normalOf(r, "f2:end"), 0, 0, 1);
        CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(10.0).epsilon(1e-9));
    }
}

TEST_CASE("extrude taper: a circle gives a cone, a slot and an L shape follow the area law") {
    Client c;
    const double t = tanOf(8.0);
    const Reply circle = c.sync(oneDocument(disc("1", 0, 0, 10), "c1", "oneSide", 12, {{"taper", deg(8)}}));
    REQUIRE(circle.header["outcome"] == "ok");
    checkValid(circle);
    CHECK(volumeOf(circle, "b1") == doctest::Approx(kPi * (100.0 * 12 - 10.0 * t * 144 + t * t * 1728 / 3.0)).epsilon(1e-9));
    CHECK(facesOf(circle) == std::set<std::string>{"f2:start", "f2:end", "f2:side:c1"});

    // The slot: A0 = 2 r a + pi r^2, P = 2 a + 2 pi r, smooth all round (c = pi).
    const Reply s = c.sync(oneDocument(slot(30, 8), "a1,a2,l1,l2", "oneSide", 10, {{"taper", deg(8)}}));
    REQUIRE(s.header["outcome"] == "ok");
    checkValid(s);
    CHECK(volumeOf(s, "b1") == doctest::Approx(tapered(2 * 8 * 30 + kPi * 64, 60 + 2 * kPi * 8, kPi, 10, t)).epsilon(1e-9));
    CHECK(facesOf(s).size() == 6);

    // The L shape (six corners, one of them reflex): A0 = 50 * 20 + 20 * 30 = 1600, P = 200, c = 4 (five convex corners, one reflex).
    const Reply l = c.sync(oneDocument(polygon("", {{0, 0}, {50, 0}, {50, 20}, {20, 20}, {20, 50}, {0, 50}}), regionOf("", 6), "oneSide", 10, {{"taper", deg(8)}}));
    REQUIRE(l.header["outcome"] == "ok");
    checkValid(l);
    CHECK(volumeOf(l, "b1") == doctest::Approx(tapered(1600, 200, 4, 10, t)).epsilon(1e-9));
    CHECK(facesOf(l).size() == 8);
}

TEST_CASE("extrude taper: a hole grows as the walls lean, its wall is tilted the other way") {
    Client c;
    const double t = tanOf(6.0);
    const Json sketch = merged(rectangle(60, 40), disc("1", 30, 20, 5));
    const Reply r = c.sync(oneDocument(sketch, "l1,l2,l3,l4|c1", "oneSide", 10, {{"taper", deg(6)}}));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    // The material: the rectangle's area law minus the hole's (a circle of radius 5 + d).
    const double rect = rectangleVolume(60, 40, 10, t);
    const double hole = kPi * (25.0 * 10 + 5.0 * t * 100 + t * t * 1000 / 3.0);
    CHECK(volumeOf(r, "b1") == doctest::Approx(rect - hole).epsilon(1e-9));
    CHECK(facesOf(r) == std::set<std::string>{"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4", "f2:side:c1"});
}

TEST_CASE("extrude taper: a free-form profile is tilted by a ruled loft, accurate to a thousandth of its volume") {
    Client c;
    const Reply straight = c.sync(oneDocument(blob(20), "n1", "oneSide", 10));
    REQUIRE(straight.header["outcome"] == "ok");
    const double a0 = volumeOf(straight, "b1") / 10.0;
    // The side face of the straight prism is perimeter x height: the surface area without the two caps.
    const double perimeter = (bodyResult(straight, "b1")["area"].get<double>() - 2.0 * a0) / 10.0;
    const double t = tanOf(5.0);
    const Reply r = c.sync(oneDocument(blob(20), "n1", "oneSide", 10, {{"taper", deg(5)}}));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    // A smooth closed convex curve: the offset area is A0 - P d + pi d^2 while d stays below the smallest radius of curvature.
    CHECK(volumeOf(r, "b1") == doctest::Approx(tapered(a0, perimeter, kPi, 10, t)).epsilon(1e-3));
    CHECK(facesOf(r) == std::set<std::string>{"f2:start", "f2:end", "f2:side:n1"});
}

TEST_CASE("extrude taper: a profile that closes before the distance is reached is taper_closes, saying where it closes") {
    Client c;
    const Reply r = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "oneSide", 10, {{"taper", deg(70)}}));
    REQUIRE(r.header["type"] == "modelResult");
    const Json& s = stepResult(r, "f2");
    INFO(s.dump());
    CHECK(s["state"] == "error");
    REQUIRE(s.contains("problem"));
    CHECK(s["problem"]["code"] == "taper_closes");
    // The short side is 40 mm: both walls meet after 20 / tan(70 deg) = 7.28 mm.
    CHECK(s["problem"]["values"]["distance"].get<double>() == doctest::Approx(20.0 / tanOf(70.0)).epsilon(1e-3));
    // A circle closes at its radius.
    const Reply cone = c.sync(oneDocument(disc("1", 0, 0, 10), "c1", "oneSide", 10, {{"taper", deg(60)}}));
    CHECK(problemOf(cone, "f2") == "taper_closes");
    // Widening never closes.
    const Reply wide = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "oneSide", 10, {{"taper", deg(-70)}}));
    CHECK(stateOf(wide, "f2") == "ok");
}

TEST_CASE("extrude taper: an angle of 90 degrees or more, or one that is not an angle, is a bad document") {
    Client c;
    for (const double bad : {90.0, -90.0, 120.0}) {
        const Reply r = c.sync(oneDocument(rectangle(), "l1,l2,l3,l4", "oneSide", 10, {{"taper", deg(bad)}}));
        CHECK(r.header["code"] == "bad_document");
    }
    Json notAngle = oneDocument(rectangle(), "l1,l2,l3,l4", "oneSide", 10, {{"taper", mm(5)}});
    CHECK(c.sync(notAngle).header["code"] == "bad_document");
}

TEST_CASE("extrude taper: a plate with twenty holes is tilted in a few milliseconds, every hole drafted") {
    Json sketch = rectangle(100, 50);
    for (int i = 0; i < 5; ++i)
        for (int j = 0; j < 4; ++j) sketch = merged(sketch, disc(std::to_string(i * 4 + j + 1), 10.0 + 20.0 * i, 8.0 + 11.0 * j, 2));
    Client c;
    // The key of the region with all its holes, from the sketch itself.
    const Reply solved = c.call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", originPlane("xy")}, {"profiles", true}});
    std::string region;
    for (const Json& p : solved.header["profiles"]) {
        const std::string key = p["key"].get<std::string>();
        if (std::count(key.begin(), key.end(), '|') == 20) region = key;
    }
    REQUIRE_FALSE(region.empty());
    const double t = tanOf(3.0);
    double best = 1e9;
    // Best of up to fifteen runs, stopping at the first one within the budget: another process on the machine can make a single run slow,
    // the budget is about what the step needs when it has the machine to itself.
    for (int run = 0; run < 15 && best >= 10.0; ++run) {
        // A different distance each time, so no answer is taken from the cache.
        const double length = 10.0 + 0.5 * run;
        const Reply r = c.sync(oneDocument(sketch, region, "oneSide", length, {{"taper", deg(3)}}));
        REQUIRE(r.header["outcome"] == "ok");
        checkValid(r);
        const double expected = rectangleVolume(100, 50, length, t) - 20.0 * kPi * (4.0 * length + 2.0 * t * length * length + t * t * length * length * length / 3.0);
        CHECK(volumeOf(r, "b1") == doctest::Approx(expected).epsilon(1e-9));
        CHECK(facesOf(r).size() == 2 + 4 + 20);
        best = std::min(best, stepResult(r, "f2")["ms"].get<double>());
    }
    MESSAGE("tapered plate with 20 holes: best step time " << best << " ms");
    // The aim is 10 ms on an idle machine (a step of about 8 to 9 ms there: 2 ms for the profile face, 2.5 ms for DraftAngle, 5 ms for
    // the validity check of the result). A machine busy with other builds or test runs can push even the best of fifteen runs over it,
    // so the hard limit is 30 ms: DraftAngle at its fast path, never the hundreds of milliseconds the ruled loft or a boolean per hole needs.
    if (best >= 10.0) MESSAGE("the aim of 10 ms is missed, the machine is probably busy");
    CHECK(best < 30.0);
}

// ================================================================================================ extents

TEST_CASE("extrude two sides: each side has its own length, the start cap is on the second side") {
    Client c;
    const Reply r = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "twoSides", 10, {{"distance2", mm(6)}}));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40.0 * 16.0).epsilon(1e-9));
    CHECK(facesOf(r) == std::set<std::string>{"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"});
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(10.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b1", "f2:start").point.Z() == doctest::Approx(-6.0).epsilon(1e-9));
}

TEST_CASE("extrude two sides: each side with a taper of its own") {
    Client c;
    const double t1 = tanOf(5.0), t2 = tanOf(-10.0);
    const Reply r = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "twoSides", 10, {{"distance2", mm(6)}, {"taper", deg(5)}, {"taper2", deg(-10)}}));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    // The second side starts at the profile plane and runs against the normal: the same law with its own length and angle.
    CHECK(volumeOf(r, "b1") == doctest::Approx(rectangleVolume(60, 40, 10, t1) + rectangleVolume(60, 40, 6, t2)).epsilon(1e-9));
    const auto faces = facesOf(r);
    CHECK(faces.size() == 2 + 4 + 4);
    for (const char* id : {"l1", "l2", "l3", "l4"}) {
        CHECK(faces.count(std::string("f2:side:") + id) == 1);
        CHECK(faces.count(std::string("f2:side2:") + id) == 1);
    }
    CHECK(faces.count("f2:start") == 1);
    CHECK(faces.count("f2:end") == 1);
    // The caps on the profile plane are gone in the join, so no name is left for them.
    CHECK(faces.count("f2:mid") == 0);
    CHECK(faces.count("f2:mid2") == 0);
    // Both halves are narrower towards the profile plane's side... no: the first narrows going up (its outward normal points up),
    // the second widens going down (its outward normal points up as well).
    checkNormal(normalOf(r, "f2:side:l1"), 0, -std::cos(5 * kPi / 180), std::sin(5 * kPi / 180));
    checkNormal(normalOf(r, "f2:side2:l1"), 0, -std::cos(10 * kPi / 180), std::sin(10 * kPi / 180));
}

TEST_CASE("extrude two sides: both lengths are above 0, the second only with the extent twoSides") {
    Client c;
    CHECK(problemOf(c.sync(oneDocument(rectangle(), "l1,l2,l3,l4", "twoSides", -10, {{"distance2", mm(6)}})), "f2") == "extrude_zero_distance");
    CHECK(problemOf(c.sync(oneDocument(rectangle(), "l1,l2,l3,l4", "twoSides", 10, {{"distance2", mm(0)}})), "f2") == "extrude_zero_distance");
    CHECK(c.sync(oneDocument(rectangle(), "l1,l2,l3,l4", "twoSides", 10)).header["code"] == "bad_document");
    CHECK(c.sync(oneDocument(rectangle(), "l1,l2,l3,l4", "oneSide", 10, {{"distance2", mm(6)}})).header["code"] == "bad_document");
    CHECK(c.sync(oneDocument(rectangle(), "l1,l2,l3,l4", "oneSide", 10, {{"taper2", deg(6)}})).header["code"] == "bad_document");
}

TEST_CASE("extrude symmetric with a taper: the value is the total thickness, both halves lean by the angle") {
    Client c;
    const double t = tanOf(5.0);
    const Reply r = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "symmetric", 12, {{"taper", deg(5)}}));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r);
    CHECK(volumeOf(r, "b1") == doctest::Approx(2.0 * rectangleVolume(60, 40, 6, t)).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(6.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b1", "f2:start").point.Z() == doctest::Approx(-6.0).epsilon(1e-9));
    CHECK(facesOf(r).size() == 2 + 4 + 4);
}

TEST_CASE("extrude start offset: the profile starts on its plane moved along the normal") {
    Client c;
    const Reply up = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "oneSide", 10, {{"startOffset", mm(5)}}));
    REQUIRE(up.header["outcome"] == "ok");
    checkValid(up);
    CHECK(volumeOf(up, "b1") == doctest::Approx(60.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(facePlaneOf(up, "b1", "f2:start").point.Z() == doctest::Approx(5.0).epsilon(1e-9));
    CHECK(facePlaneOf(up, "b1", "f2:end").point.Z() == doctest::Approx(15.0).epsilon(1e-9));
    const Reply down = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "oneSide", 10, {{"startOffset", mm(-3)}, {"taper", deg(5)}}));
    REQUIRE(down.header["outcome"] == "ok");
    CHECK(facePlaneOf(down, "b1", "f2:start").point.Z() == doctest::Approx(-3.0).epsilon(1e-9));
    CHECK(volumeOf(down, "b1") == doctest::Approx(rectangleVolume(60, 40, 10, tanOf(5))).epsilon(1e-9));
    // The same names as without an offset.
    const Reply plain = c.sync(oneDocument(rectangle(60, 40), "l1,l2,l3,l4", "oneSide", 10));
    CHECK(facesOf(up) == facesOf(plain));
}

TEST_CASE("extrude up to a face: the prism ends on the plane of a body face, flat or slanted") {
    Client c;
    // b2: a slab with its top face at z = 35 (profile moved by 30, 5 thick), the target of b3.
    const Json slab = extrudeStep("f4", "f3", "l1,l2,l3,l4", "oneSide", 5, {{"startOffset", mm(30)}}, "newBody", "b2");
    const Json flat = extrudeStep("f5", "f3", "l1,l2,l3,l4", "toObject", 1, {{"toObject", faceOf("b2", "f4:end")}}, "newBody", "b3");
    Json doc = document(Json::array({sketchStep("f3", rectangle(60, 40)), slab, flat}), Json::array({body("b2", "f4"), body("b3", "f5")}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r, "f5");
    CHECK(volumeOf(r, "b3") == doctest::Approx(60.0 * 40.0 * 35.0).epsilon(1e-9));
    CHECK(facesOf(r, "b3") == std::set<std::string>{"f5:start", "f5:end", "f5:side:l1", "f5:side:l2", "f5:side:l3", "f5:side:l4"});
    CHECK(facePlaneOf(r, "b3", "f5:end").point.Z() == doctest::Approx(35.0).epsilon(1e-9));
    checkNormal(normalOf(r, "f5:end", "b3"), 0, 0, 1);

    // With a taper: the same law over 35 mm.
    doc["timeline"][2]["taper"] = deg(2);
    const Reply cone = c.sync(doc);
    REQUIRE(cone.header["outcome"] == "ok");
    checkValid(cone, "f5");
    CHECK(volumeOf(cone, "b3") == doctest::Approx(rectangleVolume(60, 40, 35, tanOf(2))).epsilon(1e-9));

    // The distance only gives the direction: -1 runs the other way, where the plane is behind the profile.
    doc["timeline"][2].erase("taper");
    doc["timeline"][2]["distance"] = mm(-1);
    const Reply behind = c.sync(doc);
    CHECK(problemOf(behind, "f5") == "to_object_misses");
}

TEST_CASE("extrude up to a slanted face: the reach is linear over the profile, so the volume is area times reach at the centre") {
    Client c;
    // b2: a tilted slab, its wall at y = 0 leans towards +y by 10 degrees: y = z tan 10. A profile on the xz plane (normal -y),
    // extruded towards +y (a negative distance), runs up to that wall.
    const Json lean = extrudeStep("f4", "f3", "l1,l2,l3,l4", "oneSide", 10, {{"taper", deg(10)}}, "newBody", "b2");
    Json profile = polygon("w", {{10, 5}, {20, 5}, {20, 15}, {10, 15}});
    const Json up = extrudeStep("f6", "f5", regionOf("w", 4), "toObject", -1, {{"toObject", faceOf("b2", "f4:side:l1")}}, "newBody", "b3");
    const Json doc = document(Json::array({sketchStep("f3", rectangle(60, 40)), lean, sketchStep("f5", profile, "xz"), up}), Json::array({body("b2", "f4"), body("b3", "f6")}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r, "f6");
    CHECK(volumeOf(r, "b3") == doctest::Approx(100.0 * 10.0 * tanOf(10.0)).epsilon(1e-9));
}

TEST_CASE("extrude up to a slanted face: a spline profile is measured from its curve, not by a fixed rule") {
    Client c;
    // The wall of the test above, y = z tan 10. The profile lies between the chord z = 5 and a cubic Bezier curve with the poles
    // (10, 5), (10, 25), (20, 25), (20, 5).
    Json profile{{"points", Json::array({point("w1", 10, 5), point("w2", 10, 25), point("w3", 20, 25), point("w4", 20, 5)})},
                 {"lines", Json::array({line("lw", "w4", "w1")})},
                 {"circles", Json::array()},
                 {"constraints", Json::array({constraint("kw1", "fix", {"w1"}), constraint("kw2", "fix", {"w2"}), constraint("kw3", "fix", {"w3"}), constraint("kw4", "fix", {"w4"})})},
                 {"splines", Json::array({{{"id", "n1"}, {"degree", 3}, {"poles", {"w1", "w2", "w3", "w4"}}, {"knots", {0.0, 1.0}}, {"mults", {4, 4}}, {"construction", false}}})}};
    const Json lean = extrudeStep("f4", "f3", "l1,l2,l3,l4", "oneSide", 10, {{"taper", deg(10)}}, "newBody", "b2");
    const Json up = extrudeStep("f6", "f5", "lw,n1", "toObject", -1, {{"toObject", faceOf("b2", "f4:side:l1")}}, "newBody", "b3");
    const Reply r = c.sync(document(Json::array({sketchStep("f3", rectangle(60, 40)), lean, sketchStep("f5", profile, "xz"), up}), Json::array({body("b2", "f4"), body("b3", "f6")})));
    INFO(stepResult(r, "f6").dump());
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r, "f6");
    // x = 10 + 10 (3 t^2 - 2 t^3), z = 5 + h with h = 60 t (1 - t). The area is the integral of h dx = 3600 t^2 (1 - t)^2 dt = 3600 B(3, 3) =
    // 120; the integral of z over the area is 5 * 120 plus the integral of h^2 / 2 dx = 108000 t^3 (1 - t)^3 dt = 108000 B(4, 4) = 108000 / 140.
    CHECK(volumeOf(r, "b3") == doctest::Approx((600.0 + 108000.0 / 140.0) * tanOf(10.0)).epsilon(2e-9));
}

TEST_CASE("extrude up to a plane: one that is parallel, or never reached, is to_object_misses") {
    Client c;
    const auto doc = [&](const Json& target, double distance) {
        return document(Json::array({sketchStep("f1", rectangle(60, 40)), extrudeStep("f2", "f1", "l1,l2,l3,l4", "toObject", distance, {{"toObject", target}})}),
                        Json::array({body("b1", "f2")}));
    };
    CHECK(problemOf(c.sync(doc(originPlane("yz"), 1)), "f2") == "to_object_misses");   // parallel to the direction
    CHECK(problemOf(c.sync(doc(originPlane("xy"), 1)), "f2") == "to_object_misses");   // the profile's own plane
    // The plane through the profile (yz at x = 0 cuts the rectangle 0..60): the profile is not wholly on one side.
    CHECK(problemOf(c.sync(doc(originPlane("xz"), -1)), "f2") == "to_object_misses");
    // Missing, or on a face input, or on another extent: a bad document.
    Json missing = doc(originPlane("xy"), 1);
    missing["timeline"][1].erase("toObject");
    CHECK(c.sync(missing).header["code"] == "bad_document");
    Json stray = oneDocument(rectangle(), "l1,l2,l3,l4", "oneSide", 10, {{"toObject", originPlane("xy")}});
    CHECK(c.sync(stray).header["code"] == "bad_document");
}

// ================================================================================================ regions

TEST_CASE("extrude regions: regions that touch become one solid, the others are solids of one body") {
    Client c;
    // Two squares side by side that share the wall x = 20: a rectangle 40 x 20 cut in two by the line l7 (regions "l1,l5,l6,l7" and
    // "l2,l3,l4,l7").
    Json twoSquares = polygon("", {{0, 0}, {20, 0}, {40, 0}, {40, 20}, {20, 20}, {0, 20}});
    twoSquares["lines"].push_back(line("l7", "p2", "p5"));
    const Reply r = c.sync(oneDocument(twoSquares, "l1,l5,l6,l7", "oneSide", 10, {{"regions", Json::array({"l2,l3,l4,l7"})}}));
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r, "f2", 1);
    CHECK(volumeOf(r, "b1") == doctest::Approx(2.0 * 400.0 * 10.0).epsilon(1e-9));

    // One square far from the other: two solids of one body.
    const Json sketch = merged(polygon("", {{0, 0}, {20, 0}, {20, 20}, {0, 20}}), polygon("c", {{100, 0}, {120, 0}, {120, 20}, {100, 20}}));
    Json apart = oneDocument(sketch, regionOf("", 4), "oneSide", 10, {{"regions", Json::array({regionOf("c", 4)})}});
    const Reply two = c.sync(apart);
    REQUIRE(two.header["outcome"] == "ok");
    checkValid(two, "f2", 2);
    CHECK(volumeOf(two, "b1") == doctest::Approx(2.0 * 400.0 * 10.0).epsilon(1e-9));
    const auto faces = facesOf(two);
    CHECK(faces.count("f2:start") == 1);
    CHECK(faces.count("f2:end") == 1);
    // The second region's parts carry its first curve as a tag.
    CHECK(faces.count("f2:start@lc1") == 1);
    CHECK(faces.count("f2:side:lc2@lc1") == 1);
    CHECK(faces.size() == 2 * 6);
    // A taper applies to every region.
    apart["timeline"][1]["taper"] = deg(5);
    const Reply cones = c.sync(apart);
    REQUIRE(cones.header["outcome"] == "ok");
    CHECK(volumeOf(cones, "b1") == doctest::Approx(2.0 * rectangleVolume(20, 20, 10, tanOf(5))).epsilon(1e-9));
}

TEST_CASE("extrude regions: many small regions stay quick; the ones that touch still become one solid") {
    Client c;
    // 13 x 6 blocks of 1.7 x 0.9 clear of each other. Every pair was once joined by two booleans to learn that they do not touch: 6 to 12 s.
    Json field = polygon("a", {{0, 0}, {1.7, 0}, {1.7, 0.9}, {0, 0.9}});
    Json more = Json::array();
    std::vector<std::string> order{"f2:start"};
    for (int i = 1; i < 78; ++i) {
        const double x = 3.2 * (i % 13), y = 3.0 * (i / 13);
        const std::string s = std::string(1, static_cast<char>('b' + i / 10)) + std::to_string(i % 10) + "_";
        field = merged(field, polygon(s, {{x, y}, {x + 1.7, y}, {x + 1.7, y + 0.9}, {x, y + 0.9}}));
        more.push_back(regionOf(s, 4));
        order.push_back("f2:start@l" + s + "1");
    }
    const Reply r = c.sync(oneDocument(field, regionOf("a", 4), "oneSide", 0.6, {{"regions", more}}));
    INFO(stepResult(r, "f2").dump());
    REQUIRE(r.header["outcome"] == "ok");
    checkValid(r, "f2", 78);
    CHECK(volumeOf(r, "b1") == doctest::Approx(78 * 1.7 * 0.9 * 0.6).epsilon(1e-9));
    // The bodies' parts keep the order of the regions.
    std::vector<std::string> starts;
    for (const Json& face : bodyResult(r, "b1")["faces"])
        if (const std::string name = face["name"]; name.rfind("f2:start", 0) == 0) starts.push_back(name);
    CHECK(starts == order);
    const double ms = stepResult(r, "f2")["ms"];
    MESSAGE("78 regions: " << ms << " ms");
    CHECK(ms < 3000.0);

    // In this order: two blocks apart, then one whose side joins both, one that only meets a corner, and one far off.
    Json row = polygon("", {{0, 0}, {10, 0}, {20, 0}, {30, 0}, {30, 10}, {20, 10}, {10, 10}, {0, 10}});
    row["lines"].push_back(line("l9", "p2", "p7"));
    row["lines"].push_back(line("l10", "p3", "p6"));
    row = merged(row, merged(polygon("c", {{30, 10}, {40, 10}, {40, 20}, {30, 20}}), polygon("d", {{60, 0}, {70, 0}, {70, 10}, {60, 10}})));
    const Reply joined = c.sync(oneDocument(row, "l1,l7,l8,l9", "oneSide", 10, {{"regions", Json::array({"l3,l4,l5,l10", "l2,l6,l9,l10", regionOf("c", 4), regionOf("d", 4)})}}));
    INFO(joined.header.dump());
    REQUIRE(joined.header["outcome"] == "ok");
    checkValid(joined, "f2", 3);
    CHECK(volumeOf(joined, "b1") == doctest::Approx(5000.0).epsilon(1e-9));
}

TEST_CASE("extrude regions: hundreds of separate regions are one extrusion; too many that hang together are refused before anything is built") {
    Client c;
    const auto keyOf = [](std::vector<std::string> ids) {
        std::sort(ids.begin(), ids.end());
        std::string key;
        for (const std::string& id : ids) key += (key.empty() ? "" : ",") + id;
        return key;
    };
    const auto number = [](int i) { return std::to_string(1000 + i); };  // ids of one length
    // Separate circles.
    constexpr int kApart = 700;
    Json circles{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    Json more = Json::array();
    for (int i = 0; i < kApart; ++i) {
        circles["points"].push_back(point("p" + number(i), 4.0 * (i % 30), 4.0 * (i / 30)));
        circles["circles"].push_back({{"id", "c" + number(i)}, {"center", "p" + number(i)}, {"radius", 1.0}, {"construction", false}});
        if (i > 0) more.push_back("c" + number(i));
    }
    const Reply apart = c.sync(oneDocument(circles, "c" + number(0), "oneSide", 2, {{"regions", more}}));
    INFO(stepResult(apart, "f2").dump());
    REQUIRE(apart.header["outcome"] == "ok");
    checkValid(apart, "f2", kApart);
    MESSAGE(kApart << " separate regions: " << stepResult(apart, "f2")["ms"].get<double>() << " ms");

    // A ladder: cell i lies between the rungs i and i + 1 and touches both its neighbours.
    const auto ladder = [&](int cells) {
        Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
        for (int i = 0; i <= cells; ++i) {
            s["points"].push_back(point("a" + number(i), 2.0 * i, 0.0));
            s["points"].push_back(point("b" + number(i), 2.0 * i, 3.0));
            s["lines"].push_back(line("r" + number(i), "a" + number(i), "b" + number(i)));
            if (i == 0) continue;
            s["lines"].push_back(line("u" + number(i), "a" + number(i - 1), "a" + number(i)));
            s["lines"].push_back(line("v" + number(i), "b" + number(i - 1), "b" + number(i)));
        }
        Json keys = Json::array();
        for (int i = 1; i < cells; ++i) keys.push_back(keyOf({"r" + number(i), "r" + number(i + 1), "u" + number(i + 1), "v" + number(i + 1)}));
        return oneDocument(s, keyOf({"r" + number(0), "r" + number(1), "u" + number(1), "v" + number(1)}), "oneSide", 2, {{"regions", keys}});
    };
    const int allowed = static_cast<int>(protocol::kMaxTouchingExtrudeRegions);
    const Reply refused = c.sync(ladder(allowed + 1));
    INFO(stepResult(refused, "f2").dump());
    CHECK(problemOf(refused, "f2") == "extrude_too_many_touching");
    CHECK(stepResult(refused, "f2")["problem"]["values"]["regions"] == allowed + 1);
    CHECK(stepResult(refused, "f2")["problem"]["values"]["allowed"] == allowed);
    CHECK(stepResult(refused, "f2")["ms"].get<double>() < 1000.0);
    const Reply few = c.sync(ladder(12));
    INFO(stepResult(few, "f2").dump());
    REQUIRE(few.header["outcome"] == "ok");
    checkValid(few, "f2", 1);

    // Beyond the limit of the document: refused as a whole, with both numbers.
    Json keys = Json::array();
    for (std::uint32_t i = 0; i < protocol::kMaxExtrudeRegions; ++i) keys.push_back("x" + std::to_string(i));
    const Reply many = c.sync(oneDocument(rectangle(), "l1,l2,l3,l4", "oneSide", 2, {{"regions", keys}}));
    CHECK(many.header["code"] == "bad_document");
    CHECK(many.header["message"].get<std::string>().find("at most " + std::to_string(protocol::kMaxExtrudeRegions) + " regions") != std::string::npos);
}

TEST_CASE("extrude regions: a region twice, or the region of the profile again, is a bad document") {
    Client c;
    const Json sketch = merged(polygon("", {{0, 0}, {20, 0}, {20, 20}, {0, 20}}), polygon("c", {{100, 0}, {120, 0}, {120, 20}, {100, 20}}));
    CHECK(c.sync(oneDocument(sketch, regionOf("", 4), "oneSide", 10, {{"regions", Json::array({regionOf("", 4)})}})).header["code"] == "bad_document");
    CHECK(c.sync(oneDocument(sketch, regionOf("", 4), "oneSide", 10, {{"regions", Json::array({regionOf("c", 4), regionOf("c", 4)})}})).header["code"] == "bad_document");
    // A region that is not there is the usual profile_not_found.
    CHECK(problemOf(c.sync(oneDocument(sketch, regionOf("", 4), "oneSide", 10, {{"regions", Json::array({"zz"})}})), "f2") == "profile_not_found");
}

// ================================================================================================ cut and intersect

TEST_CASE("extrude cut and intersect: the tool is removed from or intersected with the target bodies") {
    Client c;
    // b1: the box 60 x 40 x 10; the tool: a 20 x 20 square in the middle, 4 deep from the top (start offset 6, distance 4 up).
    const Json small = polygon("s", {{20, 10}, {40, 10}, {40, 30}, {20, 30}});
    const auto doc = [&](const std::string& operation, const Json& extra = Json::object()) {
        Json step = extrudeStep("f4", "f3", regionOf("s", 4), "oneSide", 4, extra, operation, "b1");
        return boxDocument(Json::array({sketchStep("f3", small), step}));
    };
    const Reply cut = c.sync(doc("cut", {{"startOffset", mm(6)}}));
    REQUIRE(cut.header["outcome"] == "ok");
    checkValid(cut, "f4");
    CHECK(volumeOf(cut, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 - 20.0 * 20.0 * 4.0).epsilon(1e-9));
    CHECK(facesOf(cut).count("f2:end") == 1);

    // A cut with a taper: a conical pocket.
    const Reply cone = c.sync(doc("cut", {{"startOffset", mm(10)}, {"distance", mm(-6)}, {"taper", deg(-5)}}));
    REQUIRE(cone.header["outcome"] == "ok");
    CHECK(volumeOf(cone, "b1") < 60.0 * 40.0 * 10.0 - 20.0 * 20.0 * 6.0);

    const Reply common = c.sync(doc("intersect", {{"startOffset", mm(2)}}));
    REQUIRE(common.header["outcome"] == "ok");
    checkValid(common, "f4");
    CHECK(volumeOf(common, "b1") == doctest::Approx(20.0 * 20.0 * 4.0).epsilon(1e-9));

    // A cut that reaches nothing is cut_misses, an intersection with nothing in common is intersect_empty.
    CHECK(problemOf(c.sync(doc("cut", {{"startOffset", mm(30)}})), "f4") == "cut_misses");
    CHECK(problemOf(c.sync(doc("intersect", {{"startOffset", mm(30)}})), "f4") == "intersect_empty");
}

TEST_CASE("extrude cut: several target bodies at once, each cut, the one the tool misses stays as it is") {
    Client c;
    const Json small = polygon("s", {{20, 10}, {40, 10}, {40, 30}, {20, 30}});
    // b2: a second box far away, 5 thick; the tool goes through b1 (0..10) only.
    const Json far = polygon("f", {{200, 0}, {260, 0}, {260, 40}, {200, 40}});
    Json cutter = extrudeStep("f6", "f3", regionOf("s", 4), "symmetric", 40, {{"moreTargets", Json::array({"b2"})}}, "cut", "b1");
    const Json doc = document(Json::array({sketchStep("f1", rectangle(60, 40)), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"), sketchStep("f4", far),
                                            profileExtrude("f5", "f4", regionOf("f", 4), 5, "newBody", "b2"), sketchStep("f3", small), cutter}),
                              Json::array({body("b1", "f2"), body("b2", "f5")}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 - 400.0 * 10.0).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == doctest::Approx(60.0 * 40.0 * 5.0).epsilon(1e-9));
    // moreTargets only with cut and intersect.
    Json bad = doc;
    stepOf(bad, "f6")["operation"] = "join";
    CHECK(c.sync(bad).header["code"] == "bad_document");
}

TEST_CASE("extrude face input: cut and intersect work, the fields of a profile do not") {
    Client c;
    Json doc = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", -4, "cut")}));
    const Reply cut = c.sync(doc);
    // The whole top face pushed 4 into the material and cut out: a slab of 60 x 40 x 4 is removed.
    REQUIRE(cut.header["outcome"] == "ok");
    CHECK(volumeOf(cut, "b1") == doctest::Approx(60.0 * 40.0 * 6.0).epsilon(1e-9));
    for (const char* field : {"taper", "taper2", "startOffset"}) {
        Json refused = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 4)}));
        stepOf(refused, "f3")[field] = std::string(field) == "startOffset" ? mm(2) : deg(5);
        CHECK(c.sync(refused).header["code"] == "bad_document");
    }
    Json extent = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 4)}));
    stepOf(extent, "f3")["extent"] = "twoSides";
    CHECK(c.sync(extent).header["code"] == "bad_document");
}
