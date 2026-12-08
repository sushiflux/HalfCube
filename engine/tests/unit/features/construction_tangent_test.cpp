// The construction plane "tangent" (features/construction_def_tangent.cpp) through a whole rebuild: the plane touches a face at the foot
// of the perpendicular from a point, its normal the face's outward normal there. Values are checked against the formulas (flat faces,
// a cylinder, a cone, a sphere, a torus), and every refusal by its name: a point on the axis of a cylinder or at the centre of a
// sphere, a face or point that is lost, a reference that is not a point.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

TEST_CASE("construction plane tangent: on the flat faces of a box, out of the material, through the foot of the point") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const Json farTop = vertexRef("b1", vertexAt(box, "b1", 60, 40, 10));
    const Reply r = c.sync(boxDocument(Json::array({tangentPlane("f3", "b1", "f2:end", originPoint()), tangentPlane("f4", "b1", "f2:start", farTop),
                                                    tangentPlane("f5", "b1", "f2:side:l2", originPoint())})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPlane(planeOf(r, "f3"), 0, 0, 10, 0, 0, 1);    // the top, straight above the origin
    checkPlane(planeOf(r, "f4"), 60, 40, 0, 0, 0, -1);  // the bottom looks down, out of the material
    checkPlane(planeOf(r, "f5"), 60, 0, 0, 1, 0, 0);    // the right side
    CHECK(r.header["bodies"].size() == 1);
}

TEST_CASE("construction plane tangent: on a cylinder, the whole surface counts, also beyond its ends") {
    Client c;
    // The disc at (100, 0), radius 5, extruded 10: the wall nearest the origin faces -x; the corner (60, 40, 10) lies above the box's top.
    const Reply box = c.sync(boxDocument());
    const Json corner = vertexRef("b1", vertexAt(box, "b1", 60, 40, 10));
    const Reply r = c.sync(withDisc(100, 0, 5, Json::array({tangentPlane("f5", "b2", "f4:side:c1", originPoint()), tangentPlane("f6", "b2", "f4:side:c1", corner)})));
    REQUIRE(r.header["outcome"] == "ok");
    checkPlane(planeOf(r, "f5"), 95, 0, 0, -1, 0, 0);
    // The foot is level with the point: z = 10 is the cylinder's top end; the normal is radial, towards the point.
    const double s = std::numbers::sqrt2 / 2;
    checkPlane(planeOf(r, "f6"), 100 - 5 * s, 5 * s, 10, -s, s, 0);
    // The tangent plane touches the cylinder: the axis is a radius away from it.
    CHECK(std::abs(offPlane(planeOf(r, "f5"), 100, 0, 5)) == doctest::Approx(5.0));
}

TEST_CASE("construction plane tangent: on a cone, the normal leans against the axis by the half angle") {
    Client c;
    // A circle of radius 10 around (100, 0) pulled 10 mm up with a taper of 8 degrees: radius 10 at the bottom, 10 - 10 tan 8 at the top.
    const double t = std::tan(8.0 * std::numbers::pi / 180.0);
    const Reply r = c.sync(withDisc(100, 0, 10, Json::array({tangentPlane("f5", "b2", "f4:side:c1", originPoint())}), 8.0));
    REQUIRE(r.header["outcome"] == "ok");
    const Plane p = planeOf(r, "f5");
    // The cone counts as its whole surface: the foot lies on its extension below the bottom end (z < 0), on the wall at y = 0 nearest the origin.
    checkPlane(p, p.origin.X(), 0, p.origin.Z(), -std::cos(8.0 * std::numbers::pi / 180.0), 0, std::sin(8.0 * std::numbers::pi / 180.0));
    CHECK(p.origin.Z() < 0);
    CHECK(p.origin.X() == doctest::Approx(100 - (10 - p.origin.Z() * t)));
    // The plane contains the straight line up the wall (bottom and top end) and keeps the whole bottom circle on the side of the material.
    CHECK(std::abs(offPlane(p, 90, 0, 0)) < 1e-9);
    CHECK(std::abs(offPlane(p, 100 - (10 - 10 * t), 0, 10)) < 1e-9);
    for (int k = 0; k < 24; ++k) {
        const double a = 2 * std::numbers::pi * k / 24;
        CHECK(offPlane(p, 100 + 10 * std::cos(a), 10 * std::sin(a), 0) <= 1e-9);
    }
}

TEST_CASE("construction plane tangent: on a sphere and a torus, the whole surface, the normal pointing out") {
    Client c;
    const Reply sphere = c.sync(withSphere(100, 0, 20, Json::array({tangentPlane("f5", "b2", "f3:sphere", originPoint())})));
    REQUIRE(sphere.header["outcome"] == "ok");
    checkPlane(planeOf(sphere, "f5"), 90, 0, 0, -1, 0, 0);

    // The torus around (100, 0) with a ring of radius 15 and a tube of radius 4: from the origin the nearest point is on the inside of the tube at x = 100 - 15 - 4.
    const Reply torus = c.sync(withTorus(100, 0, 30, 8, Json::array({tangentPlane("f5", "b2", "f3:torus", originPoint())})));
    REQUIRE(torus.header["outcome"] == "ok");
    checkPlane(planeOf(torus, "f5"), 81, 0, 0, -1, 0, 0);
}

TEST_CASE("construction plane tangent: a point that has no single foot is datum_degenerate, naming the step") {
    Client c;
    // The disc is centred on the origin: the origin lies on the cylinder's axis, where every point of the wall is nearest.
    const Reply onAxis = c.sync(withDisc(0, 0, 5, Json::array({tangentPlane("f5", "b2", "f4:side:c1", originPoint())})));
    REQUIRE(onAxis.header["type"] == "modelResult");
    checkRefused(onAxis, "f5", "datum_degenerate", "point_no_foot_on_face");
    CHECK(stepResult(onAxis, "f5")["problem"]["refs"] == Json::array({"f5"}));
    // The sphere is centred on the origin: its centre has every point of the surface as its nearest.
    const Reply centre = c.sync(withSphere(0, 0, 20, Json::array({tangentPlane("f5", "b2", "f3:sphere", originPoint())})));
    REQUIRE(centre.header["type"] == "modelResult");
    checkRefused(centre, "f5", "datum_degenerate", "point_no_foot_on_face");
    // The torus is centred on the origin: on its axis every point of the inner circle is nearest.
    const Reply ring = c.sync(withTorus(0, 0, 30, 8, Json::array({tangentPlane("f5", "b2", "f3:torus", originPoint())})));
    REQUIRE(ring.header["type"] == "modelResult");
    checkRefused(ring, "f5", "datum_degenerate", "point_no_foot_on_face");
}

TEST_CASE("construction plane tangent: a lost face or point is named with its field, nothing else is taken") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({tangentPlane("f3", "b1", "f2:side:l9", originPoint()), tangentPlane("f4", "b1", "f2:end", vertexRef("b1", "f2:end:p9")),
                                                    tangentPlane("f5", "b1", "f2:side:l9", vertexRef("b1", "f2:end:p9"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f3", "definition.face");
    checkLost(r, "f4", "definition.point");
    // The first problem in the order of the fields is the step's.
    checkLost(r, "f5", "definition.face");
}

TEST_CASE("construction plane tangent: a reference that is no point is refused when the document is checked") {
    Client c;
    // The point field takes an origin axis only as an axis: a document that does so is bad_document, with the field named.
    const Reply r = c.sync(boxDocument(Json::array({tangentPlane("f3", "b1", "f2:end", originAxis("x"))})));
    REQUIRE(r.header["type"] == "error");
    CHECK(r.header["code"] == "bad_document");
    CHECK(r.header["message"].get<std::string>().find("definition.point") != std::string::npos);
}
