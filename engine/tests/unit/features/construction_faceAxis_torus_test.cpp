// The construction axis "faceAxis" (features/construction_def_faceAxis.cpp) on toroidal faces: the axis of a ring, of a segment of a
// ring turned by 120 degrees, and of a ring whose tube touches the axis it was turned about. The axis passes
// through the centre of the ring and stands on its plane, whatever part of the ring is left.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A ring (a circle of radius r at (cx, 0) of the xy plane) turned about the y axis by the angle, into the new body b1.
Json ring(double cx, double r, double angle, const Json& more = Json::array()) {
    Json steps = Json::array({sketchStep("f1", disc("1", cx, 0, r)),
                              Json{{"id", "f2"},
                                   {"type", "revolve"},
                                   {"name", "f2"},
                                   {"component", "root"},
                                   {"profiles", Json::array({{{"sketch", "f1"}, {"region", "c1"}}})},
                                   {"axis", {{"kind", "originAxis"}, {"axis", "y"}}},
                                   {"extent", angle >= 360.0 ? "full" : "angle"},
                                   {"angle", {{"value", angle}, {"unit", "deg"}}},
                                   {"operation", "newBody"},
                                   {"body", "b1"}}});
    for (const auto& s : more) steps.push_back(s);
    return document(steps, Json::array({body("b1", "f2")}));
}

Json faceAxis(const std::string& id, const char* b, const char* f) {
    return {{"id", id},
            {"type", "constructionAxis"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "faceAxis"}, {"face", {{"body", b}, {"face", f}}}}}};
}

// The distance of a point from the axis the step published, and its direction.
struct Line {
    gp_Pnt origin;
    gp_Dir direction;
    double away(double x, double y, double z) const { return gp_Vec(origin, gp_Pnt(x, y, z)).Crossed(gp_Vec(direction)).Magnitude(); }
};
Line axisOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    REQUIRE(s["state"] == "ok");
    const Json& d = s["datum"];
    CHECK(d["kind"] == "axis");
    return {gp_Pnt(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>()),
            gp_Dir(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>())};
}

} // namespace

TEST_CASE("construction axis faceAxis: through a ring of the revolve, a 120 degree segment of it and a ring that touches the axis") {
    constexpr double kPi = 3.14159265358979323846;
    Client c;
    for (const double major : {30.0, 5.0}) {
        for (const double angle : {360.0, 120.0}) {
            INFO("major radius " << major << ", angle " << angle << " (the tube radius is 5)");
            const Reply r = c.sync(ring(major, 5.0, angle, Json::array({faceAxis("f3", "b1", "f2:side:c1")})));
            REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
            // The volume of the ring or segment is the theorem of Pappus (the solid is valid).
            CHECK(volumeOf(r, "b1") == doctest::Approx(2.0 * kPi * major * kPi * 25.0 * angle / 360.0).epsilon(1e-6));
            // The torus is turned about y through the origin: its axis is that line.
            const Line axis = axisOf(r, "f3");
            CHECK(std::abs(axis.direction.Y()) == doctest::Approx(1.0));
            CHECK(axis.away(0, 0, 0) < 1e-9);
            CHECK(axis.away(0, 17, 0) < 1e-9);
        }
    }
}

TEST_CASE("construction axis faceAxis: the axis of a torus follows the ring when its radius changes") {
    Client c;
    Json doc = ring(30.0, 5.0, 120.0, Json::array({faceAxis("f3", "b1", "f2:side:c1")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    stepOf(doc, "f1")["sketch"]["constraints"][1]["value"] = mm(8.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    checkResolved(wider, "f3");
    CHECK(axisOf(wider, "f3").away(0, 3, 0) < 1e-9);
}
