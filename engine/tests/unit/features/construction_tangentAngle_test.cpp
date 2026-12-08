// The construction plane "tangentAngle" (features/construction_def_tangentAngle.cpp) through a whole rebuild: the plane touches a
// cylinder or a cone along the straight line that lies where the reference plane's normal, laid perpendicular to the axis and turned
// about it by the angle, points. Values are checked against the formulas, every refusal by its name: a face that is neither (a box
// face, a sphere), a reference plane perpendicular to the axis, a face or plane that is lost.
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

constexpr double kPi = std::numbers::pi;

// The axis through the same round face, to see which way the angle turns.
Json faceAxisStep(const std::string& id, const char* body, const char* face) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true},
            {"definition", {{"kind", "faceAxis"}, {"face", faceRef(body, face)}}}};
}
double axisZ(const Reply& r, const char* axisStep) { return stepResult(r, axisStep)["datum"]["direction"]["z"].get<double>(); }

}

TEST_CASE("construction plane tangentAngle: on a cylinder, the contact line follows the angle about the axis") {
    Client c;
    // The disc at (100, 0), radius 5, extruded 10: the xz plane's normal is -y, the yz plane's +x. The angle turns about +z.
    const Reply r = c.sync(withDisc(100, 0, 5, Json::array({faceAxisStep("f5", "b2", "f4:side:c1"), tangentAnglePlane("f6", "b2", "f4:side:c1", originPlane("xz"), 0),
                                                            tangentAnglePlane("f7", "b2", "f4:side:c1", originPlane("xz"), 90), tangentAnglePlane("f8", "b2", "f4:side:c1", originPlane("xz"), -90),
                                                            tangentAnglePlane("f9", "b2", "f4:side:c1", originPlane("xz"), 180), tangentAnglePlane("f10", "b2", "f4:side:c1", originPlane("yz"), 0)})));
    REQUIRE(r.header["outcome"] == "ok");
    const double s = axisZ(r, "f5");
    CHECK(s == doctest::Approx(1.0));  // an upright axis points up
    // The plane's point is on the contact line, level with the middle of the face (z = 5).
    checkPlane(planeOf(r, "f6"), 100, -5, 5, 0, -1, 0);
    // -y turned by 90 degrees about +z is +x.
    checkPlane(planeOf(r, "f7"), 100 + 5 * s, 0, 5, s, 0, 0);
    checkPlane(planeOf(r, "f8"), 100 - 5 * s, 0, 5, -s, 0, 0);
    checkPlane(planeOf(r, "f9"), 100, 5, 5, 0, 1, 0);
    checkPlane(planeOf(r, "f10"), 105, 0, 5, 1, 0, 0);
}

TEST_CASE("construction plane tangentAngle: any angle gives a plane a radius from the axis, only the reference plane's normal counts") {
    Client c;
    // 37 degrees and the xz plane moved 7 mm along its normal: the same plane as without the move.
    const Reply r = c.sync(withDisc(100, 0, 5, Json::array({faceAxisStep("f5", "b2", "f4:side:c1"), offsetPlane("f6", originPlane("xz"), 7),
                                                            tangentAnglePlane("f7", "b2", "f4:side:c1", {{"kind", "construction"}, {"step", "f6"}}, 37),
                                                            tangentAnglePlane("f8", "b2", "f4:side:c1", originPlane("xz"), 37)})));
    REQUIRE(r.header["outcome"] == "ok");
    const double s = axisZ(r, "f5");
    CHECK(s == doctest::Approx(1.0));  // an upright axis points up
    const Plane p = planeOf(r, "f7");
    CHECK(std::abs(offPlane(p, 100, 0, 5)) == doctest::Approx(5.0));
    // The normal is -y turned by 37 degrees about the axis: (s sin 37, -cos 37, 0).
    const double a = 37.0 * kPi / 180.0;
    checkPlane(p, 100 + 5 * s * std::sin(a), -5 * std::cos(a), 5, s * std::sin(a), -std::cos(a), 0);
    const Plane q = planeOf(r, "f8");
    CHECK(p.origin.Distance(q.origin) < 1e-9);
    CHECK(p.normal.Dot(q.normal) == doctest::Approx(1.0));
}

TEST_CASE("construction plane tangentAngle: on a cone, the plane touches along a straight line up the wall") {
    Client c;
    const double alpha = 8.0 * kPi / 180.0;
    // A circle of radius 10 around (100, 0) pulled 10 up with a taper of 8 degrees: the radius falls by tan(8) per millimetre.
    const Reply r = c.sync(withDisc(100, 0, 10, Json::array({faceAxisStep("f5", "b2", "f4:side:c1"), tangentAnglePlane("f6", "b2", "f4:side:c1", originPlane("xz"), 0),
                                                             tangentAnglePlane("f7", "b2", "f4:side:c1", originPlane("xz"), 90)}), 8.0));
    REQUIRE(r.header["outcome"] == "ok");
    const double s = axisZ(r, "f5");
    CHECK(s == doctest::Approx(1.0));  // an upright axis points up
    const Plane p = planeOf(r, "f6");
    // Angle 0: the contact line is at y < 0; the normal leans up by the half angle.
    checkPlane(p, p.origin.X(), p.origin.Y(), p.origin.Z(), 0, -std::cos(alpha), std::sin(alpha));
    // The plane contains the whole line up the wall (bottom and top end) and keeps the circles of the cone on the side of the material.
    const double top = 10 - 10 * std::tan(alpha);
    CHECK(std::abs(offPlane(p, 100, -10, 0)) < 1e-9);
    CHECK(std::abs(offPlane(p, 100, -top, 10)) < 1e-9);
    for (int k = 0; k < 24; ++k) {
        const double a = 2 * kPi * k / 24;
        CHECK(offPlane(p, 100 + 10 * std::cos(a), 10 * std::sin(a), 0) <= 1e-9);
        CHECK(offPlane(p, 100 + top * std::cos(a), top * std::sin(a), 10) <= 1e-9);
    }
    // Turned by 90 degrees about the axis the contact line is at the side of x (the same lean).
    const Plane q = planeOf(r, "f7");
    checkPlane(q, q.origin.X(), q.origin.Y(), q.origin.Z(), s * std::cos(alpha), 0, std::sin(alpha));
    CHECK(std::abs(offPlane(q, 100 + 10 * s, 0, 0)) < 1e-9);
    CHECK(std::abs(offPlane(q, 100 + top * s, 0, 10)) < 1e-9);
}

TEST_CASE("construction plane tangentAngle: the plane stays on its side whichever way the kernel built the round face") {
    // Extruded up or down, straight or tapered, the axis of the wall points up and 90 degrees lie at +x.
    for (double taper : {0.0, 8.0})
        for (double distance : {10.0, -10.0}) {
            INFO("extruded by " << distance << ", taper " << taper);
            Client c;
            Json doc = withDisc(100, 0, 5, Json::array({faceAxisStep("f5", "b2", "f4:side:c1"), tangentAnglePlane("f6", "b2", "f4:side:c1", originPlane("xz"), 90)}), taper);
            stepOf(doc, "f4")["distance"] = mm(distance);
            const Reply r = c.sync(doc);
            REQUIRE(r.header["outcome"] == "ok");
            CHECK(axisZ(r, "f5") == doctest::Approx(1.0));
            const Plane p = planeOf(r, "f6");
            CHECK(p.origin.X() > 103);
            CHECK(p.normal.X() > 0.9);
            // The plane touches the circle the wall starts with.
            CHECK(std::abs(offPlane(p, 105, 0, 0)) < 1e-9);
        }
    // The round of the edge at (0, 0), without and with a step before it that has nothing to do with it.
    const Json round{{"id", "f5"}, {"type", "fillet"}, {"name", "f5"}, {"component", "root"},
                     {"sets", Json::array({{{"edges", Json::array({{{"body", "b1"}, {"edge", "f2:lateral:p1"}}})}, {"radius", mm(10)}}})}};
    for (bool pulled : {false, true}) {
        INFO("top face pulled up before: " << pulled);
        Client c;
        Json steps = Json::array();
        if (pulled) steps.push_back(faceExtrude("f3", "b1", "f2:end", 5));
        steps.push_back(round);
        steps.push_back(faceAxisStep("f6", "b1", "f5:fillet:f2:lateral:p1"));
        steps.push_back(tangentAnglePlane("f7", "b1", "f5:fillet:f2:lateral:p1", originPlane("xz"), -45));
        const Reply r = c.sync(boxDocument(steps));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(axisZ(r, "f6") == doctest::Approx(1.0));
        // -y turned by -45 degrees about +z points to the corner the round took away.
        const double h = std::sqrt(0.5);
        checkPlane(planeOf(r, "f7"), 10 - 10 * h, 10 - 10 * h, pulled ? 7.5 : 5.0, -h, -h, 0);
    }
}

TEST_CASE("construction plane tangentAngle: a face that is neither cylinder nor cone is reference_unsuitable, naming the face") {
    Client c;
    const Reply box = c.sync(boxDocument(Json::array({tangentAnglePlane("f3", "b1", "f2:side:l2", originPlane("xz"), 30)})));
    REQUIRE(box.header["type"] == "modelResult");
    checkRefused(box, "f3", "reference_unsuitable");
    CHECK(stepResult(box, "f3")["problem"]["refs"] == Json::array({"b1", "f2:side:l2"}));
    CHECK(stepResult(box, "f3")["problem"]["reference"]["field"] == "definition.face");
    const Reply sphere = c.sync(withSphere(100, 0, 20, Json::array({tangentAnglePlane("f5", "b2", "f3:sphere", originPlane("xz"), 30)})));
    REQUIRE(sphere.header["type"] == "modelResult");
    checkRefused(sphere, "f5", "reference_unsuitable");
    const Reply torus = c.sync(withTorus(100, 0, 30, 8, Json::array({tangentAnglePlane("f5", "b2", "f3:torus", originPlane("xz"), 30)})));
    checkRefused(torus, "f5", "reference_unsuitable");
}

TEST_CASE("construction plane tangentAngle: a reference plane that stands upright on the axis has no direction to start from") {
    Client c;
    // The xy plane's normal is the axis of the cylinder; the axis stands 90 degrees out of the plane.
    const Reply r = c.sync(withDisc(100, 0, 5, Json::array({tangentAnglePlane("f5", "b2", "f4:side:c1", originPlane("xy"), 30)})));
    REQUIRE(r.header["type"] == "modelResult");
    checkRefused(r, "f5", "datum_degenerate", "plane_perpendicular_to_axis");
    CHECK(stepResult(r, "f5")["problem"]["values"]["angle"].get<double>() == doctest::Approx(90.0));
    // Any plane parallel to it is the same: a plane 20 mm above the origin one.
    const Reply above = c.sync(withDisc(100, 0, 5, Json::array({offsetPlane("f5", originPlane("xy"), 20), tangentAnglePlane("f6", "b2", "f4:side:c1", {{"kind", "construction"}, {"step", "f5"}}, 30)})));
    checkRefused(above, "f6", "datum_degenerate", "plane_perpendicular_to_axis");
}

TEST_CASE("construction plane tangentAngle: a lost face or plane is named with its field, nothing else is taken") {
    Client c;
    const Reply r = c.sync(withDisc(100, 0, 5, Json::array({tangentAnglePlane("f5", "b2", "f4:side:c9", originPlane("xz"), 30), tangentAnglePlane("f6", "b2", "f4:side:c1", {{"kind", "bodyFace"}, {"face", faceRef("b1", "f2:side:l9")}}, 30)})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.face");
    checkLost(r, "f6", "definition.plane");
}
