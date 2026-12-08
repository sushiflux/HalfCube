// The construction point "threePlanes" (features/construction_def_threePlanes.cpp): the point where three planes
// meet, solved from the plane equations with the determinant of the unit normals. Two parallel planes and three planes that all run
// parallel to one line are refused with the determinant (the limit is the sine of the angular tolerance, 1e-7), a point beyond the
// model extent with extent_exceeded, a face that is not flat with face_not_planar, and a reference that is no plane or a list that
// does not have exactly three planes makes the document bad.
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

namespace {

Json withCylinder(const Json& steps) {
    Json all = Json::array({sketchStep("f3", disc("1", 100, 0, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4")}));
}

} // namespace

TEST_CASE("construction point threePlanes: the origin planes meet at the origin, offset planes at the offsets") {
    Client c;
    // The xz plane stands on -Y (its sketch frame is X, Z and its normal X x Z = -Y), so an offset of -4 puts it at y = 4; the yz plane stands on +X.
    const Reply r = c.sync(stepsDocument(Json::array(
        {threePlanesStep("f1", originPlane("xy"), originPlane("xz"), originPlane("yz")), offsetPlane("f2", originPlane("xy"), 5), offsetPlane("f3", originPlane("xz"), -4),
         offsetPlane("f4", originPlane("yz"), 7), threePlanesStep("f5", construction("f2"), construction("f3"), construction("f4")),
         // The order of the planes does not change the point.
         threePlanesStep("f6", construction("f4"), construction("f2"), construction("f3"))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f1", 0, 0, 0);
    checkPointAt(r, "f5", 7, 4, 5);
    checkPointAt(r, "f6", 7, 4, 5);
}

TEST_CASE("construction point threePlanes: a tilted plane, solved exactly") {
    Client c;
    // z = y (the xy plane turned 45 degrees around the x axis), x = 2 and y = 4: the point (2, 4, 4).
    const Reply r = c.sync(stepsDocument(Json::array({tiltedPlane("f1", 45), offsetPlane("f2", originPlane("yz"), 2), offsetPlane("f3", originPlane("xz"), -4),
                                                      threePlanesStep("f4", construction("f1"), construction("f2"), construction("f3"))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f4", 2, 4, 4, 1e-12);
}

TEST_CASE("construction point threePlanes: the faces of a box meet in its corner, and follow it") {
    Client c;
    Json doc = boxDocument(Json::array({threePlanesStep("f3", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:side:l3"))}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f3", 60, 40, 10);
    CHECK(r.header["bodies"].size() == 1);
    CHECK_FALSE(stepResult(r, "f3").contains("check"));
    // Cached when nothing it reads moved, built again when the box does.
    stepOf(doc, "f3")["name"] = "Ecke";
    CHECK(stepResult(c.sync(doc), "f3").value("cached", false));
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    CHECK_FALSE(stepResult(taller, "f3").value("cached", false));
    checkPointAt(taller, "f3", 60, 40, 30);
}

TEST_CASE("construction point threePlanes: two parallel planes, the same plane twice and planes parallel to one line are degenerate") {
    Client c;
    const Reply r = c.sync(stepsDocument(Json::array(
        {offsetPlane("f1", originPlane("xy"), 5),
         // Two parallel planes (and a third that crosses them), the same plane twice, and the plane facing the other way (the xz plane is
         // the y = 0 plane facing -Y: an offset of 0 is the same plane).
         threePlanesStep("f2", originPlane("xy"), construction("f1"), originPlane("yz")), threePlanesStep("f3", originPlane("xy"), originPlane("xy"), originPlane("yz")),
         // Three planes through the x axis: xy, xz and the plane tilted 30 degrees. All three are parallel to it: no single point.
         tiltedPlane("f4", 30), threePlanesStep("f5", originPlane("xy"), originPlane("xz"), construction("f4")),
         // A plane parallel to the tilted one, 3 mm along its normal, with x = 0 and y = 0: the z axis meets it once, in a valid point.
         offsetPlane("f6", construction("f4"), 3), threePlanesStep("f7", originPlane("yz"), originPlane("xz"), construction("f6"))})));
    checkDegenerate(r, "f2", "two of its three planes are parallel (or lie in one place), so the three planes meet in no single point", {{"determinant", 0}}, "three_planes_two_parallel");
    checkDegenerate(r, "f3", "two of its three planes are parallel (or lie in one place)", {{"determinant", 0}}, "three_planes_two_parallel");
    checkDegenerate(r, "f5", "its three planes all run parallel to one line, so they meet in no single point", {{"determinant", 0}}, "three_planes_parallel_to_line");
    // The planes x = 0 and y = 0 meet in the z axis, which the plane parallel to the x axis (not to the z axis) crosses once.
    checkPointAt(r, "f7", 0, 0, 3 / std::cos(30.0 * std::numbers::pi / 180.0), 1e-9);
}

TEST_CASE("construction point threePlanes: the limit is the sine of 1e-7 rad on the determinant") {
    Client c;
    // z = 0, the plane through the x axis turned by a small angle, and x = 0: the determinant of the unit normals is sin(angle).
    const auto doc = [&](double degrees) {
        return stepsDocument(Json::array({tiltedPlane("f1", degrees), threePlanesStep("f2", originPlane("xy"), construction("f1"), originPlane("yz"))}));
    };
    // 5e-6 degrees = 8.7e-8 rad is below the limit: the planes xy and the tilted one count as parallel.
    const Reply below = c.sync(doc(5e-6));
    checkDegenerate(below, "f2", "two of its three planes are parallel (or lie in one place)", {{"determinant", std::sin(5e-6 * std::numbers::pi / 180.0)}}, "three_planes_two_parallel");
    // 1e-5 degrees = 1.7e-7 rad is above it: the point is made (they all contain the origin).
    const Reply above = c.sync(doc(1e-5));
    REQUIRE(above.header["outcome"] == "ok");
    checkPointAt(above, "f2", 0, 0, 0, 1e-9);
}

TEST_CASE("construction point threePlanes: a point beyond the model extent is extent_exceeded, not a distant point") {
    Client c;
    // xy offset 5 (z = 5), the plane through the x axis turned by 1e-4 degrees (z = y tan(1.7e-6 rad)) and x = 0 meet at y = 5 / tan(1.7e-6) = 2.9e6 mm.
    const Reply r = c.sync(stepsDocument(Json::array({offsetPlane("f1", originPlane("xy"), 5), tiltedPlane("f2", 1e-4), threePlanesStep("f3", construction("f1"), construction("f2"), originPlane("yz"))})));
    INFO(stepResult(r, "f3").dump());
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "extent_exceeded");
    CHECK_FALSE(stepResult(r, "f3").contains("datum"));
}

TEST_CASE("construction point threePlanes: a face that is not flat is face_not_planar with its field, a list of two planes makes the document bad") {
    Client c;
    const Reply r = c.sync(withCylinder(Json::array({threePlanesStep("f5", faceRef("b1", "f2:end"), faceRef("b2", "f4:side:c1"), originPlane("yz")),
                                                     threePlanesStep("f6", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l9"), originPlane("yz"))})));
    REQUIRE(r.header["type"] == "modelResult");
    INFO(stepResult(r, "f5").dump());
    CHECK(problemOf(r, "f5") == "face_not_planar");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["field"] == "definition.planes[1]");
    checkLost(r, "f6", "definition.planes[1]");

    Json two = boxDocument(Json::array({threePlanesStep("f3", originPlane("xy"), originPlane("xz"), originPlane("yz"))}));
    stepOf(two, "f3")["definition"]["planes"].erase(2);
    const Reply fewer = c.sync(two);
    CHECK(fewer.header["type"] == "error");
    CHECK(fewer.header["code"] == "bad_document");
    // An axis is no plane.
    Json wrong = boxDocument(Json::array({threePlanesStep("f3", originPlane("xy"), originPlane("xz"), originAxis("x"))}));
    const Reply bad = c.sync(wrong);
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_document");
}
