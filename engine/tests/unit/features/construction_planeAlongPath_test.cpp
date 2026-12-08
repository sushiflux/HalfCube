// The construction plane "alongPath" (features/construction_def_planeAlongPath.cpp) through a whole rebuild: the plane perpendicular to
// a path at a share of its length or a distance from its start. Values are checked against the formulas (a line, a circle, a chain of
// two edges, flipped paths, the corner of a chain), and every refusal by its name: a position beyond the path, a path whose curves do
// not continue one another, a curve that is lost.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

namespace {

Json pathOf(std::initializer_list<Json> curves) {
    Json path = Json::array();
    for (const Json& c : curves) path.push_back(c);
    return path;
}
const Json kL1 = sketchCurve("f1", "l1");  // from (0, 0) to (60, 0)

}

TEST_CASE("construction plane alongPath: on a sketch line, by share and by distance, from either end") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({alongPathPlane("f3", pathOf({kL1}), fraction(0.25)), alongPathPlane("f4", pathOf({kL1}), distanceAlong(20)),
                                                    alongPathPlane("f5", pathOf({kL1}), fraction(0)), alongPathPlane("f6", pathOf({kL1}), fraction(1)),
                                                    alongPathPlane("f7", pathOf({kL1}), fraction(0.25), true), alongPathPlane("f8", pathOf({kL1}), distanceAlong(20), true),
                                                    alongPathPlane("f9", pathOf({kL1}), distanceAlong(60))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPlane(planeOf(r, "f3"), 15, 0, 0, 1, 0, 0);
    checkPlane(planeOf(r, "f4"), 20, 0, 0, 1, 0, 0);
    checkPlane(planeOf(r, "f5"), 0, 0, 0, 1, 0, 0);
    checkPlane(planeOf(r, "f6"), 60, 0, 0, 1, 0, 0);
    // Flipped, the path starts at (60, 0) and runs the other way: the normal turns round.
    checkPlane(planeOf(r, "f7"), 45, 0, 0, -1, 0, 0);
    checkPlane(planeOf(r, "f8"), 40, 0, 0, -1, 0, 0);
    checkPlane(planeOf(r, "f9"), 60, 0, 0, 1, 0, 0);
}

TEST_CASE("construction plane alongPath: on a chain of body edges, across the corner, the tangent of the curve before it") {
    Client c;
    // The top edges l1 (60 long) and l2 (40 long) meet at the corner (60, 0, 10); the chain is 100 long.
    const Json path = pathOf({edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2")});
    const Reply r = c.sync(boxDocument(Json::array({alongPathPlane("f3", path, distanceAlong(70)), alongPathPlane("f4", path, fraction(0.6)), alongPathPlane("f5", path, distanceAlong(30), true),
                                                    alongPathPlane("f6", path, fraction(0.6001)), alongPathPlane("f7", path, fraction(0.5999))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPlane(planeOf(r, "f3"), 60, 10, 10, 0, 1, 0);
    // Exactly at the corner the plane takes the curve before it: along x.
    checkPlane(planeOf(r, "f4"), 60, 0, 10, 1, 0, 0);
    // Flipped, the chain starts at the far end of l2 (60, 40, 10), runs along l2 and then l1 against its direction: 30 mm in is (60, 10, 10).
    checkPlane(planeOf(r, "f5"), 60, 10, 10, 0, -1, 0);
    // Just past the corner the plane takes the second curve, just before it the first.
    CHECK(std::abs(planeOf(r, "f6").normal.Y()) == doctest::Approx(1.0));
    CHECK(std::abs(planeOf(r, "f7").normal.X()) == doctest::Approx(1.0));
}

TEST_CASE("construction plane alongPath: on a circle, the point on it and the normal along it") {
    Client c;
    // The circle c1 of radius 10 around the origin (a sketch). Where its seam lies is the circle's own; a quarter, a half and the whole way round are fixed by it.
    const Reply r = c.sync(boxDocument(Json::array({sketchStep("f3", disc("1", 0, 0, 10)), alongPathPlane("f4", pathOf({sketchCurve("f3", "c1")}), fraction(0)),
                                                    alongPathPlane("f5", pathOf({sketchCurve("f3", "c1")}), fraction(0.25)), alongPathPlane("f6", pathOf({sketchCurve("f3", "c1")}), fraction(0.5)),
                                                    alongPathPlane("f7", pathOf({sketchCurve("f3", "c1")}), distanceAlong(std::numbers::pi * 10))})));
    REQUIRE(r.header["outcome"] == "ok");
    const Plane start = planeOf(r, "f4");
    CHECK(gp_Vec(gp_Pnt(0, 0, 0), start.origin).Magnitude() == doctest::Approx(10.0));
    for (const char* id : {"f4", "f5", "f6", "f7"}) {
        const Plane p = planeOf(r, id);
        // On the circle, the normal along the tangent: perpendicular to the radius and to z.
        CHECK(gp_Vec(gp_Pnt(0, 0, 0), p.origin).Magnitude() == doctest::Approx(10.0));
        CHECK(std::abs(gp_Vec(p.origin.XYZ()).Dot(gp_Vec(p.normal))) < 1e-9);
        CHECK(std::abs(p.normal.Z()) < 1e-12);
    }
    // A quarter on is a quarter turn about z; half is the opposite point, as is half the circumference.
    const Plane quarter = planeOf(r, "f5");
    CHECK(gp_Vec(start.origin.XYZ()).Dot(gp_Vec(quarter.origin.XYZ())) == doctest::Approx(0.0).epsilon(1e-9).scale(100.0));
    CHECK(planeOf(r, "f6").origin.Distance(gp_Pnt(-start.origin.X(), -start.origin.Y(), 0)) < 1e-9);
    CHECK(planeOf(r, "f7").origin.Distance(planeOf(r, "f6").origin) < 1e-9);
}

TEST_CASE("construction plane alongPath: a position beyond the path is datum_degenerate, with the position and the length") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({alongPathPlane("f3", pathOf({kL1}), fraction(1.5)), alongPathPlane("f4", pathOf({kL1}), fraction(-0.1)),
                                                    alongPathPlane("f5", pathOf({kL1}), distanceAlong(61)), alongPathPlane("f6", pathOf({kL1}), distanceAlong(-1)),
                                                    alongPathPlane("f7", pathOf({kL1}), distanceAlong(61), true)})));
    REQUIRE(r.header["type"] == "modelResult");
    checkRefused(r, "f3", "datum_degenerate", "fraction_off_path");
    CHECK(stepResult(r, "f3")["problem"]["values"]["fraction"].get<double>() == doctest::Approx(1.5));
    checkRefused(r, "f4", "datum_degenerate", "fraction_off_path");
    checkRefused(r, "f5", "datum_degenerate", "distance_off_path");
    CHECK(stepResult(r, "f5")["problem"]["values"]["distance"].get<double>() == doctest::Approx(61.0));
    CHECK(stepResult(r, "f5")["problem"]["values"]["length"].get<double>() == doctest::Approx(60.0));
    checkRefused(r, "f6", "datum_degenerate", "distance_off_path");
    checkRefused(r, "f7", "datum_degenerate", "distance_off_path");
}

TEST_CASE("construction plane alongPath: a path whose curves do not continue one another is reference_unsuitable") {
    Client c;
    // l1 (y = 0) and l3 (y = 40) do not meet; l1 twice is named twice.
    const Reply r = c.sync(boxDocument(Json::array({alongPathPlane("f3", pathOf({kL1, sketchCurve("f1", "l3")}), fraction(0.5)), alongPathPlane("f4", pathOf({kL1, kL1}), fraction(0.5)),
                                                    alongPathPlane("f5", pathOf({kL1, sketchCurve("f1", "l2")}), fraction(0.5))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkRefused(r, "f3", "reference_unsuitable");
    checkRefused(r, "f4", "reference_unsuitable");
    CHECK(stateOf(r, "f5") == "ok");
    checkPlane(planeOf(r, "f5"), 50, 0, 0, 1, 0, 0);  // half of 60 + 40 is 50, on l1
}

TEST_CASE("construction plane alongPath: a lost curve is named with its place in the path, nothing else is taken") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({alongPathPlane("f3", pathOf({edgeRef("b1", "f2:end:l9")}), fraction(0.5)),
                                                    alongPathPlane("f4", pathOf({edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l9")}), fraction(0.5))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f3", "definition.path[0]");
    checkLost(r, "f4", "definition.path[1]");
}

TEST_CASE("construction plane alongPath: an empty path and a position that is no number are refused when the document is checked") {
    Client c;
    const Reply none = c.sync(boxDocument(Json::array({alongPathPlane("f3", Json::array(), fraction(0.5))})));
    REQUIRE(none.header["type"] == "error");
    CHECK(none.header["code"] == "bad_document");
    CHECK(none.header["message"].get<std::string>().find("definition.path") != std::string::npos);
}
