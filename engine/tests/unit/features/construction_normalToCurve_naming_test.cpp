// The naming rules for the construction plane "normalToCurve": the plane follows its edge and its corner when a
// value before it changes (survives, the direction of the edge's curve the same before and after a change elsewhere), reports
// reference_lost for an edge or corner that is gone and never takes another one (loss), and a plane that nothing uses leaves the mesh
// keys of the bodies as they were (byte-identical keys). Through model.sync, as a client sends it.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

TEST_CASE("construction naming normalToCurve: the plane follows its edge and corner when the box gets higher or wider, the normal keeps its direction") {
    Client c;
    Json doc = boxDocument(Json::array({normalToCurvePlane("f3", edgeRef("b1", "f2:end:l1"), vertexRef("b1", "f2:end:p3"))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    const Plane p0 = planeOf(before, "f3");
    CHECK(p0.origin.Distance(gp_Pnt(60, 0, 10)) < 1e-9);
    CHECK(std::abs(p0.normal.X()) == doctest::Approx(1.0));
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    checkResolved(taller, "f3");
    const Plane p1 = planeOf(taller, "f3");
    CHECK(p1.origin.Distance(gp_Pnt(60, 0, 30)) < 1e-9);
    CHECK(p1.normal.Dot(p0.normal) == doctest::Approx(1.0));
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    const Plane p2 = planeOf(wider, "f3");
    CHECK(p2.origin.Distance(gp_Pnt(80, 0, 30)) < 1e-9);
    CHECK(p2.normal.Dot(p0.normal) == doctest::Approx(1.0));
}

TEST_CASE("construction naming normalToCurve: the direction of an edge does not turn round when a step before it joins on the top") {
    Client c;
    // The block joined to the box cuts the right side and reorders the edges around it; the edge l1 at the front keeps its own curve.
    Json steps = Json::array({normalToCurvePlane("f5", edgeRef("b1", "f2:end:l1"), originPoint())});
    const Reply plain = c.sync(boxDocument(steps));
    REQUIRE(plain.header["outcome"] == "ok");
    Json joined = Json::array();
    for (const Json& s : joinBlock()) joined.push_back(s);
    joined.push_back(steps[0]);
    const Reply r = c.sync(boxDocument(joined));
    REQUIRE(r.header["type"] == "modelResult");
    checkResolved(r, "f5");
    CHECK(planeOf(r, "f5").normal.Dot(planeOf(plain, "f5").normal) == doctest::Approx(1.0));
}

TEST_CASE("construction naming normalToCurve: an edge or corner that is gone is reference_lost, never another one") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f8", "b1", "f2:end", 5), normalToCurvePlane("f4", edgeRef("b1", "f2:end:l1"), originPoint()),
                                                    normalToCurvePlane("f5", edgeRef("b1", "f2:start:l1"), vertexRef("b1", "f2:end:p1")), normalToCurvePlane("f6", edgeRef("b1", "f2:start:l1"), originPoint())})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.curve");
    checkLost(r, "f5", "definition.point");
    checkResolved(r, "f6");
    const Reply early = c.sync(boxDocument(Json::array({normalToCurvePlane("f4", edgeRef("b1", "f2:end:l1"), originPoint()), faceExtrude("f8", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    CHECK(planeOf(early, "f4").origin.Distance(gp_Pnt(0, 0, 10)) < 1e-9);
}

TEST_CASE("construction naming normalToCurve: a plane nobody uses leaves every mesh key as it was") {
    Client c;
    const Json without = boxDocument(Json::array({faceExtrude("f8", "b1", "f2:end", 5)}));
    const Json with = boxDocument(Json::array({normalToCurvePlane("f5", edgeRef("b1", "f2:end:l1"), originPoint()), faceExtrude("f8", "b1", "f2:end", 5)}));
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
