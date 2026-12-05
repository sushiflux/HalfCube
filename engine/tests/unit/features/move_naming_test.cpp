// The naming rules for the move step: a step that stands on a face of a moved body (in place) or of a copy keeps it when a value
// before it changes (survives), finds the one piece it names or reports reference_ambiguous when that face was cut in two before the move (pieces),
// reports reference_lost when the face is gone and never takes another one (loss), the name of a copy does not depend on what else the step moves (5.3
// item 5: the copy word is the step's, not a position), a move leaves the mesh keys of the bodies it does not touch as they were (byte-identical keys;
// naming_regression_test.cpp stays unchanged), and a corner named before a move is the same corner after it.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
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

Json originPoint() { return {{"kind", "originPoint"}}; }
Json originAxis(const char* a) { return {{"kind", "originAxis"}, {"axis", a}}; }
Json cornerRef(const std::string& name) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", name}}}}; }

Json translate(double x, double y, double z) {
    return {{"kind", "translate"}, {"vector", {{"x", mm(x)}, {"y", mm(y)}, {"z", mm(z)}}}};
}

// The step f3: b1 moved (or copied as b2 when `copy`).
Json moveStep(const Json& transform = translate(100, 0, 0), bool copy = false, const Json& objects = Json::array({"b1"})) {
    return {{"id", "f3"}, {"type", "move"}, {"name", "f3"}, {"component", "root"}, {"objects", objects}, {"transform", transform}, {"copy", copy}};
}

// b1 (60 x 40 x 10), the move f3, then the given steps. With copy b2 is the copy.
Json movedDocument(const Json& steps = Json::array(), bool copy = false, const Json& transform = translate(100, 0, 0)) {
    Json all = Json::array({moveStep(transform, copy)});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, copy ? Json::array({body("b2", "f3")}) : Json::array());
}

// A step on a face of the moved body (or of the copy): pushed 2 mm out of it.
Json onFace(const std::string& id, const std::string& body, const std::string& face) { return faceExtrude(id, body, face, 2, "join", body); }

// The groove x 25..35, z 5..15 across the whole body (drawn on the xz plane, cut through y), before the move: the top face f2:end is in two pieces.
Json grooveSteps() {
    Json slot = profileExtrude("f5", "f4", region("b"), 100, "cut", "b1");
    slot["extent"] = "symmetric";
    return Json::array({sketchStep("f4", block("b", 25, 5, 35, 15), "xz"), slot});
}

// The same steps with the ids the document needs when they come before the move (the move is f6 then): see groovedDocument.
Json groovedDocument(const Json& after, bool copy = false) {
    Json all = Json::array();
    for (const auto& s : grooveSteps()) all.push_back(s);
    Json mv = moveStep(translate(100, 0, 0), copy);
    mv["id"] = "f6";
    mv["name"] = "f6";
    all.push_back(mv);
    for (const auto& s : after) all.push_back(s);
    return boxDocument(all, copy ? Json::array({body("b2", "f6")}) : Json::array());
}

} // namespace

TEST_CASE("move naming: a step on a face of the moved body survives a change of the box, of the vector and of the dimension before it; every name stays") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    Json doc = movedDocument(Json::array({onFace("f4", "b1", "f2:side:l2")}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f4");
    // The face stands where the move put it (x = 160) and the step pushed it 2 mm further out.
    CHECK(volumeOf(before, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 + 2.0 * 40.0 * 10.0).epsilon(1e-9));
    // An in-place move keeps every name the body had.
    const Reply onlyMoved = c.sync(movedDocument());
    CHECK(faceNames(onlyMoved, "b1") == faceNames(plain, "b1"));
    CHECK(edgeNames(onlyMoved, "b1") == edgeNames(plain, "b1"));
    CHECK(vertexNames(onlyMoved, "b1") == vertexNames(plain, "b1"));

    stepOf(doc, "f2")["distance"] = mm(20);
    checkResolved(c.sync(doc), "f4");

    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"]["value"] = 80.0;
    const Reply wider = c.sync(doc);
    checkResolved(wider, "f4");
    CHECK(volumeOf(wider, "b1") == doctest::Approx(80.0 * 40.0 * 20.0 + 2.0 * 40.0 * 20.0).epsilon(1e-9));

    // Another vector, another kind of motion: the names stay.
    stepOf(doc, "f3")["transform"] = translate(-30, 12, 5);
    checkResolved(c.sync(doc), "f4");
    stepOf(doc, "f3")["transform"] = {{"kind", "rotate"}, {"axis", originAxis("z")}, {"angle", {{"value", 90.0}, {"unit", "deg"}}}};
    const Reply turned = c.sync(doc);
    checkResolved(turned, "f4");
    CHECK(volumeOf(turned, "b1") == doctest::Approx(80.0 * 40.0 * 20.0 + 2.0 * 40.0 * 20.0).epsilon(1e-9));
}

TEST_CASE("move naming: a step on a face of the copy survives a change before it; the copy's names are the source's with the step's word") {
    Client c;
    Json doc = movedDocument(Json::array({onFace("f4", "b2", "f2:side:l2@f3")}), true);
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f4");
    CHECK(volumeOf(before, "b2") == doctest::Approx(60.0 * 40.0 * 10.0 + 2.0 * 40.0 * 10.0).epsilon(1e-9));
    // The source is untouched.
    CHECK(volumeOf(before, "b1") == doctest::Approx(60.0 * 40.0 * 10.0).epsilon(1e-9));

    stepOf(doc, "f2")["distance"] = mm(20);
    const Reply deeper = c.sync(doc);
    checkResolved(deeper, "f4");
    CHECK(volumeOf(deeper, "b2") == doctest::Approx(60.0 * 40.0 * 20.0 + 2.0 * 40.0 * 20.0).epsilon(1e-9));

    // Another motion of the copy: the name stays.
    stepOf(doc, "f3")["transform"] = {{"kind", "rotate"}, {"axis", originAxis("x")}, {"angle", {{"value", 180.0}, {"unit", "deg"}}}};
    checkResolved(c.sync(doc), "f4");
}

TEST_CASE("move naming: a copy's names do not depend on what else the step moves") {
    Client c;
    // b2 (20 x 10 x 10, f3 and f4); f5 copies b2 and b1 as b3 and b4 - or only b1 as b3. The copy of b1 carries the same names in both; the step f6 stands on it.
    const Json second = sketchStep("f3", suffixed(rectangle(20, 10), "a"));
    const Json extrude = profileExtrude("f4", "f3", "l1a,l2a,l3a,l4a", 10, "newBody", "b2");
    const auto doc = [&](const Json& objects, const Json& listed, const char* on) {
        Json mv{{"id", "f5"}, {"type", "move"}, {"name", "f5"}, {"component", "root"}, {"objects", objects}, {"transform", translate(0, 0, 100)}, {"copy", true}};
        return boxDocument(Json::array({second, extrude, mv, onFace("f6", on, "f2:side:l2@f5")}), listed);
    };
    const Json both = Json::array({body("b2", "f4"), body("b3", "f5"), body("b4", "f5")});
    const Reply two = c.sync(doc(Json::array({"b2", "b1"}), both, "b4"));
    REQUIRE(stateOf(two, "f5") == "ok");
    checkResolved(two, "f6");
    CHECK(faceNames(two, "b4").count("f2:end@f5") == 1);
    CHECK(faceNames(two, "b3").count("f4:end@f5") == 1);

    const Json one = Json::array({body("b2", "f4"), body("b3", "f5")});
    const Reply alone = c.sync(doc(Json::array({"b1"}), one, "b3"));
    REQUIRE(stateOf(alone, "f5") == "ok");
    checkResolved(alone, "f6");
    CHECK(faceNames(alone, "b3").count("f2:end@f5") == 1);
    // The same set of names for the copy of b1 whether it is the first or the second copy.
    CHECK(faceNames(alone, "b3").size() == faceNames(two, "b4").size());
}

TEST_CASE("move naming: a face cut in two before the move gives its pieces by position, the whole name is ambiguous - in place and in the copy") {
    Client c;
    // The groove x 25..35, z 5..15 through the whole depth in y takes 10 x 40 x 5 mm out of the body, which stays in one piece below it.
    Json whole = Json::array({onFace("f7", "b1", "f2:end")});
    const Reply ambiguous = c.sync(groovedDocument(whole));
    REQUIRE(stateOf(ambiguous, "f5") == "ok");
    CHECK(volumeOf(ambiguous, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 - 10.0 * 40.0 * 5.0).epsilon(1e-9));
    REQUIRE(stateOf(ambiguous, "f6") == "ok");
    checkLost(ambiguous, "f7", "face", "reference_ambiguous");

    // One piece: the pieces keep their numbers through the move.
    Json piece = Json::array({onFace("f7", "b1", "f2:end#1")});
    const Reply one = c.sync(groovedDocument(piece));
    checkResolved(one, "f7");
    CHECK(faceNames(one, "b1").count("f2:end#2") == 1);

    // On the copy the pieces carry the step's word after their number.
    Json onCopy = Json::array({onFace("f7", "b2", "f2:end#1@f6")});
    const Reply copy = c.sync(groovedDocument(onCopy, true));
    REQUIRE(stateOf(copy, "f6") == "ok");
    checkResolved(copy, "f7");
    CHECK(faceNames(copy, "b2").count("f2:end#2@f6") == 1);
}

TEST_CASE("move naming: a face that is gone before the move is reference_lost after it, never another face") {
    Client c;
    // The slab x 55..75 cut through the whole height takes the face x = 60 (f2:side:l2) away; the others stay.
    Json slab = profileExtrude("f5", "f4", region("b"), 30, "cut", "b1");
    slab["extent"] = "symmetric";
    Json all = Json::array({sketchStep("f4", block("b", 55, -5, 75, 45)), slab});
    Json mv = moveStep();
    mv["id"] = "f6";
    mv["name"] = "f6";
    all.push_back(mv);
    all.push_back(onFace("f7", "b1", "f2:side:l2"));
    const Reply r = c.sync(boxDocument(all));
    REQUIRE(stateOf(r, "f5") == "ok");
    REQUIRE(stateOf(r, "f6") == "ok");
    checkLost(r, "f7", "face");
    CHECK(faceNames(r, "b1").count("f2:side:l4") == 1);

    // The copy of a face that does not exist is not there either.
    Json copyAll = Json::array({sketchStep("f4", block("b", 55, -5, 75, 45)), slab});
    Json copyMove = moveStep(translate(100, 0, 0), true);
    copyMove["id"] = "f6";
    copyMove["name"] = "f6";
    copyAll.push_back(copyMove);
    copyAll.push_back(onFace("f7", "b2", "f2:side:l2@f6"));
    const Reply copy = c.sync(boxDocument(copyAll, Json::array({body("b2", "f6")})));
    REQUIRE(stateOf(copy, "f6") == "ok");
    checkLost(copy, "f7", "face");

    // A move step whose corner is gone: the step fails with reference_lost at its own field.
    const Reply cornerLost = c.sync(boxDocument(Json::array({Json{{"id", "f3"}, {"type", "move"}, {"name", "f3"}, {"component", "root"}, {"objects", Json::array({"b1"})},
                                                                  {"transform", {{"kind", "pointToPoint"}, {"from", cornerRef("f2:end:p99")}, {"to", originPoint()}}}, {"copy", false}}})));
    checkLost(cornerLost, "f3", "transform.from");
}

TEST_CASE("move naming: a corner named before a move is the same corner after it") {
    Client c;
    const Reply box = c.sync(boxDocument());
    std::string far;
    for (const Json& v : bodyResult(box, "b1")["vertices"])
        if (std::abs(v["point"]["x"].get<double>() - 60.0) < 1e-6 && std::abs(v["point"]["y"].get<double>() - 40.0) < 1e-6 && std::abs(v["point"]["z"].get<double>() - 10.0) < 1e-6)
            far = v["name"].get<std::string>();
    REQUIRE_FALSE(far.empty());
    // f3 moves the body by (100, 0, 0); f4 then moves the far corner (now at x = 160) onto the origin: the body ends at x -60..0, y -40..0, z -10..0.
    Json second{{"id", "f4"}, {"type", "move"}, {"name", "f4"}, {"component", "root"}, {"objects", Json::array({"b1"})},
                {"transform", {{"kind", "pointToPoint"}, {"from", cornerRef(far)}, {"to", originPoint()}}}, {"copy", false}};
    const Reply r = c.sync(movedDocument(Json::array({second})));
    REQUIRE(stateOf(r, "f4") == "ok");
    double lo = 1e300, hi = -1e300;
    for (const Json& v : bodyResult(r, "b1")["vertices"]) {
        lo = std::min(lo, v["point"]["x"].get<double>());
        hi = std::max(hi, v["point"]["x"].get<double>());
    }
    CHECK(lo == doctest::Approx(-60.0));
    CHECK(hi == doctest::Approx(0.0));
}

TEST_CASE("move naming: a move leaves the mesh keys of the bodies it does not touch as they were, and the cached answer is the same") {
    Client c;
    // b2 is moved, b1 is not: the mesh key of b1 is the one of the document without the move.
    const Json second = sketchStep("f3", suffixed(rectangle(20, 10), "a"));
    const Json extrude = profileExtrude("f4", "f3", "l1a,l2a,l3a,l4a", 10, "newBody", "b2");
    const Json bodies = Json::array({body("b2", "f4")});
    const Reply plain = c.sync(boxDocument(Json::array({second, extrude}), bodies));
    Json mv{{"id", "f5"}, {"type", "move"}, {"name", "f5"}, {"component", "root"}, {"objects", Json::array({"b2"})}, {"transform", translate(5, 5, 5)}, {"copy", false}};
    const Json moved = boxDocument(Json::array({second, extrude, mv}), bodies);
    const Reply r = c.sync(moved);
    REQUIRE(stateOf(r, "f5") == "ok");
    CHECK(meshKeyOf(r, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(r, "b2") != meshKeyOf(plain, "b2"));
    checkMeshKey(moved, "b1", meshKeyOf(plain, "b1"));

    // A copy leaves its source's key as it was.
    mv["objects"] = Json::array({"b1"});
    mv["copy"] = true;
    const Json copied = boxDocument(Json::array({second, extrude, mv}), Json::array({body("b2", "f4"), body("b3", "f5")}));
    const Reply withCopy = c.sync(copied);
    REQUIRE(stateOf(withCopy, "f5") == "ok");
    CHECK(meshKeyOf(withCopy, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(withCopy, "b2") == meshKeyOf(plain, "b2"));
    checkMeshKey(copied, "b1", meshKeyOf(plain, "b1"));
}
