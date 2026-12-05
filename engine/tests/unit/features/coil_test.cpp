// The coil step (features/coil.cpp, kernel side features/coil_ops.cpp, helix helper features/helix.hpp): a helix or a flat spiral with a
// round or polygonal cross-section on a plane the user chose. Direct tests of the kernel side in a tilted frame (volume by
// Pappus-Guldin, place, direction, the sections, the cone angle, the spiral, the turns that run into each other) and the real engine with
// documents (every operation, the values the engine refuses, the problems of the plane). The naming rules (5.3 of the plan) are in
// coil_naming_test.cpp.
#include "features/coil_ops.hpp"

#include "features/naming_fixture.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"

#include <BRepGProp.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <numbers>
#include <set>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

model::Frame worldXy() { return {{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}}; }

// An arbitrary right-handed frame: u = (2, 1, -2) / 3, n = (1, 2, 2) / 3, v = n x u, origin (5, -7, 3).
model::Frame tilted() {
    model::Frame f;
    f.origin = {5.0, -7.0, 3.0};
    f.u = {2.0 / 3.0, 1.0 / 3.0, -2.0 / 3.0};
    f.normal = {1.0 / 3.0, 2.0 / 3.0, 2.0 / 3.0};
    f.v = {-2.0 / 3.0, 2.0 / 3.0, -1.0 / 3.0};
    return f;
}

struct Local {
    double u, v, n;
};
Local localOf(const model::Frame& f, const gp_Pnt& p) {
    const double dx = p.X() - f.origin.x, dy = p.Y() - f.origin.y, dz = p.Z() - f.origin.z;
    return {dx * f.u.x + dy * f.u.y + dz * f.u.z, dx * f.v.x + dy * f.v.y + dz * f.v.z, dx * f.normal.x + dy * f.normal.y + dz * f.normal.z};
}

gp_Pnt centreOfMass(const TopoDS_Shape& shape) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(shape, props);
    return props.CentreOfMass();
}

// A coil of the given kind on the plane, the defaults a user would start from (a 20 mm coil of round wire, 5 turns of 4 mm).
features::coil::Params coilOf(features::coil::Kind kind = features::coil::Kind::RevolutionsHeight, const model::Frame& plane = worldXy()) {
    features::coil::Params p;
    p.step = "f1";
    p.plane = plane;
    p.diameter = 20.0;
    p.kind = kind;
    p.revolutions = 5.0;
    p.height = 20.0;
    p.pitch = 4.0;
    p.section = features::coil::Section::Circular;
    p.sectionSize = 2.0;
    return p;
}

// Pappus-Guldin written out in the test, independent of helix.cpp: the area of the section, its centroid radius at the start (the spine
// runs through the centroid), the angle turned and how fast the radius grows per radian. Where the radius grows, the frame of the sweep
// turns the section out of its axial plane by delta = phi(0) - phi(theta), phi = atan(k / r), which lowers the volume by a small term:
// V = A * integral of (r cos(delta) - k sin(delta)) dtheta (midpoint rule, 20000 steps).
double pappus(double area, double centroidRadius, double angle, double radialPerAngle) {
    const double k = radialPerAngle;
    const double phi0 = std::atan2(k, centroidRadius);
    const int n = 20000;
    double sum = 0.0;
    for (int i = 0; i < n; ++i) {
        const double theta = angle * (i + 0.5) / n;
        const double r = centroidRadius + k * theta;
        const double delta = phi0 - std::atan2(k, r);
        sum += r * std::cos(delta) - k * std::sin(delta);
    }
    return area * sum * angle / n;
}

features::coil::Outcome buildOk(const features::coil::Params& p, double expectedVolume) {
    const auto out = features::coil::buildCoil(p);
    const std::string why = out.problem ? out.problem->message : std::string("no problem");
    INFO(why);
    REQUIRE(out.body.has_value());
    REQUIRE(out.check.has_value());
    const kernel::ShapeFacts facts = kernel::inspectShape(out.body->shape);
    CHECK(facts.valid);
    CHECK(facts.solidCount == 1);
    CHECK(facts.volume == doctest::Approx(expectedVolume).epsilon(1e-4));
    CHECK(out.check->valid);
    CHECK(out.check->expectedVolume == doctest::Approx(expectedVolume).epsilon(1e-12));
    return out;
}

const model::Named* find(const std::vector<model::Named>& list, const std::string& name) {
    for (const auto& n : list)
        if (n.name == name) return &n;
    return nullptr;
}

} // namespace

// ------------------------------------------------------------------------------------------------ values and sections

TEST_CASE("coil values: of revolutions, height and pitch the two its kind names are taken, the third follows") {
    using namespace features::coil;
    Params p = coilOf(Kind::RevolutionsHeight);
    p.revolutions = 4.0;
    p.height = 10.0;
    p.pitch = 99.0;  // not read
    Values v = valuesOf(p);
    CHECK(v.turns == 4.0);
    CHECK(v.pitch == doctest::Approx(2.5));
    CHECK(v.height == 10.0);

    p.kind = Kind::RevolutionsPitch;
    p.pitch = 3.0;
    p.height = 99.0;  // not read
    v = valuesOf(p);
    CHECK(v.turns == 4.0);
    CHECK(v.pitch == 3.0);
    CHECK(v.height == doctest::Approx(12.0));

    p.kind = Kind::HeightPitch;
    p.height = -9.0;
    p.revolutions = 99.0;  // not read
    v = valuesOf(p);
    CHECK(v.turns == doctest::Approx(3.0));
    CHECK(v.pitch == 3.0);
    CHECK(v.height == -9.0);  // the sign is the direction

    p.kind = Kind::Spiral;
    p.revolutions = 6.0;
    p.pitch = 1.5;
    v = valuesOf(p);
    CHECK(v.turns == 6.0);
    CHECK(v.pitch == 1.5);
    CHECK(v.height == 0.0);
}

TEST_CASE("coil sections: area, centroid and the gap between a section and its copy one turn later") {
    using namespace features::coil;
    const SectionShape circle = sectionShape(Section::Circular, 2.0);
    CHECK(circle.area == doctest::Approx(kPi));
    CHECK(circle.centroidRadial == 0.0);
    CHECK(gapBetweenCopies(circle, 0.0, 3.0) == doctest::Approx(1.0));
    CHECK(gapBetweenCopies(circle, 2.0, 0.0) == doctest::Approx(0.0).epsilon(1e-12));
    CHECK(gapBetweenCopies(circle, 0.0, 1.0) == doctest::Approx(-1.0));  // overlap

    const SectionShape square = sectionShape(Section::Square, 2.0);
    CHECK(square.area == doctest::Approx(4.0));
    CHECK(square.axialExtent == doctest::Approx(2.0));
    CHECK(gapBetweenCopies(square, 0.0, 3.0) == doctest::Approx(1.0));
    CHECK(gapBetweenCopies(square, 0.0, 2.0) == doctest::Approx(0.0).epsilon(1e-9));  // touching
    CHECK(gapBetweenCopies(square, 0.0, 1.0) < 0.0);
    CHECK(gapBetweenCopies(square, 3.0, 3.0) == doctest::Approx(std::sqrt(2.0)).epsilon(1e-9));  // corner to corner

    const double h = 2.0 * std::sqrt(3.0) / 2.0;
    const SectionShape out = sectionShape(Section::TriangleOutside, 2.0);
    CHECK(out.area == doctest::Approx(0.5 * 2.0 * h));
    CHECK(out.centroidRadial == doctest::Approx(-h / 6.0));  // base inside, apex outside: the centroid lies towards the base
    CHECK(out.innerRadial == doctest::Approx(-h / 2.0));
    CHECK(out.outerRadial == doctest::Approx(h / 2.0));
    const SectionShape in = sectionShape(Section::TriangleInside, 2.0);
    CHECK(in.area == doctest::Approx(out.area));
    CHECK(in.centroidRadial == doctest::Approx(h / 6.0));
}

// ------------------------------------------------------------------------------------------------ kernel side

TEST_CASE("coil: five turns of round wire, volume by Pappus-Guldin, place and direction") {
    using namespace features::coil;
    const Params p = coilOf();
    const double expected = pappus(kPi, 10.0, 2.0 * kPi * 5.0, 0.0);
    const auto r = buildOk(p, expected);
    // Five full turns: the middle of the solid lies on the axis, half the height up, plus nothing for the round section.
    const Local c = localOf(p.plane, centreOfMass(r.body->shape));
    CHECK(c.u == doctest::Approx(0.0).epsilon(1e-3));
    CHECK(std::abs(c.u) < 1e-2);
    CHECK(std::abs(c.v) < 1e-2);
    CHECK(c.n == doctest::Approx(10.0).epsilon(1e-3));
    // The start cap lies at the plane (angle 0, on u), the end cap one full height up.
    const model::Named* start = find(r.body->faces, "f1:start");
    const model::Named* end = find(r.body->faces, "f1:end");
    REQUIRE(start != nullptr);
    REQUIRE(end != nullptr);
    const Local cs = localOf(p.plane, model::detail::centreOf(start->shape));
    const Local ce = localOf(p.plane, model::detail::centreOf(end->shape));
    CHECK(cs.u == doctest::Approx(10.0).epsilon(1e-6));
    CHECK(std::abs(cs.v) < 1e-6);
    CHECK(std::abs(cs.n) < 1e-6);
    CHECK(ce.u == doctest::Approx(10.0).epsilon(1e-6));
    CHECK(ce.n == doctest::Approx(20.0).epsilon(1e-6));
}

TEST_CASE("coil: the centre moves the coil in the plane, a negative height goes against the normal, a tilted plane carries it") {
    using namespace features::coil;
    Params p = coilOf(Kind::RevolutionsHeight, tilted());
    p.centerX = 7.0;
    p.centerY = -4.0;
    p.height = -20.0;
    const auto r = buildOk(p, pappus(kPi, 10.0, 2.0 * kPi * 5.0, 0.0));
    const Local c = localOf(p.plane, centreOfMass(r.body->shape));
    CHECK(c.u == doctest::Approx(7.0).epsilon(1e-3));
    CHECK(c.v == doctest::Approx(-4.0).epsilon(1e-3));
    CHECK(c.n == doctest::Approx(-10.0).epsilon(1e-3));
    const Local cs = localOf(p.plane, model::detail::centreOf(find(r.body->faces, "f1:start")->shape));
    CHECK(cs.u == doctest::Approx(17.0).epsilon(1e-6));
    CHECK(cs.v == doctest::Approx(-4.0).epsilon(1e-6));
    CHECK(std::abs(cs.n) < 1e-6);
    const Local ce = localOf(p.plane, model::detail::centreOf(find(r.body->faces, "f1:end")->shape));
    CHECK(ce.n == doctest::Approx(-20.0).epsilon(1e-6));
}

TEST_CASE("coil: left-handed and right-handed coils differ in the way they turn, not in volume") {
    using namespace features::coil;
    // After a quarter turn more than whole turns the end cap lies on +v for a right-handed coil and on -v for a left-handed one.
    for (const bool left : {false, true}) {
        Params p = coilOf(Kind::RevolutionsPitch);
        p.revolutions = 3.25;
        p.leftHanded = left;
        const auto r = buildOk(p, pappus(kPi, 10.0, 2.0 * kPi * 3.25, 0.0));
        const Local ce = localOf(p.plane, model::detail::centreOf(find(r.body->faces, "f1:end")->shape));
        CHECK(std::abs(ce.u) < 1e-5);
        CHECK(ce.v == doctest::Approx(left ? -10.0 : 10.0).epsilon(1e-5));
        CHECK(ce.n == doctest::Approx(3.25 * 4.0).epsilon(1e-6));
    }
}

TEST_CASE("coil: a cone angle widens or narrows the coil, the volume follows Pappus-Guldin with the growing radius") {
    using namespace features::coil;
    for (const double angle : {12.0, -9.0}) {
        Params p = coilOf(Kind::RevolutionsPitch);
        p.revolutions = 4.0;
        p.pitch = 5.0;
        p.angleDeg = angle;
        const double k = 5.0 * std::tan(angle * kPi / 180.0) / (2.0 * kPi);
        INFO("angle " << angle);
        const auto r = buildOk(p, pappus(kPi, 10.0, 2.0 * kPi * 4.0, k));
        // The end cap stands at the end radius.
        const Local ce = localOf(p.plane, model::detail::centreOf(find(r.body->faces, "f1:end")->shape));
        CHECK(ce.u == doctest::Approx(10.0 + 20.0 * std::tan(angle * kPi / 180.0)).epsilon(1e-5));
    }
}

TEST_CASE("coil: square and triangle sections, the centroid of a triangle is not on the spine") {
    using namespace features::coil;
    const double h = 2.0 * std::sqrt(3.0) / 2.0;
    const double triangle = 0.5 * 2.0 * h;
    struct Case {
        Section section;
        double area, centroid;
    };
    for (const Case& c : {Case{Section::Square, 4.0, 0.0}, Case{Section::TriangleOutside, triangle, -h / 6.0}, Case{Section::TriangleInside, triangle, h / 6.0}}) {
        Params p = coilOf(Kind::RevolutionsPitch);
        p.section = c.section;
        p.pitch = 4.0;
        p.revolutions = 3.0;
        INFO("section " << static_cast<int>(c.section));
        buildOk(p, pappus(c.area, 10.0 + c.centroid, 2.0 * kPi * 3.0, 0.0));
    }
}

TEST_CASE("coil: a flat spiral grows its radius by the pitch per turn and stays in the plane") {
    using namespace features::coil;
    Params p = coilOf(Kind::Spiral, tilted());
    p.revolutions = 4.0;
    p.pitch = 3.0;
    p.height = 0.0;
    p.diameter = 16.0;
    const double k = 3.0 / (2.0 * kPi);
    const auto r = buildOk(p, pappus(kPi, 8.0, 2.0 * kPi * 4.0, k));
    // Everything of the spiral lies within one wire thickness of the plane.
    const Local c = localOf(p.plane, centreOfMass(r.body->shape));
    CHECK(std::abs(c.n) < 1e-6);
    const Local ce = localOf(p.plane, model::detail::centreOf(find(r.body->faces, "f1:end")->shape));
    CHECK(ce.u == doctest::Approx(8.0 + 12.0).epsilon(1e-5));
    CHECK(std::abs(ce.n) < 1e-6);
}

TEST_CASE("coil: half a turn, a fractional number of turns and a long coil build") {
    using namespace features::coil;
    for (const double turns : {0.5, 2.25, 100.0}) {
        Params p = coilOf(Kind::RevolutionsPitch);
        p.revolutions = turns;
        p.pitch = 3.0;
        INFO("turns " << turns);
        const auto start = std::chrono::steady_clock::now();
        buildOk(p, pappus(kPi, 10.0, 2.0 * kPi * turns, 0.0));
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
        MESSAGE("coil of " << turns << " turns: " << ms << " ms");
    }
}

TEST_CASE("coil: turns that run into each other are sweep_self_intersects, named with the pitch that would do") {
    using namespace features::coil;
    const auto problemOf = [](const Params& p) {
        const auto out = buildCoil(p);
        CHECK_FALSE(out.body.has_value());
        REQUIRE(out.problem.has_value());
        return *out.problem;
    };
    // A wire of 2 mm on a pitch of 1 mm: every turn lies inside the one before.
    Params p = coilOf(Kind::RevolutionsPitch);
    p.pitch = 1.0;
    const protocol::Problem overlap = problemOf(p);
    CHECK(overlap.code == protocol::problem::kSweepSelfIntersects);
    CHECK(overlap.message.find("f1") != std::string::npos);
    CHECK(overlap.message.find("2") != std::string::npos);
    // The turns exactly touch: no solid the kernel can build, refused as well.
    p.pitch = 2.0;
    CHECK(problemOf(p).code == protocol::problem::kSweepSelfIntersects);
    // A little more room and it builds.
    p.pitch = 2.01;
    CHECK(buildCoil(p).body.has_value());
    // Less than one turn cannot meet itself, whatever the pitch.
    p.revolutions = 0.9;
    p.pitch = 0.5;
    CHECK(buildCoil(p).body.has_value());
    // The same for the square: a pitch below its height overlaps, equal to it touches.
    p = coilOf(Kind::RevolutionsPitch);
    p.section = Section::Square;
    p.pitch = 1.5;
    CHECK(problemOf(p).code == protocol::problem::kSweepSelfIntersects);
    p.pitch = 2.0;
    CHECK(problemOf(p).code == protocol::problem::kSweepSelfIntersects);
    // A cone makes the turns move sideways as well: a wide section is clear of its neighbour only with the shift of both.
    p = coilOf(Kind::RevolutionsPitch);
    p.pitch = 1.9;
    p.angleDeg = 45.0;
    CHECK(buildCoil(p).body.has_value());  // the shift is (1.9, 1.9): further apart than the 2 mm wire
    // A spiral: the radius grows by the pitch per turn, so the pitch must clear the wire.
    p = coilOf(Kind::Spiral);
    p.pitch = 1.5;
    p.revolutions = 3.0;
    CHECK(problemOf(p).code == protocol::problem::kSweepSelfIntersects);
    p.pitch = 2.5;
    CHECK(buildCoil(p).body.has_value());
    // The wire reaches the axis: its inner edge would run through it.
    p = coilOf(Kind::RevolutionsPitch);
    p.diameter = 2.0;
    p.sectionSize = 3.0;
    const protocol::Problem axis = problemOf(p);
    CHECK(axis.code == protocol::problem::kSweepSelfIntersects);
    CHECK(axis.message.find("axis") != std::string::npos);
}

TEST_CASE("coil: a cone that narrows to the axis is a kernel_failed problem of the step, not a crash") {
    using namespace features::coil;
    Params p = coilOf(Kind::RevolutionsPitch);
    p.diameter = 4.0;
    p.revolutions = 10.0;
    p.pitch = 10.0;
    p.angleDeg = -30.0;
    p.sectionSize = 0.5;
    const auto out = buildCoil(p);
    CHECK_FALSE(out.body.has_value());
    REQUIRE(out.problem.has_value());
    CHECK((out.problem->code == protocol::problem::kSweepSelfIntersects || out.problem->code == protocol::problem::kKernelFailed));
}

TEST_CASE("coil: a cancelled build throws, it never returns a body") {
    using namespace features::coil;
    Params p = coilOf();
    p.cancelled = [] { return true; };
    try {
        buildCoil(p);
        FAIL("a cancelled build returned");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kCancelled);
    }
    // Cancelled after the first checks, not at the very start: the answer of the check turns true after two calls (the sweep itself
    // cannot be stopped from inside, OCCT 8.0.2's MakePipeShell ignores its range; the check after it ends the build).
    int asked = 0;
    p.cancelled = [&] { return ++asked > 2; };
    try {
        buildCoil(p);
        FAIL("a build cancelled halfway returned");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kCancelled);
    }
}

// ------------------------------------------------------------------------------------------------ the engine

namespace {

Json planeXy() { return Json{{"kind", "originPlane"}, {"plane", "xy"}}; }
Json scalar(double v) { return Json{{"value", v}}; }
Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

Json coilStep(const std::string& id, const Json& plane, double cx, double cy, const std::string& operation = "newBody", const std::string& body = "b2") {
    return Json{{"id", id},
                {"type", "coil"},
                {"name", id},
                {"component", "root"},
                {"plane", plane},
                {"center", {{"x", cx}, {"y", cy}}},
                {"diameter", mm(20)},
                {"coilType", "revolutionsHeight"},
                {"revolutions", scalar(5)},
                {"height", mm(20)},
                {"pitch", mm(4)},
                {"angle", deg(0)},
                {"section", "circular"},
                {"sectionSize", mm(2)},
                {"operation", operation},
                {"body", body}};
}

Json withStep(const Json& step, bool makesB2 = true) { return boxDocument(Json::array({step}), makesB2 ? Json::array({body("b2", step["id"])}) : Json::array()); }

Json refused(const Json& doc) {
    Client c;
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "error", r.header.dump());
    return r.header;
}

const double kCoilVolume = kPi * 1.0 * 2.0 * kPi * 10.0 * 5.0;  // area x 2 pi x centroid radius x turns

} // namespace

TEST_CASE("coil step: a new body with the volume of Pappus-Guldin, fixed names and the checks of the step") {
    Client c;
    const Reply r = c.sync(withStep(coilStep("f3", planeXy(), 100, 0)));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    CHECK_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b2") == doctest::Approx(kCoilVolume).epsilon(1e-4));
    const auto faces = faceNames(r, "b2");
    CHECK(faces.count("f3:start") == 1);
    CHECK(faces.count("f3:end") == 1);
    CHECK(faces.count("f3:side:circle#1") == 1);
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
    CHECK(stepResult(r, "f3")["check"]["expectedVolume"] == doctest::Approx(kCoilVolume).epsilon(1e-9));
    // The caps stand where the numbers say: the start on the plane at x = 110, the end 20 mm above it.
    CHECK(facePlaneOf(r, "b2", "f3:start").point.X() == doctest::Approx(110.0).epsilon(1e-6));
    CHECK(std::abs(facePlaneOf(r, "b2", "f3:start").point.Z()) < 1e-6);
    CHECK(facePlaneOf(r, "b2", "f3:end").point.Z() == doctest::Approx(20.0).epsilon(1e-6));
    // Nothing of a sketch: no frame, and the coil is no sketch plane.
    CHECK_FALSE(stepResult(r, "f3").contains("frame"));
}

TEST_CASE("coil step: the four kinds, the cone angle and the sections through the engine") {
    Client c;
    Json doc = withStep(coilStep("f3", planeXy(), 100, 0));
    Json& s = stepOf(doc, "f3");
    s["coilType"] = "revolutionsPitch";
    s["revolutions"] = scalar(3);
    s["pitch"] = mm(5);
    s["height"] = mm(999);  // not read for this kind
    Reply r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b2") == doctest::Approx(kPi * 2.0 * kPi * 10.0 * 3.0).epsilon(1e-4));
    CHECK(facePlaneOf(r, "b2", "f3:end").point.Z() == doctest::Approx(15.0).epsilon(1e-6));

    s["coilType"] = "heightPitch";
    s["height"] = mm(-12);
    s["pitch"] = mm(4);
    s["revolutions"] = scalar(999);  // not read for this kind
    r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b2") == doctest::Approx(kPi * 2.0 * kPi * 10.0 * 3.0).epsilon(1e-4));
    CHECK(facePlaneOf(r, "b2", "f3:end").point.Z() == doctest::Approx(-12.0).epsilon(1e-6));

    s["coilType"] = "spiral";
    s["revolutions"] = scalar(4);
    s["pitch"] = mm(3);
    r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    CHECK(volumeOf(r, "b2") == doctest::Approx(pappus(kPi, 10.0, 2.0 * kPi * 4.0, 3.0 / (2.0 * kPi))).epsilon(1e-4));

    s["coilType"] = "revolutionsHeight";
    s["revolutions"] = scalar(4);
    s["height"] = mm(16);
    s["angle"] = deg(10);
    s["section"] = "square";
    r = c.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const double k = 4.0 * std::tan(10.0 * kPi / 180.0) / (2.0 * kPi);
    // The kernel's own measurement of the solid agrees with the swept volume to 1e-5; the body's volume is the one of its mesh (coarser).
    const double expectedSquare = pappus(4.0, 10.0, 2.0 * kPi * 4.0, k);
    CHECK(stepResult(r, "f3")["check"]["volume"].get<double>() == doctest::Approx(expectedSquare).epsilon(1e-5));
    CHECK(volumeOf(r, "b2") == doctest::Approx(expectedSquare).epsilon(1e-3));
    for (const char* side : {"inner", "outer", "lower", "upper"}) {
        const std::string prefix = std::string("f3:side:") + side;
        const auto faces = faceNames(r, "b2");
        CHECK_MESSAGE(std::any_of(faces.begin(), faces.end(), [&](const std::string& n) { return n.starts_with(prefix); }), prefix);
    }
}

TEST_CASE("coil step: joined, cut and intersected") {
    Client c;
    // Join: a coil of 10 turns standing on the top of b1 (z = 10) reaches into it from above: wire 2 mm, start at the top plane.
    {
        const Json plane{{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", "f2:end"}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
        Json step = coilStep("f3", plane, 30, 20, "join", "b1");
        const Reply r = c.sync(boxDocument(Json::array({step})));
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        CHECK(volumeOf(r, "b1") > 60.0 * 40.0 * 10.0 + 100.0);
        CHECK(bodyResult(r, "b1")["featureId"] == "f3");
    }
    // Cut: a coil through the body (plane z = 0, wire reaching up to 20 mm, the box is 10 mm thick) leaves it with a helical groove.
    {
        const Reply r = c.sync(boxDocument(Json::array({coilStep("f3", planeXy(), 30, 20, "cut", "b1")})));
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        CHECK(volumeOf(r, "b1") < 60.0 * 40.0 * 10.0 - 100.0);
    }
    // A coil that stands far from the body cuts nothing.
    {
        const Reply r = c.sync(boxDocument(Json::array({coilStep("f3", planeXy(), 500, 500, "cut", "b1")})));
        CHECK(stateOf(r, "f3") == "error");
        CHECK(problemOf(r, "f3") == "cut_misses");
    }
    // Intersect with a body that does not meet the coil: nothing is left.
    {
        const Reply r = c.sync(boxDocument(Json::array({coilStep("f3", planeXy(), 500, 500, "intersect", "b1")})));
        CHECK(stateOf(r, "f3") == "error");
        CHECK(problemOf(r, "f3") == "intersect_empty");
    }
}

TEST_CASE("coil step: a failed coil leaves every body as it was and names its problem") {
    Client c;
    Json doc = withStep(coilStep("f3", planeXy(), 100, 0));
    stepOf(doc, "f3")["coilType"] = "revolutionsPitch";
    stepOf(doc, "f3")["pitch"] = mm(1);  // 2 mm wire, 1 mm pitch
    const Reply r = c.sync(doc);
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "sweep_self_intersects");
    CHECK_FALSE(hasBody(r, "b2"));
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("coil step: values the engine refuses are refused as bad_document naming the field, never built") {
    const auto bad = [&](const std::string& field, const std::function<void(Json&)>& change) {
        Json step = coilStep("f3", planeXy(), 0, 0);
        change(step);
        const Json h = refused(withStep(step));
        INFO(field << ": " << h.dump());
        CHECK(h["code"] == protocol::err::kBadDocument);
        CHECK(h["message"].get<std::string>().find(field) != std::string::npos);
    };
    bad("diameter", [](Json& s) { s["diameter"] = mm(0); });
    bad("diameter", [](Json& s) { s["diameter"] = Json{{"value", 5.0}, {"unit", "deg"}}; });
    bad("sectionSize", [](Json& s) { s["sectionSize"] = mm(-1); });
    bad("revolutions", [](Json& s) { s["revolutions"] = scalar(0); });
    bad("revolutions", [](Json& s) { s["revolutions"] = scalar(101); });
    bad("height", [](Json& s) { s["height"] = mm(0); });
    bad("pitch", [](Json& s) {
        s["coilType"] = "revolutionsPitch";
        s["pitch"] = mm(0);
    });
    bad("height", [](Json& s) {
        s["coilType"] = "heightPitch";
        s["height"] = mm(1000);
        s["pitch"] = mm(1);
    });
    bad("angle", [](Json& s) { s["angle"] = deg(90); });
    bad("angle", [](Json& s) { s["angle"] = mm(5); });
    bad("coilType", [](Json& s) { s["coilType"] = "helical"; });
    bad("section", [](Json& s) { s["section"] = "hexagon"; });
    // A spiral reads neither a height nor an angle.
    Client c;
    Json spiral = coilStep("f3", planeXy(), 0, 0);
    spiral["coilType"] = "spiral";
    spiral["height"] = mm(0);
    spiral["angle"] = deg(45);
    spiral["pitch"] = mm(3);
    CHECK(stateOf(c.sync(withStep(spiral)), "f3") == "ok");
    // Beyond the model extent: limit_exceeded, as for every length.
    Json huge = coilStep("f3", planeXy(), 0, 0);
    huge["diameter"] = mm(1e12);
    CHECK(refused(withStep(huge))["code"] == protocol::err::kLimitExceeded);
}

TEST_CASE("coil step: the problems of its plane, and a step that stands on a face of a coil") {
    Client c;
    // A plane that is a face of a body no step builds: upstream_failed with the step that should have built it.
    const Json missing{{"kind", "bodyFace"}, {"face", {{"body", "b9"}, {"face", "f9:top"}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
    Json doc = boxDocument(Json::array({coilStep("f3", planeXy(), 100, 0), coilStep("f4", missing, 0, 0, "newBody", "b3")}), Json::array({body("b2", "f3"), body("b3", "f4")}));
    // b9 does not exist: the document is refused.
    CHECK(refused(doc)["code"] == protocol::err::kBadDocument);
    // A lost face of an earlier body: reference_lost naming the field.
    const Json lost{{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", "f2:nothing"}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
    const Reply r = c.sync(boxDocument(Json::array({coilStep("f3", lost, 0, 0)}), Json::array({body("b2", "f3")})));
    checkLost(r, "f3", "plane.face");
    CHECK_FALSE(hasBody(r, "b2"));
    // A cap of the coil is a planar face: another step can stand on it.
    const Json onCap{{"kind", "bodyFace"}, {"face", {{"body", "b2"}, {"face", "f3:end"}}}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
    Json capCoil = coilStep("f4", onCap, 0, 0, "newBody", "b3");
    const Reply on = c.sync(boxDocument(Json::array({coilStep("f3", planeXy(), 100, 0), capCoil}), Json::array({body("b2", "f3"), body("b3", "f4")})));
    CHECK_MESSAGE(stateOf(on, "f3") == "ok", stepResult(on, "f3").dump());
    const bool notPlanarProblem = stateOf(on, "f4") == "error" && problemOf(on, "f4") == "face_not_planar";
    CHECK_MESSAGE(!notPlanarProblem, stepResult(on, "f4").dump());
}

TEST_CASE("coil step: the cache key follows what the coil reads, not what it ignores or its name") {
    Client c;
    Json doc = withStep(coilStep("f3", planeXy(), 100, 0));
    const Reply first = c.sync(doc);
    const std::string key = meshKeyOf(first, "b2");
    // A rename and the value the kind does not read (the pitch of revolutions + height) leave the key as it was.
    stepOf(doc, "f3")["name"] = "Feder";
    stepOf(doc, "f3")["pitch"] = mm(7);
    CHECK(meshKeyOf(c.sync(doc), "b2") == key);
    // A value that is read changes it.
    stepOf(doc, "f3")["height"] = mm(24);
    CHECK(meshKeyOf(c.sync(doc), "b2") != key);
}
