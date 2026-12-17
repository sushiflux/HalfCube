// The naming rules for the chamfer step: a step that stands on a part the chamfer made or left keeps it when a
// value before it changes (survives), a chamfer face cut in two by a later cut has pieces (#1, #2 by position) and the whole name is
// ambiguous, an edge cut in two by an earlier cut is chamfered with both pieces (a set), a part that is gone is reference_lost and never
// replaced by another one (loss), and a rebuild gives the same bytes (determinism). The face names the chamfer makes: <step>:chamfer:<edge
// name> for the face of each edge of a chain (also the edges the chain took along), <step>:corner:<vertex name> for a corner face.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <tuple>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json edgeRef(const std::string& name) { return Json{{"body", "b1"}, {"edge", name}}; }

Json chamferStep(const std::string& id, const std::vector<std::string>& edges, double distance) {
    Json refs = Json::array();
    for (const std::string& e : edges) refs.push_back(edgeRef(e));
    return Json{{"id", id}, {"type", "chamfer"}, {"name", id}, {"component", "root"}, {"sets", Json::array({{{"edges", refs}, {"kind", "equal"}, {"distance", mm(distance)}}})}};
}

// A rectangle with every corner fixed, cut through the whole box (region "<p>1,<p>2,<p>3,<p>4").
Json cutSketch(const std::string& id, const std::string& p, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point(p + "q1", x0, y0), point(p + "q2", x1, y0), point(p + "q3", x1, y1), point(p + "q4", x0, y1)})},
           {"lines", Json::array({line(p + "1", p + "q1", p + "q2"), line(p + "2", p + "q2", p + "q3"), line(p + "3", p + "q3", p + "q4"), line(p + "4", p + "q4", p + "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* q : {"q1", "q2", "q3", "q4"}) s["constraints"].push_back(constraint(p + "k" + std::to_string(++k), "fix", {p + q}));
    return sketchStep(id, s, "xy");
}

// A post across the box: x 20..30, y -5..45, so the box is in two pieces (x < 20 and x > 30).
Json post(const std::string& sketchId) { return cutSketch(sketchId, "bm", 20, -5, 30, 45); }
Json postCut(const std::string& sketchId, const std::string& cutId) { return profileExtrude(cutId, sketchId, "bm1,bm2,bm3,bm4", 10, "cut", "b1"); }

// A sketch on a vertical face: +Z up, since the helper's +Y would lie across the face.
Json wallSketch(const std::string& id, const std::string& face) {
    Json s = faceSketchStep(id, "b1", face, disc("1", 0, 0, 1));
    s["plane"]["up"] = Json{{"x", 0.0}, {"y", 0.0}, {"z", 1.0}};
    return s;
}

constexpr double kBox = 60.0 * 40.0 * 10.0;

} // namespace

TEST_CASE("chamfer naming: steps on the chamfer face and on the faces it left survive a change of the distance, the box and the sketch") {
    Client c;
    const auto build = [&](double width, double height, double distance) {
        Json doc = boxDocument(Json::array({chamferStep("f3", {"f2:lateral:p3"}, distance), wallSketch("f4", "f3:chamfer:f2:lateral:p3"), faceExtrude("f5", "b1", "f2:side:l2", 3)}),
                               Json::array(), rectangle(width, 40));
        stepOf(doc, "f2")["distance"] = mm(height);
        return c.sync(doc);
    };
    const Reply before = build(60, 10, 3);
    INFO(before.header.dump());
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f4");
    checkResolved(before, "f5");
    const auto faces = faceNames(before, "b1");
    CHECK(faces.count("f3:chamfer:f2:lateral:p3") == 1);
    // The faces the chamfer trimmed keep their names; none of them is renamed after the chamfer (f2:side:l2 is left out: the face extrusion f5
    // sits on it and gives the face it grows from a name of its own).
    for (const char* kept : {"f2:start", "f2:end", "f2:side:l1", "f2:side:l3", "f2:side:l4"}) CHECK(faces.count(kept) == 1);

    for (const auto& [width, height, distance] : {std::tuple{60.0, 10.0, 6.0}, std::tuple{60.0, 14.0, 3.0}, std::tuple{80.0, 10.0, 3.0}, std::tuple{80.0, 14.0, 6.0}}) {
        const Reply after = build(width, height, distance);
        INFO("width " << width << " height " << height << " distance " << distance << ": " << after.header.dump());
        REQUIRE(after.header["outcome"] == "ok");
        checkResolved(after, "f4");
        checkResolved(after, "f5");
        CHECK(faceNames(after, "b1").count("f3:chamfer:f2:lateral:p3") == 1);
    }
}

TEST_CASE("chamfer naming: the edges the chamfer did not touch keep their names, the chamfered edge is gone, a later step can name an untouched edge") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const auto original = edgeNames(plain, "b1");
    REQUIRE(original.size() == 12);
    // The vertical edge p3 chamfered: the other eleven edges are still the same edges, also the ones the chamfer face ends on (their ends moved).
    const Reply r = c.sync(boxDocument(Json::array({chamferStep("f3", {"f2:lateral:p3"}, 2)})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    const auto after = edgeNames(r, "b1");
    for (const std::string& e : original) CHECK_MESSAGE(after.count(e) == (e == "f2:lateral:p3" ? 0u : 1u), e);
    // The four new edges (the chamfer face against its four neighbours) are named after the faces they lie between.
    CHECK(after.count("f3:edge:f2:end|f3:chamfer:f2:lateral:p3") == 1);
    CHECK(after.count("f3:edge:f2:start|f3:chamfer:f2:lateral:p3") == 1);
    CHECK(after.size() == 11 + 4);

    // A second chamfer on an edge the first one left alone finds it by its old name, with its own face next to the first one.
    const Reply second = c.sync(boxDocument(Json::array({chamferStep("f3", {"f2:lateral:p3"}, 2), chamferStep("f4", {"f2:end:l1"}, 1)})));
    INFO(second.header.dump());
    REQUIRE(second.header["outcome"] == "ok");
    checkResolved(second, "f4");
    CHECK(faceNames(second, "b1").count("f4:chamfer:f2:end:l1") == 1);
    CHECK(faceNames(second, "b1").count("f3:chamfer:f2:lateral:p3") == 1);
}

TEST_CASE("chamfer naming: three chamfers at a corner give one corner face named after the vertex, and the order of the edges in the set changes nothing") {
    Client c;
    Json doc = boxDocument(Json::array({chamferStep("f3", {"f2:end:l2", "f2:end:l3", "f2:lateral:p3"}, 2), wallSketch("f4", "f3:chamfer:f2:end:l2")}));
    const Reply first = c.sync(doc);
    INFO(first.header.dump());
    REQUIRE(first.header["outcome"] == "ok");
    checkResolved(first, "f4");
    CHECK(vertexNames(first, "b1").size() >= 8);
    // The corner face carries the name of the vertex it replaced.
    std::vector<std::string> corners;
    for (const auto& f : faceNames(first, "b1"))
        if (f.starts_with("f3:corner:")) corners.push_back(f);
    CHECK(corners.size() == 1);

    // The order of the edges in the set changes nothing: same names, same body.
    stepOf(doc, "f3")["sets"][0]["edges"] = Json::array({edgeRef("f2:lateral:p3"), edgeRef("f2:end:l3"), edgeRef("f2:end:l2")});
    const Reply again = c.sync(doc);
    checkResolved(again, "f4");
    CHECK(faceNames(again, "b1") == faceNames(first, "b1"));
    CHECK(volumeOf(again, "b1") == doctest::Approx(volumeOf(first, "b1")).epsilon(1e-12));
}

TEST_CASE("chamfer naming: a chamfer face cut in two by a later cut has pieces, the whole name is ambiguous, one piece by its name works") {
    Client c;
    Json doc = boxDocument(Json::array({chamferStep("f3", {"f2:end:l1"}, 2), post("f7"), postCut("f7", "f8"), wallSketch("f4", "f3:chamfer:f2:end:l1")}));
    // The chamfer face of the edge l1 leans against the wall y = 0: its normal is (0, -1, 1), so +Z up lies in its plane.
    const Reply cut = c.sync(doc);
    INFO(cut.header.dump());
    const auto faces = faceNames(cut, "b1");
    CHECK(stateOf(cut, "f3") == "ok");
    CHECK(stateOf(cut, "f8") == "ok");
    CHECK(faces.count("f3:chamfer:f2:end:l1#1") == 1);
    CHECK(faces.count("f3:chamfer:f2:end:l1#2") == 1);
    CHECK(faces.count("f3:chamfer:f2:end:l1") == 0);
    // The whole name reaches both pieces: a sketch plane is one face, so the step reports reference_ambiguous naming both, picks none.
    checkLost(cut, "f4", "plane.face", "reference_ambiguous");
    const Json& problem = stepResult(cut, "f4")["problem"];
    REQUIRE(problem["reference"].contains("pieces"));
    CHECK(problem["reference"]["pieces"].size() == 2);

    // A piece by its name works (by position: #1 lies at x < 20).
    doc["timeline"].back() = wallSketch("f4", "f3:chamfer:f2:end:l1#1");
    const Reply piece = c.sync(doc);
    checkResolved(piece, "f4");
}

TEST_CASE("chamfer naming: an edge an earlier cut split is chamfered with both pieces, each piece has its own face, and one piece can be named alone") {
    Client c;
    const double d = 2;
    Json whole = boxDocument(Json::array({post("f7"), postCut("f7", "f8"), chamferStep("f3", {"f2:end:l1"}, d)}));
    const Reply both = c.sync(whole);
    INFO(both.header.dump());
    REQUIRE_MESSAGE(stateOf(both, "f3") == "ok", stepResult(both, "f3").dump());
    // The box without the post is 20 + 30 wide; the two pieces of the edge are 20 and 30 long.
    CHECK(volumeOf(both, "b1") == doctest::Approx((20.0 + 30.0) * 40.0 * 10.0 - d * d / 2.0 * (20.0 + 30.0)).epsilon(1e-9));
    const auto faces = faceNames(both, "b1");
    CHECK(faces.count("f3:chamfer:f2:end:l1#1") == 1);
    CHECK(faces.count("f3:chamfer:f2:end:l1#2") == 1);
    CHECK(stepResult(both, "f3")["check"]["solids"] == 2);

    Json one = boxDocument(Json::array({post("f7"), postCut("f7", "f8"), chamferStep("f3", {"f2:end:l1#2"}, d)}));
    const Reply second = c.sync(one);
    REQUIRE_MESSAGE(stateOf(second, "f3") == "ok", stepResult(second, "f3").dump());
    CHECK(volumeOf(second, "b1") == doctest::Approx((20.0 + 30.0) * 40.0 * 10.0 - d * d / 2.0 * 30.0).epsilon(1e-9));
    const auto only = faceNames(second, "b1");
    CHECK(only.count("f3:chamfer:f2:end:l1#2") == 1);
    CHECK(only.count("f3:chamfer:f2:end:l1#1") == 0);
}

TEST_CASE("chamfer naming: an edge that is gone is reference_lost naming the set and the edge, never replaced by another") {
    Client c;
    // A name that never existed.
    Json missing = boxDocument(Json::array({chamferStep("f3", {"f2:end:l9"}, 2)}));
    checkLost(c.sync(missing), "f3", "sets[0].edges[0]");

    // The second set names the missing edge: the field says which set.
    Json second = boxDocument(Json::array({chamferStep("f3", {"f2:end:l1"}, 2)}));
    second["timeline"].back()["sets"].push_back(Json{{"edges", Json::array({edgeRef("f2:end:l9")})}, {"kind", "equal"}, {"distance", mm(1)}});
    checkLost(c.sync(second), "f3", "sets[1].edges[0]");

    // A strip cut away along the edge l1 (x -5..65, y -5..5): the edge is gone with it, and the new edge at y = 5 is not taken in its place.
    Json cutAway = boxDocument(Json::array({cutSketch("f7", "bm", -5, -5, 65, 5), postCut("f7", "f8"), chamferStep("f3", {"f2:end:l1"}, 2)}));
    const Reply gone = c.sync(cutAway);
    INFO(gone.header.dump());
    checkLost(gone, "f3", "sets[0].edges[0]");
    CHECK(volumeOf(gone, "b1") == doctest::Approx(60.0 * 35.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("chamfer naming: a step that stood on a chamfer face is reference_lost when that edge is not chamfered any more") {
    Client c;
    Json doc = boxDocument(Json::array({chamferStep("f3", {"f2:end:l1", "f2:end:l3"}, 2), wallSketch("f4", "f3:chamfer:f2:end:l3")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f4");
    stepOf(doc, "f3")["sets"][0]["edges"] = Json::array({edgeRef("f2:end:l1")});
    const Reply after = c.sync(doc);
    CHECK(stateOf(after, "f3") == "ok");
    checkLost(after, "f4", "plane.face");
    CHECK(faceNames(after, "b1").count("f3:chamfer:f2:end:l1") == 1);
}

TEST_CASE("chamfer naming: a rebuild gives the same bytes, in a fresh engine and from the cache") {
    const Json doc = boxDocument(Json::array({chamferStep("f3", {"f2:end:l2", "f2:end:l3", "f2:lateral:p3"}, 2), wallSketch("f4", "f3:chamfer:f2:end:l2")}));
    Client a;
    const Reply first = a.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Reply cached = a.sync(doc);
    CHECK(cached.payload == first.payload);
    CHECK(meshKeyOf(cached, "b1") == meshKeyOf(first, "b1"));
    Client b;
    const Reply fresh = b.sync(doc);
    CHECK(fresh.payload == first.payload);
    CHECK(meshKeyOf(fresh, "b1") == meshKeyOf(first, "b1"));
    CHECK(faceNames(fresh, "b1") == faceNames(first, "b1"));
}

TEST_CASE("chamfer naming: the box before the chamfer keeps its key, a chamfer step beside it changes nothing of an extrusion of earlier versions") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
    // With a chamfer the body is another one (its mesh key differs), but the extrusion step f2 before it is the cached step it was.
    const Reply chamfered = c.sync(boxDocument(Json::array({chamferStep("f3", {"f2:end:l1"}, 2)})));
    CHECK(stepResult(chamfered, "f2")["cached"] == true);
    CHECK(meshKeyOf(chamfered, "b1") != meshKeyOf(plain, "b1"));
    CHECK(volumeOf(chamfered, "b1") < kBox);
}
