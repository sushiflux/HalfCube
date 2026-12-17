// The naming rules for the mirror step: a step that stands on a face of a mirror image keeps it when a value before it
// changes (survives), finds the one piece it names or reports reference_ambiguous when that face was cut in two (pieces), reports
// reference_lost when the face is gone and never takes another one (loss), the name of an image does not depend on what else the step
// mirrors (the copy word is the step's, not a position), and a mirror leaves the mesh keys of extrusions as they were
// (byte-identical keys; naming_regression_test.cpp stays unchanged).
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

Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }

// The step f3: b1 mirrored at the plane x = 0 as the new body b2 (x -60..0).
Json mirrorStep(const Json& plane = originPlane("yz")) {
    return {{"id", "f3"}, {"type", "mirror"}, {"name", "f3"}, {"component", "root"}, {"source", "bodies"}, {"objects", Json::array({"b1"})},
            {"plane", plane}, {"operation", "newBody"}, {"body", "b2"}};
}

// b1 (60 x 40 x 10), its image b2 (f3), then the given steps.
Json imageDocument(const Json& steps = Json::array(), const Json& plane = originPlane("yz")) {
    Json all = Json::array({mirrorStep(plane)});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f3")}));
}

// A step on a face of the image b2: pushed 2 mm out of it.
Json onFace(const std::string& id, const std::string& face) { return faceExtrude(id, "b2", face, 2, "join", "b2"); }

} // namespace

TEST_CASE("mirror naming: a step on a face of the image survives a change of the box, of the plane and of the dimension before it") {
    Client c;
    Json doc = imageDocument(Json::array({onFace("f4", "f2:side:l2@f3.m")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f4");
    // The face stands where the mirror put it (x = -60) and the step pushed it 2 mm further out.
    CHECK(volumeOf(before, "b2") == doctest::Approx(60.0 * 40.0 * 10.0 + 2.0 * 40.0 * 10.0).epsilon(1e-9));

    stepOf(doc, "f2")["distance"] = mm(20);
    checkResolved(c.sync(doc), "f4");

    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"]["value"] = 80.0;
    const Reply wider = c.sync(doc);
    checkResolved(wider, "f4");
    CHECK(volumeOf(wider, "b2") == doctest::Approx(80.0 * 40.0 * 20.0 + 2.0 * 40.0 * 20.0).epsilon(1e-9));

    // Another plane (x = 10 instead of 0): the image moves, the name stays.
    Json shifted = imageDocument(Json::array({onFace("f4", "f2:side:l2@f3.m")}), {{"kind", "construction"}, {"step", "f9"}});
    // Not an initializer list in the call: insert(pos, {..}) would insert each pair as an element of its own.
    const Json offsetPlane = {{"id", "f9"}, {"type", "constructionPlane"}, {"name", "f9"}, {"component", "root"}, {"visible", true},
                              {"definition", {{"kind", "offset"}, {"plane", originPlane("yz")}, {"distance", mm(10)}}}};
    shifted["timeline"].insert(shifted["timeline"].begin() + 2, offsetPlane);
    const Reply moved = c.sync(shifted);
    checkResolved(moved, "f4");
    CHECK(facePlaneOf(moved, "b2", "f2:end@f3.m").point.Z() == doctest::Approx(10.0));
}

TEST_CASE("mirror naming: an image's names do not depend on what else the step mirrors") {
    Client c;
    // f4 mirrors b1 and b2 about xz as b3 and b4 (the second object's image carries both words); the step f5 stands on the image of the image.
    const std::string face = "f2:side:l2@f3.m@f4.m";
    const auto doc = [&](const Json& objects, const Json& listed, const char* on) {
        Json four{{"id", "f4"}, {"type", "mirror"}, {"name", "f4"}, {"component", "root"}, {"source", "bodies"}, {"objects", objects},
                  {"plane", originPlane("xz")}, {"operation", "newBody"}, {"body", "b3"}};
        return boxDocument(Json::array({mirrorStep(), four, faceExtrude("f5", on, face, 2, "join", on)}), listed);
    };
    const Json both = Json::array({body("b2", "f3"), body("b3", "f4"), body("b4", "f4")});
    const Reply two = c.sync(doc(Json::array({"b1", "b2"}), both, "b4"));
    REQUIRE(stateOf(two, "f4") == "ok");
    checkResolved(two, "f5");
    // The step f5 pushed that face out: it is the base of the new part and no face of the body any more; the top of the same image stays.
    CHECK(faceNames(two, "b4").count(face) == 0);
    CHECK(faceNames(two, "b4").count("f2:end@f3.m@f4.m") == 1);

    // Only b2 mirrored: its image is now the first (and only) new body, with the same names.
    const Json one = Json::array({body("b2", "f3"), body("b3", "f4")});
    const Reply alone = c.sync(doc(Json::array({"b2"}), one, "b3"));
    REQUIRE(stateOf(alone, "f4") == "ok");
    checkResolved(alone, "f5");
    CHECK(faceNames(alone, "b3").count(face) == 0);
    CHECK(faceNames(alone, "b3").count("f2:end@f3.m@f4.m") == 1);
}

TEST_CASE("mirror naming: a face of the image cut in two gives its pieces by position, the whole name is ambiguous") {
    Client c;
    // A groove x -35..-25, z 5..15 across the image (x -60..0, y 0..40, z 0..10), drawn on the xz plane and cut through the whole depth in y:
    // the top face f2:end@f3.m is in two pieces and the body stays in one (it is connected below the groove).
    Json slot = profileExtrude("f6", "f5", region("b"), 100, "cut", "b2");
    slot["extent"] = "symmetric";
    const Json cut = Json::array({sketchStep("f5", block("b", -35, 5, -25, 15), "xz"), slot});
    // (checked below: the groove takes 10 x 40 x 5 mm out)
    Json whole = cut;
    whole.push_back(onFace("f7", "f2:end@f3.m"));
    const Reply ambiguous = c.sync(imageDocument(whole));
    REQUIRE(stateOf(ambiguous, "f6") == "ok");
    CHECK(volumeOf(ambiguous, "b2") == doctest::Approx(60.0 * 40.0 * 10.0 - 10.0 * 40.0 * 5.0).epsilon(1e-9));
    checkLost(ambiguous, "f7", "face", "reference_ambiguous");

    Json piece = cut;
    piece.push_back(onFace("f7", "f2:end@f3.m#1"));
    const Reply one = c.sync(imageDocument(piece));
    checkResolved(one, "f7");
    CHECK(faceNames(one, "b2").count("f2:end@f3.m#1") == 0);  // the step pushed that piece out: it is the base of the new part, not a face any more
}

TEST_CASE("mirror naming: a face of the image that is gone is reference_lost, never another one") {
    Client c;
    // The slab x -70..-30 cut through the whole image height takes the face x = -60 (f2:side:l2@f3.m) away; the others stay.
    Json slab = profileExtrude("f6", "f5", region("b"), 30, "cut", "b2");
    slab["extent"] = "symmetric";
    const Json cut = Json::array({sketchStep("f5", block("b", -70, -5, -30, 45)), slab});
    Json lost = cut;
    lost.push_back(onFace("f7", "f2:side:l2@f3.m"));
    const Reply r = c.sync(imageDocument(lost));
    REQUIRE(stateOf(r, "f6") == "ok");
    checkLost(r, "f7", "face");
    CHECK(faceNames(r, "b2").count("f2:side:l4@f3.m") == 1);

    // The mirror left out of the document altogether: the face is not there and the step that stood on it says so.
    const Reply none = c.sync(boxDocument(Json::array({faceExtrude("f4", "b1", "f2:side:l2@f3.m", 2, "join", "b1")})));
    checkLost(none, "f4", "face");
}

TEST_CASE("mirror naming: two mirrors of the same body keep their images apart by the step's word") {
    Client c;
    // b1 mirrored at x = 0 by f3 and at y = 0 by f4 as two bodies: the same source name carries two different words.
    Json four{{"id", "f4"}, {"type", "mirror"}, {"name", "f4"}, {"component", "root"}, {"source", "bodies"}, {"objects", Json::array({"b1"})},
              {"plane", originPlane("xz")}, {"operation", "newBody"}, {"body", "b3"}};
    const Reply r = c.sync(boxDocument(Json::array({mirrorStep(), four}), Json::array({body("b2", "f3"), body("b3", "f4")})));
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(faceNames(r, "b2").count("f2:end@f3.m") == 1);
    CHECK(faceNames(r, "b3").count("f2:end@f4.m") == 1);
    CHECK(faceNames(r, "b3").count("f2:end@f3.m") == 0);

    // Both joined into the one body: one body holds the images of two steps, each name once.
    Json joinThree = mirrorStep();
    joinThree["operation"] = "join";
    joinThree["body"] = "b1";
    Json joinFour = four;
    joinFour["operation"] = "join";
    joinFour["body"] = "b1";
    const Reply both = c.sync(boxDocument(Json::array({joinThree, joinFour})));
    REQUIRE(stateOf(both, "f3") == "ok");
    REQUIRE(stateOf(both, "f4") == "ok");
    CHECK(volumeOf(both, "b1") == doctest::Approx(4.0 * 60.0 * 40.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("mirror naming: a mirror leaves the key of an extrusion of an older document as it was") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply with = c.sync(imageDocument());
    REQUIRE(stateOf(with, "f3") == "ok");
    CHECK(meshKeyOf(with, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}
