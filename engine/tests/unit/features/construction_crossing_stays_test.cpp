// The number of a crossing (`which` of the construction points "curvePlane" and "twoCurves") names the same crossing after a change that does
// not touch it: a notch that takes the start of a rim away or cuts the rim next to a crossing or at it, an arc of a sketch that begins somewhere
// else, a spline edge that has lost its beginning. A crossing that moves keeps its number while it goes round the whole curve.
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

namespace {

double rad(double degrees) { return degrees * std::numbers::pi / 180.0; }

// A hole of radius r through everything at (x, y), as the sketch f5 and the cut f6.
Json holeAt(double x, double y, double r) {
    return Json::array({sketchStep("f5", disc("9", x, y, r)), profileExtrude("f6", "f5", "c9", 30, "cut", "b1")});
}

// The block x0..x1, y0..y1 cut away, as the sketch f5 and the cut f6.
Json cutAway(double x0, double y0, double x1, double y1) {
    Json k{{"points", Json::array({point("r1", x0, y0), point("r2", x1, y0), point("r3", x1, y1), point("r4", x0, y1)})},
           {"lines", Json::array({line("n1", "r1", "r2"), line("n2", "r2", "r3"), line("n3", "r3", "r4"), line("n4", "r4", "r1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    for (const char* p : {"r1", "r2", "r3", "r4"}) k["constraints"].push_back(constraint("k" + std::string(p), "fix", {p}));
    return Json::array({sketchStep("f5", k), profileExtrude("f6", "f5", "n1,n2,n3,n4", 30, "cut", "b1")});
}

// The curve of sketch f1 (its only region `region`) pulled up by 20 into b1, the steps in between, then the points.
Json pulledUp(const Json& sketch, const std::string& region, const Json& between, const Json& points) {
    Json steps = Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", region, 20, "newBody", "b1")});
    for (const Json& s : between) steps.push_back(s);
    for (const Json& s : points) steps.push_back(s);
    return document(steps, Json::array({body("b1", "f2")}));
}

// An ellipse around the origin, major radius 20 along x, minor radius 10.
Json ellipseSketch() {
    Json s{{"points", Json::array({point("ec", 0, 0), point("ea", 20, 0), point("eb", 0, 10)})},
           {"lines", Json::array()},
           {"circles", Json::array()},
           {"ellipses", Json::array({{{"id", "el"}, {"center", "ec"}, {"majorEnd", "ea"}, {"minorEnd", "eb"}, {"construction", false}}})},
           {"constraints", Json::array()}};
    for (const char* p : {"ec", "ea", "eb"}) s["constraints"].push_back(constraint("k" + std::string(p), "fix", {p}));
    return s;
}

// The steps `ids` stand where they did before.
void checkSame(const Reply& before, const Reply& after, const std::vector<const char*>& ids) {
    for (const char* id : ids) {
        const gp_Pnt a = pointOf(before, id), b = pointOf(after, id);
        INFO(id << " was at " << a.X() << ", " << a.Y() << ", " << a.Z() << " and is at " << b.X() << ", " << b.Y() << ", " << b.Z());
        CHECK(a.Distance(b) < 1e-6);
    }
}

} // namespace

TEST_CASE("crossing stays chosen: a hole anywhere on the rim of a cylinder leaves the crossings of the rim with a plane and with a line") {
    Client c;
    Figure cross("a"), other("b");
    cross.line(0, -20, 0, 20);
    other.circle(12, 0, 10);
    // The top rim with the plane x = 0, the bottom rim with the line x = 0 and with a circle around (12, 0).
    const Json points = Json::array({sketchStep("f8", cross.json()), sketchStep("f9", other.json()), curvePlaneStep("f10", edgeRef("b1", "f2:end:c1"), originPlane("yz"), 0),
                                     curvePlaneStep("f11", edgeRef("b1", "f2:end:c1"), originPlane("yz"), 1), twoCurvesStep("f12", edgeRef("b1", "f2:start:c1"), curveRef("f8", "al1"), 0),
                                     twoCurvesStep("f13", edgeRef("b1", "f2:start:c1"), curveRef("f8", "al1"), 1), twoCurvesStep("f14", edgeRef("b1", "f2:start:c1"), curveRef("f9", "bc1"), 0),
                                     twoCurvesStep("f15", edgeRef("b1", "f2:start:c1"), curveRef("f9", "bc1"), 1)});
    const Reply plain = c.sync(pulledUp(disc("1", 0, 0, 10), "c1", Json::array(), points));
    REQUIRE(plain.header["outcome"] == "ok");
    CHECK(pointOf(plain, "f10").Distance(pointOf(plain, "f11")) == doctest::Approx(20.0));
    CHECK(pointOf(plain, "f12").Distance(pointOf(plain, "f13")) == doctest::Approx(20.0));
    CHECK(pointOf(plain, "f14").Distance(pointOf(plain, "f15")) == doctest::Approx(16.0));
    for (int at = 0; at < 360; at += 10) {
        INFO("a hole at " << at << " degrees");
        const Reply r = c.sync(pulledUp(disc("1", 0, 0, 10), "c1", holeAt(10 * std::cos(rad(at)), 10 * std::sin(rad(at)), 2), points));
        REQUIRE_MESSAGE(r.header.value("outcome", "") == "ok", (r.header.contains("steps") ? r.header["steps"] : r.header).dump());
        checkSame(plain, r, {"f10", "f11", "f12", "f13", "f14", "f15"});
    }
    // The other round curve cut in the same way: its rim belongs to a second cylinder, and the hole goes through that one only.
    const auto two = [&](const Json& between) {
        Json steps = Json::array({sketchStep("f1", disc("1", 0, 0, 10)), profileExtrude("f2", "f1", "c1", 20, "newBody", "b1"), sketchStep("f3", disc("2", 12, 0, 10)),
                                  profileExtrude("f4", "f3", "c2", 20, "newBody", "b2")});
        for (const Json& s : between) steps.push_back(s);
        for (int which : {0, 1}) steps.push_back(twoCurvesStep("f" + std::to_string(10 + which), edgeRef("b1", "f2:end:c1"), edgeRef("b2", "f4:end:c2"), which));
        return document(steps, Json::array({body("b1", "f2"), body("b2", "f4")}));
    };
    const Reply whole = c.sync(two(Json::array()));
    REQUIRE(whole.header["outcome"] == "ok");
    for (int at = 0; at < 360; at += 30) {
        INFO("a hole in the second cylinder at " << at << " degrees");
        Json cut = Json::array({sketchStep("f5", disc("9", 12 + 10 * std::cos(rad(at)), 10 * std::sin(rad(at)), 2)), profileExtrude("f6", "f5", "c9", 30, "cut", "b2")});
        checkSame(whole, c.sync(two(cut)), {"f10", "f11"});
    }
}

TEST_CASE("crossing stays chosen: an arc of a sketch may begin anywhere") {
    Client c;
    Reply plain;
    for (int start = -20; start < 290; start += 10) {
        INFO("the arc runs from " << start << " to 300 degrees");
        Figure a("a");
        a.arc(0, 0, 10 * std::cos(rad(start)), 10 * std::sin(rad(start)), 10 * std::cos(rad(300)), 10 * std::sin(rad(300))).line(-20, 3, 20, 3);
        // The centre and the start of the arc fix its radius; its end stays where it is drawn.
        Json sketch = a.json();
        sketch["constraints"].erase(2);
        Json steps = Json::array({sketchStep("f1", sketch)});
        for (int which : {0, 1}) {
            steps.push_back(curvePlaneStep("f" + std::to_string(2 + which), curveRef("f1", "aa1"), originPlane("yz"), which));
            steps.push_back(twoCurvesStep("f" + std::to_string(4 + which), curveRef("f1", "aa1"), curveRef("f1", "al1"), which));
        }
        const Reply r = c.sync(stepsDocument(steps));
        REQUIRE_MESSAGE(r.header.value("outcome", "") == "ok", (r.header.contains("steps") ? r.header["steps"] : r.header).dump());
        if (start == -20) plain = r;
        checkSame(plain, r, {"f2", "f3", "f4", "f5"});
    }
}

TEST_CASE("crossing stays chosen: a crossing keeps its number while the plane turns once round the cylinder") {
    Client c;
    // The plane through the axis of the cylinder, turned about it: both crossings go once round the rim, also over its start.
    gp_Pnt before[2];
    for (int angle = 0; angle <= 360; angle += 5) {
        INFO("turned by " << angle);
        Json points = Json::array({planeStep("f7", {{"kind", "angle"}, {"axis", originAxis("z")}, {"plane", originPlane("yz")}, {"angle", deg(angle)}})});
        for (int which : {0, 1}) points.push_back(curvePlaneStep("f" + std::to_string(10 + which), edgeRef("b1", "f2:end:c1"), construction("f7"), which));
        // A notch at 10 degrees, so the edge itself begins next to the start of its circle.
        const Reply r = c.sync(pulledUp(disc("1", 0, 0, 10), "c1", holeAt(10 * std::cos(rad(10)), 10 * std::sin(rad(10)), 1), points));
        REQUIRE_MESSAGE(r.header.value("outcome", "") == "ok", (r.header.contains("steps") ? r.header["steps"] : r.header).dump());
        for (int which : {0, 1}) {
            const gp_Pnt p = pointOf(r, "f" + std::to_string(10 + which));
            if (angle > 0) CHECK(p.Distance(before[which]) == doctest::Approx(20 * std::sin(rad(2.5))));
            before[which] = p;
        }
    }
}

TEST_CASE("crossing stays chosen: the rim of an elliptic body that has lost its beginning, also beyond the crossings") {
    Client c;
    Figure cross("a");
    cross.line(-30, 4, 30, 4);
    Json points = Json::array({offsetPlane("f7", originPlane("yz"), 5), sketchStep("f8", cross.json())});
    for (int which : {0, 1}) {
        points.push_back(curvePlaneStep("f" + std::to_string(10 + which), edgeRef("b1", "f2:end:el"), construction("f7"), which));
        points.push_back(twoCurvesStep("f" + std::to_string(12 + which), edgeRef("b1", "f2:start:el"), curveRef("f8", "al1"), which));
    }
    const Reply plain = c.sync(pulledUp(ellipseSketch(), "el", Json::array(), points));
    REQUIRE(plain.header["outcome"] == "ok");
    CHECK(std::abs(pointOf(plain, "f10").Y() - pointOf(plain, "f11").Y()) == doctest::Approx(20 * std::sqrt(1 - 1.0 / 16)));
    // The ellipse begins at (20, 0); everything from x on is cut away, and from below or above the axis only.
    for (double x : {19.0, 18.0, 10.0, 6.0, 4.0, 0.0, -10.0})
        for (const auto& [y0, y1] : {std::pair{-20.0, 20.0}, std::pair{-20.0, 1.0}, std::pair{-1.0, 20.0}}) {
            INFO("cut off from x = " << x << " between y = " << y0 << " and " << y1);
            const Reply r = c.sync(pulledUp(ellipseSketch(), "el", cutAway(x, y0, 30, y1), points));
            REQUIRE_MESSAGE(r.header.value("outcome", "") == "ok", (r.header.contains("steps") ? r.header["steps"] : r.header).dump());
            checkSame(plain, r, {"f10", "f11", "f12", "f13"});
        }
}

TEST_CASE("crossing stays chosen: a spline edge that has lost its beginning") {
    Client c;
    // A spline that rises, falls and rises again, closed by lines; the plane y = 5 meets it three times.
    Figure f("a");
    f.spline({{0, 0}, {20, 40}, {40, -30}, {60, 10}});
    Json sketch = f.json();
    sketch["points"].push_back(point("q1", 60, -30));
    sketch["points"].push_back(point("q2", 0, -30));
    for (const char* p : {"q1", "q2"}) sketch["constraints"].push_back(constraint("k" + std::string(p), "fix", {p}));
    sketch["lines"] = Json::array({line("m1", "ap4", "q1"), line("m2", "q1", "q2"), line("m3", "q2", "ap1")});
    Figure cross("b");
    cross.line(-20, 5, 80, 5);
    Json points = Json::array({offsetPlane("f7", originPlane("xz"), -5), sketchStep("f8", cross.json())});
    for (int which : {0, 1, 2}) {
        points.push_back(curvePlaneStep("f" + std::to_string(10 + which), edgeRef("b1", "f2:end:an1"), construction("f7"), which));
        points.push_back(twoCurvesStep("f" + std::to_string(14 + which), edgeRef("b1", "f2:start:an1"), curveRef("f8", "bl1"), which));
    }
    const Reply plain = c.sync(pulledUp(sketch, "an1,m1,m2,m3", Json::array(), points));
    REQUIRE_MESSAGE(plain.header["outcome"] == "ok", plain.header.dump());
    const double first = pointOf(plain, "f10").X();
    CHECK(first < pointOf(plain, "f11").X());
    CHECK(pointOf(plain, "f11").X() < pointOf(plain, "f12").X());
    // Cut off from the left: first only a little, then beyond the first crossing, then beyond the second.
    for (double to : {first / 2, first + 1, pointOf(plain, "f11").X() + 1}) {
        INFO("cut off to x = " << to);
        const Reply r = c.sync(pulledUp(sketch, "an1,m1,m2,m3", cutAway(-10, -40, to, 40), points));
        REQUIRE(r.header["type"] == "modelResult");
        checkSame(plain, r, {"f10", "f11", "f12", "f14", "f15", "f16"});
    }
}
