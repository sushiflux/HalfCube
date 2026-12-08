// The naming rules for the construction point "alongPath": the point follows the edges of its path when a value before
// it changes (survives), finds the one piece it names or reports reference_ambiguous when an edge is cut in two (pieces), reports
// reference_lost when an edge is gone and never takes another one (loss), and a path on a single body edge keeps its start and its
// direction when a join on top, a fillet on another edge or a hole turns the edge's orientation round (direction);
// an unused point leaves the mesh keys of the bodies as they were (byte-identical keys).
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

TEST_CASE("construction point alongPath naming: a path of two edges survives a change of the box") {
    Client c;
    // The top front edge and the top right edge, 60 + 40 = 100 mm; 0.6 of it is the corner (60, 0, 10).
    const Json both = Json::array({edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2")});
    Json doc = boxDocument(Json::array({alongPathStep("f3", both, fraction(0.6))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkPointAt(before, "f3", 60, 0, 10);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    checkResolved(taller, "f3");
    checkPointAt(taller, "f3", 60, 0, 30);
    // The box gets wider: the path is 120 long, 0.6 of it is 72 along the front edge.
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    checkPointAt(wider, "f3", 72, 0, 30);
}

TEST_CASE("construction point alongPath naming: an edge cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A block x 50..80, y 10..30 joined to the box cuts the top right edge (x = 60, y 0..40) into a piece y 0..10 and a piece y 30..40.
    Json steps = joinBlock(50, 10, 80, 30);
    const Reply probe = c.sync(boxDocument(steps));
    REQUIRE(probe.header["outcome"] == "ok");
    std::vector<std::string> pieces;
    for (const std::string& n : edgeNames(probe, "b1"))
        if (n.starts_with("f2:end:l2#")) pieces.push_back(n);
    REQUIRE(pieces.size() == 2);
    steps.push_back(alongPathStep("f5", Json::array({edgeRef("b1", "f2:end:l2")}), fraction(0.5)));
    steps.push_back(alongPathStep("f6", Json::array({edgeRef("b1", pieces[0])}), fraction(0.5)));
    steps.push_back(alongPathStep("f7", Json::array({edgeRef("b1", pieces[1])}), fraction(0.5)));
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.path[0]", "reference_ambiguous");
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    // The middle of each piece (10 mm long each): the lower piece at y = 5, the upper one at y = 35, whichever way they run.
    checkPointAt(r, "f6", 60, 5, 10);
    checkPointAt(r, "f7", 60, 35, 10);
}

TEST_CASE("construction point alongPath naming: an edge that is gone is reference_lost, never another edge") {
    Client c;
    const Json both = Json::array({edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2")});
    // The face extrusion joins on the top face of the box: the top edges lose their names.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), alongPathStep("f4", both, fraction(0.5)),
                                                    alongPathStep("f5", Json::array({edgeRef("b1", "f2:start:l1"), edgeRef("b1", "f2:end:l2")}), fraction(0.5)),
                                                    alongPathStep("f6", Json::array({edgeRef("b1", "f2:start:l1"), edgeRef("b1", "f2:start:l2")}), fraction(0.5))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.path[0]");
    checkLost(r, "f5", "definition.path[1]");
    // Two bottom edges keep their names and their places: along the bottom front edge and the bottom right edge, 100 mm, halfway is (50, 0, 0).
    checkResolved(r, "f6");
    checkPointAt(r, "f6", 50, 0, 0);
    const Reply early = c.sync(boxDocument(Json::array({alongPathStep("f4", both, fraction(0.5)), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    checkPointAt(early, "f4", 50, 0, 10);
}

TEST_CASE("construction point alongPath naming: a single body edge keeps its start and direction when a change before the point turns its orientation round") {
    Client c;
    // The bottom back edge of the box (f2:start:l3, y = 40, z = 0): its orientation turns round after a join on top, a fillet
    // on another edge and a hole; the point at 0, at a quarter and at three quarters of it, with the path turned round too, must stay.
    const auto documentWith = [&](const Json& change) {
        Json steps = change;
        const Json edge = Json::array({edgeRef("b1", "f2:start:l3")});
        steps.push_back(alongPathStep("f7", edge, fraction(0)));
        steps.push_back(alongPathStep("f8", edge, fraction(0.25)));
        steps.push_back(alongPathStep("f9", edge, fraction(0.25), true));
        steps.push_back(alongPathStep("f10", edge, distance(15)));
        return boxDocument(steps);
    };
    const Reply plain = c.sync(documentWith(Json::array()));
    REQUIRE(plain.header["outcome"] == "ok");
    const gp_Pnt start = pointOf(plain, "f7"), quarter = pointOf(plain, "f8"), turned = pointOf(plain, "f9"), distanceFifteen = pointOf(plain, "f10");
    // The edge runs along x at y = 40, z = 0, from one end to the other: a quarter of its 60 mm is 15 mm from where it starts.
    CHECK(start.Y() == doctest::Approx(40.0));
    CHECK(start.Z() == doctest::Approx(0.0));
    CHECK((start.X() == doctest::Approx(0.0) || start.X() == doctest::Approx(60.0)));
    CHECK(quarter.Distance(start) == doctest::Approx(15.0));
    CHECK(turned.Distance(start) == doctest::Approx(45.0));
    CHECK(distanceFifteen.Distance(quarter) < 1e-9);

    struct Variant {
        const char* name;
        Json steps;
    };
    const Variant variants[] = {{"a block joined on the top", joinOnTop()}, {"a fillet on the vertical edge at (0, 0)", filletOtherEdge()}, {"a hole through the middle", holeInTheMiddle()}};
    for (const Variant& v : variants) {
        INFO(v.name);
        const Reply r = c.sync(documentWith(v.steps));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(pointOf(r, "f7").Distance(start) < 1e-9);
        CHECK(pointOf(r, "f8").Distance(quarter) < 1e-9);
        CHECK(pointOf(r, "f9").Distance(turned) < 1e-9);
        CHECK(pointOf(r, "f10").Distance(distanceFifteen) < 1e-9);
    }
}

TEST_CASE("construction point alongPath naming: a point nobody uses leaves every mesh key as it was") {
    checkUnusedKeepsKeys(Json::array({alongPathStep("f5", Json::array({edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2")}), fraction(0.5)),
                                      alongPathStep("f6", Json::array({edgeRef("b1", "f2:start:l3")}), distance(10))}));
}
