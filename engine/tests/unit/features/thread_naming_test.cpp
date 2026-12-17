// The naming rules for the thread step. A cosmetic thread makes no faces of its own, so the rules are
// those of its one reference, the cylindrical face: it survives a change before it (a radius, a height, a cut that leaves one
// piece), it finds the one piece it names or reports reference_ambiguous when its face was cut in two (pieces), it reports
// reference_lost when its face is gone and never takes another one (loss), and a thread leaves every mesh key as it was
// (byte-identical keys; naming_regression_test.cpp stays unchanged). Rule 6 (flank sets of a modelled thread) is tested in thread_model_test.cpp.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <fstream>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json threadOn(const std::string& id, const std::string& face, bool internal) {
    return {{"id", id},
            {"type", "thread"},
            {"name", id},
            {"component", "root"},
            {"face", {{"body", "b1"}, {"face", face}}},
            {"standard", "isoMetric"},
            {"size", "M10"},
            {"pitch", mm(1.5)},
            {"fit", internal ? "6H" : "6g"},
            {"full", true},
            {"diameter", mm(10)},
            {"modelled", false},
            {"internal", internal}};
}

// A square -20..20 with fixed corners (lines m1..m4) and a fixed circle of radius r around the origin (c2): its region is the
// ring between them.
Json squareWithHole(double r) {
    Json s{{"points", Json::array({point("q1", -20, -20), point("q2", 20, -20), point("q3", 20, 20), point("q4", -20, 20)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint("kq" + std::to_string(++k), "fix", {p}));
    const Json hole = disc("2", 0, 0, r);
    for (const char* list : {"points", "circles", "constraints"})
        for (const auto& e : hole[list]) s[list].push_back(e);
    return s;
}
const char* kRing = "m1,m2,m3,m4|c2";

// A bolt of radius r, extruded symmetrically 20 mm about the xy plane (z -10..10) into b1 (side face f2:side:c1), then the steps.
Json boltDocument(double r, const Json& steps = Json::array()) {
    Json extrude = profileExtrude("f2", "f1", "c1", 20, "newBody", "b1");
    extrude["extent"] = "symmetric";
    Json timeline = Json::array({sketchStep("f1", disc("1", 0, 0, r)), extrude});
    for (const auto& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

// A ring around the core (radius 3) cut from the bolt: symmetric about the xy plane (a groove in the middle, which cuts the side
// face in two) or to one side (the upper half of the side face goes, one piece is left).
Json groove(const std::string& id, bool middle) {
    Json cut = profileExtrude(id, "f3", kRing, middle ? 4 : 15, "cut", "b1");
    if (middle) cut["extent"] = "symmetric";
    return cut;
}

} // namespace

TEST_CASE("thread naming: survives a change before it (radius, height)") {
    Client c;
    Json doc = boltDocument(5, Json::array({threadOn("f3", "f2:side:c1", false)}));
    const Reply first = c.sync(doc);
    checkResolved(first, "f3");
    // A radius of 6 (the size no longer fits the face, which is the dialog's business, not a lost reference).
    stepOf(doc, "f1")["sketch"] = disc("1", 0, 0, 6);
    checkResolved(c.sync(doc), "f3");
    stepOf(doc, "f2")["distance"] = mm(35);
    const Reply taller = c.sync(doc);
    checkResolved(taller, "f3");
    CHECK_FALSE(stepResult(taller, "f3").value("cached", false));
}

TEST_CASE("thread naming: a cut that leaves one piece of the face keeps it; a groove that cuts it in two is ambiguous") {
    Client c;
    // The upper half of the side goes: the lower half is the only piece left and is found.
    const Reply half = c.sync(boltDocument(5, Json::array({sketchStep("f3", squareWithHole(3)), groove("f4", false), threadOn("f5", "f2:side:c1", false)})));
    INFO(half.header.dump());
    REQUIRE(stateOf(half, "f4") == "ok");
    checkResolved(half, "f5");

    // A groove in the middle: two pieces, f2:side:c1#1 and #2. The plain name is ambiguous, a piece name is found.
    const Reply grooved = c.sync(boltDocument(5, Json::array({sketchStep("f3", squareWithHole(3)), groove("f4", true), threadOn("f5", "f2:side:c1", false)})));
    INFO(grooved.header.dump());
    REQUIRE(stateOf(grooved, "f4") == "ok");
    const std::set<std::string> faces = faceNames(grooved, "b1");
    REQUIRE(faces.count("f2:side:c1#1") == 1);
    REQUIRE(faces.count("f2:side:c1#2") == 1);
    checkLost(grooved, "f5", "face", "reference_ambiguous");
    CHECK(stepResult(grooved, "f5")["problem"]["reference"]["pieces"] == Json::array({"f2:side:c1#1", "f2:side:c1#2"}));
    const Reply piece = c.sync(boltDocument(5, Json::array({sketchStep("f3", squareWithHole(3)), groove("f4", true), threadOn("f5", "f2:side:c1#2", false)})));
    checkResolved(piece, "f5");
}

TEST_CASE("thread naming: a hole that is filled loses the wall the thread was on (reference_lost, nothing guessed)") {
    Client c;
    Json plate = rectangle();
    const Json hole = disc("1", 30, 20, 4.25);
    for (const char* list : {"points", "circles", "constraints"})
        for (const auto& e : hole[list]) plate[list].push_back(e);
    const auto plateDoc = [&](const Json& steps) {
        Json doc = boxDocument(steps, Json::array(), plate);
        doc["timeline"][1]["profile"]["region"] = "l1,l2,l3,l4|c1";
        return doc;
    };
    checkResolved(c.sync(plateDoc(Json::array({threadOn("f3", "f2:side:c1", true)}))), "f3");
    // A plug of the hole's size joined into it: the wall is gone.
    const Json plug = Json::array({sketchStep("f3", disc("2", 30, 20, 4.25)), profileExtrude("f4", "f3", "c2", 10, "join", "b1"), threadOn("f5", "f2:side:c1", true)});
    const Reply filled = c.sync(plateDoc(plug));
    INFO(filled.header.dump());
    REQUIRE(stateOf(filled, "f4") == "ok");
    checkLost(filled, "f5", "face");
    CHECK(stepResult(filled, "f5")["problem"]["reference"]["name"] == "f2:side:c1");
}

TEST_CASE("thread naming: a thread changes no mesh key, also after an older document") {
    // The recorded answer of a box (registry_test.cpp checks it whole) with a thread on its end face: the thread fails (no
    // cylinder), the body keeps its key.
    std::ifstream in(std::string(HC_ENGINE_FIXTURES_DIR) + "/sync-rectangle.json");
    REQUIRE(in);
    Json doc = Json::parse(in)["command"]["document"];
    doc["timeline"].push_back(threadOn("f90", "f2:end", false));
    checkMeshKey(doc, "b1", "7f8dd6ad0ab4ed8fe6635467e934df732725ab2c3c530b70289c73cd19882eb2");

    // A bolt with and without its thread: the same key.
    Client a;
    Client b;
    CHECK(meshKeyOf(a.sync(boltDocument(5)), "b1") == meshKeyOf(b.sync(boltDocument(5, Json::array({threadOn("f3", "f2:side:c1", false)}))), "b1"));
}
