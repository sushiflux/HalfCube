// The naming rules for the construction plane "twoLines": the plane follows its two edges when a value before it
// changes (survives), reports reference_lost for an edge that is gone and never takes another one (loss), and a plane that nothing uses
// leaves the mesh keys of the bodies as they were (byte-identical keys). Through model.sync, as a client sends it.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

TEST_CASE("construction naming twoLines: the plane follows its two edges when the box gets higher or wider") {
    Client c;
    // The top edges l1 (y = 0) and l3 (y = 40): the plane is the top face's plane; the edges l1 and l2 meet at (60, 0, 10).
    Json doc = boxDocument(Json::array({twoLinesPlane("f3", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l3")), twoLinesPlane("f4", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2"))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    CHECK(std::abs(offPlane(planeOf(before, "f3"), 30, 20, 10)) < 1e-9);
    CHECK(std::abs(offPlane(planeOf(before, "f4"), 30, 20, 10)) < 1e-9);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4"}) checkResolved(taller, id);
    CHECK(std::abs(offPlane(planeOf(taller, "f3"), 30, 20, 30)) < 1e-9);
    CHECK(std::abs(offPlane(planeOf(taller, "f4"), 30, 20, 30)) < 1e-9);
    CHECK(std::abs(planeOf(taller, "f3").normal.Z()) == doctest::Approx(1.0));
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    CHECK(std::abs(offPlane(planeOf(wider, "f4"), 40, 40, 30)) < 1e-9);
    // The same normal sign before and after a change elsewhere: the edges' own directions do not turn.
    CHECK(planeOf(wider, "f4").normal.Dot(planeOf(before, "f4").normal) == doctest::Approx(1.0));
}

TEST_CASE("construction naming twoLines: an edge that is gone is reference_lost, never another one") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f8", "b1", "f2:end", 5), twoLinesPlane("f4", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:start:l1")),
                                                    twoLinesPlane("f5", edgeRef("b1", "f2:start:l1"), edgeRef("b1", "f2:end:l3")), twoLinesPlane("f6", edgeRef("b1", "f2:start:l1"), edgeRef("b1", "f2:start:l3"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.line1");
    checkLost(r, "f5", "definition.line2");
    checkResolved(r, "f6");
    const Reply early = c.sync(boxDocument(Json::array({twoLinesPlane("f4", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l3")), faceExtrude("f8", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    CHECK(std::abs(offPlane(planeOf(early, "f4"), 30, 20, 10)) < 1e-9);
}

TEST_CASE("construction naming twoLines: a plane nobody uses leaves every mesh key as it was") {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f8", "b1", "f2:end", 5)}));
    const Json with = boxDocument(Json::array({twoLinesPlane("f5", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l3")), faceExtrude("f8", "b1", "f2:end", 5)}));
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
