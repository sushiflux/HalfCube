// The naming rules for the align step: a step that stands on a face of an aligned body or of its copy keeps it when a value before
// it changes (survives); an aligned-to face that was cut in two before the step is found as its one piece or reported reference_ambiguous (pieces); a
// face that is gone is reference_lost at the field that names it and never replaced by another one (loss); a copy's names do not depend on what else the
// step moves (5.3 item 5); and an align leaves the mesh keys of the bodies it does not touch as they were (byte-identical keys).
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

Json faceOf(const char* body, const std::string& face) { return {{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}}; }

Json alignStep(const std::string& id, const Json& objects, const Json& from, const Json& to, bool copy = false) {
    return {{"id", id}, {"type", "align"}, {"name", id}, {"component", "root"}, {"objects", objects}, {"from", from}, {"to", to}, {"flip", false}, {"copy", copy}};
}

// The second body b2 (20 x 10 x 10 at the origin, f3 and f4).
Json secondBody() { return Json::array({sketchStep("f3", suffixed(rectangle(20, 10), "a")), profileExtrude("f4", "f3", "l1a,l2a,l3a,l4a", 10, "newBody", "b2")}); }

// b1, b2, then the given steps.
Json twoBodies(const Json& steps = Json::array(), const Json& extraBodies = Json::array()) {
    Json all = secondBody();
    for (const auto& s : steps) all.push_back(s);
    Json bodies = Json::array({body("b2", "f4")});
    for (const auto& b : extraBodies) bodies.push_back(b);
    return boxDocument(all, bodies);
}

// The step f5: b2's bottom onto the top of b1 (b2 only moves up by 10).
Json standOn(bool copy = false, const std::string& to = "f2:end") { return alignStep("f5", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", to), copy); }

// A step on a face of b2 (or of its copy): pushed 2 mm out of it.
Json onFace(const std::string& id, const std::string& body, const std::string& face) { return faceExtrude(id, body, face, 2, "join", body); }

// The groove x 25..35, z 5..15 across the whole of b1 (on the xz plane, cut through y): its top face f2:end is in two pieces. Steps f5 and f6.
Json grooveSteps() {
    Json slot = profileExtrude("f6", "f5", region("b"), 100, "cut", "b1");
    slot["extent"] = "symmetric";
    return Json::array({sketchStep("f5", block("b", 25, 5, 35, 15), "xz"), slot});
}

} // namespace

TEST_CASE("align naming: a step on a face of the aligned body survives a change of the target and of the dimensions before it; every name stays") {
    Client c;
    const Reply plain = c.sync(twoBodies());
    Json doc = twoBodies(Json::array({standOn(), onFace("f6", "b2", "f4:side:l2a")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f6");
    CHECK(volumeOf(before, "b2") == doctest::Approx(20.0 * 10.0 * 10.0 + 2.0 * 10.0 * 10.0).epsilon(1e-9));
    const Reply onlyAligned = c.sync(twoBodies(Json::array({standOn()})));
    CHECK(faceNames(onlyAligned, "b2") == faceNames(plain, "b2"));
    CHECK(edgeNames(onlyAligned, "b2") == edgeNames(plain, "b2"));
    CHECK(vertexNames(onlyAligned, "b2") == vertexNames(plain, "b2"));

    // The target box deeper: b2 stands higher and the step still stands on its face.
    stepOf(doc, "f2")["distance"] = mm(25);
    const Reply deeper = c.sync(doc);
    checkResolved(deeper, "f6");
    CHECK(facePlaneOf(deeper, "b2", "f4:start").point.Z() == doctest::Approx(25.0));

    // Another target face of the same body: the names of b2 stay.
    stepOf(doc, "f5")["to"] = faceOf("b1", "f2:start");
    checkResolved(c.sync(doc), "f6");
}

TEST_CASE("align naming: a step on a face of the copy survives a change before it; the copy's names are the source's with the step's word") {
    Client c;
    Json doc = twoBodies(Json::array({standOn(true), onFace("f6", "b3", "f4:side:l2a@f5")}), Json::array({body("b3", "f5")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f6");
    CHECK(volumeOf(before, "b3") == doctest::Approx(20.0 * 10.0 * 10.0 + 2.0 * 10.0 * 10.0).epsilon(1e-9));
    CHECK(volumeOf(before, "b2") == doctest::Approx(20.0 * 10.0 * 10.0).epsilon(1e-9));
    stepOf(doc, "f2")["distance"] = mm(25);
    checkResolved(c.sync(doc), "f6");
    stepOf(doc, "f4")["distance"] = mm(15);
    const Reply taller = c.sync(doc);
    checkResolved(taller, "f6");
    CHECK(volumeOf(taller, "b3") == doctest::Approx(20.0 * 10.0 * 15.0 + 2.0 * 10.0 * 15.0).epsilon(1e-9));
}

TEST_CASE("align naming: a copy's names do not depend on what else the step moves") {
    Client c;
    // f5 copies b2 and b1 as b3 and b4 onto the plane of b2's own bottom (no motion for b2: it is there) - or only b1 as b3; the step f6 stands on the copy of b1.
    const auto doc = [&](const Json& objects, const Json& listed, const char* on) {
        return twoBodies(Json::array({alignStep("f5", objects, faceOf("b1", "f2:start"), faceOf("b2", "f4:start"), true), onFace("f6", on, "f2:side:l2@f5")}), listed);
    };
    const Json both = Json::array({body("b3", "f5"), body("b4", "f5")});
    const Reply two = c.sync(doc(Json::array({"b2", "b1"}), both, "b4"));
    REQUIRE(stateOf(two, "f5") == "ok");
    checkResolved(two, "f6");
    CHECK(faceNames(two, "b3").count("f4:end@f5") == 1);
    CHECK(faceNames(two, "b4").count("f2:end@f5") == 1);

    const Reply alone = c.sync(doc(Json::array({"b1"}), Json::array({body("b3", "f5")}), "b3"));
    REQUIRE(stateOf(alone, "f5") == "ok");
    checkResolved(alone, "f6");
    CHECK(faceNames(alone, "b3").count("f2:end@f5") == 1);
}

TEST_CASE("align naming: a target face cut in two before the step gives its pieces by position, the whole name is ambiguous; a gone face is lost") {
    Client c;
    // b2's bottom onto the top of b1, which the groove cut in two pieces (they lie in one plane, so either piece gives the same place).
    const auto doc = [&](const std::string& to) {
        Json all = grooveSteps();
        for (const auto& s : secondBody()) all.push_back(s);
        // The ids f3 and f4 of the second body would clash with nothing: the groove uses f5 and f6, the align f7.
        all.push_back(alignStep("f7", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", to)));
        return boxDocument(all, Json::array({body("b2", "f4")}));
    };
    const Reply whole = c.sync(doc("f2:end"));
    REQUIRE(stateOf(whole, "f6") == "ok");
    checkLost(whole, "f7", "to", "reference_ambiguous");

    const Reply piece = c.sync(doc("f2:end#2"));
    checkResolved(piece, "f7");
    REQUIRE(stateOf(piece, "f7") == "ok");
    // The piece lies in the plane z = 10: b2 stands on it.
    CHECK(facePlaneOf(piece, "b2", "f4:start").point.Z() == doctest::Approx(10.0));

    // A face that is gone: the slab x 55..75 cut through the whole height takes the face x = 60 away; aligning onto it is lost, never onto another face.
    Json slab = profileExtrude("f6", "f5", region("b"), 30, "cut", "b1");
    slab["extent"] = "symmetric";
    Json all = Json::array({sketchStep("f5", block("b", 55, -5, 75, 45)), slab});
    for (const auto& s : secondBody()) all.push_back(s);
    all.push_back(alignStep("f7", Json::array({"b2"}), faceOf("b2", "f4:start"), faceOf("b1", "f2:side:l2")));
    const Reply gone = c.sync(boxDocument(all, Json::array({body("b2", "f4")})));
    REQUIRE(stateOf(gone, "f6") == "ok");
    checkLost(gone, "f7", "to");
}

TEST_CASE("align naming: an align leaves the mesh keys of the bodies it does not touch as they were, and the cached answer is the same") {
    Client c;
    const Reply plain = c.sync(twoBodies());
    const Json aligned = twoBodies(Json::array({standOn()}));
    const Reply r = c.sync(aligned);
    REQUIRE(stateOf(r, "f5") == "ok");
    CHECK(meshKeyOf(r, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(r, "b2") != meshKeyOf(plain, "b2"));
    checkMeshKey(aligned, "b1", meshKeyOf(plain, "b1"));

    const Json copied = twoBodies(Json::array({standOn(true)}), Json::array({body("b3", "f5")}));
    const Reply withCopy = c.sync(copied);
    REQUIRE(stateOf(withCopy, "f5") == "ok");
    CHECK(meshKeyOf(withCopy, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(withCopy, "b2") == meshKeyOf(plain, "b2"));
    checkMeshKey(copied, "b2", meshKeyOf(plain, "b2"));
}
