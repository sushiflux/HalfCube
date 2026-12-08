// The naming rules for the construction plane "alongPath": the plane follows its edges when a value before it
// changes (survives), and the point at a share of a single body edge stays where it is when a step before joins on the top (the
// direction of the edge's own curve does not turn round), reports reference_lost for an edge that is gone and never takes another one
// (loss), and a plane that nothing uses leaves the mesh keys of the bodies as they were (byte-identical keys). Through model.sync.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

TEST_CASE("construction naming alongPath: the plane follows a single edge and a chain when the box gets higher or wider") {
    Client c;
    const Json chain = Json::array({edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2")});
    Json doc = boxDocument(Json::array({alongPathPlane("f3", Json::array({edgeRef("b1", "f2:end:l1")}), fraction(0.25)), alongPathPlane("f4", chain, distanceAlong(70))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    const Plane single = planeOf(before, "f3");
    CHECK(single.origin.Distance(gp_Pnt(15, 0, 10)) < 1e-9);
    CHECK(std::abs(single.normal.X()) == doctest::Approx(1.0));
    checkPlane(planeOf(before, "f4"), 60, 10, 10, 0, 1, 0);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    for (const char* id : {"f3", "f4"}) checkResolved(taller, id);
    CHECK(planeOf(taller, "f3").origin.Distance(gp_Pnt(15, 0, 30)) < 1e-9);
    checkPlane(planeOf(taller, "f4"), 60, 10, 30, 0, 1, 0);
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    // A quarter of the wider edge; the chain's corner moved to x = 80, 70 mm along is on its first edge.
    CHECK(planeOf(wider, "f3").origin.Distance(gp_Pnt(20, 0, 30)) < 1e-9);
    checkPlane(planeOf(wider, "f4"), 70, 0, 30, 1, 0, 0);
    // The normal keeps its sign: the edge runs the same way after every change.
    CHECK(planeOf(wider, "f3").normal.Dot(single.normal) == doctest::Approx(1.0));
}

TEST_CASE("construction naming alongPath: a single edge keeps its direction when a block is joined to the box") {
    Client c;
    // The orientation an edge has in the body can turn round after a join, its own curve does not.
    const Json path = Json::array({edgeRef("b1", "f2:end:l1")});
    const Reply plain = c.sync(boxDocument(Json::array({alongPathPlane("f5", path, fraction(0.25))})));
    REQUIRE(plain.header["outcome"] == "ok");
    Json joined = Json::array();
    for (const Json& s : joinBlock()) joined.push_back(s);
    joined.push_back(alongPathPlane("f5", path, fraction(0.25)));
    const Reply r = c.sync(boxDocument(joined));
    REQUIRE(r.header["type"] == "modelResult");
    checkResolved(r, "f5");
    CHECK(planeOf(r, "f5").origin.Distance(planeOf(plain, "f5").origin) < 1e-9);
    CHECK(planeOf(r, "f5").normal.Dot(planeOf(plain, "f5").normal) == doctest::Approx(1.0));
}

TEST_CASE("construction naming alongPath: an edge that is gone is reference_lost, never another one") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f8", "b1", "f2:end", 5), alongPathPlane("f4", Json::array({edgeRef("b1", "f2:end:l1")}), fraction(0.5)),
                                                    alongPathPlane("f5", Json::array({edgeRef("b1", "f2:start:l1"), edgeRef("b1", "f2:end:l2")}), fraction(0.5)),
                                                    alongPathPlane("f6", Json::array({edgeRef("b1", "f2:start:l1")}), fraction(0.5))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.path[0]");
    checkLost(r, "f5", "definition.path[1]");
    checkResolved(r, "f6");
    const Reply early = c.sync(boxDocument(Json::array({alongPathPlane("f4", Json::array({edgeRef("b1", "f2:end:l1")}), fraction(0.5)), faceExtrude("f8", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    CHECK(planeOf(early, "f4").origin.Distance(gp_Pnt(30, 0, 10)) < 1e-9);
}

TEST_CASE("construction naming alongPath: a plane nobody uses leaves every mesh key as it was") {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f8", "b1", "f2:end", 5)}));
    const Json with = boxDocument(Json::array({alongPathPlane("f5", Json::array({edgeRef("b1", "f2:end:l1")}), fraction(0.5)), faceExtrude("f8", "b1", "f2:end", 5)}));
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
