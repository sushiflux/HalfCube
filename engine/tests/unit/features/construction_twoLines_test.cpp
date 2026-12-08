// The construction plane "twoLines" (features/construction_def_twoLines.cpp) through a whole rebuild: the plane through two straight
// lines. Values are checked against the formulas (crossing lines, parallel lines, lines that only cross when extended), and every
// refusal by its name: skew lines with their distance, two lines on one line, a line or reference that is lost.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

TEST_CASE("construction plane twoLines: crossing lines span the plane, the normal is line1 x line2") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({twoLinesPlane("f3", originAxis("x"), originAxis("y")), twoLinesPlane("f4", originAxis("y"), originAxis("x")),
                                                    twoLinesPlane("f5", originAxis("x"), originAxis("z")), twoLinesPlane("f6", originAxis("y"), originAxis("z"))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPlane(planeOf(r, "f3"), 0, 0, 0, 0, 0, 1);
    checkPlane(planeOf(r, "f4"), 0, 0, 0, 0, 0, -1);
    checkPlane(planeOf(r, "f5"), 0, 0, 0, 0, -1, 0);
    checkPlane(planeOf(r, "f6"), 0, 0, 0, 1, 0, 0);
}

TEST_CASE("construction plane twoLines: lines that meet only when extended, edges of the box and a sketch line") {
    Client c;
    // The x axis and the vertical edge at (60, 0) meet at (60, 0, 0) beyond the edge's end; the plane is y = 0. The point is the first line's.
    const Reply r = c.sync(boxDocument(Json::array({twoLinesPlane("f3", originAxis("x"), edgeRef("b1", "f2:lateral:p2")), twoLinesPlane("f4", edgeRef("b1", "f2:lateral:p2"), originAxis("x")),
                                                    twoLinesPlane("f5", sketchCurve("f1", "l1"), sketchCurve("f1", "l4"))})));
    REQUIRE(r.header["outcome"] == "ok");
    const Plane a = planeOf(r, "f3");
    CHECK(a.origin.Distance(gp_Pnt(0, 0, 0)) < 1e-9);
    CHECK(std::abs(a.normal.Y()) == doctest::Approx(1.0));
    const Plane b = planeOf(r, "f4");
    CHECK(std::abs(b.normal.Y()) == doctest::Approx(1.0));
    // Swapped, the normal turns round.
    CHECK(a.normal.Dot(b.normal) == doctest::Approx(-1.0));
    // The sketch lines l1 (along x) and l4 (along -y, from (0, 40) to the origin) lie in the sketch plane, z = 0.
    checkPlane(planeOf(r, "f5"), 0, 0, 0, 0, 0, -1);
}

TEST_CASE("construction plane twoLines: parallel lines give the plane through both, the normal is line1 x the offset between them") {
    Client c;
    // The sketch lines l1 (y = 0, along +x) and l3 (y = 40, along -x) lie in z = 0; the top edges l1 and l3 of the box lie in z = 10.
    const Reply r = c.sync(boxDocument(Json::array({twoLinesPlane("f3", sketchCurve("f1", "l1"), sketchCurve("f1", "l3")), twoLinesPlane("f4", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l3")),
                                                    twoLinesPlane("f5", originAxis("x"), edgeRef("b1", "f2:end:l1"))})));
    REQUIRE(r.header["outcome"] == "ok");
    const Plane flat = planeOf(r, "f3");
    CHECK(flat.origin.Distance(gp_Pnt(0, 0, 0)) < 1e-9);
    checkPlane(flat, 0, 0, 0, 0, 0, 1);
    const Plane top = planeOf(r, "f4");
    CHECK(std::abs(top.normal.Z()) == doctest::Approx(1.0));
    CHECK(std::abs(offPlane(top, 30, 20, 10)) < 1e-9);
    // The x axis and the top edge l1 are parallel, 10 mm apart in z: the plane is y = 0.
    const Plane side = planeOf(r, "f5");
    CHECK(std::abs(side.normal.Y()) == doctest::Approx(1.0));
    CHECK(std::abs(offPlane(side, 30, 0, 10)) < 1e-9);
}

TEST_CASE("construction plane twoLines: skew lines are datum_degenerate with their distance, two lines on one line too") {
    Client c;
    // The x axis and the vertical edge at (60, 40) have the closest distance 40.
    const Reply r = c.sync(boxDocument(Json::array({twoLinesPlane("f3", originAxis("x"), edgeRef("b1", "f2:lateral:p3")), twoLinesPlane("f4", originAxis("x"), originAxis("x")),
                                                    twoLinesPlane("f5", originAxis("x"), sketchCurve("f1", "l1")), twoLinesPlane("f6", originAxis("z"), edgeRef("b1", "f2:lateral:p1"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkRefused(r, "f3", "datum_degenerate", "lines_skew");
    CHECK(stepResult(r, "f3")["problem"]["values"]["distance"].get<double>() == doctest::Approx(40.0));
    CHECK(stepResult(r, "f3")["problem"]["refs"] == Json::array({"f3"}));
    checkRefused(r, "f4", "datum_degenerate", "lines_identical");
    CHECK(stepResult(r, "f4")["problem"]["values"]["distance"].get<double>() == doctest::Approx(0.0).epsilon(1e-9));
    // The sketch line l1 lies on the x axis; the edge at the origin lies on the z axis.
    checkRefused(r, "f5", "datum_degenerate", "lines_identical");
    checkRefused(r, "f6", "datum_degenerate", "lines_identical");
}

TEST_CASE("construction plane twoLines: a lost line is named with its field, the first in the order of the fields is the step's") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({twoLinesPlane("f3", edgeRef("b1", "f2:lateral:p9"), originAxis("x")), twoLinesPlane("f4", originAxis("x"), edgeRef("b1", "f2:lateral:p9")),
                                                    twoLinesPlane("f5", edgeRef("b1", "f2:lateral:p9"), edgeRef("b1", "f2:lateral:p8"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f3", "definition.line1");
    checkLost(r, "f4", "definition.line2");
    checkLost(r, "f5", "definition.line1");
}

TEST_CASE("construction plane twoLines: a reference that is no line is refused when the document is checked") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({twoLinesPlane("f3", originPoint(), originAxis("x"))})));
    REQUIRE(r.header["type"] == "error");
    CHECK(r.header["code"] == "bad_document");
    CHECK(r.header["message"].get<std::string>().find("definition.line1") != std::string::npos);
}
