// The construction axis "twoPlanes" (features/construction_def_twoPlanes.cpp) through a whole rebuild: the line where two planes cross,
// directed along the normal of the first x the normal of the second. Values are checked against the formulas (faces of a box, planes
// turned by 90, 30 and 1 degrees, 20 random pairs), and every refusal by its name: parallel planes and one plane twice
// (datum_degenerate with the distance), nearly parallel planes that cross outside the model (extent_exceeded), a lost face, a face
// that is no plane.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <random>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = 3.14159265358979323846;

Json twoPlanes(const std::string& id, const Json& first, const Json& second) {
    return {{"id", id},
            {"type", "constructionAxis"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "twoPlanes"}, {"plane1", first}, {"plane2", second}}}};
}
Json planeStep(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
Json offsetOf(const std::string& id, const Json& plane, double distance) { return planeStep(id, {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}); }
// The plane through the x axis turned out of the plane xy by the angle.
Json turned(const std::string& id, double angle) {
    return planeStep(id, {{"kind", "angle"}, {"axis", {{"kind", "originAxis"}, {"axis", "x"}}}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"angle", {{"value", angle}, {"unit", "deg"}}}});
}
Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
Json stepPlane(const char* id) { return {{"kind", "construction"}, {"step", id}}; }
Json faceRef(const char* b, const char* f) { return {{"kind", "bodyFace"}, {"face", {{"body", b}, {"face", f}}}}; }

struct Line {
    gp_Pnt origin;
    gp_Dir direction;
};
Line axisOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    REQUIRE(s.contains("datum"));
    const Json& d = s["datum"];
    CHECK(d["kind"] == "axis");
    return {gp_Pnt(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>()),
            gp_Dir(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>())};
}
// The distance of a point from the line.
double away(const Line& l, double x, double y, double z) { return gp_Vec(l.origin, gp_Pnt(x, y, z)).Crossed(gp_Vec(l.direction)).Magnitude(); }

// The distance of a line's point from a plane step's datum, and the line's direction against its normal (both 0 when it lies in it).
void checkLiesIn(const Reply& r, const Line& line, std::string_view plane) {
    const Json& d = stepResult(r, plane)["datum"];
    const gp_Vec n(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>());
    const gp_Vec p(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>());
    CHECK(std::abs(gp_Vec(line.origin.XYZ()).Dot(n) - p.Dot(n)) < 1e-9);
    CHECK(std::abs(gp_Vec(line.direction).Dot(n)) < 1e-12);
}

} // namespace

TEST_CASE("construction axis twoPlanes: two faces of the box cross in the edge between them, along first x second") {
    Client c;
    // The top (normal +z) and the right side (x = 60, normal +x): z x x = +y, the edge at x = 60, z = 10.
    const Reply r = c.sync(boxDocument(Json::array({twoPlanes("f3", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l2")), twoPlanes("f4", faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:end"))})));
    REQUIRE(r.header["outcome"] == "ok");
    const Line edge = axisOf(r, "f3");
    CHECK(edge.direction.Dot(gp_Dir(0, 1, 0)) == doctest::Approx(1.0));
    CHECK(away(edge, 60, 0, 10) < 1e-9);
    CHECK(away(edge, 60, 40, 10) < 1e-9);
    // The other way round the line is the same and runs the other way.
    const Line back = axisOf(r, "f4");
    CHECK(back.direction.Dot(gp_Dir(0, -1, 0)) == doctest::Approx(1.0));
    CHECK(away(back, 60, 20, 10) < 1e-9);
}

TEST_CASE("construction axis twoPlanes: the origin planes cross in the origin axes, planes turned by 90, 30 and 1 degrees in the x axis") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({twoPlanes("f3", originPlane("xy"), originPlane("yz")), turned("f4", 90), turned("f5", 30), turned("f6", 1),
                                                    twoPlanes("f7", stepPlane("f4"), originPlane("xy")), twoPlanes("f8", originPlane("xy"), stepPlane("f5")),
                                                    twoPlanes("f9", originPlane("xy"), stepPlane("f6"))})));
    REQUIRE(r.header["outcome"] == "ok");
    // xy x yz: z x x = y (the normals are those the origin planes publish).
    const Line y = axisOf(r, "f3");
    CHECK(std::abs(y.direction.Y()) == doctest::Approx(1.0));
    CHECK(away(y, 0, 0, 0) < 1e-12);
    for (const char* id : {"f7", "f8", "f9"}) {
        INFO("step " << id);
        const Line x = axisOf(r, id);
        CHECK(std::abs(x.direction.X()) == doctest::Approx(1.0));
        CHECK(away(x, 0, 0, 0) < 1e-9);
    }
    checkLiesIn(r, axisOf(r, "f8"), "f5");
    checkLiesIn(r, axisOf(r, "f9"), "f6");
}

TEST_CASE("construction axis twoPlanes: 20 random pairs cross in a line that lies in both") {
    Client c;
    std::mt19937 rng(20261207);
    std::uniform_real_distribution<double> distance(-40.0, 40.0), angle(2.0, 88.0);
    for (int i = 0; i < 20; ++i) {
        const double d = distance(rng), a = angle(rng);
        INFO("pair " << i << ": offset " << d << ", angle " << a);
        const Reply r = c.sync(boxDocument(Json::array({offsetOf("f3", originPlane("xy"), d), turned("f4", a), twoPlanes("f5", stepPlane("f3"), stepPlane("f4"))})));
        REQUIRE(r.header["outcome"] == "ok");
        const Line line = axisOf(r, "f5");
        checkLiesIn(r, line, "f3");
        checkLiesIn(r, line, "f4");
        // The line is along x, at the height of the offset plane: z = d, y = d / tan(a).
        CHECK(std::abs(line.direction.X()) == doctest::Approx(1.0));
        CHECK(away(line, 0, d / std::tan(a * kPi / 180.0), d) < 1e-9);
    }
}

TEST_CASE("construction axis twoPlanes: parallel planes and one plane twice are datum_degenerate with their distance") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({offsetOf("f3", originPlane("xy"), 5), twoPlanes("f4", originPlane("xy"), stepPlane("f3")), twoPlanes("f5", originPlane("xy"), originPlane("xy")),
                                                    twoPlanes("f6", faceRef("b1", "f2:end"), faceRef("b1", "f2:start")), twoPlanes("f7", stepPlane("f3"), originPlane("xy"))})));
    REQUIRE(r.header["type"] == "modelResult");
    for (const char* id : {"f4", "f5", "f6", "f7"}) {
        INFO("step " << id);
        CHECK(problemOf(r, id) == "datum_degenerate");
        // One plane twice lies in one place; the others are parallel at a distance.
        CHECK(stepResult(r, id)["problem"]["reason"] == (std::string(id) == "f5" ? "planes_identical" : "planes_parallel"));
        CHECK(stepResult(r, id)["problem"]["refs"] == Json::array({id}));
        CHECK_FALSE(stepResult(r, id).contains("datum"));
    }
    CHECK(stepResult(r, "f4")["problem"]["values"]["distance"].get<double>() == doctest::Approx(5.0));
    CHECK(stepResult(r, "f4")["problem"]["message"].get<std::string>().find("parallel, 5 mm apart") != std::string::npos);
    CHECK(stepResult(r, "f5")["problem"]["values"]["distance"].get<double>() == doctest::Approx(0.0));
    CHECK(stepResult(r, "f5")["problem"]["message"].get<std::string>().find("lie in one place") != std::string::npos);
    // The box's top and bottom face each other, 10 mm apart.
    CHECK(stepResult(r, "f6")["problem"]["values"]["distance"].get<double>() == doctest::Approx(10.0));
    CHECK(stepResult(r, "f7")["problem"]["values"]["distance"].get<double>() == doctest::Approx(5.0));
}

TEST_CASE("construction axis twoPlanes: planes that are nearly parallel cross outside the model (extent_exceeded)") {
    Client c;
    // z = 10 and a plane through the x axis turned by 0.001 degrees meet at y = 10 / tan(0.001 deg), about 573000 mm: beyond the 500000 mm extent.
    const Reply r = c.sync(boxDocument(Json::array({offsetOf("f3", originPlane("xy"), 10), turned("f4", 0.001), twoPlanes("f5", stepPlane("f3"), stepPlane("f4")),
                                                    turned("f6", 0.01), twoPlanes("f7", stepPlane("f3"), stepPlane("f6"))})));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(problemOf(r, "f5") == "extent_exceeded");
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    // 0.01 degrees: y = 57296 mm, inside.
    const Line near = axisOf(r, "f7");
    CHECK(near.origin.Y() == doctest::Approx(10.0 / std::tan(0.01 * kPi / 180.0)).epsilon(1e-6));
}

TEST_CASE("construction axis twoPlanes: a lost face, a curved face and a point fail by name") {
    Client c;
    Json disc3 = Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")});
    Json steps = disc3;
    steps.push_back(twoPlanes("f5", faceRef("b1", "f2:side:l9"), originPlane("xy")));
    steps.push_back(twoPlanes("f6", originPlane("xy"), faceRef("b1", "f2:side:l9")));
    steps.push_back(twoPlanes("f7", faceRef("b2", "f4:side:c1"), originPlane("xy")));
    const Reply r = c.sync(boxDocument(steps, Json::array({body("b2", "f4")})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.plane1");
    checkLost(r, "f6", "definition.plane2");
    CHECK(problemOf(r, "f7") == "face_not_planar");
    CHECK(stepResult(r, "f7")["problem"]["reference"]["field"] == "definition.plane1");
    // An axis is no plane: refused with the document.
    const Reply bad = c.sync(boxDocument(Json::array({twoPlanes("f3", {{"kind", "originAxis"}, {"axis", "x"}}, originPlane("xy"))})));
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_document");
}
