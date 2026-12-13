// The rib and the web through a whole rebuild: a wall along open sketch curves, grown until it meets the
// body and joined to it. The cases of an L bracket with a rib of 3 mm in y = 0, the sides and the depth,
// the direction along the sketch normal, the web, the problems, the chain of curves, and a fuzz of random curves (the kernel
// must never end the process; BRepFeat_MakeLinearForm did with an arc).
#include "features/rib_fixture.hpp"
#include "features/rib_ops.hpp"
#include "model/document.hpp"
#include "timeline_support.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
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
using namespace hc::testing::ribfx;



// ------------------------------------------------------------------------------------------------ the L bracket

TEST_CASE("rib: a line from wall to floor adds the triangle between them (+1837.5)") {
    Client c;
    const Reply r = c.sync(bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1")})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(added(r) == doctest::Approx(35.0 * 35.0 / 2.0 * kThickness).epsilon(1e-9));
    CHECK(stepResult(r, "f4")["check"]["valid"] == true);
    CHECK(stepResult(r, "f4")["check"]["solids"] == 1);
    CHECK(bodyResult(r, "b1")["featureId"] == "f4");
    // The two sides across the sketch plane (the sketch normal of the xz plane is -Y) and the face of the line.
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:face+") == 1);
    CHECK(faces.count("f4:face-") == 1);
    CHECK(faces.count("f4:top:l1") == 1);
    const FacePlane plus = facePlaneOf(r, "b1", "f4:face+"), minus = facePlaneOf(r, "b1", "f4:face-");
    CHECK(plus.point.Y() == doctest::Approx(-kThickness / 2.0));
    CHECK(plus.normal.Y() == doctest::Approx(-1.0));
    CHECK(minus.point.Y() == doctest::Approx(kThickness / 2.0));
    CHECK(minus.normal.Y() == doctest::Approx(1.0));
    // Nothing of the extension stays: the line meets both faces, so its extension lies inside the body.
    CHECK(faces.count("f4:extend:start") == 0);
    CHECK(faces.count("f4:extend:end") == 0);
}

TEST_CASE("rib: a line 2 mm short of both faces grows to them along its ends (+1837.5)") {
    Client c;
    const Reply r = c.sync(bracketDocument(Json::array({lineSketch("f3", 7, 38, 38, 7), ribStep("f4", "f3", "l1")})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(added(r) == doctest::Approx(35.0 * 35.0 / 2.0 * kThickness).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:top:l1") == 1);
    CHECK(faces.count("f4:extend:start") == 1);
    CHECK(faces.count("f4:extend:end") == 1);
}

TEST_CASE("rib: an arc from wall to floor (an arc through three points: +1486.08, no crash)") {
    const Spot a{5, 40}, b{20, 20}, e{40, 5};
    const Spot m = circumcentre(a, b, e);
    const double radius = std::hypot(a.x - m.x, a.z - m.z);
    Client c;
    const Reply r = c.sync(bracketDocument(Json::array({arcSketch("f3", {m.x, m.z}, {a.x, a.z}, {e.x, e.z}), ribStep("f4", "f3", "a1")})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    // Independent: the area between the arc, the wall and the floor, the polygon of the arc sampled finely.
    std::vector<Spot> poly{{5, 5}};
    arcPoints(poly, m, radius, std::atan2(a.z - m.z, a.x - m.x), std::atan2(e.z - m.z, e.x - m.x) + (std::atan2(e.z - m.z, e.x - m.x) < std::atan2(a.z - m.z, a.x - m.x) ? 2 * kPi : 0));
    CHECK(added(r) == doctest::Approx(areaOf(poly) * kThickness).epsilon(1e-5));
    CHECK(added(r) == doctest::Approx(1486.08).epsilon(1e-4));
}

TEST_CASE("rib: an arc 3 mm short of both faces grows along its end tangents (+1575.56)") {
    const Spot a{8, 37}, b{20, 20}, e{37, 8};
    const Spot m = circumcentre(a, b, e);
    const double radius = std::hypot(a.x - m.x, a.z - m.z);
    Client c;
    const Reply r = c.sync(bracketDocument(Json::array({arcSketch("f3", {m.x, m.z}, {a.x, a.z}, {e.x, e.z}), ribStep("f4", "f3", "a1")})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    // The wall: corner, up the wall to where the tangent at the arc's start reaches it, the tangent, the arc, the tangent to the floor.
    double t0 = std::atan2(a.z - m.z, a.x - m.x), t1 = std::atan2(e.z - m.z, e.x - m.x);
    if (t1 < t0) t1 += 2 * kPi;
    // Counter-clockwise tangent at t is (-sin t, cos t); the extension at the start runs against it, at the end along it.
    const double sBack = (5.0 - a.x) / std::sin(t0);
    const Spot wallHit{5.0, a.z - std::cos(t0) * sBack};
    const double sFore = (5.0 - e.z) / std::cos(t1);
    const Spot floorHit{e.x - std::sin(t1) * sFore, 5.0};
    std::vector<Spot> poly{{5, 5}, wallHit};
    arcPoints(poly, m, radius, t0, t1);
    poly.push_back(floorHit);
    CHECK(added(r) == doctest::Approx(areaOf(poly) * kThickness).epsilon(1e-5));
    CHECK(added(r) == doctest::Approx(1575.56).epsilon(1e-4));
}

TEST_CASE("rib: a chain of two lines is one wall; the order of the curves does not matter") {
    // l1 from (5, 40) to (20, 20), l2 from (40, 5) to (20, 20) (against the direction of the chain).
    const Json sketch = twoLines("f3", {5, 40}, {20, 20}, {40, 5}, {20, 20});
    Client c;
    const Reply r = c.sync(bracketDocument(Json::array({sketch, wallStep("f4", "rib", "f3", {"l1", "l2"}, kThickness, "symmetric", "inPlane")})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    // The bent chain bulges towards the corner (it passes (20, 20), the line from wall to floor passes (22.5, 22.5)): less than the triangle.
    const double polygon = areaOf({{5, 5}, {5, 40}, {20, 20}, {40, 5}});
    CHECK(added(r) == doctest::Approx(polygon * kThickness).epsilon(1e-6));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:top:l1") == 1);
    CHECK(faces.count("f4:top:l2") == 1);
    const Reply swapped = c.sync(bracketDocument(Json::array({sketch, wallStep("f4", "rib", "f3", {"l2", "l1"}, kThickness, "symmetric", "inPlane")})));
    CHECK(stateOf(swapped, "f4") == "ok");
    CHECK(added(swapped) == doctest::Approx(added(r)).epsilon(1e-9));
}

// ------------------------------------------------------------------------------------------------ side, depth, direction

TEST_CASE("rib: the side puts the thickness on one side of the sketch plane, towards the sketch normal (-Y here) or away from it") {
    Client c;
    SUBCASE("one: from the plane along the normal") {
        const Reply r = c.sync(bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1", kThickness, "one")})));
        CHECK(stateOf(r, "f4") == "ok");
        CHECK(added(r) == doctest::Approx(35.0 * 35.0 / 2.0 * kThickness).epsilon(1e-9));
        CHECK(facePlaneOf(r, "b1", "f4:face+").point.Y() == doctest::Approx(-kThickness));
        CHECK(facePlaneOf(r, "b1", "f4:face-").point.Y() == doctest::Approx(0.0));
    }
    SUBCASE("other: from the plane against the normal") {
        const Reply r = c.sync(bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1", kThickness, "other")})));
        CHECK(stateOf(r, "f4") == "ok");
        CHECK(facePlaneOf(r, "b1", "f4:face+").point.Y() == doctest::Approx(0.0));
        CHECK(facePlaneOf(r, "b1", "f4:face-").point.Y() == doctest::Approx(kThickness));
    }
}

TEST_CASE("rib: a depth limits how far the wall reaches from the curve towards the body") {
    Client c;
    const double h = 35.0 / std::sqrt(2.0), depth = 10.0;
    // The band of the depth next to the line, inside the corner: the whole triangle without the part further than the depth.
    const Reply r = c.sync(bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1", kThickness, "symmetric", "inPlane", depth)})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(added(r) == doctest::Approx((h * h - (h - depth) * (h - depth)) * kThickness).epsilon(1e-6));
    CHECK(faceNames(r, "b1").count("f4:far") == 1);
}

TEST_CASE("rib: a depth that does not reach the body is rib_no_contact") {
    Client c;
    const Reply r = c.sync(bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1", kThickness, "symmetric", "inPlane", 0.001)})));
    // 0.001 mm of depth from the line: the extensions meet the wall and the floor only at the line's ends, a sliver that still touches them.
    CHECK((stateOf(r, "f4") == "ok" || codeOf(r, "f4") == "rib_no_contact"));
    const Reply floating = c.sync(bracketDocument(Json::array({lineSketch("f3", 20, 45, 30, 45), ribStep("f4", "f3", "l1", kThickness, "symmetric", "inPlane", 5)})));
    INFO(floating.header.dump());
    REQUIRE(floating.header["type"] == "modelResult");
    CHECK(stateOf(floating, "f4") == "error");
    CHECK(codeOf(floating, "f4") == "rib_no_contact");
    CHECK(bodyResult(floating, "b1")["volume"] == doctest::Approx(kBracket));
}

TEST_CASE("rib: a curve the body does not close in is rib_no_contact, and the body stays as it was") {
    Client c;
    // A line above the floor from x = 10 to 50 at z = 50: its end tangent to the left reaches the wall, to the right nothing.
    const Reply r = c.sync(bracketDocument(Json::array({lineSketch("f3", 10, 50, 50, 50), ribStep("f4", "f3", "l1")})));
    INFO(r.header.dump());
    REQUIRE(r.header["type"] == "modelResult");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "error");
    CHECK(codeOf(r, "f4") == "rib_no_contact");
    CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"l1"}));
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBracket));
    CHECK(bodyResult(r, "b1")["featureId"] == "f2");
}

TEST_CASE("rib: along the sketch normal the wall grows from the curve across the gap until it meets the body") {
    Client c;
    // On the inner face of the left wall of the channel (x = 5, normal +X), a line across the middle of the face: the wall grows
    // along +X over the gap to the other wall. u = y, v = z in that sketch.
    Json points = Json::array();
    Json constraints = fixedPoints({{"p1", {-5, 20}}, {"p2", {5, 20}}}, points);
    const Json sketch{{"points", points}, {"lines", Json::array({line("l1", "p1", "p2")})}, {"circles", Json::array()}, {"constraints", constraints}};
    const Json steps = Json::array({faceSketchUp("f3", "b1", "f2:side:m6", sketch, 0, 0, 1), ribStep("f4", "f3", "l1", 4.0, "symmetric", "normal")});
    const Reply r = c.sync(channelDocument(steps));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f3").dump());
    INFO(stepResult(r, "f4").dump());
    REQUIRE(stateOf(r, "f3") != "error");
    CHECK(stateOf(r, "f4") == "ok");
    const double channel = (60.0 * 5.0 + 2.0 * 5.0 * 35.0) * 20.0;
    CHECK(volumeOf(r, "b1") - channel == doctest::Approx(50.0 * 10.0 * 4.0).epsilon(1e-9));
    // The thickness lies left of the line (seen from +X along +Y: +Z): the faces of the wall's two sides stand at z = 18 and z = 22.
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:face+:l1") == 1);
    CHECK(faces.count("f4:face-:l1") == 1);
    CHECK(facePlaneOf(r, "b1", "f4:face+:l1").point.Z() == doctest::Approx(22.0));
    CHECK(facePlaneOf(r, "b1", "f4:face-:l1").point.Z() == doctest::Approx(18.0));
    CHECK(faces.count("f4:endcap:start") == 1);
    CHECK(faces.count("f4:endcap:end") == 1);
}

TEST_CASE("rib: along the sketch normal with a depth the wall is a plate of that length; without a body ahead it is rib_no_contact") {
    Client c;
    Json points = Json::array();
    Json constraints = fixedPoints({{"p1", {-5, 20}}, {"p2", {5, 20}}}, points);
    const Json sketch{{"points", points}, {"lines", Json::array({line("l1", "p1", "p2")})}, {"circles", Json::array()}, {"constraints", constraints}};
    // The inner face of the bracket's wall (x = 5, normal +X): the floor is below, nothing ahead.
    const Json face = faceSketchUp("f3", "b1", "f2:side:m4", sketch, 0, 0, 1);
    SUBCASE("a depth: a shelf standing on the wall") {
        const Reply r = c.sync(bracketDocument(Json::array({face, ribStep("f4", "f3", "l1", 4.0, "one", "normal", 20.0)})));
        INFO(r.header.dump());
        REQUIRE(r.header["outcome"] == "ok");
        INFO(stepResult(r, "f4").dump());
        CHECK(stateOf(r, "f4") == "ok");
        CHECK(added(r) == doctest::Approx(10.0 * 20.0 * 4.0).epsilon(1e-9));
        // "one" is the left of the line, +Z: the shelf stands on z = 20 and rises to 24.
        CHECK(facePlaneOf(r, "b1", "f4:face+:l1").point.Z() == doctest::Approx(24.0));
        CHECK(facePlaneOf(r, "b1", "f4:face-:l1").point.Z() == doctest::Approx(20.0));
        CHECK(faceNames(r, "b1").count("f4:far") == 1);
    }
    SUBCASE("no depth: the wall runs on without meeting anything") {
        const Reply r = c.sync(bracketDocument(Json::array({face, ribStep("f4", "f3", "l1", 4.0, "symmetric", "normal")})));
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(stateOf(r, "f4") == "error");
        CHECK(codeOf(r, "f4") == "rib_no_contact");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kBracket));
    }
}

// ------------------------------------------------------------------------------------------------ the web

TEST_CASE("web: one wall per curve, the second built on the result of the first") {
    Client c;
    // A V in the channel: l1 from the left wall down to the floor, l2 from the right wall down to the same floor point.
    const Json sketch = twoLines("f3", {5, 30}, {30, 5}, {55, 30}, {30, 5});
    const double channel = (60.0 * 5.0 + 2.0 * 5.0 * 35.0) * 20.0;
    const Reply r = c.sync(channelDocument(Json::array({sketch, wallStep("f4", "web", "f3", {"l1", "l2"}, kThickness, "symmetric", "inPlane")})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f4").dump());
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b1") - channel == doctest::Approx(2.0 * 25.0 * 25.0 / 2.0 * kThickness).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    // The names of a web carry the curve of their wall.
    CHECK(faces.count("f4:top:l1") == 1);
    CHECK(faces.count("f4:top:l2") == 1);
    CHECK(faces.count("f4:face+:l1") == 1);
    CHECK(faces.count("f4:face+:l2") == 1);
    CHECK(faces.count("f4:face+") == 0);
}

TEST_CASE("web: a wall inside the one of a later curve is absorbed by it; only the later curve names faces") {
    Client c;
    const Json sketch = twoLines("f3", {5, 30}, {30, 5}, {5, 55}, {55, 5});
    const Reply r = c.sync(bracketDocument(Json::array({sketch, wallStep("f4", "web", "f3", {"l1", "l2"}, kThickness, "symmetric", "inPlane")})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f4") == "ok");
    CHECK(added(r) == doctest::Approx(50.0 * 50.0 / 2.0 * kThickness).epsilon(1e-9));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:top:l1") == 0);
    CHECK(faces.count("f4:top:l2") == 1);
}

TEST_CASE("web: the curves need not form a chain; a rib of the same curves is refused") {
    Client c;
    const Json sketch = twoLines("f3", {5, 30}, {30, 5}, {5, 55}, {55, 5});
    const Reply rib = c.sync(bracketDocument(Json::array({sketch, wallStep("f4", "rib", "f3", {"l1", "l2"}, kThickness, "symmetric", "inPlane")})));
    INFO(rib.header.dump());
    REQUIRE(rib.header["type"] == "modelResult");
    CHECK(stateOf(rib, "f4") == "error");
    CHECK(codeOf(rib, "f4") == "reference_unsuitable");
    CHECK(stepResult(rib, "f4")["problem"]["refs"] == Json::array({"l1", "l2"}));
}

TEST_CASE("web: a wall that does not meet the body fails the whole step and names its curve") {
    Client c;
    const Json sketch = twoLines("f3", {5, 30}, {30, 5}, {10, 50}, {50, 50});
    const Reply r = c.sync(bracketDocument(Json::array({sketch, wallStep("f4", "web", "f3", {"l1", "l2"}, kThickness, "symmetric", "inPlane")})));
    INFO(r.header.dump());
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(stateOf(r, "f4") == "error");
    CHECK(codeOf(r, "f4") == "rib_no_contact");
    CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"l2"}));
    // The first wall was built, but a failed step leaves every body as it was.
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBracket));
}

// ------------------------------------------------------------------------------------------------ what the step refuses

TEST_CASE("rib: curves of two sketches and a closed curve are refused by name") {
    Client c;
    SUBCASE("two sketches") {
        Json step = ribStep("f5", "f3", "l1");
        step["curves"].push_back(curveRef("f4", "sl1"));
        const Reply r = c.sync(bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), lineSketch("f4", 5, 30, 30, 5, "s"), step})));
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(codeOf(r, "f5") == "reference_unsuitable");
    }
    SUBCASE("a closed curve") {
        Json points = Json::array();
        Json constraints = fixedPoints({{"pc", {20, 20}}}, points);
        const Json circle{{"points", points}, {"lines", Json::array()}, {"circles", Json::array({Json{{"id", "c1"}, {"center", "pc"}, {"radius", 5.0}, {"construction", false}}})},
                          {"constraints", constraints}};
        const Reply r = c.sync(bracketDocument(Json::array({sketchStep("f3", circle, "xz"), ribStep("f4", "f3", "c1")})));
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(stateOf(r, "f4") == "error");
        CHECK(codeOf(r, "f4") == "reference_unsuitable");
    }
}

TEST_CASE("rib: a thickness or a depth of 0 or less is a bad document; a step whose sketch failed names the sketch") {
    Client c;
    Json zero = bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1")}));
    stepOf(zero, "f4")["thickness"] = mm(0);
    CHECK(c.sync(zero).header["code"] == "bad_document");
    Json noDepth = bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1", kThickness, "symmetric", "inPlane", 5.0)}));
    stepOf(noDepth, "f4")["depth"] = mm(-1);
    CHECK(c.sync(noDepth).header["code"] == "bad_document");
    Json inches = bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1")}));
    stepOf(inches, "f4")["thickness"] = Json{{"value", 1.0}, {"unit", "in"}};
    CHECK(c.sync(inches).header["code"] == "bad_document");
    Json missingBody = bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1")}));
    stepOf(missingBody, "f4")["body"] = "b9";
    CHECK(c.sync(missingBody).header["code"] == "bad_document");
}

TEST_CASE("rib: the key follows the curves, the thickness and the body; an unchanged step comes from the cache") {
    Client c;
    const Json base = bracketDocument(Json::array({lineSketch("f3", 5, 40, 40, 5), ribStep("f4", "f3", "l1")}));
    const Reply first = c.sync(base);
    const Reply again = c.sync(base);
    CHECK(stepResult(again, "f4")["cached"] == true);
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(first, "b1"));
    Json thicker = base;
    stepOf(thicker, "f4")["thickness"] = mm(4);
    const Reply r = c.sync(thicker);
    CHECK(stepResult(r, "f4")["cached"] == false);
    CHECK(meshKeyOf(r, "b1") != meshKeyOf(first, "b1"));
    // The step before it is not rebuilt.
    CHECK(stepResult(r, "f2")["cached"] == true);
}

// ------------------------------------------------------------------------------------------------ the chain of curves


static features::SketchEdge edgeOf(const std::string& id, gp_Pnt a, gp_Pnt b) { return {id, BRepBuilderAPI_MakeEdge(a, b).Edge()}; }


TEST_CASE("rib chain: curves given in any order and direction make one chain that follows the first curve") {
    using features::rib::makeChain;
    // l1 (0,0) -> (10,0); l2 given against the chain (20,0) -> (10,0); l3 continues at the start (0,0) <- (-10, 0) given forwards.
    const auto chain = makeChain({edgeOf("l1", gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0)), edgeOf("l2", gp_Pnt(20, 0, 0), gp_Pnt(10, 0, 0)), edgeOf("l3", gp_Pnt(-10, 0, 0), gp_Pnt(0, 0, 0))},
                                 "s1", "Rib f1");
    REQUIRE_FALSE(chain.problem);
    REQUIRE(chain.pieces.size() == 3);
    CHECK(chain.pieces[0].id == "l3");
    CHECK(chain.pieces[1].id == "l1");
    CHECK(chain.pieces[2].id == "l2");
    CHECK_FALSE(chain.pieces[0].reversed);
    CHECK_FALSE(chain.pieces[1].reversed);
    CHECK(chain.pieces[2].reversed);
    CHECK(chain.pieces[2].from.Distance(gp_Pnt(10, 0, 0)) < 1e-9);
    CHECK(chain.pieces[2].to.Distance(gp_Pnt(20, 0, 0)) < 1e-9);
    CHECK(chain.pieces[2].dirTo.Dot(gp_Vec(1, 0, 0)) == doctest::Approx(1.0));
}

TEST_CASE("rib chain: a gap, a loop or a curve without length is reference_unsuitable naming the curves") {
    using features::rib::makeChain;
    const auto gap = makeChain({edgeOf("l1", gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0)), edgeOf("l2", gp_Pnt(11, 0, 0), gp_Pnt(20, 0, 0))}, "s1", "Rib f1");
    REQUIRE(gap.problem);
    CHECK(gap.problem->code == "reference_unsuitable");
    CHECK(gap.problem->refs == std::vector<std::string>{"l1", "l2"});
    const auto loop = makeChain({edgeOf("l1", gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0)), edgeOf("l2", gp_Pnt(10, 0, 0), gp_Pnt(5, 8, 0)), edgeOf("l3", gp_Pnt(5, 8, 0), gp_Pnt(0, 0, 0))},
                                "s1", "Rib f1");
    REQUIRE(loop.problem);
    CHECK(loop.problem->message.find("closed") != std::string::npos);
    const auto none = makeChain({}, "s1", "Rib f1");
    REQUIRE(none.problem);
}

// ------------------------------------------------------------------------------------------------ the fuzz

TEST_CASE("rib fuzz: 20 random curves, sides, directions and depths never end the process; every answer is a wall or a named problem") {
    std::mt19937 gen(20261202);
    const auto real = [&](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(gen); };
    const std::vector<std::string> sides{"symmetric", "one", "other"};
    Client c;
    int built = 0;
    for (int i = 0; i < 20; ++i) {
        const bool arc = i % 2 == 1;
        Json sketch;
        // Curves between the wall and the floor of the bracket (jittered, so some end short of a face, some inside the body and some past it).
        const Spot from{real(3, 8), real(10, 55)}, to{real(10, 55), real(3, 8)};
        if (arc) {
            // Through the chord's middle pushed towards the corner, on the circle through the three points (counter-clockwise from `from`).
            const double cx = to.x - from.x, cz = to.z - from.z, len = std::hypot(cx, cz), bulge = real(1.0, 0.25 * len);
            const Spot mid{(from.x + to.x) / 2 + cz / len * bulge, (from.z + to.z) / 2 - cx / len * bulge};
            const Spot centre = circumcentre(from, mid, to);
            sketch = arcSketch("f3", {centre.x, centre.z}, {from.x, from.z}, {to.x, to.z});
        } else {
            sketch = lineSketch("f3", from.x, from.z, to.x, to.z);
        }
        const std::string side = sides[gen() % sides.size()];
        const std::string direction = gen() % 4 == 0 ? "normal" : "inPlane";
        const double depth = gen() % 3 == 0 ? real(2, 40) : 0.0;
        const Reply r = c.sync(bracketDocument(Json::array({sketch, ribStep("f4", "f3", arc ? "a1" : "l1", real(0.5, 8), side, direction, depth)})));
        INFO("case " << i << " " << (arc ? "arc" : "line") << " " << side << " " << direction << " depth " << depth);
        INFO(stepResult(r, "f4").dump());
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "modelResult");
        const std::string state = stateOf(r, "f4");
        if (state == "ok") {
            ++built;
            CHECK(volumeOf(r, "b1") > kBracket);
            CHECK(stepResult(r, "f4")["check"]["valid"] == true);
        } else {
            CHECK(state == "error");
            const std::string code = codeOf(r, "f4");
            CHECK((code == "rib_no_contact" || code == "reference_unsuitable" || code == "result_invalid" || code == "result_implausible" || code == "kernel_failed" ||
                   code == "upstream_failed" || code == "join_adds_nothing" || code == "join_disjoint"));
            // A failed step leaves the body as it was.
            CHECK(volumeOf(r, "b1") == doctest::Approx(kBracket));
        }
    }
    // Not vacuous: random curves near a bracket meet it often enough.
    CHECK(built >= 3);
}

// ------------------------------------------------------------------------------------------------ body edges as curves (geom_ref.hpp)

namespace {

// A second body b2 (steps f3 and f4): the triangle (30,20) (40,20) (30,30) of the xz plane, 5 mm thick towards the sketch normal (-Y), so
// its three edges at the sketch plane lie in y = 0, the plane of the rib of the L bracket. The edges at the sketch plane are named f4:start:<line>.
Json triangleBody(Json steps) {
    Json points = Json::array();
    Json constraints = fixedPoints({{"tp1", {30, 20}}, {"tp2", {40, 20}}, {"tp3", {30, 30}}}, points);
    const Json sketch{{"points", points},
                      {"lines", Json::array({line("t1", "tp1", "tp2"), line("t2", "tp2", "tp3"), line("t3", "tp3", "tp1")})},
                      {"circles", Json::array()},
                      {"constraints", constraints}};
    Json all = Json::array({sketchStep("f3", sketch, "xz"), profileExtrude("f4", "f3", "t1,t2,t3", 5, "newBody", "b2")});
    for (const auto& s : steps) all.push_back(s);
    Json doc = bracketDocument(all);
    doc["components"][0]["bodies"].push_back(body("b2", "f4"));
    return doc;
}

Json edgeRef(const std::string& bodyId, const std::string& edge) { return Json{{"kind", "bodyEdge"}, {"edge", {{"body", bodyId}, {"edge", edge}}}}; }

// The triangle's hypotenuse t2 runs from (40,20) to (30,30): the chain t1 + t2 grows along its end tangents to the wall of the bracket
// (x = 5 at z = 20 and z = 55) and closes the triangle (5,20) (40,20) (5,55): 35 * 35 / 2 mm2, as the line of the first case.
constexpr double kTriangleWall = 35.0 * 35.0 / 2.0;

} // namespace

TEST_CASE("rib: edges of another body make the chain; the plane is fitted through them") {
    Client c;
    Json step = ribStep("f5", "f9", "l1", kThickness, "one");
    step["curves"] = Json::array({edgeRef("b2", "f4:start:t1"), edgeRef("b2", "f4:start:t2")});
    const Reply r = c.sync(triangleBody(Json::array({step})));
    INFO(r.header.dump());
    INFO(stepResult(r, "f5").dump());
    REQUIRE(r.header["type"] == "modelResult");
    for (const auto& n : edgeNames(r, "b2")) INFO("edge " << n);
    REQUIRE(stateOf(r, "f5") == "ok");
    // The fitted normal is +Y (largest component positive), so "one" puts the 3 mm on +Y, away from b2 (y -5 to 0).
    CHECK(added(r) == doctest::Approx(kTriangleWall * kThickness).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == doctest::Approx(50.0 * 5.0).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b1", "f5:face+").point.Y() == doctest::Approx(3.0));
    CHECK(facePlaneOf(r, "b1", "f5:face-").point.Y() == doctest::Approx(0.0));
    CHECK(stepResult(r, "f5")["check"]["valid"] == true);
}

TEST_CASE("rib: a sketch line and a body edge in one chain stand in the plane of the sketch; an edge off that plane is refused") {
    Client c;
    SUBCASE("in the plane") {
        // The sketch line t1 again (prefix s), the hypotenuse of the body: the same wall as with both edges.
        Json step = ribStep("f6", "f5", "sl1", kThickness, "other");
        step["curves"].push_back(edgeRef("b2", "f4:start:t2"));
        const Reply r = c.sync(triangleBody(Json::array({lineSketch("f5", 30, 20, 40, 20, "s"), step})));
        INFO(r.header.dump());
        INFO(stepResult(r, "f6").dump());
        REQUIRE(stateOf(r, "f6") == "ok");
        // The sketch normal is -Y: "other" is +Y, as above.
        CHECK(added(r) == doctest::Approx(kTriangleWall * kThickness).epsilon(1e-9));
        CHECK(facePlaneOf(r, "b1", "f6:face+").point.Y() == doctest::Approx(0.0));
        CHECK(facePlaneOf(r, "b1", "f6:face-").point.Y() == doctest::Approx(3.0));
    }
    SUBCASE("off the plane") {
        // The edge of the far cap of b2 (y = -5) does not lie in the plane y = 0 of the sketch.
        Json step = ribStep("f6", "f5", "sl1", kThickness, "other");
        step["curves"].push_back(edgeRef("b2", "f4:end:t2"));
        const Reply r = c.sync(triangleBody(Json::array({lineSketch("f5", 30, 20, 40, 20, "s"), step})));
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(codeOf(r, "f6") == "reference_unsuitable");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kBracket));
    }
}

TEST_CASE("rib: a straight body edge alone gives no plane; a web takes the plane of its sketch for it") {
    Client c;
    SUBCASE("a rib") {
        Json step = ribStep("f5", "f9", "l1");
        step["curves"] = Json::array({edgeRef("b2", "f4:start:t1")});
        const Reply r = c.sync(triangleBody(Json::array({step})));
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(codeOf(r, "f5") == "reference_unsuitable");
        CHECK(stepResult(r, "f5")["problem"]["refs"] == Json::array({"f4.start.t1"}));
    }
    SUBCASE("a web with a sketch curve and a straight body edge takes the plane of the sketch for both") {
        // The sketch line (5,40)-(40,5) closes a triangle with the bracket; the hypotenuse t2 of the body, in the same plane y = 0, a larger
        // one around it. The second wall holds the first, so the union is the larger triangle (5,5) (55,5) (5,55).
        Json step = wallStep("f6", "web", "f5", {"sl1"}, kThickness, "other", "inPlane");
        step["curves"].push_back(edgeRef("b2", "f4:start:t2"));
        const Reply r = c.sync(triangleBody(Json::array({lineSketch("f5", 5, 40, 40, 5, "s"), step})));
        INFO(r.header.dump());
        INFO(stepResult(r, "f6").dump());
        REQUIRE(r.header["type"] == "modelResult");
        REQUIRE(stateOf(r, "f6") == "ok");
        CHECK(added(r) == doctest::Approx(50.0 * 50.0 / 2.0 * kThickness).epsilon(1e-9));
        CHECK(stepResult(r, "f6")["check"]["valid"] == true);
    }
}

TEST_CASE("rib: a lost body edge is reference_lost with the field of the curve") {
    Client c;
    SUBCASE("lost") {
        Json step = ribStep("f5", "f9", "l1");
        step["curves"] = Json::array({edgeRef("b2", "f4:start:t1"), edgeRef("b2", "f4:start:t9")});
        const Reply r = c.sync(triangleBody(Json::array({step})));
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(stateOf(r, "f5") == "error");
        CHECK(codeOf(r, "f5") == "reference_lost");
        const Json problem = stepResult(r, "f5")["problem"];
        REQUIRE(problem.contains("reference"));
        CHECK(problem["reference"]["field"] == "curves[1]");
        CHECK(problem["reference"]["name"] == "f4:start:t9");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kBracket));
    }
    SUBCASE("a web names the same field") {
        Json step = wallStep("f5", "web", "f9", {"l1"}, kThickness, "one", "inPlane");
        step["curves"] = Json::array({edgeRef("b2", "f4:start:t9")});
        const Reply r = c.sync(triangleBody(Json::array({step})));
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(codeOf(r, "f5") == "reference_lost");
        CHECK(stepResult(r, "f5")["problem"]["reference"]["field"] == "curves[0]");
    }
}

TEST_CASE("web naming: a piece of a split body edge is written with '~' in the wall's names, never with the '#' of a piece") {
    Client c;
    // A notch x 33..37, z 22..26 cut through b2 splits its hypotenuse t2 (x + z = 60) into two pieces, f4:start:t2#1 and #2.
    Json points = Json::array();
    Json constraints = fixedPoints({{"np1", {33, 22}}, {"np2", {37, 22}}, {"np3", {37, 26}}, {"np4", {33, 26}}}, points);
    Json lines = Json::array({line("nl1", "np1", "np2"), line("nl2", "np2", "np3"), line("nl3", "np3", "np4"), line("nl4", "np4", "np1")});
    Json notch = profileExtrude("f6", "f5", "nl1,nl2,nl3,nl4", 20, "cut", "b2");
    notch["extent"] = "symmetric";
    const Json cut = Json::array({sketchStep("f5", Json{{"points", points}, {"lines", lines}, {"circles", Json::array()}, {"constraints", constraints}}, "xz"), notch});
    const Reply probe = c.sync(triangleBody(cut));
    REQUIRE_MESSAGE(probe.header["outcome"] == "ok", probe.header.dump());
    std::string piece;
    for (const std::string& n : edgeNames(probe, "b2")) {
        INFO("edge " << n);
        if (n.rfind("f4:start:t2#", 0) == 0 && piece.empty()) piece = n;
    }
    REQUIRE_MESSAGE(!piece.empty(), "the notch did not split the edge f4:start:t2");

    // A web of a sketch line and that piece (both in the plane y = 0, the plane of the sketch): the piece names the faces of its wall.
    Json steps = cut;
    steps.push_back(lineSketch("f7", 5, 40, 40, 5, "s"));
    Json web = wallStep("f8", "web", "f7", {"sl1"}, kThickness, "other", "inPlane");
    web["curves"].push_back(edgeRef("b2", piece));
    steps.push_back(web);
    const Reply r = c.sync(triangleBody(steps));
    INFO(r.header.dump());
    INFO(stepResult(r, "f8").dump());
    REQUIRE(stateOf(r, "f8") == "ok");
    std::string token = piece;
    std::replace(token.begin(), token.end(), ':', '.');
    std::replace(token.begin(), token.end(), '#', '~');
    std::string top;
    for (const std::string& n : faceNames(r, "b1")) {
        INFO("face " << n);
        // No name of the wall carries the piece number of the edge as a piece number of its own.
        CHECK(n.find(".t2#") == std::string::npos);
        if (n == "f8:top:" + token) top = n;
    }
    REQUIRE_MESSAGE(!top.empty(), "no face f8:top:" << token);
    // The name is found again by a later step.
    steps.push_back(faceExtrude("f9", "b1", top, 2));
    const Reply on = c.sync(triangleBody(steps));
    INFO(stepResult(on, "f9").dump());
    CHECK(stateOf(on, "f9") != "error");
}

namespace {

// A sketch f7 on the xz plane (no curves of its own) that projects the hypotenuse t2 of the triangle body b2 (it lies in that plane) as
// "@edge:b2/f4:start:t2". Projected geometry is worked out at every rebuild and is no element of the sketch's lists.
Json projectingSketch(const std::string& id = "f7", const std::string& edge = "f4:start:t2") {
    Json projecting = sketchStep(id, Json{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}}, "xz");
    projecting["projections"] =
        Json::array({{{"mode", "project"}, {"sources", Json::array({{{"kind", "bodyEdge"}, {"edge", {{"body", "b2"}, {"edge", edge}}}}})}, {"linked", true}}});
    return projecting;
}

constexpr const char* kProjectedHypotenuse = "@edge:b2/f4:start:t2";

} // namespace

TEST_CASE("rib naming: a projected sketch curve is a curve a rib may name; its wall is named after it and found again") {
    Client c;
    const Reply probe = c.sync(triangleBody(Json::array({projectingSketch()})));
    REQUIRE_MESSAGE(stateOf(probe, "f7") == "ok", stepResult(probe, "f7").dump());
    const Json& lines = stepResult(probe, "f7")["projected"]["lines"];
    REQUIRE(lines.size() == 1);
    const std::string projected = lines[0]["id"].get<std::string>();
    CHECK(projected == kProjectedHypotenuse);

    // The hypotenuse (40,20)-(30,30) grows along its tangent to the wall (x = 5) and the floor (z = 5): the triangle (5,5) (55,5) (5,55), 50 * 50 / 2 mm2.
    const Json rib = ribStep("f8", "f7", projected);
    const Reply r = c.sync(triangleBody(Json::array({projectingSketch(), rib})));
    INFO(r.header.dump());
    INFO(stepResult(r, "f8").dump());
    REQUIRE(r.header["type"] == "modelResult");
    REQUIRE(stateOf(r, "f8") == "ok");
    CHECK(added(r) == doctest::Approx(50.0 * 50.0 / 2.0 * kThickness).epsilon(1e-9));
    CHECK(stepResult(r, "f8")["check"]["valid"] == true);
    // The face of the curve is named after it, with the characters of the name grammar replaced (rib::curveToken); no name of the wall holds a '@'
    // that would be read as a copy, or a '#' that would be read as a piece number.
    const std::string token = features::rib::curveToken(projected);
    std::string top;
    for (const std::string& n : faceNames(r, "b1")) {
        INFO("face " << n);
        if (n.rfind("f8:", 0) == 0) {
            CHECK(n.find('@') == std::string::npos);
            CHECK(n.find('#') == std::string::npos);
        }
        if (n == "f8:top:" + token) top = n;
    }
    REQUIRE_MESSAGE(!top.empty(), "no face f8:top:" << token);
    // A later step finds the face again, also after a rebuild of everything.
    Json steps = Json::array({projectingSketch(), rib, faceExtrude("f9", "b1", top, 2)});
    const Reply on = c.sync(triangleBody(steps));
    INFO(stepResult(on, "f9").dump());
    CHECK(stateOf(on, "f9") == "ok");
    const Reply again = c.sync(triangleBody(steps));
    CHECK(faceNames(again, "b1") == faceNames(on, "b1"));
    CHECK(volumeOf(again, "b1") == doctest::Approx(volumeOf(on, "b1")).epsilon(1e-12));
}

TEST_CASE("web naming: a projected sketch curve and a sketch line of the same sketch are two walls of one web") {
    Client c;
    // The sketch has its own line (5,40)-(40,5) beside the projected hypotenuse: the second wall holds the first, the union is the larger triangle.
    Json sketch = lineSketch("f7", 5, 40, 40, 5, "s");
    sketch["projections"] = projectingSketch()["projections"];
    Json web = wallStep("f8", "web", "f7", {"sl1"}, kThickness, "other", "inPlane");
    web["curves"].push_back(curveRef("f7", kProjectedHypotenuse));
    const Reply r = c.sync(triangleBody(Json::array({sketch, web})));
    INFO(r.header.dump());
    INFO(stepResult(r, "f8").dump());
    REQUIRE(r.header["type"] == "modelResult");
    REQUIRE(stateOf(r, "f8") == "ok");
    CHECK(added(r) == doctest::Approx(50.0 * 50.0 / 2.0 * kThickness).epsilon(1e-9));
    // The wall of the projected curve holds the smaller wall of the sketch line, so the top face of the projected curve carries the name.
    CHECK(faceNames(r, "b1").count("f8:top:" + features::rib::curveToken(kProjectedHypotenuse)) == 1);
}

TEST_CASE("rib: a projected sketch curve the sketch no longer projects is a reference problem with the reason projected_curve_gone, not a document error") {
    Client c;
    // The rib names the curve of the edge t2, but the sketch projects t1: the id does not exist at this rebuild.
    const Reply r = c.sync(triangleBody(Json::array({projectingSketch("f7", "f4:start:t1"), ribStep("f8", "f7", kProjectedHypotenuse)})));
    INFO(r.header.dump());
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(codeOf(r, "f8") == "reference_unsuitable");
    CHECK(stepResult(r, "f8")["problem"]["reason"] == "projected_curve_gone");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kBracket));
}

TEST_CASE("rib: next to a projected curve a curve that is none is still refused by the document check, by its path") {
    Client c;
    // Only an id with the '@' of projected geometry is taken without a look into the sketch's lists.
    Json bad = ribStep("f8", "f7", "nothing");
    bad["curves"] = Json::array({curveRef("f7", "@edge:b2/f4:start:t2"), curveRef("f7", "plain")});
    const Reply r = c.sync(triangleBody(Json::array({projectingSketch(), bad})));
    // The second curve, a plain id the sketch does not have, is still refused by the document check, with its path.
    CHECK(r.header["type"] == "error");
    CHECK(r.header["code"] == "bad_document");
    CHECK(r.header["message"].get<std::string>().find("names \"plain\", which is no line, circle, arc") != std::string::npos);
}

TEST_CASE("web naming: an edge of a copy (<name>@<step>.<place>) is written without '@'; its wall's faces are found again, also after a rebuild") {
    Client c;
    // b3: a copy of b2 5 mm along -x (pattern f5), its hypotenuse on x + z = 55 in the plane y = 0, named f4:start:t2@f5.1.
    const Json copy{{"id", "f5"},
                    {"type", "pattern"},
                    {"name", "f5"},
                    {"component", "root"},
                    {"source", "bodies"},
                    {"objects", Json::array({"b2"})},
                    {"layout", "rectangular"},
                    {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}},
                    {"count1", {{"value", 2}}},
                    {"distribution", "spacing"},
                    {"spacing1", mm(-5)},
                    {"operation", "newBody"},
                    {"body", "b3"}};
    const std::string edge = "f4:start:t2@f5.1";
    const std::string top = "f8:top:f4.start.t2^f5.1";
    CHECK(top == "f8:top:" + features::rib::curveToken(edge));
    // A web of the sketch line (5,40)-(40,5) and that edge: the edge's wall, the triangle (5,5) (50,5) (5,50), holds the line's and names
    // the faces. Then a sketch on its top face and a face extrusion of it (the join takes the face, so the sketch comes first).
    const auto make = [&](double thickness) {
        Json web = wallStep("f8", "web", "f7", {"sl1"}, thickness, "other", "inPlane");
        web["curves"].push_back(edgeRef("b3", edge));
        Json doc = triangleBody(Json::array({copy, lineSketch("f7", 5, 40, 40, 5, "s"), web, faceSketchStep("f9", "b1", top,
                                                            Json{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}}),
                                             faceExtrude("f10", "b1", top, 2)}));
        doc["components"][0]["bodies"].push_back(body("b3", "f5"));
        return doc;
    };
    const Reply r = c.sync(make(kThickness));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    INFO("f5: " << stepResult(r, "f5").dump());
    INFO("f8: " << stepResult(r, "f8").dump());
    INFO("f9: " << stepResult(r, "f9").dump());
    INFO("f10: " << stepResult(r, "f10").dump());
    REQUIRE(stateOf(r, "f5") == "ok");
    REQUIRE(edgeNames(r, "b3").count(edge) == 1);
    REQUIRE(stateOf(r, "f8") == "ok");
    CHECK(stateOf(r, "f9") == "ok");
    CHECK(stateOf(r, "f10") == "ok");
    // No name of b1 carries the '@' of the copy: the only copies in the document are b3's own names.
    for (const std::string& n : faceNames(r, "b1")) {
        INFO("face " << n);
        CHECK(n.find('@') == std::string::npos);
    }
    // After a rebuild with another thickness both still find their face.
    const Reply thicker = c.sync(make(4.0));
    REQUIRE_MESSAGE(thicker.header["type"] == "modelResult", thicker.header.dump());
    INFO("f9 thicker: " << stepResult(thicker, "f9").dump());
    INFO("f10 thicker: " << stepResult(thicker, "f10").dump());
    CHECK_FALSE(stepResult(thicker, "f8").value("cached", false));
    CHECK(stateOf(thicker, "f9") == "ok");
    CHECK(stateOf(thicker, "f10") == "ok");
}

TEST_CASE("rib naming: one rule writes every curve id into the names of the wall (curveToken)") {
    using features::rib::curveToken;
    // A sketch curve keeps its id; a body edge, a piece of one, a copy and a projected curve lose the characters of the name grammar.
    CHECK(curveToken("l1") == "l1");
    CHECK(curveToken("f2:side:m1") == "f2.side.m1");
    CHECK(curveToken("f2:side:m1#2") == "f2.side.m1~2");
    CHECK(curveToken("f2:side:m1@f9.1") == "f2.side.m1^f9.1");
    CHECK(curveToken("@edge:b2/f4:start:t2#1") == "^edge.b2/f4.start.t2~1");
    for (const char* id : {"l1", "f2:side:m1#2", "f2:end@f3.1#1", "@edge:b1/@sil:f2:x"}) CHECK(curveToken(id).find_first_of(":@#") == std::string::npos);
}

// ------------------------------------------------------------------------------------------------ along the sketch normal: corners and splines

namespace {

// A sketch on the inner face of the left wall of the channel (x = 5, normal +X; u = y, v = z): the corner (-5,20) (0,20) (0,30) as two lines.
Json cornerFace() {
    Json points = Json::array();
    Json constraints = fixedPoints({{"c1", {-5, 20}}, {"c2", {0, 20}}, {"c3", {0, 30}}}, points);
    const Json sketch{{"points", points}, {"lines", Json::array({line("l1", "c1", "c2"), line("l2", "c2", "c3")})}, {"circles", Json::array()}, {"constraints", constraints}};
    return faceSketchUp("f3", "b1", "f2:side:m6", sketch, 0, 0, 1);
}

constexpr double kChannel = (60.0 * 5.0 + 2.0 * 5.0 * 35.0) * 20.0;

} // namespace

TEST_CASE("rib along the normal: the outside of a corner is bridged, the inside of a corner is reference_unsuitable") {
    Client c;
    const auto sync = [&](const std::string& side) {
        return c.sync(channelDocument(Json::array({cornerFace(), wallStep("f4", "rib", "f3", {"l1", "l2"}, 4.0, side, "normal")})));
    };
    // Seen against the sketch normal the chain turns left at (0,20): left ("one") is the inside of the corner, right ("other") the outside.
    SUBCASE("the outside: two plates and the bridge between them, 50 mm across the gap") {
        const Reply r = sync("other");
        INFO(r.header.dump());
        INFO(stepResult(r, "f3").dump());
        INFO(stepResult(r, "f4").dump());
        REQUIRE(stateOf(r, "f4") == "ok");
        // 5 x 4 and 10 x 4 plus the triangle of the bridge (4 x 4 / 2), all 50 mm long.
        CHECK(volumeOf(r, "b1") - kChannel == doctest::Approx((5.0 * 4.0 + 10.0 * 4.0 + 8.0) * 50.0).epsilon(1e-9));
        CHECK(stepResult(r, "f4")["check"]["valid"] == true);
        CHECK(stepResult(r, "f4")["check"]["solids"] == 1);
        const auto faces = faceNames(r, "b1");
        CHECK(faces.count("f4:endcap:start") == 1);
        CHECK(faces.count("f4:endcap:end") == 1);
    }
    SUBCASE("the inside") {
        const Reply r = sync("one");
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(stateOf(r, "f4") == "error");
        CHECK(codeOf(r, "f4") == "reference_unsuitable");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kChannel));
    }
    SUBCASE("symmetric includes the inside") {
        const Reply r = sync("symmetric");
        REQUIRE(r.header["type"] == "modelResult");
        CHECK(codeOf(r, "f4") == "reference_unsuitable");
    }
}

TEST_CASE("rib along the normal: a spline is thickened by exact offsets; the wall is as large as length x thickness x gap") {
    Client c;
    // A cubic Bezier (clamped, one span) arched over the face of the left wall: poles in (u,v) = (y,z).
    const double p[4][2] = {{-6, 18}, {-2, 26}, {2, 26}, {6, 18}};
    Json points = Json::array();
    Json constraints = Json::array();
    Json poles = Json::array();
    for (int i = 0; i < 4; ++i) {
        const std::string id = "n" + std::to_string(i + 1);
        points.push_back(point(id, p[i][0], p[i][1]));
        constraints.push_back(constraint("k" + id, "fix", {id}));
        poles.push_back(id);
    }
    Json sketch{{"points", points}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", constraints}};
    sketch["splines"] = Json::array({{{"id", "s1"}, {"degree", 3}, {"poles", poles}, {"knots", {0.0, 1.0}}, {"mults", {4, 4}}, {"construction", false}}});
    const Reply r = c.sync(channelDocument(Json::array({faceSketchUp("f3", "b1", "f2:side:m6", sketch, 0, 0, 1), ribStep("f4", "f3", "s1", 2.0, "symmetric", "normal")})));
    INFO(r.header.dump());
    INFO(stepResult(r, "f3").dump());
    INFO(stepResult(r, "f4").dump());
    REQUIRE(stateOf(r, "f3") != "error");
    REQUIRE(stateOf(r, "f4") == "ok");
    // The length of the Bezier curve by fine sampling.
    double length = 0.0, px = p[0][0], pz = p[0][1];
    for (int i = 1; i <= 20000; ++i) {
        const double t = i / 20000.0, s = 1 - t;
        const double x = s * s * s * p[0][0] + 3 * s * s * t * p[1][0] + 3 * s * t * t * p[2][0] + t * t * t * p[3][0];
        const double z = s * s * s * p[0][1] + 3 * s * s * t * p[1][1] + 3 * s * t * t * p[2][1] + t * t * t * p[3][1];
        length += std::hypot(x - px, z - pz);
        px = x;
        pz = z;
    }
    CHECK(volumeOf(r, "b1") - kChannel == doctest::Approx(length * 2.0 * 50.0).epsilon(2e-3));
    CHECK(stepResult(r, "f4")["check"]["valid"] == true);
    CHECK(stepResult(r, "f4")["check"]["solids"] == 1);
}
