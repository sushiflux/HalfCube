// The naming rules for the combine step: a step that stands on a face of the combined body keeps it when a value before the
// combine changes (survives), takes the piece it names or reports reference_ambiguous when an earlier step cut the face in two (pieces), reports
// reference_lost for a face the combine took away and never takes another (loss), and the combine leaves the keys of the steps before it as they
// were (byte-identical). The fourth naming rule, a chain of edges, does not apply to a combine: it names no edges and has no chain, so nothing
// of a fillet chain can change here. naming_regression_test.cpp stays as it is.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A rectangle x0..x1 by y0..y1 whose corners are all fixed. Ids carry the tag: points p<tag>1..4, lines l<tag>1..4; region "l<tag>1,...,l<tag>4".
Json rectSketch(const std::string& tag, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("p" + tag + "1", x0, y0), point("p" + tag + "2", x1, y0), point("p" + tag + "3", x1, y1), point("p" + tag + "4", x0, y1)})},
           {"lines", Json::array({line("l" + tag + "1", "p" + tag + "1", "p" + tag + "2"), line("l" + tag + "2", "p" + tag + "2", "p" + tag + "3"),
                                  line("l" + tag + "3", "p" + tag + "3", "p" + tag + "4"), line("l" + tag + "4", "p" + tag + "4", "p" + tag + "1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    for (int i = 1; i <= 4; ++i) s["constraints"].push_back(constraint("k" + tag + std::to_string(i), "fix", {"p" + tag + std::to_string(i)}));
    return s;
}

std::string regionOf(const std::string& tag) { return "l" + tag + "1,l" + tag + "2,l" + tag + "3,l" + tag + "4"; }

// The tool body b2: a box x 40..100, y 0..40, z 0..10 (sketch f3 on the xy plane, extrusion f4). It overlaps b1 (x 0..60) by 20 in x.
Json toolBox(double x1 = 100.0) {
    return Json::array({sketchStep("f3", rectSketch("b", 40, 0, x1, 40)), profileExtrude("f4", "f3", regionOf("b"), 10, "newBody", "b2")});
}

Json combineStep(const std::string& id, const std::string& target, const std::vector<std::string>& tools, const std::string& operation, bool keepTools = false) {
    return Json{{"id", id}, {"type", "combine"}, {"name", id}, {"component", "root"}, {"target", target}, {"tools", tools}, {"operation", operation}, {"keepTools", keepTools}};
}

// Not called concat: an unqualified concat(Json, Json) call with rvalues or non-const arguments is taken by nlohmann::detail::concat (string
// concatenation, found through argument-dependent lookup), which throws for arrays.
Json joined(const Json& a, const Json& b) {
    Json out = a;
    for (const Json& s : b) out.push_back(s);
    return out;
}

constexpr double kPi = 3.14159265358979323846;
constexpr double kB1 = 60.0 * 40.0 * 10.0;

// b1 (f1, f2), the tool b2 (f3, f4), the combine f5, then the given steps.
Json combined(const std::string& operation, const Json& more = Json::array(), double toolEnd = 100.0, bool keepTools = false) {
    Json steps = joined(toolBox(toolEnd), Json::array({combineStep("f5", "b1", {"b2"}, operation, keepTools)}));
    return boxDocument(joined(steps, more), Json::array({body("b2", "f4")}));
}

} // namespace

TEST_CASE("combine naming: a step on the top of the combined body survives a change of the tool, the target and the operation's inputs") {
    Client c;
    // A hole through the joined top at x = 80, where only the tool's part of the block is: the disc sits on the merged face f2:end.
    const Json hole = Json::array({faceSketchStep("f6", "b1", "f2:end", disc("1", 80, 20, 4)), profileExtrude("f7", "f6", "c1", -10, "cut", "b1")});
    Json doc = combined("join", hole);
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(before.header["outcome"] == "ok", before.header.dump());
    checkResolved(before, "f6");
    CHECK(volumeOf(before, "b1") == doctest::Approx(100.0 * 40.0 * 10.0 - kPi * 16.0 * 10.0).epsilon(1e-9));
    CHECK(faceNames(before, "b1").count("f2:end") == 1);

    // The tool gets longer: the target grows with it, the names stay.
    stepOf(doc, "f3")["sketch"] = rectSketch("b", 40, 0, 110, 40);
    const Reply longer = c.sync(doc);
    REQUIRE_MESSAGE(longer.header["outcome"] == "ok", longer.header.dump());
    checkResolved(longer, "f6");
    CHECK(volumeOf(longer, "b1") == doctest::Approx(110.0 * 40.0 * 10.0 - kPi * 16.0 * 10.0).epsilon(1e-9));
    CHECK(faceNames(longer, "b1").count("f2:end") == 1);
    CHECK(faceNames(longer, "b1") == faceNames(before, "b1"));

    // The target changes (a box 70 wide instead of 60): the union is still x 0..100, the same names.
    Json wider = combined("join", hole);
    stepOf(wider, "f1")["sketch"] = rectSketch("a", 0, 0, 70, 40);
    // The rectangle of b1 has other ids now; its region is the one the extrusion names.
    stepOf(wider, "f2")["profile"]["region"] = regionOf("a");
    const Reply wide = c.sync(wider);
    REQUIRE_MESSAGE(wide.header["outcome"] == "ok", wide.header.dump());
    checkResolved(wide, "f6");
    CHECK(volumeOf(wide, "b1") == doctest::Approx(100.0 * 40.0 * 10.0 - kPi * 16.0 * 10.0).epsilon(1e-9));
    CHECK(faceNames(wide, "b1").count("f2:end") == 1);

    // The same for a cut: a hole through the floor of the cut-away end, on the target's own top.
    const Json top = Json::array({faceSketchStep("f6", "b1", "f2:end", disc("1", 20, 20, 4)), profileExtrude("f7", "f6", "c1", -10, "cut", "b1")});
    Json cut = combined("cut", top);
    const Reply cutBefore = c.sync(cut);
    REQUIRE_MESSAGE(cutBefore.header["outcome"] == "ok", cutBefore.header.dump());
    checkResolved(cutBefore, "f6");
    CHECK(volumeOf(cutBefore, "b1") == doctest::Approx(40.0 * 40.0 * 10.0 - kPi * 16.0 * 10.0).epsilon(1e-9));
    stepOf(cut, "f3")["sketch"] = rectSketch("b", 30, 0, 100, 40);
    const Reply cutMoved = c.sync(cut);
    REQUIRE_MESSAGE(cutMoved.header["outcome"] == "ok", cutMoved.header.dump());
    checkResolved(cutMoved, "f6");
    CHECK(volumeOf(cutMoved, "b1") == doctest::Approx(30.0 * 40.0 * 10.0 - kPi * 16.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("combine naming: a face an earlier step cut in two is taken by its piece, and the whole name is reference_ambiguous, also after the combine") {
    Client c;
    // A groove x 20..30, z 5..15 across b1 (drawn on the xz plane, cut through the whole depth in y, 5 deep into the box): it cuts the top face
    // f2:end into two pieces, left and right of it, and b1 stays one solid (it is connected below the groove).
    Json slot = profileExtrude("f4", "f3", regionOf("g"), 100, "cut", "b1");
    slot["extent"] = "symmetric";
    const Json groove = Json::array({sketchStep("f3", rectSketch("g", 20, 5, 30, 15), "xz"), slot});
    const Json tool = Json::array({sketchStep("f5", rectSketch("b", 40, 0, 100, 40)), profileExtrude("f6", "f5", regionOf("b"), 10, "newBody", "b2")});
    const auto doc = [&](const Json& after) { return boxDocument(joined(joined(groove, tool), joined(Json::array({combineStep("f7", "b1", {"b2"}, "join")}), after)), Json::array({body("b2", "f6")})); };

    const Reply base = c.sync(doc(Json::array()));
    REQUIRE_MESSAGE(base.header["outcome"] == "ok", base.header.dump());
    // 24000 - the groove 10 x 40 x 5, then the tool (24000) minus what it shares with b1 (x 40..60: 8000).
    CHECK(volumeOf(base, "b1") == doctest::Approx(kB1 - 10.0 * 40.0 * 5.0 + 24000.0 - 8000.0).epsilon(1e-9));
    const auto names = faceNames(base, "b1");
    INFO("faces after the join: " << [&] {
        std::string out;
        for (const auto& n : names) out += n + " ";
        return out;
    }());
    CHECK(names.count("f2:end#1") == 1);
    CHECK(names.count("f2:end#2") == 1);
    CHECK(names.count("f2:end") == 0);

    // A sketch on the left piece after the combine: it is that piece, found by its name.
    const Reply piece = c.sync(doc(Json::array({faceSketchStep("f8", "b1", "f2:end#1", disc("1", 10, 20, 3))})));
    REQUIRE_MESSAGE(piece.header["outcome"] == "ok", piece.header.dump());
    checkResolved(piece, "f8");

    // The whole name no longer names one face: never guessed.
    const Reply whole = c.sync(doc(Json::array({faceSketchStep("f8", "b1", "f2:end", disc("1", 10, 20, 3))})));
    CHECK(stateOf(whole, "f8") == "error");
    CHECK(problemOf(whole, "f8") == "reference_ambiguous");
    checkLost(whole, "f8", "plane.face", "reference_ambiguous");
}

TEST_CASE("combine naming: a face the combine took away is reference_lost for a step after it, and nothing stands in its place") {
    Client c;
    // Join: the tool's top f4:end lies in the plane of the target's top f2:end and is merged into it, so the name f4:end is gone.
    const auto onTool = [&](const std::string& face) { return combined("join", Json::array({faceSketchStep("f6", "b1", face, disc("1", 80, 20, 3))})); };
    const Reply joinGone = c.sync(onTool("f4:end"));
    CHECK(faceNames(joinGone, "b1").count("f4:end") == 0);
    CHECK(stateOf(joinGone, "f6") == "error");
    checkLost(joinGone, "f6", "plane.face");
    // The tool's own end face at x = 100 is still a face of the body, under its own name.
    const Reply joinKept = c.sync(onTool("f4:side:lb2"));
    REQUIRE_MESSAGE(joinKept.header["outcome"] == "ok", joinKept.header.dump());
    checkResolved(joinKept, "f6");
    CHECK(facePlaneOf(joinKept, "b1", "f4:side:lb2").point.X() == doctest::Approx(100.0));

    // Cut: the target's end wall at x = 60 is cut away with the tool's part of the block.
    const Reply cutGone = c.sync(combined("cut", Json::array({faceSketchStep("f6", "b1", "f2:side:l2", disc("1", 20, 5, 3))})));
    CHECK(stateOf(cutGone, "f6") == "error");
    checkLost(cutGone, "f6", "plane.face");
}

TEST_CASE("combine naming: a face of a tool that ended with the step is not found on the tool any more, and no other body is taken for it") {
    Client c;
    const Reply r = c.sync(combined("join", Json::array({faceSketchStep("f6", "b2", "f4:end", disc("1", 80, 20, 3))})));
    INFO(stepResult(r, "f6").dump());
    CHECK_FALSE(hasBody(r, "b2"));
    CHECK(stateOf(r, "f6") == "error");
    CHECK(problemOf(r, "f6") != "");
    // A tool that is kept is still a body with its own faces, as before the combine.
    const Reply kept = c.sync(combined("join", Json::array({faceSketchStep("f6", "b2", "f4:end", disc("1", 80, 20, 3))}), 100.0, true));
    REQUIRE_MESSAGE(kept.header["outcome"] == "ok", kept.header.dump());
    checkResolved(kept, "f6");
    CHECK(hasBody(kept, "b2"));
    CHECK(faceNames(kept, "b2").count("f4:end") == 1);
}

TEST_CASE("combine naming: the combine leaves the keys of the steps before it as they were") {
    // The recorded key of the plain box b1 (the same as naming_regression_test.cpp and the other naming tests record).
    checkMeshKey(boxDocument(), "b1", "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");

    Client c;
    const Reply plain = c.sync(boxDocument(toolBox(), Json::array({body("b2", "f4")})));
    REQUIRE(plain.header["outcome"] == "ok");
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");

    // A combine that is switched off changes nothing: b1 is as it was.
    Json off = combined("join");
    stepOf(off, "f5")["suppressed"] = true;
    const Reply suppressed = c.sync(off);
    CHECK(meshKeyOf(suppressed, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
    CHECK(meshKeyOf(suppressed, "b2") == meshKeyOf(plain, "b2"));

    // A tool that is kept is the same body as without the combine, key and mesh.
    const Reply kept = c.sync(combined("join", Json::array(), 100.0, true));
    REQUIRE(kept.header["outcome"] == "ok");
    CHECK(meshKeyOf(kept, "b2") == meshKeyOf(plain, "b2"));
    CHECK(bodyResult(kept, "b2")["volume"] == bodyResult(plain, "b2")["volume"]);
    CHECK(meshKeyOf(kept, "b1") != meshKeyOf(plain, "b1"));

    // The combined body is a new state, with a key of its own, and the same one on every rebuild.
    const Json doc = combined("join");
    const Reply first = c.sync(doc);
    const Reply again = c.sync(doc);
    CHECK(meshKeyOf(first, "b1") != "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(first, "b1"));
    CHECK(again.payload == first.payload);
}
