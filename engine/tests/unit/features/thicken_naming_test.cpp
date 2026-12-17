// The naming rules for the thicken step: a step that stands on a face of the thickened solid keeps it when a
// value before it changes (survives), takes the piece it names or reports reference_ambiguous when the source face was cut in two
// (pieces), reports reference_lost when the face is gone and never takes another (loss), and the thicken step leaves the key of an
// extrusion of an older document as it was. naming_regression_test.cpp stays as it is.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json thickenStep(const std::string& id, const std::vector<std::string>& faces, double thickness, const std::string& side, const std::string& operation = "newBody",
                 const std::string& body = "b2") {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back({{"body", "b1"}, {"face", f}});
    return Json{{"id", id}, {"type", "thicken"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"thickness", mm(thickness)}, {"side", side},
                {"operation", operation}, {"body", body}};
}

// b1 = 60 x 40 x 10 (f2); the steps; b2 is the thickened solid of f3.
Json withB2(const Json& steps) { return boxDocument(steps, Json::array({body("b2", "f3")})); }

// A post across the box: x 20..30, y -5..45, cut through its whole height (a rectangle with every corner fixed; region "bm1,bm2,bm3,bm4").
Json postSketch(const std::string& id) {
    Json s{{"points", Json::array({point("bq1", 20, -5), point("bq2", 30, -5), point("bq3", 30, 45), point("bq4", 20, 45)})},
           {"lines", Json::array({line("bm1", "bq1", "bq2"), line("bm2", "bq2", "bq3"), line("bm3", "bq3", "bq4"), line("bm4", "bq4", "bq1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"bq1", "bq2", "bq3", "bq4"}) s["constraints"].push_back(constraint("kb" + std::to_string(++k), "fix", {p}));
    return sketchStep(id, s, "xy");
}

constexpr double kBox = 60.0 * 40.0 * 10.0;

} // namespace

TEST_CASE("thicken naming: a step on the offset face survives a change of the thickness, the side and the box") {
    Client c;
    Json doc = withB2(Json::array({thickenStep("f3", {"f2:end"}, 5, "outside"), faceExtrude("f4", "b2", "f3:offset:f2:end", 5, "join", "b2")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f4");
    CHECK(volumeOf(before, "b2") == doctest::Approx(60.0 * 40.0 * 5.0 + 60.0 * 40.0 * 5.0).epsilon(1e-9));

    // A thicker layer: the offset face is higher, the step follows it.
    stepOf(doc, "f3")["thickness"] = mm(8);
    const Reply thicker = c.sync(doc);
    REQUIRE(thicker.header["outcome"] == "ok");
    checkResolved(thicker, "f4");
    CHECK(volumeOf(thicker, "b2") == doctest::Approx(60.0 * 40.0 * (8.0 + 5.0)).epsilon(1e-9));
    CHECK(facePlaneOf(thicker, "b2", "f4:end").point.Z() == doctest::Approx(10.0 + 8.0 + 5.0));

    // The box changes (its height): the source face moves, the names stay.
    stepOf(doc, "f2")["distance"] = mm(14);
    const Reply higher = c.sync(doc);
    REQUIRE(higher.header["outcome"] == "ok");
    checkResolved(higher, "f4");
    CHECK(facePlaneOf(higher, "b2", "f4:end").point.Z() == doctest::Approx(14.0 + 8.0 + 5.0));

    // The side: inside puts the layer into the box; the offset face is its lower side, and it is still the one named offset.
    // (without the extrusion on the offset face: it joins onto that face, which is then inside the body)
    Json insideDoc = withB2(Json::array({thickenStep("f3", {"f2:end"}, 8, "inside")}));
    stepOf(insideDoc, "f2")["distance"] = mm(14);
    const Reply inside = c.sync(insideDoc);
    REQUIRE(inside.header["outcome"] == "ok");
    CHECK(faceNames(inside, "b2").count("f3:offset:f2:end") == 1);
    CHECK(facePlaneOf(inside, "b2", "f3:offset:f2:end").point.Z() == doctest::Approx(14.0 - 8.0));
}

TEST_CASE("thicken naming: a sketch on a wall of the thickened solid survives, the wall carries the name of the edge it grows from") {
    Client c;
    Json disc1 = disc("1", 10, 5, 2);
    // The wall looks along -Y, so the sketch axes are given with +Z up (the helper's +Y lies in the plane of this face).
    Json wallSketch = faceSketchStep("f4", "b2", "f3:wall:f2:end:l1", disc1);
    wallSketch["plane"]["up"] = Json{{"x", 0.0}, {"y", 0.0}, {"z", 1.0}};
    Json doc = withB2(Json::array({thickenStep("f3", {"f2:end"}, 5, "outside"), wallSketch}));
    const Reply before = c.sync(doc);
    INFO(before.header.dump());
    REQUIRE(before.header["outcome"] == "ok");
    INFO(stepResult(before, "f4").dump());
    CHECK(faceNames(before, "b2").count("f3:wall:f2:end:l1") == 1);
    checkResolved(before, "f4");
    stepOf(doc, "f3")["thickness"] = mm(3);
    const Reply thinner = c.sync(doc);
    checkResolved(thinner, "f4");
    stepOf(doc, "f2")["distance"] = mm(20);
    const Reply taller = c.sync(doc);
    checkResolved(taller, "f4");
}

TEST_CASE("thicken naming: a source face cut in two is thickened as a whole, the offset pieces come by position, the whole name is ambiguous") {
    Client c;
    const Json single = withB2(Json::array({thickenStep("f3", {"f2:end"}, 5, "outside"), faceExtrude("f4", "b2", "f3:offset:f2:end", 5, "join", "b2")}));
    const Reply whole = c.sync(single);
    REQUIRE(whole.header["outcome"] == "ok");
    checkResolved(whole, "f4");

    // The same, with a post cut through the box before the thicken: the top is two faces f2:end#1 (x < 20) and f2:end#2 (x > 30).
    Json split = boxDocument(Json::array({postSketch("f7"), profileExtrude("f8", "f7", "bm1,bm2,bm3,bm4", 10, "cut", "b1"),
                                          thickenStep("f3", {"f2:end"}, 5, "outside"), faceExtrude("f4", "b2", "f3:offset:f2:end", 5, "join", "b2")}),
                             Json::array({body("b2", "f3")}));
    const Reply cut = c.sync(split);
    INFO(cut.header.dump());
    // The whole answer is an error because f4 stands on the whole name, which is ambiguous now; f3 itself is fine.
    REQUIRE(cut.header["outcome"] == "error");
    // The name of the whole face reaches both pieces (a set of faces): 20 x 40 and 30 x 40 mm, 5 mm thick, two solids.
    CHECK(stateOf(cut, "f3") == "ok");
    CHECK(stepResult(cut, "f3")["check"]["solids"] == 2);
    CHECK(volumeOf(cut, "b2") == doctest::Approx((20.0 * 40.0 + 30.0 * 40.0) * 5.0).epsilon(1e-9));
    const auto faces = faceNames(cut, "b2");
    CHECK(faces.count("f3:offset:f2:end#1") == 1);
    CHECK(faces.count("f3:offset:f2:end#2") == 1);
    CHECK(faces.count("f3:base:f2:end#1") == 1);
    // The reference to the whole offset face is ambiguous now and names its pieces; nothing is picked.
    CHECK(stateOf(cut, "f4") == "error");
    checkLost(cut, "f4", "face", "reference_ambiguous");
    const Json& problem = stepResult(cut, "f4")["problem"];
    REQUIRE(problem["reference"].contains("pieces"));
    CHECK(problem["reference"]["pieces"].size() == 2);

    // A reference to one piece by its name keeps working (here a sketch on it).
    split["timeline"].back() = faceSketchStep("f4", "b2", "f3:offset:f2:end#1", disc("1", 10, 20, 2));
    const Reply piece = c.sync(split);
    checkResolved(piece, "f4");
    CHECK(volumeOf(piece, "b2") == doctest::Approx((20.0 * 40.0 + 30.0 * 40.0) * 5.0).epsilon(1e-9));
}

TEST_CASE("thicken naming: a face that is no longer thickened is reference_lost for the step that stood on it, never replaced by the other") {
    Client c;
    Json doc = withB2(Json::array({thickenStep("f3", {"f2:end", "f2:start"}, 5, "outside"), faceSketchStep("f4", "b2", "f3:offset:f2:start", disc("1", 10, 5, 2))}));
    const Reply before = c.sync(doc);
    INFO(before.header.dump());
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f4");
    // Only the top is thickened now: f3:offset:f2:start does not exist; the top's own offset face is not taken in its place.
    stepOf(doc, "f3")["faces"] = Json::array({{{"body", "b1"}, {"face", "f2:end"}}});
    const Reply after = c.sync(doc);
    CHECK(stateOf(after, "f3") == "ok");
    checkLost(after, "f4", "plane.face");
    CHECK(faceNames(after, "b2").count("f3:offset:f2:end") == 1);
}

TEST_CASE("thicken naming: the thickened source face itself is lost when its name is gone") {
    Client c;
    Json doc = withB2(Json::array({thickenStep("f3", {"f2:end"}, 5, "outside")}));
    stepOf(doc, "f3")["faces"][0]["face"] = "f2:end#3";
    const Reply r = c.sync(doc);
    checkLost(r, "f3", "faces[0]");
}

TEST_CASE("thicken naming: a thicken beside an extrusion leaves its key as it was") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply with = c.sync(withB2(Json::array({thickenStep("f3", {"f2:end"}, 5, "outside")})));
    // The same mesh key for b1 with a thickened body beside it, and the recorded one of the extrusion itself (the key text of
    // features/extrude.cpp, hashed): it never changes for a document of an earlier version.
    CHECK(meshKeyOf(with, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}
