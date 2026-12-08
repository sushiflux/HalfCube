// Lengths along curves (kernel/curve_length.hpp) where the steps and the analysis use them, on an ellipse with the radii 20 and 10 whose
// length is known: 4 a E(e) = 96.8844822054768 mm (the complete elliptic integral of the second kind, E(m = 0.75) =
// 1.2110560275684594). The kernel's length without a tolerance is one Gauss rule of 10 points over the whole curve, which is
// 1.3e-3 off here; a step that measures with it puts copies beside their place and takes a correct pipe for an implausible one.
#include "features/naming_fixture.hpp"
#include "kernel/curve_length.hpp"

#include <GeomAdaptor_Curve.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_Circle.hxx>
#include <Geom_Ellipse.hxx>
#include <Geom_Line.hxx>
#include <NCollection_Array1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>
#include <utility>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kA = 20.0, kB = 10.0;
constexpr double kEllipseLength = 4.0 * kA * 1.2110560275684594;

// A whole ellipse el around (cx, cy), major radius 20 along u, minor radius 10, every point fixed.
Json ellipseSketch(double cx, double cy) {
    Json s{{"points", Json::array({point("ec", cx, cy), point("ea", cx + kA, cy), point("eb", cx, cy + kB)})},
           {"lines", Json::array()},
           {"circles", Json::array()},
           {"ellipses", Json::array({{{"id", "el"}, {"center", "ec"}, {"majorEnd", "ea"}, {"minorEnd", "eb"}, {"construction", false}}})},
           {"constraints", Json::array()}};
    for (const char* p : {"ec", "ea", "eb"}) s["constraints"].push_back(constraint("k" + std::string(p), "fix", {p}));
    return s;
}

// Copies of b1 along one closed curve, as new bodies b3, b4 ... (the pattern f5).
Json patternAlong(const Json& path, int count, const char* distribution, double value) {
    return {{"id", "f5"},
            {"type", "pattern"},
            {"name", "f5"},
            {"component", "root"},
            {"source", "bodies"},
            {"objects", Json::array({"b1"})},
            {"layout", "path"},
            {"path", Json::array({path})},
            {"count1", {{"value", count}}},
            {"distribution", distribution},
            {"spacing1", mm(value)},
            {"operation", "newBody"},
            {"body", "b3"}};
}

// The box b1 (60 x 40 x 10 at the origin), an elliptical body b2 beside it (sketch f3, extrusion f4) and the pattern f5 of b1.
Json patternDocument(const Json& path, int count, const char* distribution, double value) {
    Json bodies = Json::array({body("b2", "f4")});
    for (int i = 1; i < count; ++i) bodies.push_back(body("b" + std::to_string(i + 2), "f5"));
    return boxDocument(Json::array({sketchStep("f3", ellipseSketch(200, 100)), profileExtrude("f4", "f3", "el", 10, "newBody", "b2"), patternAlong(path, count, distribution, value)}),
                       bodies);
}

// Where the copy at a place lies against b1, read from the planes of its walls: the wall on line l4 (x = 0) and the one on l1 (y = 0).
gp_Vec shiftOf(const Reply& r, int place) {
    const std::string body = "b" + std::to_string(place + 2), at = "@f5." + std::to_string(place);
    return gp_Vec(facePlaneOf(r, body, "f2:side:l4" + at).point.X(), facePlaneOf(r, body, "f2:side:l1" + at).point.Y(), 0.0);
}

// Four places evenly along the whole ellipse lie on its vertices: from (a, 0) over (0, b) and (-a, 0) to (0, -b), or the other way round.
void checkQuarters(const Reply& r) {
    INFO("step f5: " << stepResult(r, "f5").dump());
    REQUIRE(stateOf(r, "f5") == "ok");
    const gp_Vec first = shiftOf(r, 1), half = shiftOf(r, 2), last = shiftOf(r, 3);
    CHECK(std::abs(first.X() + kA) < 1e-6);
    CHECK(std::abs(std::abs(first.Y()) - kB) < 1e-6);
    CHECK(std::abs(half.X() + 2.0 * kA) < 1e-6);
    CHECK(std::abs(half.Y()) < 1e-6);
    CHECK(std::abs(last.X() + kA) < 1e-6);
    CHECK(std::abs(last.Y() + first.Y()) < 1e-6);
}

const Json kSketchEllipse{{"kind", "sketchCurve"}, {"sketch", "f3"}, {"curve", "el"}};
const Json kBodyEllipse{{"kind", "bodyEdge"}, {"edge", {{"body", "b2"}, {"edge", "f4:end:el"}}}};

} // namespace

TEST_CASE("curve length: a pattern along an elliptical edge puts its copies at the true distances") {
    Client c;
    for (const Json& path : {kBodyEllipse, kSketchEllipse}) {
        INFO(path.dump());
        checkQuarters(c.sync(patternDocument(path, 4, "spacing", kEllipseLength / 4.0)));
        // The true length as the extent of a closed path is the whole of it: evenly around, not one place on the start again.
        checkQuarters(c.sync(patternDocument(path, 4, "extent", kEllipseLength)));
    }
    // Too long a path is reported with the true length.
    const Reply r = c.sync(patternDocument(kBodyEllipse, 3, "spacing", 60.0));
    REQUIRE(problemOf(r, "f5") == "pattern_path_too_short");
    CHECK(stepResult(r, "f5")["problem"]["values"]["length"].get<double>() == doctest::Approx(kEllipseLength).epsilon(1e-12));
}

TEST_CASE("curve length: a pipe along a whole ellipse has the volume of its section times the true length") {
    Client c;
    const Json pipe{{"id", "f2"},
                    {"type", "pipe"},
                    {"name", "f2"},
                    {"component", "root"},
                    {"path", Json::array({{{"kind", "sketchCurve"}, {"sketch", "f1"}, {"curve", "el"}}})},
                    {"section", "circular"},
                    {"sectionSize", mm(4.0)},
                    {"hollow", false},
                    {"operation", "newBody"},
                    {"body", "b1"}};
    const Reply r = c.sync(document(Json::array({sketchStep("f1", ellipseSketch(0, 0)), pipe}), Json::array({body("b1", "f2")})));
    INFO("step f2: " << stepResult(r, "f2").dump());
    REQUIRE(stateOf(r, "f2") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 4.0 * kEllipseLength).epsilon(1e-4));
}

TEST_CASE("curve length: the curvature comb reports the true length of an elliptical edge") {
    Client c;
    REQUIRE(c.sync(patternDocument(kBodyEllipse, 2, "spacing", 10.0)).header["outcome"] == "ok");
    const Reply r = c.call(Json{{"type", "analysis.edgeComb"}, {"edges", Json::array({kBodyEllipse["edge"]})}, {"teeth", 40}});
    REQUIRE(r.header["type"] == "edgeCombResult");
    CHECK(r.header["curves"][0]["length"].get<double>() == doctest::Approx(kEllipseLength).epsilon(1e-12));
    CHECK(r.header["spacing"].get<double>() == doctest::Approx(kEllipseLength / 40.0).epsilon(1e-12));
}

// ---------------------------------------------------------------------------------------------- the helper itself

namespace {

// The length of an ellipse by the trapezoidal rule over a whole turn, which converges exponentially for a periodic function.
double ellipseLength(double a, double b) {
    constexpr int kSteps = 1 << 16;
    double sum = 0.0;
    for (int i = 0; i < kSteps; ++i) {
        const double t = 2.0 * kPi * i / kSteps;
        sum += std::hypot(a * std::sin(t), b * std::cos(t));
    }
    return sum * 2.0 * kPi / kSteps;
}

GeomAdaptor_Curve ellipseCurve(double a, double b) {
    return GeomAdaptor_Curve(new Geom_Ellipse(gp_Ax2(gp_Pnt(1, 2, 3), gp_Dir(0, 1, 1), gp_Dir(1, 0, 0)), a, b), 0.0, 2.0 * kPi);
}

} // namespace

TEST_CASE("curve length: whole ellipses and parts of them against the known length") {
    CHECK(ellipseLength(kA, kB) == doctest::Approx(kEllipseLength).epsilon(1e-13));
    // Round, slim, nearly flat, and as large as a model can be.
    for (const std::pair<double, double>& radii : {std::pair{20.0, 10.0}, std::pair{20.0, 1.0}, std::pair{20.0, 0.2}, std::pair{400000.0, 100000.0}, std::pair{0.02, 0.01}}) {
        const double a = radii.first, b = radii.second;
        INFO(a << " x " << b);
        const GeomAdaptor_Curve c = ellipseCurve(a, b);
        const double length = ellipseLength(a, b);
        CHECK(kernel::curveLength(c) == doctest::Approx(length).epsilon(1e-12));
        // A quarter, either way round, and three quarters.
        CHECK(kernel::curveLength(c, 0.0, kPi / 2.0) == doctest::Approx(length / 4.0).epsilon(1e-12));
        CHECK(kernel::curveLength(c, kPi / 2.0, 0.0) == doctest::Approx(length / 4.0).epsilon(1e-12));
        CHECK(kernel::curveLength(c, kPi / 2.0, 2.0 * kPi) == doctest::Approx(0.75 * length).epsilon(1e-12));
    }
    CHECK(kernel::curveLength(ellipseCurve(kA, kB), 1.0, 1.0) == 0.0);
}

TEST_CASE("curve length: the place at a length, forwards and backwards, and the end for a length beyond it") {
    for (const std::pair<double, double>& radii : {std::pair{20.0, 10.0}, std::pair{20.0, 1.0}, std::pair{20.0, 0.2}}) {
        const double a = radii.first, b = radii.second;
        INFO(a << " x " << b);
        const GeomAdaptor_Curve c = ellipseCurve(a, b);
        const double length = ellipseLength(a, b);
        for (int quarter = 0; quarter <= 4; ++quarter) {
            INFO("quarter " << quarter);
            const auto forwards = kernel::parameterAtLength(c, length * quarter / 4.0, 0.0);
            const auto backwards = kernel::parameterAtLength(c, -length * quarter / 4.0, 2.0 * kPi);
            REQUIRE(forwards);
            REQUIRE(backwards);
            CHECK(std::abs(*forwards - kPi / 2.0 * quarter) < 1e-9);
            CHECK(std::abs(*backwards - (2.0 * kPi - kPi / 2.0 * quarter)) < 1e-9);
        }
        // From a place inside the curve.
        const auto half = kernel::parameterAtLength(c, length / 4.0, kPi / 2.0);
        REQUIRE(half);
        CHECK(std::abs(*half - kPi) < 1e-9);
        CHECK(kernel::parameterAtLength(c, length * 1.01, 0.0).value_or(-1.0) == 2.0 * kPi);
        CHECK(kernel::parameterAtLength(c, -length * 1.01, 2.0 * kPi).value_or(-1.0) == 0.0);
    }
}

TEST_CASE("curve length: lines, arcs and splines, whose lengths add up over their parts") {
    const GeomAdaptor_Curve line(new Geom_Line(gp_Pnt(0, 0, 0), gp_Dir(1, 1, 0)), -3.0, 9.0);
    CHECK(kernel::curveLength(line) == 12.0);
    CHECK(kernel::parameterAtLength(line, 5.0, -3.0).value_or(-99.0) == 2.0);
    const GeomAdaptor_Curve arc(new Geom_Circle(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 7.0), 1.0, 2.5);
    CHECK(kernel::curveLength(arc) == doctest::Approx(10.5).epsilon(1e-15));

    // A cubic spline with seven poles and four spans.
    NCollection_Array1<gp_Pnt> poles(1, 7);
    for (int i = 1; i <= 7; ++i) poles(i) = gp_Pnt(10.0 * i, i % 2 ? 0.0 : 25.0, 3.0 * i * i);
    NCollection_Array1<double> knots(1, 5);
    NCollection_Array1<int> mults(1, 5);
    for (int i = 1; i <= 5; ++i) {
        knots(i) = i - 1;
        mults(i) = i == 1 || i == 5 ? 4 : 1;
    }
    const GeomAdaptor_Curve spline(new Geom_BSplineCurve(poles, knots, mults, 3));
    const double length = kernel::curveLength(spline);
    double sum = 0.0, chords = 0.0;
    constexpr int kParts = 20000;
    for (int i = 0; i < kParts; ++i) chords += spline.Value(4.0 * i / kParts).Distance(spline.Value(4.0 * (i + 1) / kParts));
    for (int i = 0; i < 37; ++i) sum += kernel::curveLength(spline, 4.0 * i / 37.0, 4.0 * (i + 1) / 37.0);
    CHECK(length == doctest::Approx(chords).epsilon(1e-7));
    CHECK(sum == doctest::Approx(length).epsilon(1e-12));
    for (int i = 0; i <= 10; ++i) {
        const auto u = kernel::parameterAtLength(spline, length * i / 10.0, 0.0);
        REQUIRE(u);
        CHECK(std::abs(kernel::curveLength(spline, 0.0, *u) - length * i / 10.0) < 1e-8);
    }
}
