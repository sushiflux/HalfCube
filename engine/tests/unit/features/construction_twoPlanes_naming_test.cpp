// The naming rules for the construction axis "twoPlanes": the line follows its two faces when a value before it
// changes (survives), finds the one piece a name stands for or reports reference_ambiguous when a face is cut in two (pieces),
// reports reference_lost for a face that is gone and never takes another one (loss), and a step that nothing uses leaves the mesh
// keys of the bodies as they were (byte-identical keys). The same through model.sync, as a client sends it.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json face(const char* f) { return {{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", f}}}}; }
Json twoPlanes(const std::string& id, const Json& first, const Json& second) {
    return {{"id", id},
            {"type", "constructionAxis"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "twoPlanes"}, {"plane1", first}, {"plane2", second}}}};
}

// A block from (x0, y0) to (x1, y1) with fixed corners (ids q1..q4, m1..m4).
Json block(double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
    return s;
}

// The distance of a point from the line the step published.
double away(const Reply& r, std::string_view step, double x, double y, double z) {
    const Json& d = stepResult(r, step)["datum"];
    const gp_Pnt o(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>());
    const gp_Dir n(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>());
    return gp_Vec(o, gp_Pnt(x, y, z)).Crossed(gp_Vec(n)).Magnitude();
}

} // namespace

TEST_CASE("construction naming twoPlanes: the line follows its two faces when the box gets higher or wider") {
    Client c;
    Json doc = boxDocument(Json::array({twoPlanes("f3", face("f2:end"), face("f2:side:l2"))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(away(before, "f3", 60, 20, 10) < 1e-9);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    checkResolved(taller, "f3");
    CHECK(away(taller, "f3", 60, 20, 30) < 1e-9);
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    CHECK(away(wider, "f3", 80, 20, 30) < 1e-9);
}

TEST_CASE("construction naming twoPlanes: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A block x 50..80, y 10..30 joined to the box cuts its right side (x = 60) into #1 (y < 10) and #2 (y > 30).
    const Json join = profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "join", "b1");
    const Reply r = c.sync(boxDocument(Json::array({sketchStep("f3", block(50, 10, 80, 30)), join, twoPlanes("f5", face("f2:side:l2"), face("f2:start")), twoPlanes("f6", face("f2:start"), face("f2:side:l2")),
                                                    twoPlanes("f7", face("f2:side:l2#1"), face("f2:start")), twoPlanes("f8", face("f2:start"), face("f2:side:l2#2"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.plane1", "reference_ambiguous");
    checkLost(r, "f6", "definition.plane2", "reference_ambiguous");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["pieces"] == Json::array({"f2:side:l2#1", "f2:side:l2#2"}));
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    // Each piece by its own name: both lie in x = 60, so the line is x = 60, z = 0.
    for (const char* id : {"f7", "f8"}) {
        checkResolved(r, id);
        CHECK(away(r, id, 60, 5, 0) < 1e-9);
    }
}

TEST_CASE("construction naming twoPlanes: a face that is gone is reference_lost for either plane, never another face") {
    Client c;
    // The face extrusion joins on the top and takes the top face's name away.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), twoPlanes("f4", face("f2:end"), face("f2:side:l2")), twoPlanes("f5", face("f2:side:l2"), face("f2:end"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.plane1");
    checkLost(r, "f5", "definition.plane2");
    CHECK_FALSE(stepResult(r, "f4").contains("datum"));
    // Before the face extrusion the same references are fine.
    const Reply early = c.sync(boxDocument(Json::array({twoPlanes("f4", face("f2:end"), face("f2:side:l2")), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    CHECK(away(early, "f4", 60, 20, 10) < 1e-9);
}

TEST_CASE("construction naming twoPlanes: an axis nobody uses leaves every mesh key as it was") {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    const Json with = boxDocument(Json::array({twoPlanes("f5", face("f2:end"), face("f2:side:l2")), faceExtrude("f3", "b1", "f2:end", 5)}));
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
