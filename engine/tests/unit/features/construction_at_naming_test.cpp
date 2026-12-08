// The naming rules for the construction point "at": the point follows the corner, the circular edge or the round face
// it names when a value before it changes (survives), finds the one piece it names or reports reference_ambiguous when its edge is cut in
// two (pieces), reports reference_lost when its part is gone and never takes another one (loss), and an unused point leaves the mesh
// keys of the bodies as they were (byte-identical keys).
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

namespace {

Json roundStep(const std::string& id, const char* type, double cx, double cy, const std::string& body) {
    Json s{{"id", id}, {"type", type}, {"name", id}, {"component", "root"}, {"plane", originPlane("xy")}, {"center", {{"x", cx}, {"y", cy}}},
           {"operation", "newBody"}, {"body", body}};
    if (std::string(type) == "sphere") s["diameter"] = mm(12.0);
    else {
        s["majorDiameter"] = mm(30.0);
        s["minorDiameter"] = mm(8.0);
    }
    return s;
}

// The box b1, a cylinder b2 (radius 5 at (100, 0), 10 high; sketch f3, extrusion f4) and a sphere b3 (f5), then the steps.
Json withRound(const Json& steps) {
    Json all = Json::array({sketchStep("f3", disc("1", 100, 0, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2"), roundStep("f5", "sphere", 200, 10, "b3")});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4"), body("b3", "f5")}));
}

} // namespace

TEST_CASE("construction point at naming: a corner, a circular edge and a sphere survive changes before the point") {
    Client c;
    Json doc = withRound(Json::array({atStep("f6", vertexRef("b1", "f2:end:p3")), atStep("f7", edgeRef("b2", "f4:end:c1")), atStep("f8", faceRef("b3", "f5:sphere"))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkPointAt(before, "f6", 60, 40, 10);
    checkPointAt(before, "f7", 100, 0, 10);
    checkPointAt(before, "f8", 200, 10, 0);
    // The box and the cylinder get higher, the box wider, the cylinder's disc wider and the sphere moves.
    stepOf(doc, "f2")["distance"] = mm(30.0);
    stepOf(doc, "f4")["distance"] = mm(25.0);
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    stepOf(doc, "f3")["sketch"] = disc("1", 100, 0, 8);
    stepOf(doc, "f5")["center"] = {{"x", 220.0}, {"y", 15.0}};
    const Reply after = c.sync(doc);
    REQUIRE(after.header["outcome"] == "ok");
    for (const char* id : {"f6", "f7", "f8"}) checkResolved(after, id);
    checkPointAt(after, "f6", 80, 40, 30);
    checkPointAt(after, "f7", 100, 0, 25);
    checkPointAt(after, "f8", 220, 15, 0);
}

TEST_CASE("construction point at naming: an edge cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A strip x 80..120, y -1..1 joined to the cylinder b2 (radius 5 at (100, 0)) across its whole width, flush with its top: the top circle is
    // cut into two arcs, one on each side of the strip. Both are arcs of the same circle.
    Json strip = joinBlock(80, -1, 120, 1);
    Json doc = withRound(Json::array({}));
    // The strip is made before the points: sketch f6, join f7 into b2.
    Json s = strip[0];
    s["id"] = "f6";
    Json j = strip[1];
    j["id"] = "f7";
    j["profile"]["sketch"] = "f6";
    j["body"] = "b2";
    doc["timeline"].push_back(s);
    doc["timeline"].push_back(j);
    const Reply probe = c.sync(doc);
    REQUIRE(probe.header["outcome"] == "ok");
    INFO("edges of b2: " << [&] {
        std::string all;
        for (const std::string& n : edgeNames(probe, "b2")) all += n + " ";
        return all;
    }());
    const std::set<std::string> edges = edgeNames(probe, "b2");
    // The pieces of the top circle.
    std::vector<std::string> pieces;
    for (const std::string& n : edges)
        if (n.starts_with("f4:end:c1#")) pieces.push_back(n);
    REQUIRE(pieces.size() == 2);
    Json withAt = doc;
    withAt["timeline"].push_back(atStep("f8", edgeRef("b2", "f4:end:c1")));
    withAt["timeline"].push_back(atStep("f9", edgeRef("b2", pieces[0])));
    withAt["timeline"].push_back(atStep("f10", edgeRef("b2", pieces[1])));
    const Reply r = c.sync(withAt);
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f8", "definition.point", "reference_ambiguous");
    CHECK_FALSE(stepResult(r, "f8").contains("datum"));
    // Each piece by its own name: both are arcs of the circle, whose centre is the same.
    checkPointAt(r, "f9", 100, 0, 10, 1e-9);
    checkPointAt(r, "f10", 100, 0, 10, 1e-9);
}

TEST_CASE("construction point at naming: a part that is gone is reference_lost, never another one") {
    Client c;
    // The face extrusion joins on the top face of the box: the top corners get new names, so the old ones have nothing left.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), atStep("f4", vertexRef("b1", "f2:end:p1")), atStep("f5", vertexRef("b1", "f2:start:p1")),
                                                    atStep("f6", edgeRef("b1", "f2:end:l9")), atStep("f7", faceRef("b1", "f2:end"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.point");
    // A bottom corner keeps its name and its place.
    checkResolved(r, "f5");
    checkPointAt(r, "f5", 0, 0, 0);
    checkLost(r, "f6", "definition.point");
    checkLost(r, "f7", "definition.point");
    // Before the face extrusion the same corner reference is fine.
    const Reply early = c.sync(boxDocument(Json::array({atStep("f4", vertexRef("b1", "f2:end:p1")), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    checkPointAt(early, "f4", 0, 0, 10);
}

TEST_CASE("construction point at naming: a point nobody uses leaves every mesh key as it was") {
    checkUnusedKeepsKeys(Json::array({atStep("f5", vertexRef("b1", "f2:end:p1")), atStep("f6", vertexRef("b1", "f2:start:p2")), atStep("f7", kOriginPoint)}));
}
