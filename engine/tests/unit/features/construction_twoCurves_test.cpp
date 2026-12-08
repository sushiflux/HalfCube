// The construction point "twoCurves" (features/construction_def_twoCurves.cpp): where two
// curves cross, with several crossings ordered along the first curve in its own direction and chosen by `which`; lines and circles
// count as the whole curve (an arc as its full circle, two edges that only meet when extended still cross), splines are not
// continued beyond their ends; skew lines, parallel lines, curves that miss each other and a `which` beyond the crossings are refused with what was
// measured (the distance between the lines, the count) and never made into a point from the middle of the shortest connection.
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>
#include <string_view>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

namespace {

// Two figures on the xy plane (f1) and the xz plane (f2), then the steps.
Json twoFigures(const Figure& a, const Figure& b, const Json& steps) {
    Json all = Json::array({figureStep("f1", "xy", a), figureStep("f2", "xz", b)});
    for (const Json& s : steps) all.push_back(s);
    return stepsDocument(all);
}
Json onePlane(const Figure& a, const Json& steps) {
    Json all = Json::array({figureStep("f1", "xy", a)});
    for (const Json& s : steps) all.push_back(s);
    return stepsDocument(all);
}

Json& stepOfList(Json& steps, std::string_view id) {
    for (Json& s : steps)
        if (s["id"] == std::string(id)) return s;
    FAIL("no step " << id);
    return steps;
}

const double kBezier[4][2] = {{0, 0}, {3, 5}, {7, 5}, {10, 0}};
const double kBezierBack[4][2] = {{10, 0}, {7, 5}, {3, 5}, {0, 0}};

} // namespace

TEST_CASE("construction point twoCurves: two lines that cross, in the same sketch and in two sketches in 3D") {
    Client c;
    Figure a("a");
    a.line(0, 0, 10, 10).line(0, 10, 10, 0);
    const Reply flat = c.sync(onePlane(a, Json::array({twoCurvesStep("f3", curveRef("f1", "al1"), curveRef("f1", "al2"))})));
    REQUIRE(flat.header["outcome"] == "ok");
    checkPointAt(flat, "f3", 5, 5, 0);
    // A line along x in the xy plane and a vertical line in the xz plane meet at (5, 0, 0).
    Figure x("a"), z("b");
    x.line(0, 0, 10, 0);
    z.line(5, -5, 5, 5);
    const Reply space = c.sync(twoFigures(x, z, Json::array({twoCurvesStep("f3", curveRef("f1", "al1"), curveRef("f2", "bl1"))})));
    REQUIRE(space.header["outcome"] == "ok");
    checkPointAt(space, "f3", 5, 0, 0);
    // The point does not depend on the order of the curves.
    const Reply swapped = c.sync(twoFigures(x, z, Json::array({twoCurvesStep("f3", curveRef("f2", "bl1"), curveRef("f1", "al1"))})));
    checkPointAt(swapped, "f3", 5, 0, 0);
}

TEST_CASE("construction point twoCurves: lines meet beyond their ends, an arc counts as its whole circle") {
    Client c;
    // The first line ends at x = 4, the second stands at x = 10: they meet at (10, 0) only when the first is extended.
    Figure a("a");
    a.line(0, 0, 4, 0).line(10, -5, 10, 5);
    const Reply extended = c.sync(onePlane(a, Json::array({twoCurvesStep("f3", curveRef("f1", "al1"), curveRef("f1", "al2"))})));
    checkPointAt(extended, "f3", 10, 0, 0);
    // The quarter arc from (10, 0) to (0, 10) around the origin; the line y = -4 meets the circle at x = -+sqrt(84), where the arc is not.
    Figure b("a");
    b.arc(0, 0, 10, 0, 0, 10).line(-20, -4, 20, -4);
    const double x = std::sqrt(84.0);
    const Json doc = onePlane(b, Json::array({twoCurvesStep("f3", curveRef("f1", "al1"), curveRef("f1", "aa1")), twoCurvesStep("f4", curveRef("f1", "al1"), curveRef("f1", "aa1"), 1),
                                              twoCurvesStep("f5", curveRef("f1", "aa1"), curveRef("f1", "al1"), 1)}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    checkPointAt(r, "f3", -x, -4, 0, 1e-9);
    checkPointAt(r, "f4", x, -4, 0, 1e-9);
    // With the arc first the crossings are ordered along its circle, beginning with the one that comes first along the line, at -x: which 1 is the
    // one at +x.
    checkPointAt(r, "f5", x, -4, 0, 1e-9);
}

TEST_CASE("construction point twoCurves: a line through a circle crosses twice, `which` chooses, the order follows the first curve's own direction") {
    Client c;
    Figure a("a");
    a.line(-30, 3, 30, 3).line(30, 3, -30, 3).circle(0, 0, 10);
    const double x = std::sqrt(91.0);
    const auto steps = [&](const char* line) {
        return Json::array({twoCurvesStep("f3", curveRef("f1", line), curveRef("f1", "ac1")), twoCurvesStep("f4", curveRef("f1", line), curveRef("f1", "ac1"), 0),
                            twoCurvesStep("f5", curveRef("f1", line), curveRef("f1", "ac1"), 1), twoCurvesStep("f6", curveRef("f1", line), curveRef("f1", "ac1"), 2)});
    };
    // Along +x: the crossing at -x comes first.
    const Reply forward = c.sync(onePlane(a, steps("al1")));
    checkPointAt(forward, "f3", -x, 3, 0);
    // The datum says how many crossings there are (Datum.crossings), whichever one was chosen.
    for (const char* id : {"f3", "f4", "f5"}) CHECK(stepResult(forward, id)["datum"]["crossings"] == 2);
    checkPointAt(forward, "f4", -x, 3, 0);
    checkPointAt(forward, "f5", x, 3, 0);
    checkDegenerate(forward, "f6", "it asks for crossing 3, but its two curves cross in only 2 places", {{"count", 2}, {"crossing", 3}}, "crossing_number_too_large");
    // The same line drawn the other way round: the order turns round.
    const Reply back = c.sync(onePlane(a, steps("al2")));
    checkPointAt(back, "f3", x, 3, 0);
    checkPointAt(back, "f5", -x, 3, 0);
    // The circle first: the crossing that comes first along the line begins, and the same two points come out once each.
    const Reply circleFirst = c.sync(onePlane(a, Json::array({twoCurvesStep("f3", curveRef("f1", "ac1"), curveRef("f1", "al1"), 0),
                                                              twoCurvesStep("f4", curveRef("f1", "ac1"), curveRef("f1", "al1"), 1)})));
    const gp_Pnt p0 = pointOf(circleFirst, "f3"), p1 = pointOf(circleFirst, "f4");
    CHECK(p0.X() == doctest::Approx(-x));
    CHECK(p1.X() == doctest::Approx(x));
    // `which` counts from 0 and one crossing alone is the first: a count of 1.
    Figure b("a");
    b.line(0, 0, 10, 10).line(0, 10, 10, 0);
    const Reply single = c.sync(onePlane(b, Json::array({twoCurvesStep("f3", curveRef("f1", "al1"), curveRef("f1", "al2"), 0)})));
    CHECK(stepResult(single, "f3")["datum"]["crossings"] == 1);
    const Reply one = c.sync(onePlane(b, Json::array({twoCurvesStep("f3", curveRef("f1", "al1"), curveRef("f1", "al2"), 1)})));
    checkDegenerate(one, "f3", "it asks for crossing 2, but its two curves cross in only 1 place", {{"count", 1}, {"crossing", 2}}, "crossing_number_too_large");
}

TEST_CASE("construction point twoCurves: a spline counts only as far as it reaches, a line through it crosses inside") {
    Client c;
    Figure a("a");
    a.spline(kBezier).line(5, -10, 5, 10).line(15, -10, 15, 10);
    // The curve rises to y = 3.75 at x = 5; the line x = 15 lies beyond its end at (10, 0), 5 mm away.
    const Reply r = c.sync(onePlane(a, Json::array({twoCurvesStep("f3", curveRef("f1", "an1"), curveRef("f1", "al1")), twoCurvesStep("f4", curveRef("f1", "an1"), curveRef("f1", "al2"))})));
    checkPointAt(r, "f3", 5, 3.75, 0, 1e-9);
    checkDegenerate(r, "f4", "do not meet", {{"distance", 5}}, "curves_miss");
    // A line that crosses the spline twice: y = 2 at two places, ordered along the spline from its first pole; reversed poles reverse them.
    Figure b("a");
    b.spline(kBezier).line(-5, 2, 15, 2);
    Figure back("a");
    back.spline(kBezierBack).line(-5, 2, 15, 2);
    const auto both = [&](const Figure& f) {
        return onePlane(f, Json::array({twoCurvesStep("f3", curveRef("f1", "an1"), curveRef("f1", "al1")), twoCurvesStep("f4", curveRef("f1", "an1"), curveRef("f1", "al1"), 1)}));
    };
    const Reply fwd = c.sync(both(b));
    const Reply rev = c.sync(both(back));
    const gp_Pnt f0 = pointOf(fwd, "f3"), f1 = pointOf(fwd, "f4"), r0 = pointOf(rev, "f3"), r1 = pointOf(rev, "f4");
    CHECK(f0.Y() == doctest::Approx(2.0));
    CHECK(f1.Y() == doctest::Approx(2.0));
    CHECK(f0.X() < 5.0);
    CHECK(f1.X() > 5.0);
    CHECK(r0.Distance(f1) < 1e-6);
    CHECK(r1.Distance(f0) < 1e-6);
}

TEST_CASE("construction point twoCurves: skew lines, parallel lines and lines on one line are refused with their distance, never a middle point") {
    Client c;
    // The x axis direction at y = 0, z = 0, and a line along y at x = 0, z = 5 (the yz plane's sketch x is Y, its y is Z): skew, 5 mm apart.
    Figure x("a"), y("b");
    x.line(0, 0, 10, 0);
    y.line(0, 5, 10, 5);
    Json skew = Json::array({figureStep("f1", "xy", x), figureStep("f2", "yz", y), twoCurvesStep("f3", curveRef("f1", "al1"), curveRef("f2", "bl1"))});
    const Reply s = c.sync(stepsDocument(skew));
    checkDegenerate(s, "f3", "its two lines are skew (5 mm apart at the closest), so they never cross", {{"distance", 5}}, "curves_skew");
    CHECK(stepResult(s, "f3")["problem"]["message"].get<std::string>().find("no point is made from the middle of their shortest connection") != std::string::npos);

    Figure parallel("a");
    parallel.line(0, 0, 10, 0).line(0, 3, 10, 3).line(20, 0, 30, 0);
    const Reply p = c.sync(onePlane(parallel, Json::array({twoCurvesStep("f3", curveRef("f1", "al1"), curveRef("f1", "al2")), twoCurvesStep("f4", curveRef("f1", "al1"), curveRef("f1", "al3"))})));
    checkDegenerate(p, "f3", "its two lines are parallel (3 mm apart), so they never cross", {{"distance", 3}}, "curves_parallel");
    // Two lines on one line cross everywhere: no single point.
    checkDegenerate(p, "f4", "its two curves lie on one line, so every point of it is a crossing and none is the one", {{"distance", 0}}, "curves_identical");
}

TEST_CASE("construction point twoCurves: curves that miss each other say how close they come") {
    Client c;
    Figure a("a");
    a.circle(0, 0, 5).line(-20, 8, 20, 8).circle(30, 0, 5);
    const Reply r = c.sync(onePlane(a, Json::array({twoCurvesStep("f3", curveRef("f1", "ac1"), curveRef("f1", "al1")), twoCurvesStep("f4", curveRef("f1", "ac1"), curveRef("f1", "ac2"))})));
    checkDegenerate(r, "f3", "its two curves do not meet: they come as close as 3 mm", {{"distance", 3}}, "curves_miss");
    checkDegenerate(r, "f4", "its two curves do not meet: they come as close as 20 mm", {{"distance", 20}}, "curves_miss");
    // Touching circles: the one crossing, once.
    Figure t("a");
    t.circle(0, 0, 5).circle(10, 0, 5);
    const Reply touch = c.sync(onePlane(t, Json::array({twoCurvesStep("f3", curveRef("f1", "ac1"), curveRef("f1", "ac2"))})));
    checkPointAt(touch, "f3", 5, 0, 0, 1e-6);
}

TEST_CASE("construction point twoCurves: body edges, also the corner two edges share") {
    Client c;
    // The top front edge (y = 0, z = 10) and the vertical edge at (60, 0): they meet at the corner (60, 0, 10).
    const Reply corner = c.sync(boxDocument(Json::array({twoCurvesStep("f3", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:lateral:p2")),
                                                        // The top front edge and the bottom edge at x = 0 (z = 0, y 0..40) are skew, 10 mm apart.
                                                        twoCurvesStep("f4", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:start:l4")),
                                                        // The vertical edge at (0, 0) crosses the top front edge extended: at the corner (0, 0, 10) too.
                                                        twoCurvesStep("f5", edgeRef("b1", "f2:lateral:p1"), edgeRef("b1", "f2:end:l1"))})));
    REQUIRE(corner.header["type"] == "modelResult");
    checkPointAt(corner, "f3", 60, 0, 10);
    checkDegenerate(corner, "f4", "its two lines are skew (10 mm apart at the closest)", {{"distance", 10}}, "curves_skew");
    checkPointAt(corner, "f5", 0, 0, 10);
}

TEST_CASE("construction point twoCurves: a reference that is no curve makes the document bad, a curve that is lost is named") {
    Client c;
    const Json refused = boxDocument(Json::array({twoCurvesStep("f3", originAxis("x"), edgeRef("b1", "f2:end:l1"))}));
    const Reply bad = c.sync(refused);
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_document");
    const Reply lost = c.sync(boxDocument(Json::array({twoCurvesStep("f3", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l9"))})));
    REQUIRE(lost.header["type"] == "modelResult");
    checkLost(lost, "f3", "definition.curve2");
}

TEST_CASE("construction point twoCurves: circles about one axis miss each other, only two lines are called parallel") {
    Client c;
    Figure a("a"), b("b");
    a.circle(0, 0, 10).circle(0, 0, 15).circle(0, 0, 10);
    b.circle(0, 0, 10);
    Json steps = Json::array({figureStep("f1", "xy", a), offsetPlane("f2", originPlane("xy"), 4), sketchOnPlane("f3", "f2", b.json()),
                              twoCurvesStep("f4", curveRef("f1", "ac1"), curveRef("f1", "ac2")), twoCurvesStep("f5", curveRef("f1", "ac1"), curveRef("f3", "bc1")),
                              twoCurvesStep("f6", curveRef("f1", "ac1"), curveRef("f1", "ac3"))});
    stepOfList(steps, "f3")["plane"]["up"] = {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}};
    const Reply r = c.sync(stepsDocument(steps));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    checkDegenerate(r, "f4", "do not meet", {{"distance", 5}}, "curves_miss");
    checkDegenerate(r, "f5", "do not meet", {{"distance", 4}}, "curves_miss");
    for (const char* id : {"f4", "f5", "f6"}) CHECK(stepResult(r, id)["problem"]["message"].get<std::string>().find("parallel") == std::string::npos);
    CHECK(stepResult(r, "f6")["problem"]["reason"] == "curves_identical");
}
