// The construction point "curvePlane" (features/construction_def_curvePlane.cpp): where a curve
// crosses a plane. A line or an arc counts as the whole line or circle (an edge that ends before the plane still crosses it), a spline
// is not continued beyond its ends; several crossings are ordered along the curve in its own direction and chosen by `which`. A line parallel
// to the plane, a curve that lies in it (its own message), a curve that does not reach it (with how close it comes) and a `which`
// beyond the crossings (with the count) are refused by name.
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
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

const double kBezier[4][2] = {{0, 0}, {3, 5}, {7, 5}, {10, 0}};
const double kBezierBack[4][2] = {{10, 0}, {7, 5}, {3, 5}, {0, 0}};

} // namespace

TEST_CASE("construction point curvePlane: a line crosses a plane, also beyond its end") {
    Client c;
    // The vertical edge at (0, 0) runs from z = 0 to z = 10. A plane at z = 4 cuts it; a plane at z = 25 only its extension.
    const Reply r = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 4), offsetPlane("f4", originPlane("xy"), 25), offsetPlane("f5", originPlane("xy"), -3),
                                                    curvePlaneStep("f6", edgeRef("b1", "f2:lateral:p1"), construction("f3")),
                                                    curvePlaneStep("f7", edgeRef("b1", "f2:lateral:p1"), construction("f4")),
                                                    curvePlaneStep("f8", edgeRef("b1", "f2:lateral:p1"), construction("f5")),
                                                    // The top front edge against the left side of the box (x = 0): it meets it at its end.
                                                    curvePlaneStep("f9", edgeRef("b1", "f2:end:l1"), faceRef("b1", "f2:side:l4"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkPointAt(r, "f6", 0, 0, 4);
    checkPointAt(r, "f7", 0, 0, 25);
    checkPointAt(r, "f8", 0, 0, -3);
    checkPointAt(r, "f9", 0, 0, 10);
}

TEST_CASE("construction point curvePlane: a circle crosses a plane twice, an arc counts as its whole circle, `which` chooses") {
    Client c;
    Figure a("a");
    a.circle(0, 0, 10);
    const double y = std::sqrt(91.0);
    // x = 3 cuts the circle at y = +-sqrt(91): the circle runs counter-clockwise, so it passes from the front of the plane (x > 3) to its back at the
    // upper crossing, which is the first.
    const Reply r = c.sync(onePlane(a, Json::array({offsetPlane("f2", originPlane("yz"), 3), curvePlaneStep("f3", curveRef("f1", "ac1"), construction("f2")),
                                                    curvePlaneStep("f4", curveRef("f1", "ac1"), construction("f2"), 0), curvePlaneStep("f5", curveRef("f1", "ac1"), construction("f2"), 1),
                                                    curvePlaneStep("f6", curveRef("f1", "ac1"), construction("f2"), 2)})));
    REQUIRE(r.header["type"] == "modelResult");
    checkPointAt(r, "f3", 3, y, 0);
    // The datum says how many crossings there are (Datum.crossings), whichever one was chosen.
    for (const char* id : {"f3", "f4", "f5"}) CHECK(stepResult(r, id)["datum"]["crossings"] == 2);
    checkPointAt(r, "f4", 3, y, 0);
    checkPointAt(r, "f5", 3, -y, 0);
    checkDegenerate(r, "f6", "it asks for crossing 3, but its curve crosses its plane in only 2 places", {{"count", 2}, {"crossing", 3}}, "crossing_number_too_large");

    // The quarter arc from (10, 0) to (0, 10) never reaches y = -4, its circle does, at x = +-sqrt(84). The normal of the plane points to -y, so the
    // circle passes to its back where it goes up, at +x.
    Figure b("a");
    b.arc(0, 0, 10, 0, 0, 10);
    const double x = std::sqrt(84.0);
    const Reply arc = c.sync(onePlane(b, Json::array({offsetPlane("f2", originPlane("xz"), 4), curvePlaneStep("f3", curveRef("f1", "aa1"), construction("f2")),
                                                      curvePlaneStep("f4", curveRef("f1", "aa1"), construction("f2"), 1)})));
    checkPointAt(arc, "f3", x, -4, 0);
    checkPointAt(arc, "f4", -x, -4, 0);
}

TEST_CASE("construction point curvePlane: a spline crosses only as far as it reaches, ordered along its own direction") {
    Client c;
    Figure a("a"), back("a");
    a.spline(kBezier);
    back.spline(kBezierBack);
    // The curve rises to 3.75. At y = 2 it crosses twice (x below and above 5); at y = 6 it stays 2.25 mm short.
    const auto doc = [&](const Figure& f) {
        return onePlane(f, Json::array({offsetPlane("f2", originPlane("xz"), -2), offsetPlane("f3", originPlane("xz"), -6), curvePlaneStep("f4", curveRef("f1", "an1"), construction("f2")),
                                        curvePlaneStep("f5", curveRef("f1", "an1"), construction("f2"), 1), curvePlaneStep("f6", curveRef("f1", "an1"), construction("f3"))}));
    };
    const Reply fwd = c.sync(doc(a));
    const Reply rev = c.sync(doc(back));
    const gp_Pnt f0 = pointOf(fwd, "f4"), f1 = pointOf(fwd, "f5"), r0 = pointOf(rev, "f4"), r1 = pointOf(rev, "f5");
    CHECK(f0.Y() == doctest::Approx(2.0));
    CHECK(f1.Y() == doctest::Approx(2.0));
    CHECK(f0.X() < 5.0);
    CHECK(f1.X() > 5.0);
    CHECK(r0.Distance(f1) < 1e-6);
    CHECK(r1.Distance(f0) < 1e-6);
    checkDegenerate(fwd, "f6", "its curve does not cross its plane: it comes as close as 2.25 mm",
                    {{"count", 0}, {"distance", 2.25}}, "curve_misses_plane");
}

TEST_CASE("construction point curvePlane: a line parallel to the plane, a curve in the plane, a circle that stays away") {
    Client c;
    // The top front edge (y = 0, z = 10, along x) is parallel to z = 3, 7 mm away, and lies in z = 10 and in the plane of nothing else; the top
    // edge at x = 0 (along y) lies in the left side of the box.
    const Reply r = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 3), offsetPlane("f4", originPlane("xy"), 10),
                                                    curvePlaneStep("f5", edgeRef("b1", "f2:end:l1"), construction("f3")),
                                                    curvePlaneStep("f6", edgeRef("b1", "f2:end:l1"), construction("f4")),
                                                    curvePlaneStep("f7", edgeRef("b1", "f2:end:l4"), faceRef("b1", "f2:side:l4"))})));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    checkDegenerate(r, "f5", "its line is parallel to its plane (7 mm away), so it never crosses it", {{"distance", 7}}, "line_parallel_to_plane");
    checkDegenerate(r, "f6", "its curve lies in its plane, so every point of the curve is a crossing and none is the one", {}, "curve_in_plane");
    checkDegenerate(r, "f7", "its curve lies in its plane", {}, "curve_in_plane");

    // A circle of radius 5 around the origin in the xy plane: the plane z = 5 is parallel to it, x = 8 stays 3 mm beyond it, z = 0 holds it,
    // and x = 5 only touches it, at (5, 0).
    Figure a("a");
    a.circle(0, 0, 5);
    const Reply circle = c.sync(onePlane(a, Json::array({offsetPlane("f2", originPlane("xy"), 5), offsetPlane("f3", originPlane("yz"), 8),
                                                         curvePlaneStep("f4", curveRef("f1", "ac1"), construction("f2")), curvePlaneStep("f5", curveRef("f1", "ac1"), construction("f3")),
                                                         curvePlaneStep("f6", curveRef("f1", "ac1"), originPlane("xy")), offsetPlane("f7", originPlane("yz"), 5),
                                                         curvePlaneStep("f8", curveRef("f1", "ac1"), construction("f7"))})));
    checkDegenerate(circle, "f4", "its curve does not cross its plane: it comes as close as 5 mm", {{"count", 0}, {"distance", 5}}, "curve_misses_plane");
    checkDegenerate(circle, "f5", "its curve does not cross its plane: it comes as close as 3 mm", {{"count", 0}, {"distance", 3}}, "curve_misses_plane");
    checkDegenerate(circle, "f6", "its curve lies in its plane", {}, "curve_in_plane");
    checkPointAt(circle, "f8", 5, 0, 0, 1e-6);
}

TEST_CASE("construction point curvePlane: the crossing at the start of a circle is the first one, however its plane is turned") {
    Client c;
    // A circle of radius 10 about (3, 0) on a plane through the x axis: it starts at (13, 0, 0), on the plane that stands upright on its own
    // through the same axis. Turned by some angles the calculation finds the start a hair before the circle begins.
    for (double angle = 5; angle < 90; angle += 5) {
        INFO("turned by " << angle);
        Figure a("a");
        a.circle(3, 0, 10);
        Json sketch = sketchOnPlane("f3", "f1", a.json());
        sketch["plane"]["up"] = {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}};
        // The circle itself and both rims of the cylinder pulled up from it by 20 mm.
        const Json curves[] = {curveRef("f3", "ac1"), edgeRef("b1", "f4:start:ac1"), edgeRef("b1", "f4:end:ac1")};
        Json steps = Json::array({tiltedPlane("f1", angle), tiltedPlane("f2", angle + 90), sketch, profileExtrude("f4", "f3", "ac1", 20, "newBody", "b1")});
        for (int k = 0; k < 3; ++k)
            for (int which : {0, 1}) steps.push_back(curvePlaneStep("f" + std::to_string(10 + 2 * k + which), curves[k], construction("f2"), which));
        const Reply r = c.sync(document(steps, Json::array({body("b1", "f4")})));
        REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
        for (int k = 0; k < 3; ++k) {
            INFO("curve " << k);
            CHECK(pointOf(r, "f" + std::to_string(10 + 2 * k)).X() == doctest::Approx(13.0));
            CHECK(pointOf(r, "f" + std::to_string(11 + 2 * k)).X() == doctest::Approx(-7.0));
        }
    }
}

TEST_CASE("construction point curvePlane: the crossing at the start of a circle is the first one, a hair before or behind it") {
    Client c;
    Figure a("a");
    a.circle(0, 0, 10);
    for (double off : {0.0, 1e-13, -1e-13, 1e-10, -1e-10, 1e-8, -1e-8}) {
        INFO("the plane lies " << off << " mm beside the start");
        const Reply r = c.sync(onePlane(a, Json::array({offsetPlane("f3", originPlane("xz"), off), curvePlaneStep("f4", curveRef("f1", "ac1"), construction("f3"))})));
        checkPointAt(r, "f4", 10, 0, 0, 1e-6);
    }
}

TEST_CASE("construction point curvePlane: a reference that is no curve or no plane makes the document bad, a lost one is named") {
    Client c;
    for (const Json& step : {curvePlaneStep("f3", originAxis("x"), originPlane("xy")), curvePlaneStep("f3", edgeRef("b1", "f2:end:l1"), originAxis("x")),
                             curvePlaneStep("f3", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2"))}) {
        INFO(step.dump());
        const Reply bad = c.sync(boxDocument(Json::array({step})));
        CHECK(bad.header["type"] == "error");
        CHECK(bad.header["code"] == "bad_document");
    }
    const Reply lost = c.sync(boxDocument(Json::array({curvePlaneStep("f3", edgeRef("b1", "f2:end:l9"), originPlane("xy")), curvePlaneStep("f4", edgeRef("b1", "f2:end:l1"), faceRef("b1", "f2:side:l9"))})));
    REQUIRE(lost.header["type"] == "modelResult");
    checkLost(lost, "f3", "definition.curve");
    checkLost(lost, "f4", "definition.plane");
    // The plane of a face that is no plane: a cylinder's side.
    Figure cyl("a");
    cyl.circle(100, 0, 5);
    const Reply round = c.sync(boxDocument(Json::array({sketchStep("f3", disc("1", 100, 0, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2"),
                                                        curvePlaneStep("f5", edgeRef("b1", "f2:end:l1"), faceRef("b2", "f4:side:c1"))}),
                                           Json::array({body("b2", "f4")})));
    CHECK(problemOf(round, "f5") == "face_not_planar");
}
