// The naming rules for the revolution step: a step after it that stands on a part of the revolved body
// keeps it when a value before it changes (survives), finds the one piece it names or reports reference_ambiguous when its face
// was cut in two (pieces), reports reference_lost when its face is gone and never takes another one (loss), and a revolution
// leaves the mesh keys of extrusions as they were (byte-identical keys; naming_regression_test.cpp stays unchanged).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <numbers>
#include <set>
#include <string>
#include <tuple>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

// A rectangle x0..x1 by y0..y1 with fixed corners: points q1..q4, lines m1..m4 (region "m1,m2,m3,m4").
Json block(double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
    return s;
}

Json revolve(const std::string& id, const std::string& sketch, const std::string& extent, double angle) {
    return {{"id", id},
            {"type", "revolve"},
            {"name", id},
            {"component", "root"},
            {"profiles", Json::array({{{"sketch", sketch}, {"region", "m1,m2,m3,m4"}}})},
            {"axis", {{"kind", "originAxis"}, {"axis", "y"}}},
            {"extent", extent},
            {"angle", deg(angle)},
            {"operation", "newBody"},
            {"body", "b1"}};
}

// A cutter: the block extruded to both sides of the xy plane, cutting b1.
Json cutter(const std::string& id, const std::string& sketch, double thickness) {
    Json s = profileExtrude(id, sketch, "m1c,m2c,m3c,m4c", thickness, "cut", "b1");
    s["extent"] = "symmetric";
    return s;
}

// A tube x 10..30, y 0..20 turned `angle` degrees about the y axis (f1, f2 into the body b1), then the given steps.
Json tubeDocument(const std::string& extent, double angle, const Json& steps = Json::array()) {
    Json timeline = Json::array({sketchStep("f1", block(10, 0, 30, 20)), revolve("f2", "f1", extent, angle)});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

} // namespace

TEST_CASE("revolve naming: steps on its end and start cap survive a change of the angle and of the profile") {
    Client c;
    Json doc = tubeDocument("angle", 90, Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:start", 3)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(volumeOf(before, "b1") == doctest::Approx(kPi * 800.0 * 20.0 / 4.0 + 400.0 * 5.0 + 400.0 * 3.0).epsilon(1e-9));

    stepOf(doc, "f2")["angle"] = deg(150);
    const Reply turned = c.sync(doc);
    REQUIRE(turned.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4"}) checkResolved(turned, id);
    CHECK(volumeOf(turned, "b1") == doctest::Approx(kPi * 800.0 * 20.0 * 150.0 / 360.0 + 400.0 * 5.0 + 400.0 * 3.0).epsilon(1e-9));

    // The profile gets wider (its corner moves): the caps are the same parts, a little larger.
    stepOf(doc, "f1")["sketch"]["points"][1]["x"] = 35.0;
    stepOf(doc, "f1")["sketch"]["points"][2]["x"] = 35.0;
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4"}) checkResolved(wider, id);
    CHECK(volumeOf(wider, "b1") == doctest::Approx(kPi * (35.0 * 35.0 - 100.0) * 20.0 * 150.0 / 360.0 + 500.0 * 5.0 + 500.0 * 3.0).epsilon(1e-9));
}

TEST_CASE("revolve naming: the sides keep their names when the profile or the angle changes, the seam of a full turn is stable") {
    Client c;
    Json doc = tubeDocument("full", 360, Json::array({faceExtrude("f3", "b1", "f2:side:m3", 4)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(faceNames(before, "b1").count("f2:start") == 0);
    CHECK(faceNames(before, "b1").count("f2:end") == 0);

    Json bigger = doc;
    stepOf(bigger, "f1")["sketch"]["points"][1]["x"] = 40.0;
    stepOf(bigger, "f1")["sketch"]["points"][2]["x"] = 40.0;
    stepOf(bigger, "f1")["sketch"]["points"][2]["y"] = 25.0;
    stepOf(bigger, "f1")["sketch"]["points"][3]["y"] = 25.0;
    const Reply after = c.sync(bigger);
    REQUIRE(after.header["outcome"] == "ok");
    checkResolved(after, "f3");
    // The same parts under the same names, seam edges and corners included.
    CHECK(faceNames(after, "b1") == faceNames(before, "b1"));
    CHECK(edgeNames(after, "b1") == edgeNames(before, "b1"));
    CHECK(vertexNames(after, "b1") == vertexNames(before, "b1"));

    // A turn of 360 degrees given as an angle, or as a symmetric one, names the same parts as "full".
    for (const char* extent : {"angle", "symmetric"}) {
        Json other = doc;
        stepOf(other, "f2")["extent"] = extent;
        const Reply r = c.sync(other);
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(faceNames(r, "b1") == faceNames(before, "b1"));
        CHECK(edgeNames(r, "b1") == edgeNames(before, "b1"));
    }
}

TEST_CASE("revolve naming: about an axis beside the sketch plane the caps and sides keep their names when the angle, the distance or the profile changes") {
    Client c;
    // The profile block (x 10..30, z 0..20) on the xz plane, turned about the line of sketch f0 on the xy plane along x at y = 7: parallel to the
    // profile plane, 7 mm beside it. A face extrusion stands on each cap, one on a flat side face (m2, the side across the axis).
    const auto make = [&](double axisY, double angle, double xMax, bool withSteps = true) {
        const Json empty{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
        Json axis = empty;
        axis["points"].push_back(point("pa1", -100, axisY));
        axis["points"].push_back(point("pa2", 100, axisY));
        axis["constraints"].push_back(constraint("ka1", "fix", {"pa1"}));
        axis["constraints"].push_back(constraint("ka2", "fix", {"pa2"}));
        axis["lines"].push_back(Json{{"id", "la"}, {"p1", "pa1"}, {"p2", "pa2"}, {"construction", true}});
        Json turn = revolve("f2", "f1", "angle", angle);
        turn["axis"] = {{"kind", "sketchCurve"}, {"sketch", "f0"}, {"curve", "la"}};
        Json timeline = Json::array({sketchStep("f0", axis, "xy"), sketchStep("f1", block(10, 0, xMax, 20), "xz"), turn});
        if (withSteps)
            for (const Json& step : {faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:start", 3), faceExtrude("f5", "b1", "f2:side:m2", 2)})
                timeline.push_back(step);
        return document(timeline, Json::array({body("b1", "f2")}));
    };
    const Reply before = c.sync(make(7, 90, 30));
    REQUIRE_MESSAGE(before.header["outcome"] == "ok", before.header.dump());
    for (const char* id : {"f2", "f3", "f4", "f5"}) CHECK_MESSAGE(stateOf(before, id) == "ok", stepResult(before, id).dump());
    const Reply plain = c.sync(make(7, 90, 30, false));
    REQUIRE(plain.header["outcome"] == "ok");
    const std::set<std::string> faces = faceNames(plain, "b1");
    CHECK(faces.count("f2:start") == 1);
    CHECK(faces.count("f2:end") == 1);
    CHECK(faces.count("f2:side:m1") == 1);
    // The angle, the distance of the axis from the plane and the width of the profile change: the same steps still find their faces.
    for (const auto& [axisY, angle, xMax] : {std::tuple{7.0, 150.0, 30.0}, std::tuple{12.0, 90.0, 30.0}, std::tuple{7.0, 90.0, 40.0}}) {
        INFO("axis y " << axisY << " angle " << angle << " profile to " << xMax);
        const Reply after = c.sync(make(axisY, angle, xMax));
        REQUIRE(after.header["outcome"] == "ok");
        for (const char* id : {"f2", "f3", "f4", "f5"}) checkResolved(after, id);
        CHECK(stateOf(after, "f2") == "ok");
        // Without the steps on top the body has the same face names as before the change.
        CHECK(faceNames(c.sync(make(axisY, angle, xMax, false)), "b1") == faces);
    }
}

TEST_CASE("revolve naming: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A half tube (180 degrees: its end cap lies in the xy plane at x -30..-10); a band x -24..-16 cut through all of it splits the
    // cap into #1 (x < -24) and #2 (x > -16).
    const Json band = Json::array({sketchStep("f3", suffixed(block(-24, -5, -16, 25), "c")), cutter("f4", "f3", 80)});
    const auto after = [&](const Json& more) {
        Json steps = band;
        for (const Json& s : more) steps.push_back(s);
        return tubeDocument("angle", 180, steps);
    };
    const Reply r = c.sync(after(Json::array({faceExtrude("f5", "b1", "f2:end", 2)})));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    CHECK(stepResult(r, "f4")["check"]["solids"] == 2);
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f2:end#1") == 1);
    CHECK(faces.count("f2:end#2") == 1);
    CHECK(faces.count("f2:end") == 0);
    checkLost(r, "f5", "face", "reference_ambiguous");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["pieces"] == Json::array({"f2:end#1", "f2:end#2"}));
    // The start cap was not touched.
    CHECK(faces.count("f2:start") == 1);
    // Each piece by its own name is found (the plane of its face is reported); the extruded part joins that piece only, and the body
    // stays in two solids.
    const Reply joined = c.sync(after(Json::array({faceExtrude("f6", "b1", "f2:end#1", 2), faceExtrude("f7", "b1", "f2:end#2", 2)})));
    for (const char* id : {"f6", "f7"}) {
        INFO("step " << id << ": " << stepResult(joined, id).dump());
        CHECK(stateOf(joined, id) == "ok");
        CHECK(stepResult(joined, id)["check"]["solids"] == 2);
        CHECK(stepResult(joined, id).contains("inputPlane"));
    }
    CHECK(stepResult(joined, "f6")["inputPlane"]["point"]["x"].get<double>() == doctest::Approx(-27.0));
    CHECK(stepResult(joined, "f7")["inputPlane"]["point"]["x"].get<double>() == doctest::Approx(-13.0));
}

TEST_CASE("revolve naming: a face that is gone is reference_lost, never another face") {
    Client c;
    // The face extrusion f3 joins on the end cap and takes its name away; a second step on f2:end has nothing left.
    const Reply r = c.sync(tubeDocument("angle", 90, Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f2:end", 1)})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "face");
    // A turn to a full revolution has no end cap: the step on it is lost as well.
    const Reply full = c.sync(tubeDocument("full", 360, Json::array({faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(full.header["type"] == "modelResult");
    checkLost(full, "f3", "face");
    // Before the change the same reference is fine.
    const Reply early = c.sync(tubeDocument("angle", 90, Json::array({faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
}

TEST_CASE("revolve naming: a revolution in the document leaves the mesh keys of the extrusions around it as they were") {
    // The box of an older document with and without a revolution of a second body: the box keeps its key, names and mesh.
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    Json with = boxDocument(Json::array({sketchStep("f5", block(10, 0, 30, 20)), revolve("f6", "f5", "angle", 90), faceExtrude("f3", "b1", "f2:end", 5)}),
                            Json::array({body("b2", "f6")}));
    stepOf(with, "f6")["body"] = "b2";
    const Reply a = c.sync(without);
    Client fresh;
    const Reply b = fresh.sync(with);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE(b.header["outcome"] == "ok");
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
    CHECK(vertexNames(a, "b1") == vertexNames(b, "b1"));
}
