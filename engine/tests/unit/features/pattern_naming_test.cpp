// The naming rules for the pattern step: a step that stands on a face of a copy keeps it when a value before
// it changes (survives), finds the one piece it names or reports reference_ambiguous when that face was cut in two (pieces), reports
// reference_lost when the copy is gone and never takes another one (loss), leaving a place out renames no other copy,
// and a pattern leaves the mesh keys of extrusions as they were (byte-identical keys; naming_regression_test.cpp stays unchanged).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A rectangle x0..x1 by y0..y1 with fixed corners; ids with the suffix s (region "m1s,m2s,m3s,m4s").
Json block(const std::string& s, double x0, double y0, double x1, double y1) {
    Json k{{"points", Json::array({point("q1" + s, x0, y0), point("q2" + s, x1, y0), point("q3" + s, x1, y1), point("q4" + s, x0, y1)})},
           {"lines", Json::array({line("m1" + s, "q1" + s, "q2" + s), line("m2" + s, "q2" + s, "q3" + s), line("m3" + s, "q3" + s, "q4" + s),
                                  line("m4" + s, "q4" + s, "q1" + s)})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    for (const char* p : {"q1", "q2", "q3", "q4"}) k["constraints"].push_back(constraint("k" + std::string(p) + s, "fix", {p + s}));
    return k;
}

std::string region(const std::string& s) { return "m1" + s + ",m2" + s + ",m3" + s + ",m4" + s; }

// A pattern of the pocket step f4 along x, cut from b1.
Json pattern(int count, double spacing, const Json& skipped = Json()) {
    Json p{{"id", "f5"},
           {"type", "pattern"},
           {"name", "f5"},
           {"component", "root"},
           {"source", "steps"},
           {"objects", Json::array({"f4"})},
           {"layout", "rectangular"},
           {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}},
           {"count1", {{"value", count}}},
           {"distribution", "spacing"},
           {"spacing1", mm(spacing)},
           {"operation", "cut"},
           {"body", "b1"}};
    if (!skipped.is_null()) p["skipped"] = skipped;
    return p;
}

// b1 (60 x 40 x 10), a pocket x 5..15, y 5..15, 5 deep from below (f3, f4), patterned 3 times (f5), then the given steps.
Json pocketDocument(const Json& p, const Json& steps = Json::array()) {
    Json all = Json::array({sketchStep("f3", block("a", 5, 5, 15, 15)), profileExtrude("f4", "f3", region("a"), 5, "cut", "b1"), p});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all);
}

// A step on the wall at y = 5 of the pocket at place 2: pushed 2 mm into the pocket.
Json onWall(const std::string& id, const std::string& face) { return faceExtrude(id, "b1", face, 2, "join", "b1"); }

} // namespace

TEST_CASE("pattern naming: a step on a face of a copy survives a change of the spacing and of the copied step") {
    Client c;
    Json doc = pocketDocument(pattern(3, 20), Json::array({onWall("f6", "f4:side:m1a@f5.2")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f6");
    CHECK(faceNames(before, "b1").count("f4:side:m1a@f5.1") == 1);
    // The wall f6 stands on is pushed into the pocket (it is gone from the body); the wall of the source pocket and of the other copy keep
    // their names (three places: the source and the copies 1 and 2).
    CHECK(faceNames(before, "b1").count("f4:side:m1a") == 1);
    CHECK(faceNames(before, "b1").count("f4:side:m1a@f5.2") == 0);

    stepOf(doc, "f5")["spacing1"] = mm(22);
    const Reply wider = c.sync(doc);
    checkResolved(wider, "f6");

    // The pocket narrower (x 5..12): every copy follows, the wall keeps its name.
    stepOf(doc, "f3")["sketch"]["points"][1]["x"] = 12.0;
    stepOf(doc, "f3")["sketch"]["points"][2]["x"] = 12.0;
    const Reply narrower = c.sync(doc);
    checkResolved(narrower, "f6");
}

TEST_CASE("pattern naming: leaving a place out renames no other copy; the copy left out is reference_lost, never another") {
    Client c;
    // Place 1 left out: the wall of place 2 is still f4:side:m1a@f5.2.
    const Reply first = c.sync(pocketDocument(pattern(3, 20, Json::array({{{"index1", 1}}})), Json::array({onWall("f6", "f4:side:m1a@f5.2")})));
    checkResolved(first, "f6");
    CHECK(faceNames(first, "b1").count("f4:side:m1a@f5.1") == 0);

    // Place 2 left out: its wall is gone; the step that stood on it says so and takes no other wall.
    const Reply second = c.sync(pocketDocument(pattern(3, 20, Json::array({{{"index1", 2}}})), Json::array({onWall("f6", "f4:side:m1a@f5.2")})));
    checkLost(second, "f6", "face");
    CHECK(faceNames(second, "b1").count("f4:side:m1a@f5.1") == 1);
}

TEST_CASE("pattern naming: a face of a copy cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A slot x 49..51 through the wall of place 2 (x 45..55 at y = 5), cut through the whole height.
    Json slot = profileExtrude("f7", "f6", region("b"), 30, "cut", "b1");
    slot["extent"] = "symmetric";
    const Json cut = Json::array({sketchStep("f6", block("b", 49, 0, 51, 10)), slot});
    Json steps = cut;
    steps.push_back(onWall("f8", "f4:side:m1a@f5.2"));
    const Reply whole = c.sync(pocketDocument(pattern(3, 20), steps));
    checkLost(whole, "f8", "face", "reference_ambiguous");

    Json pieces = cut;
    pieces.push_back(onWall("f8", "f4:side:m1a@f5.2#1"));
    const Reply piece = c.sync(pocketDocument(pattern(3, 20), pieces));
    checkResolved(piece, "f8");
}

TEST_CASE("pattern naming: a pattern leaves the key of an extrusion of an older document as it was") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    Json copies{{"id", "f3"},
                {"type", "pattern"},
                {"name", "f3"},
                {"component", "root"},
                {"source", "bodies"},
                {"objects", Json::array({"b1"})},
                {"layout", "rectangular"},
                {"direction1", {{"kind", "originAxis"}, {"axis", "y"}}},
                {"count1", {{"value", 2}}},
                {"distribution", "spacing"},
                {"spacing1", mm(50)},
                {"operation", "newBody"},
                {"body", "b2"}};
    const Reply with = c.sync(boxDocument(Json::array({copies}), Json::array({body("b2", "f3")})));
    REQUIRE(stateOf(with, "f3") == "ok");
    CHECK(meshKeyOf(with, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}
