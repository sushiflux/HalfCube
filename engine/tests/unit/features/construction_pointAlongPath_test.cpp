// The construction point "alongPath" (features/construction_def_pointAlongPath.cpp): the point of a
// chain of curves at a share of its length or at a distance from its start, in the direction the chain runs (a single curve in its
// own direction, several in their order, `flip` the other way round). A position off the path, a path without length and a path that
// is not one connected chain are refused by name, with the length that was measured.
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

Json onePlane(const Figure& a, const Json& steps) {
    Json all = Json::array({figureStep("f1", "xy", a)});
    for (const Json& s : steps) all.push_back(s);
    return stepsDocument(all);
}
Json path(std::initializer_list<const char*> curves) {
    Json out = Json::array();
    for (const char* id : curves) out.push_back(curveRef("f1", id));
    return out;
}

constexpr double kPi = std::numbers::pi;

} // namespace

TEST_CASE("construction point alongPath: a line at a share and at a distance, the chain turned round") {
    Client c;
    Figure a("a");
    a.line(0, 0, 40, 0);
    const Reply r = c.sync(onePlane(a, Json::array({alongPathStep("f2", path({"al1"}), fraction(0.25)), alongPathStep("f3", path({"al1"}), distance(30)),
                                                    alongPathStep("f4", path({"al1"}), fraction(0.25), true), alongPathStep("f5", path({"al1"}), fraction(0)),
                                                    alongPathStep("f6", path({"al1"}), fraction(1)), alongPathStep("f7", path({"al1"}), distance(40))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f2", 10, 0, 0);
    checkPointAt(r, "f3", 30, 0, 0);
    checkPointAt(r, "f4", 30, 0, 0);
    checkPointAt(r, "f5", 0, 0, 0);
    checkPointAt(r, "f6", 40, 0, 0);
    // The distance may be the whole length exactly.
    checkPointAt(r, "f7", 40, 0, 0);
}

TEST_CASE("construction point alongPath: a line and a quarter arc, the length counts along the curves, not in their parameters") {
    Client c;
    // 40 mm along x, then a quarter circle of radius 20 around (40, 20) from (40, 0) to (60, 20): length 40 + 10 pi.
    Figure a("a");
    a.line(0, 0, 40, 0).arc(40, 20, 40, 0, 60, 20);
    const double length = 40.0 + 10.0 * kPi;
    const Json both = path({"al1", "aa1"});
    const Reply r = c.sync(onePlane(a, Json::array({alongPathStep("f2", both, fraction(0.5)), alongPathStep("f3", both, distance(40 + 5 * kPi)), alongPathStep("f4", both, fraction(1)),
                                                    alongPathStep("f5", both, distance(40)), alongPathStep("f6", both, fraction(0.5), true)})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f2", length / 2.0, 0, 0, 1e-6);
    // Halfway round the arc: 45 degrees below the centre's level, 20 away from the centre.
    checkPointAt(r, "f3", 40 + 20 * std::cos(kPi / 4), 20 - 20 * std::sin(kPi / 4), 0, 1e-6);
    checkPointAt(r, "f4", 60, 20, 0, 1e-9);
    // Exactly where the line meets the arc.
    checkPointAt(r, "f5", 40, 0, 0, 1e-6);
    // Turned round: the chain starts at (60, 20); halfway along its length is the same place as before measured from the other end.
    checkPointAt(r, "f6", length / 2.0, 0, 0, 1e-6);
}

TEST_CASE("construction point alongPath: the direction comes from the order of the curves, a closed curve starts at its seam") {
    Client c;
    // l1 from (0, 0) to (10, 0), l2 from (10, 0) to (10, 10): in the order l1, l2 the path starts at (0, 0), in the order l2, l1 at (10, 10).
    Figure a("a");
    a.line(0, 0, 10, 0).line(10, 0, 10, 10).circle(30, 0, 10);
    const Reply r = c.sync(onePlane(a, Json::array({alongPathStep("f2", path({"al1", "al2"}), fraction(0)), alongPathStep("f3", path({"al2", "al1"}), fraction(0)),
                                                    alongPathStep("f4", path({"al2", "al1"}), distance(10)), alongPathStep("f5", path({"ac1"}), fraction(0)),
                                                    alongPathStep("f6", path({"ac1"}), fraction(1)), alongPathStep("f7", path({"ac1"}), fraction(0.25))})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f2", 0, 0, 0);
    checkPointAt(r, "f3", 10, 10, 0);
    checkPointAt(r, "f4", 10, 0, 0);
    // The circle's start and end are one place; a quarter of it further on is a quarter turn round (counter-clockwise).
    const gp_Pnt start = pointOf(r, "f5");
    CHECK(start.Distance(pointOf(r, "f6")) < 1e-9);
    CHECK(start.Distance(gp_Pnt(30, 0, 0)) == doctest::Approx(10.0));
    const gp_Pnt quarter = pointOf(r, "f7");
    CHECK(quarter.Distance(gp_Pnt(30, 0, 0)) == doctest::Approx(10.0));
    CHECK(quarter.Distance(start) == doctest::Approx(10.0 * std::sqrt(2.0)));
}

TEST_CASE("construction point alongPath: a position off the path is refused with what was asked and the length") {
    Client c;
    Figure a("a");
    a.line(0, 0, 40, 0);
    const Json one = path({"al1"});
    const Reply r = c.sync(onePlane(a, Json::array({alongPathStep("f2", one, fraction(1.5)), alongPathStep("f3", one, fraction(-0.1)), alongPathStep("f4", one, distance(41)),
                                                    alongPathStep("f5", one, distance(-1)), alongPathStep("f6", one, fraction(1.0000001))})));
    checkDegenerate(r, "f2", "its position, a share of 1.5 of the path, lies off the path (a share goes from 0 to 1)", {{"fraction", 1.5}, {"length", 40}}, "fraction_off_path");
    checkDegenerate(r, "f3", "a share of -0.1 of the path", {{"fraction", -0.1}, {"length", 40}}, "fraction_off_path");
    checkDegenerate(r, "f4", "its position, 41 mm from the start, lies off the path, which is 40 mm long", {{"distance", 41}, {"length", 40}}, "distance_off_path");
    checkDegenerate(r, "f5", "its position, -1 mm from the start, lies off the path", {{"distance", -1}, {"length", 40}}, "distance_off_path");
    checkDegenerate(r, "f6", "lies off the path", {{"fraction", 1.0000001}, {"length", 40}}, "fraction_off_path");
}

TEST_CASE("construction point alongPath: curves that are no connected chain, and a non-finite position, are refused") {
    Client c;
    // Two lines that do not meet: a gap. The same line twice. A closed curve with another curve.
    Figure a("a");
    a.line(0, 0, 10, 0).line(20, 0, 30, 0).circle(50, 0, 5);
    const Reply r = c.sync(onePlane(a, Json::array({alongPathStep("f2", path({"al1", "al2"}), fraction(0.5)), alongPathStep("f3", path({"al1", "al1"}), fraction(0.5)),
                                                    alongPathStep("f4", path({"al1", "ac1"}), fraction(0.5))})));
    REQUIRE(r.header["type"] == "modelResult");
    for (const char* id : {"f2", "f3", "f4"}) {
        INFO("step " << id << ": " << stepResult(r, id).dump());
        CHECK(stateOf(r, id) == "error");
        CHECK(problemOf(r, id) == "reference_unsuitable");
        CHECK_FALSE(stepResult(r, id).contains("datum"));
    }
    // An empty path is a bad document, a distance in the wrong unit too.
    Json empty = onePlane(a, Json::array({alongPathStep("f2", Json::array(), fraction(0.5))}));
    const Reply bad = c.sync(empty);
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_document");
    Json unit = onePlane(a, Json::array({alongPathStep("f2", path({"al1"}), distance(5))}));
    stepOf(unit, "f2")["definition"]["position"]["distance"]["unit"] = "deg";
    const Reply wrongUnit = c.sync(unit);
    CHECK(wrongUnit.header["type"] == "error");
    CHECK(wrongUnit.header["code"] == "bad_document");
}

TEST_CASE("construction point alongPath: body edges as the path, one edge and a chain of two") {
    Client c;
    // Around the corner (60, 0, 10): along the top front edge towards it, then along the top right edge. 60 + 40 = 100 mm.
    const Json both = Json::array({edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2")});
    const Reply r = c.sync(boxDocument(Json::array({alongPathStep("f3", both, distance(70)), alongPathStep("f4", both, distance(70), true), alongPathStep("f5", both, fraction(0.6)),
                                                    alongPathStep("f6", Json::array({edgeRef("b1", "f2:end:l9")}), fraction(0.5))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkPointAt(r, "f3", 60, 10, 10);
    // Turned round the chain starts at the far end of the right edge (60, 40, 10), 40 mm up that edge, then along the front edge.
    checkPointAt(r, "f4", 30, 0, 10);
    checkPointAt(r, "f5", 60, 0, 10);
    checkLost(r, "f6", "definition.path[0]");
}
