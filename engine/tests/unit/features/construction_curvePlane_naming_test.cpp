// The naming rules for the construction point "curvePlane": the point follows the edge and the face it names when a
// value before it changes (survives), finds the one piece it names or reports reference_ambiguous when an edge or a face is cut in two
// (pieces), reports reference_lost when one is gone and never takes another one (loss), keeps choosing the same crossing of a circular
// edge when changes before it happen (direction: the order of the crossings comes from the edge's own curve), and an unused point leaves
// the mesh keys of the bodies as they were (byte-identical keys).
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

TEST_CASE("construction point curvePlane naming: an edge and a face survive a change of the box") {
    Client c;
    // The vertical edge at (0, 0) meets the top face at (0, 0, 10); the top front edge meets the right side at (60, 0, 10).
    Json doc = boxDocument(Json::array({curvePlaneStep("f3", edgeRef("b1", "f2:lateral:p1"), faceRef("b1", "f2:end")),
                                        curvePlaneStep("f4", edgeRef("b1", "f2:end:l1"), faceRef("b1", "f2:side:l2"))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkPointAt(before, "f3", 0, 0, 10);
    checkPointAt(before, "f4", 60, 0, 10);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply after = c.sync(doc);
    REQUIRE(after.header["outcome"] == "ok");
    checkResolved(after, "f3");
    checkResolved(after, "f4");
    checkPointAt(after, "f3", 0, 0, 30);
    checkPointAt(after, "f4", 80, 0, 30);
}

TEST_CASE("construction point curvePlane naming: an edge or a face cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A block x 50..80, y 10..30 joined to the box cuts its right side (x = 60) and the top right edge (x = 60, z = 10) into two pieces each.
    Json steps = joinBlock(50, 10, 80, 30);
    const Reply probe = c.sync(boxDocument(steps));
    REQUIRE(probe.header["outcome"] == "ok");
    std::vector<std::string> faces, edges;
    for (const std::string& n : faceNames(probe, "b1"))
        if (n.starts_with("f2:side:l2#")) faces.push_back(n);
    for (const std::string& n : edgeNames(probe, "b1"))
        if (n.starts_with("f2:end:l2#")) edges.push_back(n);
    REQUIRE(faces.size() == 2);
    REQUIRE(edges.size() == 2);
    steps.push_back(curvePlaneStep("f5", edgeRef("b1", "f2:end:l1"), faceRef("b1", "f2:side:l2")));
    steps.push_back(curvePlaneStep("f6", edgeRef("b1", "f2:end:l1"), faceRef("b1", faces[0])));
    steps.push_back(curvePlaneStep("f7", edgeRef("b1", "f2:end:l1"), faceRef("b1", faces[1])));
    steps.push_back(curvePlaneStep("f8", edgeRef("b1", "f2:end:l2"), faceRef("b1", "f2:side:l1")));
    steps.push_back(curvePlaneStep("f9", edgeRef("b1", edges[0]), faceRef("b1", "f2:side:l1")));
    steps.push_back(curvePlaneStep("f10", edgeRef("b1", edges[1]), faceRef("b1", "f2:side:l1")));
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.plane", "reference_ambiguous");
    checkLost(r, "f8", "definition.curve", "reference_ambiguous");
    // Each piece by its own name: both pieces of the face lie in x = 60, both pieces of the edge on the line x = 60, z = 10, which the front side (y = 0) meets at (60, 0, 10).
    checkPointAt(r, "f6", 60, 0, 10);
    checkPointAt(r, "f7", 60, 0, 10);
    checkPointAt(r, "f9", 60, 0, 10);
    checkPointAt(r, "f10", 60, 0, 10);
}

TEST_CASE("construction point curvePlane naming: an edge or a face that is gone is reference_lost, never another one") {
    Client c;
    // The face extrusion joins on the top face of the box: the top face and the top edges lose their names.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), curvePlaneStep("f4", edgeRef("b1", "f2:end:l1"), faceRef("b1", "f2:side:l2")),
                                                    curvePlaneStep("f5", edgeRef("b1", "f2:lateral:p1"), faceRef("b1", "f2:end")),
                                                    curvePlaneStep("f6", edgeRef("b1", "f2:start:l1"), faceRef("b1", "f2:side:l2"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.curve");
    checkLost(r, "f5", "definition.plane");
    // A bottom edge and a side face keep their names and their places.
    checkResolved(r, "f6");
    checkPointAt(r, "f6", 60, 0, 0);
    const Reply early = c.sync(boxDocument(Json::array({curvePlaneStep("f4", edgeRef("b1", "f2:lateral:p1"), faceRef("b1", "f2:end")), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    checkPointAt(early, "f4", 0, 0, 10);
}

TEST_CASE("construction point curvePlane naming: the same crossing of a circular edge stays chosen when changes before the point happen") {
    Client c;
    // A cylinder b2 (radius 5 at (100, 0), 10 high) after the change; its top circle meets the plane x = 100 at (100, -5, z) and (100, 5, z).
    const auto documentWith = [&](const Json& change, double height) {
        Json steps = change;
        steps.push_back(sketchStep("f5", disc("2", 100, 0, 5)));
        steps.push_back(profileExtrude("f6", "f5", "c2", height, "newBody", "b2"));
        steps.push_back(offsetPlane("f7", originPlane("yz"), 100));
        steps.push_back(curvePlaneStep("f8", edgeRef("b2", "f6:end:c2"), construction("f7"), 0));
        steps.push_back(curvePlaneStep("f9", edgeRef("b2", "f6:end:c2"), construction("f7"), 1));
        return boxDocument(steps, Json::array({body("b2", "f6")}));
    };
    const Reply plain = c.sync(documentWith(Json::array(), 10));
    REQUIRE(plain.header["outcome"] == "ok");
    const gp_Pnt first = pointOf(plain, "f8"), second = pointOf(plain, "f9");
    CHECK(first.X() == doctest::Approx(100.0));
    CHECK(std::abs(first.Y()) == doctest::Approx(5.0));
    CHECK(second.Y() == doctest::Approx(-first.Y()));
    CHECK(first.Z() == doctest::Approx(10.0));

    struct Variant {
        const char* name;
        Json steps;
    };
    const Variant variants[] = {{"a block joined on the top of the box", joinOnTop()}, {"a fillet on an edge of the box", filletOtherEdge()}, {"a hole through the box", holeInTheMiddle()}};
    for (const Variant& v : variants) {
        INFO(v.name);
        const Reply r = c.sync(documentWith(v.steps, 10));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(pointOf(r, "f8").Distance(first) < 1e-9);
        CHECK(pointOf(r, "f9").Distance(second) < 1e-9);
    }
    // A taller cylinder moves both points up and nothing else.
    const Reply taller = c.sync(documentWith(Json::array(), 25));
    REQUIRE(taller.header["outcome"] == "ok");
    CHECK(pointOf(taller, "f8").Distance(gp_Pnt(first.X(), first.Y(), 25)) < 1e-9);
    CHECK(pointOf(taller, "f9").Distance(gp_Pnt(second.X(), second.Y(), 25)) < 1e-9);
}

TEST_CASE("construction point curvePlane naming: a point nobody uses leaves every mesh key as it was") {
    checkUnusedKeepsKeys(Json::array({curvePlaneStep("f5", edgeRef("b1", "f2:lateral:p1"), faceRef("b1", "f2:end")), curvePlaneStep("f6", edgeRef("b1", "f2:end:l1"), originPlane("yz"))}));
}
