// The naming rules for the construction point "twoCurves": the point follows the edges it names when a value before
// it changes (survives), finds the one piece it names or reports reference_ambiguous when an edge is cut in two (pieces), reports
// reference_lost when an edge is gone and never takes another one (loss), keeps choosing the same crossing when a change before it turns
// the orientation of the edge round (direction: the order of the crossings comes from the edge's own curve), and an unused point leaves
// the mesh keys of the bodies as they were (byte-identical keys).
#include "features/construction_point_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::points;

namespace {

// The names of a body's edges that start with `prefix`.
std::vector<std::string> edgesStartingWith(const Reply& r, const char* body, const std::string& prefix) {
    std::vector<std::string> out;
    for (const std::string& n : edgeNames(r, body))
        if (n.starts_with(prefix)) out.push_back(n);
    return out;
}

} // namespace

TEST_CASE("construction point twoCurves naming: two edges of the box survive a change of its height and width") {
    Client c;
    // The top front edge and the vertical edge at (60, 0): the corner (60, 0, 10).
    Json doc = boxDocument(Json::array({twoCurvesStep("f3", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:lateral:p2"))}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkPointAt(before, "f3", 60, 0, 10);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply taller = c.sync(doc);
    REQUIRE(taller.header["outcome"] == "ok");
    checkResolved(taller, "f3");
    checkPointAt(taller, "f3", 60, 0, 30);
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    checkPointAt(wider, "f3", 80, 0, 30);
    // Cached when nothing it reads moved.
    stepOf(doc, "f3")["name"] = "Ecke";
    CHECK(stepResult(c.sync(doc), "f3").value("cached", false));
}

TEST_CASE("construction point twoCurves naming: an edge cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A block x 50..80, y 10..30 joined to the box cuts the top right edge (x = 60, y 0..40) into a piece y < 10 and a piece y > 30.
    Json steps = joinBlock(50, 10, 80, 30);
    const Reply probe = c.sync(boxDocument(steps));
    REQUIRE(probe.header["outcome"] == "ok");
    const std::vector<std::string> pieces = edgesStartingWith(probe, "b1", "f2:end:l2#");
    INFO("pieces: " << pieces.size());
    REQUIRE(pieces.size() == 2);
    // The vertical edge at (60, 0) meets the lower piece at the corner (60, 0, 10); the upper piece runs along x = 60 from y = 30 to y = 40.
    steps.push_back(twoCurvesStep("f5", edgeRef("b1", "f2:end:l2"), edgeRef("b1", "f2:lateral:p2")));
    steps.push_back(twoCurvesStep("f6", edgeRef("b1", pieces[0]), edgeRef("b1", "f2:lateral:p2")));
    steps.push_back(twoCurvesStep("f7", edgeRef("b1", "f2:lateral:p2"), edgeRef("b1", pieces[1])));
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.curve1", "reference_ambiguous");
    CHECK_FALSE(stepResult(r, "f5").contains("datum"));
    // Each piece by its own name; both lie on the line x = 60, z = 10, which the vertical edge at (60, 0) meets at (60, 0, 10).
    checkPointAt(r, "f6", 60, 0, 10);
    checkPointAt(r, "f7", 60, 0, 10);
}

TEST_CASE("construction point twoCurves naming: an edge that is gone is reference_lost, never another edge") {
    Client c;
    // The face extrusion joins on the top face of the box: the top edges get new names, so the old ones have nothing left.
    const Reply r = c.sync(boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), twoCurvesStep("f4", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:lateral:p2")),
                                                    twoCurvesStep("f5", edgeRef("b1", "f2:lateral:p2"), edgeRef("b1", "f2:end:l2")),
                                                    twoCurvesStep("f6", edgeRef("b1", "f2:start:l1"), edgeRef("b1", "f2:start:l2"))})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f4", "definition.curve1");
    checkLost(r, "f5", "definition.curve2");
    // Two bottom edges keep their names and their places: they meet at the corner (60, 0, 0).
    checkResolved(r, "f6");
    checkPointAt(r, "f6", 60, 0, 0);
    // Before the face extrusion the same references are fine.
    const Reply early = c.sync(boxDocument(Json::array({twoCurvesStep("f4", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:lateral:p2")), faceExtrude("f3", "b1", "f2:end", 5)})));
    REQUIRE(early.header["outcome"] == "ok");
    checkPointAt(early, "f4", 60, 0, 10);
}

TEST_CASE("construction point twoCurves naming: the same crossing stays chosen when a change before the point turns the edge's orientation round") {
    Client c;
    // The bottom back edge of the box (f2:start:l3, y = 40, z = 0, along x) and a circle of radius 8 around (0, 40, 0) in the plane y = 40
    // (the xz plane moved 40 along -(-Y)): the edge, taken as the whole line, crosses the circle at x = -8 and x = +8. Which one comes first
    // depends on the direction of the edge, and that must not change with a join on top, a fillet on another edge or a hole.
    const auto documentWith = [&](const Json& change) {
        Json steps = change;
        steps.push_back(offsetPlane("f7", originPlane("xz"), -40));
        steps.push_back(sketchOnPlane("f8", "f7", [] {
            Figure f("a");
            f.circle(0, 0, 8);
            return f.json();
        }()));
        steps.push_back(twoCurvesStep("f9", edgeRef("b1", "f2:start:l3"), curveRef("f8", "ac1")));
        steps.push_back(twoCurvesStep("f10", edgeRef("b1", "f2:start:l3"), curveRef("f8", "ac1"), 1));
        return boxDocument(steps);
    };
    const Reply plain = c.sync(documentWith(Json::array()));
    REQUIRE(plain.header["outcome"] == "ok");
    const gp_Pnt first = pointOf(plain, "f9"), second = pointOf(plain, "f10");
    CHECK(first.Y() == doctest::Approx(40.0));
    CHECK(std::abs(first.X()) == doctest::Approx(8.0));
    CHECK(second.X() == doctest::Approx(-first.X()));

    struct Variant {
        const char* name;
        Json steps;
    };
    const Variant variants[] = {{"a block joined on the top", joinOnTop()}, {"a fillet on the vertical edge at (0, 0)", filletOtherEdge()}, {"a hole through the middle", holeInTheMiddle()}};
    for (const Variant& v : variants) {
        INFO(v.name);
        const Reply r = c.sync(documentWith(v.steps));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(pointOf(r, "f9").Distance(first) < 1e-9);
        CHECK(pointOf(r, "f10").Distance(second) < 1e-9);
    }
}

TEST_CASE("construction point twoCurves naming: a point nobody uses leaves every mesh key as it was") {
    checkUnusedKeepsKeys(Json::array({twoCurvesStep("f5", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:lateral:p2")), twoCurvesStep("f6", edgeRef("b1", "f2:end:l1"), edgeRef("b1", "f2:end:l2"))}));
}
