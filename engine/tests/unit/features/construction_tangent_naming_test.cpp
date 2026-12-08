// The naming rules for the construction plane "tangent": the plane follows its face and its point when a value
// before it changes (survives), finds the one piece a name stands for or reports reference_ambiguous when the face is cut in two
// (pieces), reports reference_lost for a face or corner that is gone and never takes another one (loss), and a plane that nothing uses
// leaves the mesh keys of the bodies as they were (byte-identical keys). All through model.sync, as a client sends it.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

TEST_CASE("construction naming tangent: the plane follows its face and its corner when the box gets higher, wider or the disc bigger") {
    Client c;
    Json doc = boxDocument(Json::array({tangentPlane("f3", "b1", "f2:end", originPoint()), tangentPlane("f4", "b1", "f2:side:l2", vertexRef("b1", "f2:end:p3"))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkPlane(planeOf(before, "f3"), 0, 0, 10, 0, 0, 1);
    checkPlane(planeOf(before, "f4"), 60, 40, 10, 1, 0, 0);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4"}) checkResolved(taller, id);
    checkPlane(planeOf(taller, "f3"), 0, 0, 30, 0, 0, 1);
    checkPlane(planeOf(taller, "f4"), 60, 40, 30, 1, 0, 0);
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    checkPlane(planeOf(wider, "f4"), 80, 40, 30, 1, 0, 0);

    // The wall of a cylinder: a bigger disc moves the foot.
    Json disc = withDisc(100, 0, 5, Json::array({tangentPlane("f5", "b2", "f4:side:c1", originPoint())}));
    const Reply small = c.sync(disc);
    REQUIRE(small.header["outcome"] == "ok");
    checkPlane(planeOf(small, "f5"), 95, 0, 0, -1, 0, 0);
    stepOf(disc, "f3")["sketch"] = hc::testing::disc("1", 100, 0, 8);
    const Reply big = c.sync(disc);
    REQUIRE(big.header["outcome"] == "ok");
    checkPlane(planeOf(big, "f5"), 92, 0, 0, -1, 0, 0);
}

TEST_CASE("construction naming tangent: a face cut in two gives its pieces by name, the whole name is ambiguous") {
    Client c;
    Json steps = Json::array();
    for (const Json& s : joinBlock()) steps.push_back(s);
    steps.push_back(tangentPlane("f5", "b1", "f2:side:l2", originPoint()));
    steps.push_back(tangentPlane("f6", "b1", "f2:side:l2#1", originPoint()));
    steps.push_back(tangentPlane("f7", "b1", "f2:side:l2#2", originPoint()));
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.face", "reference_ambiguous");
    CHECK(stepResult(r, "f5")["problem"]["reference"]["pieces"] == Json::array({"f2:side:l2#1", "f2:side:l2#2"}));
    // Each piece lies in x = 60.
    checkResolved(r, "f6");
    checkResolved(r, "f7");
    checkPlane(planeOf(r, "f6"), 60, 0, 0, 1, 0, 0);
    checkPlane(planeOf(r, "f7"), 60, 0, 0, 1, 0, 0);
}

TEST_CASE("construction naming tangent: a face or corner that is gone is reference_lost, never another one") {
    Client c;
    // The face extrusion joins on the top and takes the top face's name away, and the top corners' names with it.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f8", "b1", "f2:end", 5), tangentPlane("f4", "b1", "f2:end", originPoint()),
                                                    tangentPlane("f5", "b1", "f2:start", vertexRef("b1", "f2:end:p1")), tangentPlane("f6", "b1", "f2:start", originPoint())})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.face");
    checkLost(r, "f5", "definition.point");
    checkResolved(r, "f6");
    // Before the face extrusion the same references are fine.
    const Reply early = c.sync(boxDocument(Json::array({tangentPlane("f4", "b1", "f2:end", originPoint()), faceExtrude("f8", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    checkPlane(planeOf(early, "f4"), 0, 0, 10, 0, 0, 1);
}

TEST_CASE("construction naming tangent: a plane nobody uses leaves every mesh key as it was") {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f8", "b1", "f2:end", 5)}));
    const Json with = boxDocument(Json::array({tangentPlane("f5", "b1", "f2:end", originPoint()), faceExtrude("f8", "b1", "f2:end", 5)}));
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
