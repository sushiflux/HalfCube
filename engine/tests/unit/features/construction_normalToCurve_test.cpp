// The construction plane "normalToCurve" (features/construction_def_normalToCurve.cpp) through a whole rebuild: the plane stands
// perpendicular to a curve at the foot of the perpendicular from a point, its normal the curve's tangent there. Values are checked
// against the formulas (a line, a circle, a body edge), the warning of a point beyond the end of the curve, and every refusal by its
// name: a point at the centre of a circle, a curve or point that is lost.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

TEST_CASE("construction plane normalToCurve: on a sketch line, at the foot of the point, the normal along the line as drawn") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const Json corner = vertexRef("b1", vertexAt(box, "b1", 60, 40, 10));
    // l1 runs from (0, 0) to (60, 0) in the sketch f1.
    const Reply r = c.sync(boxDocument(Json::array({normalToCurvePlane("f3", sketchCurve("f1", "l1"), corner), normalToCurvePlane("f4", sketchCurve("f1", "l1"), originPoint())})));
    REQUIRE(r.header["outcome"] == "ok");
    // The foot of (60, 40, 10) on the line is (60, 0, 0), and the point lies in the plane.
    const Plane p = planeOf(r, "f3");
    checkPlane(p, 60, 0, 0, 1, 0, 0);
    CHECK(std::abs(offPlane(p, 60, 40, 10)) < 1e-9);
    // A point on the curve is its own foot.
    checkPlane(planeOf(r, "f4"), 0, 0, 0, 1, 0, 0);
    CHECK(stateOf(r, "f3") == "ok");
}

TEST_CASE("construction plane normalToCurve: on a circle, the plane contains the axis through the point and the tangent is perpendicular to the radius") {
    Client c;
    // The circle c1 of radius 5 around (100, 0) in the sketch f3 (not extruded); from the origin the foot is (95, 0, 0).
    const Reply r = c.sync(boxDocument(Json::array({sketchStep("f3", disc("1", 100, 0, 5)), normalToCurvePlane("f4", sketchCurve("f3", "c1"), originPoint())})));
    REQUIRE(r.header["outcome"] == "ok");
    const Plane p = planeOf(r, "f4");
    CHECK(p.origin.Distance(gp_Pnt(95, 0, 0)) < 1e-9);
    CHECK(std::abs(p.normal.Y()) == doctest::Approx(1.0));
    CHECK(std::abs(offPlane(p, 0, 0, 0)) < 1e-9);
    CHECK(stateOf(r, "f4") == "ok");
}

TEST_CASE("construction plane normalToCurve: on a body edge, in the direction of the edge's own curve") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const Json corner = vertexRef("b1", vertexAt(box, "b1", 60, 40, 10));
    // The top edge l1 runs along x at y = 0, z = 10; the circle edge of a cylinder is a full circle.
    const Reply r = c.sync(withDisc(100, 0, 5, Json::array({normalToCurvePlane("f5", edgeRef("b1", "f2:end:l1"), corner), normalToCurvePlane("f6", edgeRef("b2", "f4:end:c1"), originPoint())})));
    REQUIRE(r.header["outcome"] == "ok");
    const Plane line = planeOf(r, "f5");
    CHECK(line.origin.Distance(gp_Pnt(60, 0, 10)) < 1e-9);
    CHECK(std::abs(line.normal.X()) == doctest::Approx(1.0));
    const Plane circle = planeOf(r, "f6");
    CHECK(circle.origin.Distance(gp_Pnt(95, 0, 10)) < 1e-9);
    CHECK(std::abs(circle.normal.Y()) == doctest::Approx(1.0));
}

TEST_CASE("construction plane normalToCurve: a point beyond the end of the curve warns, the plane stands at the end") {
    Client c;
    // A block from (80, 10) to (100, 30), 10 high, as the body b2: its corner (80, 10, 0) is beyond the end of l1, which ends at x = 60.
    Json doc = boxDocument(Json::array({sketchStep("f3", block(80, 10, 100, 30)), profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "newBody", "b2")}), Json::array({body("b2", "f4")}));
    const Reply boxes = c.sync(doc);
    REQUIRE(boxes.header["outcome"] == "ok");
    const Json beyond = vertexRef("b2", vertexAt(boxes, "b2", 80, 10, 0));
    doc["timeline"].push_back(normalToCurvePlane("f6", sketchCurve("f1", "l1"), beyond));
    const Reply r = c.sync(doc);
    // A warning of a step is no failure of the document: the answer is ok or warning, the step builds.
    REQUIRE(r.header["outcome"] == "warning");
    INFO(stepResult(r, "f6").dump());
    CHECK(stateOf(r, "f6") == "warning");
    CHECK(problemOf(r, "f6") == "datum_point_beyond_curve");
    CHECK(stepResult(r, "f6")["problem"]["values"]["distance"].get<double>() == doctest::Approx(std::hypot(20.0, 10.0)));
    CHECK(stepResult(r, "f6")["problem"]["refs"] == Json::array({"f6"}));
    // The plane is built through the end of the curve and does not contain the point.
    const Plane p = planeOf(r, "f6");
    checkPlane(p, 60, 0, 0, 1, 0, 0);
    CHECK(offPlane(p, 80, 10, 0) == doctest::Approx(20.0));
    // A later step can use it like any plane.
    doc["timeline"].push_back(offsetPlane("f7", {{"kind", "construction"}, {"step", "f6"}}, 2));
    const Reply used = c.sync(doc);
    REQUIRE(used.header["outcome"] == "warning");
    CHECK(stateOf(used, "f7") == "ok");
    checkPlane(planeOf(used, "f7"), 62, 0, 0, 1, 0, 0);
}

TEST_CASE("construction plane normalToCurve: a point at the centre of a circle has no single foot, datum_degenerate") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({sketchStep("f3", disc("1", 0, 0, 5)), normalToCurvePlane("f4", sketchCurve("f3", "c1"), originPoint())})));
    REQUIRE(r.header["type"] == "modelResult");
    checkRefused(r, "f4", "datum_degenerate", "point_at_curve_centre");
    CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"f4"}));
}

TEST_CASE("construction plane normalToCurve: a lost curve or point is named with its field, nothing else is taken") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({normalToCurvePlane("f3", edgeRef("b1", "f2:end:l9"), originPoint()), normalToCurvePlane("f4", edgeRef("b1", "f2:end:l1"), vertexRef("b1", "f2:end:p9")),
                                                    normalToCurvePlane("f5", edgeRef("b1", "f2:end:l9"), vertexRef("b1", "f2:end:p9"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f3", "definition.curve");
    checkLost(r, "f4", "definition.point");
    checkLost(r, "f5", "definition.curve");
}
