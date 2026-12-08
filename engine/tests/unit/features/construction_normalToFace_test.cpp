// The construction axis "normalToFace" (features/construction_def_normalToFace.cpp) through a whole rebuild: the axis starts at the
// foot of the perpendicular from a point on a face and runs along the face's normal there, out of the material. Values are checked
// against the formulas (a flat face, a cylinder), and every refusal by its name: a face or point that is lost, a point without a
// single foot (on the axis of a cylinder), a point that is no point.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json normalAxis(const std::string& id, const char* body, const char* face, const Json& point) {
    return {{"id", id},
            {"type", "constructionAxis"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "normalToFace"}, {"face", {{"body", body}, {"face", face}}}, {"point", point}}}};
}

const Json kOrigin{{"kind", "originPoint"}};

// b1 (box 60 x 40 x 10), a disc sketch f3 (circle c1 radius 5 at 100, 20) extruded 10 into b2 by f4, then the steps.
Json withDisc(const Json& steps) {
    Json all = Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4")}));
}

std::string vertexAt(const Reply& r, std::string_view body, double x, double y, double z) {
    for (const Json& v : bodyResult(r, body)["vertices"]) {
        const Json& p = v["point"];
        if (std::abs(p["x"].get<double>() - x) < 1e-6 && std::abs(p["y"].get<double>() - y) < 1e-6 && std::abs(p["z"].get<double>() - z) < 1e-6) return v["name"].get<std::string>();
    }
    FAIL("no corner at " << x << ", " << y << ", " << z);
    return {};
}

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
void checkLine(const Line& l, double x, double y, double z, double dx, double dy, double dz) {
    CHECK(l.origin.Distance(gp_Pnt(x, y, z)) < 1e-9);
    CHECK(l.direction.Dot(gp_Dir(dx, dy, dz)) == doctest::Approx(1.0));
}

} // namespace

TEST_CASE("construction axis normalToFace: on the flat faces of a box, out of the material, through the foot of the point") {
    Client c;
    const Reply box = c.sync(boxDocument());
    const std::string farTop = vertexAt(box, "b1", 60, 40, 10);
    const Json vertex{{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", farTop}}}};
    const Reply r = c.sync(boxDocument(Json::array({normalAxis("f3", "b1", "f2:end", kOrigin), normalAxis("f4", "b1", "f2:start", vertex), normalAxis("f5", "b1", "f2:side:l2", kOrigin)})));
    REQUIRE(r.header["outcome"] == "ok");
    // The top, from the origin: the foot is straight above it, the axis points up.
    checkLine(axisOf(r, "f3"), 0, 0, 10, 0, 0, 1);
    // The bottom, from the far top corner: the foot is straight below, the axis points down (out of the material).
    checkLine(axisOf(r, "f4"), 60, 40, 0, 0, 0, -1);
    // The right side (x = 60), from the origin.
    checkLine(axisOf(r, "f5"), 60, 0, 0, 1, 0, 0);
    CHECK(r.header["bodies"].size() == 1);
}

TEST_CASE("construction axis normalToFace: on a cylinder, radially through the foot (the whole surface, also beyond its ends)") {
    Client c;
    const Reply r = c.sync(withDisc(Json::array({normalAxis("f5", "b2", "f4:side:c1", kOrigin)})));
    REQUIRE(r.header["outcome"] == "ok");
    const double len = std::hypot(100.0, 20.0);
    const double ux = -100.0 / len, uy = -20.0 / len;
    // The foot is on the cylinder wall nearest to the origin, at the height of the point (z = 0, the bottom end); the axis points outward.
    checkLine(axisOf(r, "f5"), 100 + 5 * ux, 20 + 5 * uy, 0, ux, uy, 0);
}

TEST_CASE("construction axis normalToFace: a point without a single foot is datum_degenerate, a lost face or point fails by name") {
    Client c;
    // The point at the centre of the disc lies on the cylinder's axis: every point of the wall is nearest.
    const Json onAxis{{"kind", "sketchPoint"}, {"sketch", "f3"}, {"point", "pc1"}};
    const Reply r = c.sync(withDisc(Json::array({normalAxis("f5", "b2", "f4:side:c1", onAxis), normalAxis("f6", "b2", "f4:side:c9", kOrigin),
                                                 normalAxis("f7", "b1", "f2:end", {{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", "f2:end:p9"}}}})})));
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(problemOf(r, "f5") == "datum_degenerate");
    const Json& p = stepResult(r, "f5")["problem"];
    CHECK(p["reason"] == "point_no_foot_on_face");
    CHECK(p["message"].get<std::string>().find("no single perpendicular foot") != std::string::npos);
    CHECK(p["refs"] == Json::array({"f5"}));
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    checkLost(r, "f6", "definition.face");
    checkLost(r, "f7", "definition.point");
}

TEST_CASE("construction axis normalToFace: a plane is no point, later steps read the axis, a suppressed step stays suppressed") {
    Client c;
    const Reply bad = c.sync(boxDocument(Json::array({normalAxis("f3", "b1", "f2:end", {{"kind", "originPlane"}, {"plane", "xy"}})})));
    CHECK(bad.header["type"] == "error");
    CHECK(bad.header["code"] == "bad_document");

    // A plane through the axis (angle 90 around it from the plane y = 0) reads the datum, and follows the box when it gets higher.
    const Json plane{{"id", "f4"},
                     {"type", "constructionPlane"},
                     {"name", "f4"},
                     {"component", "root"},
                     {"visible", true},
                     {"definition", {{"kind", "offset"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"distance", mm(0)}}}};
    const Json planeOnAxis{{"id", "f5"},
                           {"type", "constructionPlane"},
                           {"name", "f5"},
                           {"component", "root"},
                           {"visible", true},
                           {"definition", {{"kind", "angle"}, {"axis", {{"kind", "construction"}, {"step", "f3"}}}, {"plane", {{"kind", "construction"}, {"step", "f4"}}}, {"angle", {{"value", 0.0}, {"unit", "deg"}}}}}};
    Json doc = boxDocument(Json::array({normalAxis("f3", "b1", "f2:side:l2", kOrigin), plane, planeOnAxis}));
    // The axis through (60, 0, 0) along +x lies in the plane z = 0, so the plane f5 is made.
    const Reply r = c.sync(doc);
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f5") == "ok");
    stepOf(doc, "f3")["suppressed"] = true;
    const Reply off = c.sync(doc);
    CHECK(stateOf(off, "f3") == "suppressed");
    CHECK(stateOf(off, "f5") == "suppressed");
}
