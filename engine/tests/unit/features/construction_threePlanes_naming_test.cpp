// The naming rules for the construction point "threePlanes": the point follows the faces it names when a value before
// it changes (survives), finds the one piece it names or reports reference_ambiguous when a face is cut in two (pieces), reports
// reference_lost when a face is gone and never takes another one (loss), and an unused point leaves the mesh keys of the bodies as they
// were (byte-identical keys).
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

TEST_CASE("construction point threePlanes naming: the corner of three faces survives a change of the box") {
    Client c;
    Json doc = boxDocument(Json::array({threePlanesStep("f3", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:side:l3")),
                                        threePlanesStep("f4", faceRef("b1", "f2:start"), faceRef("b1", "f2:side:l4"), faceRef("b1", "f2:side:l1"))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkPointAt(before, "f3", 60, 40, 10);
    checkPointAt(before, "f4", 0, 0, 0);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply after = c.sync(doc);
    REQUIRE(after.header["outcome"] == "ok");
    checkResolved(after, "f3");
    checkResolved(after, "f4");
    checkPointAt(after, "f3", 80, 40, 30);
    checkPointAt(after, "f4", 0, 0, 0);
}

TEST_CASE("construction point threePlanes naming: a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A block x 50..80, y 10..30 joined to the box cuts its right side (x = 60) into a piece y < 10 and a piece y > 30; both lie in x = 60.
    Json steps = joinBlock(50, 10, 80, 30);
    const Reply probe = c.sync(boxDocument(steps));
    REQUIRE(probe.header["outcome"] == "ok");
    std::vector<std::string> pieces;
    for (const std::string& n : faceNames(probe, "b1"))
        if (n.starts_with("f2:side:l2#")) pieces.push_back(n);
    REQUIRE(pieces.size() == 2);
    steps.push_back(threePlanesStep("f5", faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l3")));
    steps.push_back(threePlanesStep("f6", faceRef("b1", pieces[0]), faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l3")));
    steps.push_back(threePlanesStep("f7", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l3"), faceRef("b1", pieces[1])));
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.planes[0]", "reference_ambiguous");
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    checkPointAt(r, "f6", 60, 40, 10);
    checkPointAt(r, "f7", 60, 40, 10);
}

TEST_CASE("construction point threePlanes naming: a face that is gone is reference_lost, never another face") {
    Client c;
    // The face extrusion joins on the top face: the top face's name goes, and a point on it has nothing left.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), threePlanesStep("f4", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:side:l3")),
                                                    threePlanesStep("f5", faceRef("b1", "f2:start"), faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:side:l9"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.planes[0]");
    checkLost(r, "f5", "definition.planes[2]");
    const Reply early = c.sync(boxDocument(Json::array({threePlanesStep("f4", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:side:l3")), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    checkPointAt(early, "f4", 60, 40, 10);
}

TEST_CASE("construction point threePlanes naming: a point nobody uses leaves every mesh key as it was") {
    checkUnusedKeepsKeys(Json::array({threePlanesStep("f5", faceRef("b1", "f2:end"), faceRef("b1", "f2:side:l2"), faceRef("b1", "f2:side:l3")),
                                      threePlanesStep("f6", originPlane("xy"), originPlane("xz"), originPlane("yz"))}));
}
