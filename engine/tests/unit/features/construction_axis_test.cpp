// The construction axis step (features/construction_axis.cpp): the axis of a cylindrical face, the line of a straight edge and the
// line through two points where they lie and point, a round face or edge that cannot serve (reference_unsuitable), two points in one
// place (datum_degenerate), and later steps on the axis (an angled plane, a revolution's reference) through its datum.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json axisStep(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
Json faceAxis(const std::string& id, const char* b, const char* f) { return axisStep(id, {{"kind", "faceAxis"}, {"face", {{"body", b}, {"face", f}}}}); }
Json edgeAxis(const std::string& id, const char* b, const char* e) { return axisStep(id, {{"kind", "edge"}, {"edge", {{"body", b}, {"edge", e}}}}); }

// b1 (box 60 x 40 x 10, f1/f2), a disc sketch f3 (circle c1 radius 5 at 100, 20) extruded 10 into b2 by f4, then the steps.
Json withDisc(const Json& steps) {
    Json all = Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4")}));
}

struct Line {
    gp_Pnt origin;
    gp_Dir direction;
};

// The persistent name of the corner of body b at (x, y, z) in an answer; the test fails when the body has none there.
std::string vertexAt(const Reply& r, std::string_view body, double x, double y, double z) {
    for (const Json& v : bodyResult(r, body)["vertices"]) {
        const Json& p = v["point"];
        if (std::abs(p["x"].get<double>() - x) < 1e-6 && std::abs(p["y"].get<double>() - y) < 1e-6 && std::abs(p["z"].get<double>() - z) < 1e-6) return v["name"].get<std::string>();
    }
    FAIL("no corner at " << x << ", " << y << ", " << z << " on body " << body);
    return {};
}
Json vertexRef(const char* b, const std::string& name) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", b}, {"vertex", name}}}}; }
Json twoPoints(const std::string& id, const Json& a, const Json& b) { return axisStep(id, {{"kind", "twoPoints"}, {"point1", a}, {"point2", b}}); }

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

void checkPoint(const gp_Pnt& p, double x, double y, double z) {
    CHECK(p.X() == doctest::Approx(x));
    CHECK(p.Y() == doctest::Approx(y));
    CHECK(p.Z() == doctest::Approx(z));
}

// The distance of a point from the line.
double away(const Line& l, double x, double y, double z) { return gp_Vec(l.origin, gp_Pnt(x, y, z)).Crossed(gp_Vec(l.direction)).Magnitude(); }

} // namespace

TEST_CASE("construction axis: through a cylinder and along a straight edge") {
    Client c;
    const Reply r = c.sync(withDisc(Json::array({faceAxis("f5", "b2", "f4:side:c1"), edgeAxis("f6", "b1", "f2:lateral:p2")})));
    REQUIRE(r.header["outcome"] == "ok");
    const Line cyl = axisOf(r, "f5");
    CHECK(std::abs(cyl.direction.Z()) == doctest::Approx(1.0));
    CHECK(away(cyl, 100, 20, 0) < 1e-9);
    CHECK(away(cyl, 100, 20, 37) < 1e-9);
    // The upright front right edge (x 60, y 0), from its first vertex to its last.
    const Line edge = axisOf(r, "f6");
    CHECK(std::abs(edge.direction.Z()) == doctest::Approx(1.0));
    CHECK(edge.origin.X() == doctest::Approx(60.0));
    CHECK(edge.origin.Y() == doctest::Approx(0.0));
    CHECK((edge.origin.Z() == doctest::Approx(0.0) || edge.origin.Z() == doctest::Approx(10.0)));
    CHECK(r.header["bodies"].size() == 2);
}

TEST_CASE("construction axis: a flat face, a round edge and a lost face fail by name") {
    Client c;
    const Reply r = c.sync(withDisc(Json::array({faceAxis("f5", "b1", "f2:end"), edgeAxis("f6", "b2", "f4:end:c1"), faceAxis("f7", "b2", "f4:side:c9")})));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(problemOf(r, "f5") == "reference_unsuitable");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["field"] == "definition.face");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["name"] == "f2:end");
    CHECK(problemOf(r, "f6") == "reference_unsuitable");
    CHECK(stepResult(r, "f6")["problem"]["reference"]["field"] == "definition.edge");
    checkLost(r, "f7", "definition.face");
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
}

TEST_CASE("construction axis: through two points, directed from the first to the second") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const std::string origin = vertexAt(box, "b1", 0, 0, 0), farTop = vertexAt(box, "b1", 60, 40, 10), nearTop = vertexAt(box, "b1", 60, 0, 10);
    // Two corners; the origin and a corner; a construction point (the step f5 made at a corner) and a corner.
    const Json point{{"id", "f5"}, {"type", "constructionPoint"}, {"name", "f5"}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "vertex"}, {"vertex", {{"body", "b1"}, {"vertex", nearTop}}}}}};
    const Reply r = c.sync(boxDocument(Json::array({twoPoints("f3", vertexRef("b1", origin), vertexRef("b1", farTop)), twoPoints("f4", {{"kind", "originPoint"}}, vertexRef("b1", nearTop)), point,
                                                    twoPoints("f6", {{"kind", "construction"}, {"step", "f5"}}, vertexRef("b1", farTop))})));
    REQUIRE(r.header["outcome"] == "ok");
    const Line diagonal = axisOf(r, "f3");
    checkPoint(diagonal.origin, 0, 0, 0);
    CHECK(diagonal.direction.Dot(gp_Dir(60, 40, 10)) == doctest::Approx(1.0));
    const Line fromOrigin = axisOf(r, "f4");
    checkPoint(fromOrigin.origin, 0, 0, 0);
    CHECK(fromOrigin.direction.Dot(gp_Dir(60, 0, 10)) == doctest::Approx(1.0));
    // From (60, 0, 10) to (60, 40, 10): along +Y.
    const Line side = axisOf(r, "f6");
    checkPoint(side.origin, 60, 0, 10);
    CHECK(side.direction.Dot(gp_Dir(0, 1, 0)) == doctest::Approx(1.0));
    // The reverse order gives the reverse direction.
    const Reply back = c.sync(boxDocument(Json::array({twoPoints("f3", vertexRef("b1", farTop), vertexRef("b1", origin))})));
    CHECK(axisOf(back, "f3").direction.Dot(gp_Dir(-60, -40, -10)) == doctest::Approx(1.0));
}

TEST_CASE("construction axis: two points in one place, a lost corner and a point that is no point fail by name") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const std::string corner = vertexAt(box, "b1", 60, 40, 10);
    const Reply r = c.sync(boxDocument(Json::array({twoPoints("f3", vertexRef("b1", corner), vertexRef("b1", corner)), twoPoints("f4", {{"kind", "originPoint"}}, vertexRef("b1", "f2:end:p9")),
                                                    twoPoints("f5", vertexRef("b1", "f2:end:p9"), {{"kind", "originPoint"}})})));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(problemOf(r, "f3") == "datum_degenerate");
    CHECK(stepResult(r, "f3")["problem"]["reason"] == "axis_points_coincide");
    CHECK(stepResult(r, "f3")["problem"]["values"]["distance"].get<double>() == doctest::Approx(0.0));
    CHECK(stepResult(r, "f3")["problem"]["message"].get<std::string>().find("two points lie in one place") != std::string::npos);
    CHECK(stepResult(r, "f3")["problem"]["refs"] == Json::array({"f3"}));
    CHECK_FALSE(stepResult(r, "f3").contains("datum"));
    // The field names which of the two points is gone.
    checkLost(r, "f4", "definition.point2");
    checkLost(r, "f5", "definition.point1");
    // A plane is no point: refused with the document.
    const Reply bad = c.sync(boxDocument(Json::array({twoPoints("f3", {{"kind", "originPlane"}, {"plane", "xy"}}, {{"kind", "originPoint"}})})));
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_document");
}

TEST_CASE("construction axis: later steps read it, and fail or are suppressed with it") {
    Client c;
    const auto planeAround = [](const std::string& id, const char* axis, const Json& plane, double angle) {
        return Json{{"id", id},
                    {"type", "constructionPlane"},
                    {"name", id},
                    {"component", "root"},
                    {"visible", true},
                    {"definition",
                     {{"kind", "angle"}, {"axis", {{"kind", "construction"}, {"step", axis}}}, {"plane", plane}, {"angle", {{"value", angle}, {"unit", "deg"}}}}}};
    };
    // The cylinder's axis lies in no face of the disc; the upright plane through it is made from the plane x = 100 (an offset of yz).
    const Json yz100{{"id", "f6"},
                     {"type", "constructionPlane"},
                     {"name", "f6"},
                     {"component", "root"},
                     {"visible", true},
                     {"definition", {{"kind", "offset"}, {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}}, {"distance", mm(100)}}}};
    Json doc = withDisc(Json::array({faceAxis("f5", "b2", "f4:side:c1"), yz100, planeAround("f7", "f5", {{"kind", "construction"}, {"step", "f6"}}, 90)}));
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    const Json& d = stepResult(r, "f7")["datum"];
    // x = 100 turned by 90 deg around the vertical axis through (100, 20): the plane y = 20.
    CHECK(std::abs(d["direction"]["y"].get<double>()) == doctest::Approx(1.0));
    CHECK(d["origin"]["y"].get<double>() == doctest::Approx(20.0));

    // The disc gets another radius: the axis stays where the centre is.
    stepOf(doc, "f3")["sketch"]["constraints"][1]["value"] = mm(8.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    CHECK(stepResult(wider, "f7")["datum"]["origin"]["y"].get<double>() == doctest::Approx(20.0));

    // The axis lost (the disc is now extruded from another sketch without the circle c1): the plane on it fails with upstream_failed.
    Json lost = doc;
    stepOf(lost, "f5")["definition"]["face"]["face"] = "f4:side:c2";
    const Reply failed = c.sync(lost);
    CHECK(problemOf(failed, "f5") == "reference_lost");
    CHECK(problemOf(failed, "f7") == "upstream_failed");
    CHECK(stepResult(failed, "f7")["problem"]["refs"] == Json::array({"f5"}));

    // Switched off: the plane on it is suppressed too.
    stepOf(doc, "f5")["suppressed"] = true;
    const Reply off = c.sync(doc);
    CHECK(stateOf(off, "f7") == "suppressed");
}

TEST_CASE("construction axis: through a torus, its axis through its centre (also on a tilted plane)") {
    Client c;
    // A torus (major diameter 60, minor 12) on the xy plane at (-100, 20), and the same on the plane through the x axis at 30 deg.
    const auto torus = [](const std::string& id, const Json& plane, const std::string& body) {
        return Json{{"id", id},
                    {"type", "torus"},
                    {"name", id},
                    {"component", "root"},
                    {"plane", plane},
                    {"center", {{"x", -100.0}, {"y", 20.0}}},
                    {"majorDiameter", mm(60.0)},
                    {"minorDiameter", mm(12.0)},
                    {"operation", "newBody"},
                    {"body", body}};
    };
    const Json tilted{{"kind", "construction"}, {"step", "f6"}, {"up", {{"x", 0.0}, {"y", 1.0}, {"z", 0.0}}}};
    const Json tiltedPlane = {{"id", "f6"},
                              {"type", "constructionPlane"},
                              {"name", "f6"},
                              {"component", "root"},
                              {"visible", true},
                              {"definition", {{"kind", "angle"}, {"axis", {{"kind", "originAxis"}, {"axis", "x"}}}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                                              {"angle", {{"value", 30.0}, {"unit", "deg"}}}}}};
    const Json doc = boxDocument(Json::array({torus("f5", {{"kind", "originPlane"}, {"plane", "xy"}}, "b3"), tiltedPlane, torus("f7", tilted, "b4"),
                                              faceAxis("f8", "b3", "f5:torus"), faceAxis("f9", "b4", "f7:torus")}),
                                 Json::array({body("b3", "f5"), body("b4", "f7")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    const Line flat = axisOf(r, "f8");
    CHECK(std::abs(flat.direction.Z()) == doctest::Approx(1.0));
    CHECK(away(flat, -100, 20, 0) < 1e-9);
    // On the tilted plane the axis is the plane's normal: not vertical, along the normal the angled plane publishes.
    const Line tiltedAxis = axisOf(r, "f9");
    CHECK(std::abs(tiltedAxis.direction.Z()) == doctest::Approx(std::sqrt(3.0) / 2.0));
    const Json& frame = stepResult(r, "f6")["datum"];
    INFO(frame.dump());
    CHECK(gp_Vec(tiltedAxis.direction).Crossed(gp_Vec(frame["direction"]["x"].get<double>(), frame["direction"]["y"].get<double>(), frame["direction"]["z"].get<double>()))
              .Magnitude() < 1e-12);
}
