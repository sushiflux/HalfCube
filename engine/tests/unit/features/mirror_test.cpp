// The mirror step: the reflection without a document (features/mirror_ops.hpp) and the whole step through a rebuild:
// new bodies, join, cut with the tool body of an earlier step, the plane as an origin plane, a construction plane or a planar face of a
// body, the names of the images (<source name>@<step>.m), the orientation of the images, the problems it reports by name, the documents it
// refuses, the cache, a cancel at every check and 20 random bodies and planes.
#include "core/errors.hpp"
#include "features/mirror_ops.hpp"
#include "features/naming_fixture.hpp"
#include "features/slot_row_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <gp_Pln.hxx>

#include <algorithm>
#include <cmath>
#include <functional>
#include <numbers>
#include <random>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kB1 = 60.0 * 40.0 * 10.0;  // boxDocument: b1 is 60 x 40 x 10 from the origin

Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
Json construction(const char* step) { return {{"kind", "construction"}, {"step", step}}; }
Json faceOf(const char* body, const char* face) { return {{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}}; }

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
            {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

// A mirror of the given objects at the plane.
Json mirror(const std::string& id, const Json& objects, const Json& plane, const std::string& operation, const std::string& body, const std::string& source = "bodies") {
    return {{"id", id},     {"type", "mirror"},         {"name", id}, {"component", "root"}, {"source", source},
            {"objects", objects}, {"plane", plane}, {"operation", operation}, {"body", body}};
}

Json bodies(std::initializer_list<const char*> ids, const std::string& by) {
    Json out = Json::array();
    for (const char* b : ids) out.push_back(body(b, by));
    return out;
}

void refused(const Json& doc, const std::string& text) {
    INFO(text);
    Client c;
    const Reply r = c.sync(doc);
    CHECK(r.header["type"] == "error");
    CHECK(r.header["code"] == "bad_document");
    CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
}

} // namespace

// ---------------------------------------------------------------------------------------------- the reflection without a document

TEST_CASE("mirror: the reflection puts a point as far behind the plane as it is in front, and the place is named <step>.m") {
    const gp_Pln plane(gp_Pnt(30, 0, 0), gp_Dir(1, 0, 0));
    const gp_Trsf t = features::mirrorAbout(plane);
    const gp_Pnt p = gp_Pnt(50, 7, 3).Transformed(t);
    CHECK(p.X() == doctest::Approx(10.0));
    CHECK(p.Y() == doctest::Approx(7.0));
    CHECK(p.Z() == doctest::Approx(3.0));
    CHECK(gp_Pnt(30, 5, 5).Transformed(t).Distance(gp_Pnt(30, 5, 5)) < 1e-12);

    // A tilted plane through the origin: (1, 0, 0) mirrored at the plane with the normal (1, 1, 0) / sqrt 2 goes to (0, -1, 0).
    const gp_Pln tilted(gp_Pnt(0, 0, 0), gp_Dir(1, 1, 0));
    CHECK(gp_Pnt(1, 0, 0).Transformed(features::mirrorAbout(tilted)).Distance(gp_Pnt(0, -1, 0)) < 1e-12);
    // The direction of the normal does not matter: both sides of a plane give the same reflection.
    const gp_Pln flipped(gp_Pnt(30, 0, 0), gp_Dir(-1, 0, 0));
    CHECK(gp_Pnt(50, 7, 3).Transformed(features::mirrorAbout(flipped)).Distance(p) < 1e-12);

    const features::ReplicaPlace place = features::mirrorPlace("f7", plane);
    CHECK(place.word == "f7.m");
    CHECK(place.label == "the mirror image");
    CHECK(std::abs(place.trsf.ScaleFactor()) == doctest::Approx(1.0));
}

// ---------------------------------------------------------------------------------------------- the step in a rebuild

TEST_CASE("mirror: a new body of the same volume, named <source name>@<step>.m, standing on the other side with its faces turned out") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply r = c.sync(boxDocument(Json::array({mirror("f3", Json::array({"b1"}), originPlane("yz"), "newBody", "b2")}), bodies({"b2"}, "f3")));
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b2") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(faceNames(r, "b2").count("f2:end@f3.m") == 1);
    CHECK(faceNames(r, "b2").count("f2:side:l4@f3.m") == 1);
    CHECK(edgeNames(r, "b2").count("f2:lateral:p2@f3.m") == 1);
    CHECK(vertexNames(r, "b2").size() == 8);
    // The face at x = 60 is now at x = -60, and it still looks out of the material (a mirror turns the orientation of a solid inside out
    // unless the copy is turned back): its normal points to -x; the face that was at x = 0 stays there and looks to +x.
    const FacePlane right = facePlaneOf(r, "b2", "f2:side:l2@f3.m");
    CHECK(right.point.X() == doctest::Approx(-60.0));
    CHECK(right.normal.X() == doctest::Approx(-1.0));
    const FacePlane left = facePlaneOf(r, "b2", "f2:side:l4@f3.m");
    CHECK(left.point.X() == doctest::Approx(0.0));
    CHECK(left.normal.X() == doctest::Approx(1.0));
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
    CHECK(stepResult(r, "f3")["check"]["volume"].get<double>() == doctest::Approx(kB1));
    // The source stays as it was.
    CHECK(meshKeyOf(r, "b1") == meshKeyOf(plain, "b1"));
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1).epsilon(1e-9));
}

TEST_CASE("mirror: join fuses the image into the body; a plane through the body overlaps it, a plane that cuts it in half adds nothing") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({mirror("f3", Json::array({"b1"}), originPlane("yz"), "join", "b1")})));
    REQUIRE(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(2.0 * kB1).epsilon(1e-9));
    CHECK(bodyResult(r, "b1")["featureId"] == "f3");

    // The plane x = 20 cuts the body: the image reaches x -20..40, the union x -20..60.
    const Reply overlap = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), 20), mirror("f4", Json::array({"b1"}), construction("f3"), "join", "b1")})));
    REQUIRE(stateOf(overlap, "f4") == "ok");
    CHECK(volumeOf(overlap, "b1") == doctest::Approx(80.0 * 40.0 * 10.0).epsilon(1e-9));

    // The plane x = 30 halves the box: the image is the box, so the join adds nothing.
    const Reply same = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), 30), mirror("f4", Json::array({"b1"}), construction("f3"), "join", "b1")})));
    CHECK(problemOf(same, "f4") == "join_adds_nothing");
    CHECK(volumeOf(same, "b1") == doctest::Approx(kB1).epsilon(1e-9));
}

TEST_CASE("mirror: the plane may be a planar face of a body, read as the steps before left it") {
    Client c;
    // At the face x = 60 of the body itself: the image stands next to it.
    Json doc = boxDocument(Json::array({mirror("f3", Json::array({"b1"}), faceOf("b1", "f2:side:l2"), "newBody", "b2")}), bodies({"b2"}, "f3"));
    const Reply r = c.sync(doc);
    REQUIRE(stateOf(r, "f3") == "ok");
    CHECK(facePlaneOf(r, "b2", "f2:side:l4@f3.m").point.X() == doctest::Approx(120.0));
    CHECK(facePlaneOf(r, "b2", "f2:side:l2@f3.m").point.X() == doctest::Approx(60.0));

    // The box made wider (the dimension d1 of its sketch): the face moves and the image follows it.
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"]["value"] = 80.0;
    const Reply wider = c.sync(doc);
    REQUIRE(stateOf(wider, "f3") == "ok");
    CHECK(facePlaneOf(wider, "b2", "f2:side:l4@f3.m").point.X() == doctest::Approx(160.0));

    // Joined, the image fuses with the body along that face.
    const Reply joined = c.sync(boxDocument(Json::array({mirror("f3", Json::array({"b1"}), faceOf("b1", "f2:side:l2"), "join", "b1")})));
    REQUIRE(stateOf(joined, "f3") == "ok");
    CHECK(volumeOf(joined, "b1") == doctest::Approx(2.0 * kB1).epsilon(1e-9));

    // A face that is not flat cannot be a plane: the step fails by name.
    const Json hole = sketchStep("f3", disc("h", 30, 20, 5));
    Json drill = profileExtrude("f4", "f3", "ch", 10, "cut", "b1");
    const Reply round = c.sync(boxDocument(Json::array({hole, drill, mirror("f5", Json::array({"b1"}), faceOf("b1", "f4:side:ch"), "newBody", "b2")}), bodies({"b2"}, "f5")));
    CHECK(problemOf(round, "f5") == "face_not_planar");
    CHECK_FALSE(hasBody(round, "b2"));
}

TEST_CASE("mirror: several objects make one body each, in the order of the objects; the image of an image carries both words") {
    Client c;
    // f3: b1 about yz as b2; f4: b1 and b2 about xz as b3 and b4.
    const Json steps = Json::array({mirror("f3", Json::array({"b1"}), originPlane("yz"), "newBody", "b2"), mirror("f4", Json::array({"b1", "b2"}), originPlane("xz"), "newBody", "b3")});
    const Reply r = c.sync(boxDocument(steps, Json::array({body("b2", "f3"), body("b3", "f4"), body("b4", "f4")})));
    REQUIRE(stateOf(r, "f3") == "ok");
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(volumeOf(r, "b3") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(volumeOf(r, "b4") == doctest::Approx(kB1).epsilon(1e-9));
    // b3 is the image of b1 (y -40..0, x 0..60), b4 the image of the image (x -60..0).
    CHECK(facePlaneOf(r, "b3", "f2:side:l3@f4.m").point.Y() == doctest::Approx(-40.0));
    CHECK(facePlaneOf(r, "b3", "f2:side:l1@f4.m").point.Y() == doctest::Approx(0.0));
    CHECK(faceNames(r, "b4").count("f2:side:l2@f3.m@f4.m") == 1);
    CHECK(facePlaneOf(r, "b4", "f2:side:l2@f3.m@f4.m").point.X() == doctest::Approx(-60.0));
    CHECK(facePlaneOf(r, "b4", "f2:side:l2@f3.m@f4.m").normal.X() == doctest::Approx(-1.0));
}

TEST_CASE("mirror of a step: the tool body of a cut is mirrored and cut again; the walls carry the image's name") {
    Client c;
    // A hole r 3 at (10, 10) through b1 (f3, f4), the plane x = 30 (f5), the hole mirrored at it and cut from b1 (f6).
    const Json hole = sketchStep("f3", disc("h", 10, 10, 3));
    const Json cut = profileExtrude("f4", "f3", "ch", 10, "cut", "b1");
    const Json steps = Json::array({hole, cut, offsetPlane("f5", originPlane("yz"), 30), mirror("f6", Json::array({"f4"}), construction("f5"), "cut", "b1", "steps")});
    const Reply r = c.sync(boxDocument(steps));
    REQUIRE(stateOf(r, "f4") == "ok");
    REQUIRE(stateOf(r, "f6") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1 - 2.0 * kPi * 9.0 * 10.0).epsilon(1e-9));
    CHECK(faceNames(r, "b1").count("f4:side:ch") == 1);
    CHECK(faceNames(r, "b1").count("f4:side:ch@f6.m") == 1);

    // The mirrored hole at x 47: the plane at x = 100 puts it beyond the body (x 190), so the cut misses.
    const Json far = Json::array({hole, cut, offsetPlane("f5", originPlane("yz"), 100), mirror("f6", Json::array({"f4"}), construction("f5"), "cut", "b1", "steps")});
    CHECK(problemOf(c.sync(boxDocument(far)), "f6") == "cut_misses");

    // A sketch publishes no tool body: the step says so, naming it.
    const Reply sketch = c.sync(boxDocument(Json::array({hole, cut, mirror("f5", Json::array({"f3"}), originPlane("yz"), "cut", "b1", "steps")})));
    CHECK(problemOf(sketch, "f5") == "reference_unsuitable");
    CHECK(stepResult(sketch, "f5")["problem"]["refs"] == Json::array({"f3"}));
}

// The copies of a pattern step taken as one object are one tool whose solids overlap where neighbouring slots do (spacing 14 for slots
// 16 long). The kernel does not intersect the parts of one tool with each other, so the mirror failed with result_invalid
// (BRepCheck_IntersectingWires) although the pattern itself cut the same copies; now the images are cut as their union. The mirrored row
// lies apart from the row, so it removes exactly as much again. Spacing 16.5 (slots apart) built before and still does.
TEST_CASE("mirror of a pattern step whose copies overlap: the images are cut as their union, as much again as the row removed") {
    Client c;
    for (const double spacing : {14.0, 16.5}) {
        INFO("spacing " << spacing);
        const Reply row = c.sync(slots::slotRowDocument(spacing));
        REQUIRE(stateOf(row, "f5") == "ok");
        const double removed = slots::kPlate - volumeOf(row, "b1");
        const Reply r = c.sync(slots::slotRowDocument(spacing, Json::array({mirror("f6", Json::array({"f4", "f5"}), originPlane("xz"), "cut", "b1", "steps")})));
        INFO(r.header.dump().substr(0, 2000));
        REQUIRE(stateOf(r, "f6") == "ok");
        CHECK(volumeOf(r, "b1") == doctest::Approx(slots::kPlate - 2.0 * removed).epsilon(1e-9));
        const auto faces = faceNames(r, "b1");
        // The walls of the slot's image keep their names, with the image's word last.
        CHECK(faces.count("f4:side:as2@f6.m") == 1);
        CHECK(faces.count("f4:side:ls1@f6.m") == 1);
    }
}

// The same row mirrored into a new body. Its 3 copies are one object, so the image is one body of 3 solids; with spacing 14 neighbouring
// solids overlap, and the body held the overlap twice (its volume the sum 3 x slot, not the union). Now overlapping solids are fused into
// one: volume 3 slots - 2 lenses. The names come from the fuse's history: walls left whole keep theirs, a half circle whose middle lies
// inside the neighbour is left in two pieces (#1, #2), the edges where neighbours cross are named after their faces. With spacing 16.5
// the solids lie apart and the body stays exactly as before: 3 solids, the sum, the 18 names of the images.
TEST_CASE("mirror of a pattern step into a new body: overlapping images are fused into one solid, images apart stay as they were") {
    Client c;
    const Json steps = Json::array({mirror("f6", Json::array({"f5"}), originPlane("xz"), "newBody", "b2", "steps")});
    const Reply r = c.sync(slots::slotRowDocument(14.0, steps, bodies({"b2"}, "f6")));
    INFO(r.header.dump().substr(0, 2000));
    REQUIRE(stateOf(r, "f6") == "ok");
    CHECK(volumeOf(r, "b2") == doctest::Approx(3.0 * slots::kSlot - 2.0 * slots::kLens14).epsilon(1e-9));
    CHECK(volumeOf(r, "b2") == doctest::Approx(1440.0 + 200.0 * kPi / 3.0 + 40.0 * std::sqrt(3.0)).epsilon(1e-9));
    CHECK(stepResult(r, "f6")["check"]["solids"] == 1);
    CHECK(stepResult(r, "f6")["check"]["valid"] == true);
    CHECK(stepResult(r, "f6")["check"]["volume"].get<double>() == doctest::Approx(volumeOf(r, "b2")).epsilon(1e-9));
    const auto faces = faceNames(r, "b2");
    CHECK(faces.size() == 22);
    for (const char* whole : {"f4:side:ls1@f5.1@f6.m", "f4:side:ls2@f5.3@f6.m", "f4:side:as2@f5.1@f6.m", "f4:side:as1@f5.3@f6.m", "f4:start@f5.1@f6.m", "f4:end@f5.2@f6.m"}) {
        INFO(whole);
        CHECK(faces.count(whole) == 1);
    }
    for (const char* split : {"f4:side:as1@f5.1@f6.m", "f4:side:as1@f5.2@f6.m", "f4:side:as2@f5.2@f6.m", "f4:side:as2@f5.3@f6.m"}) {
        INFO(split);
        CHECK(faces.count(split) == 0);
        CHECK(faces.count(std::string(split) + "#1") == 1);
        CHECK(faces.count(std::string(split) + "#2") == 1);
    }
    const auto edges = edgeNames(r, "b2");
    CHECK(std::count_if(edges.begin(), edges.end(), [](const std::string& e) { return e.rfind("f6:edge:", 0) == 0; }) >= 4);

    const Reply apart = c.sync(slots::slotRowDocument(16.5, steps, bodies({"b2"}, "f6")));
    INFO(apart.header.dump().substr(0, 2000));
    REQUIRE(stateOf(apart, "f6") == "ok");
    CHECK(volumeOf(apart, "b2") == doctest::Approx(3.0 * slots::kSlot).epsilon(1e-9));
    CHECK(stepResult(apart, "f6")["check"]["solids"] == 3);
    CHECK(faceNames(apart, "b2") == slots::rowCopyFaces("f6.m"));
    const auto apartEdges = edgeNames(apart, "b2");
    CHECK(std::none_of(apartEdges.begin(), apartEdges.end(), [](const std::string& e) { return e.rfind("f6:", 0) == 0; }));
}

TEST_CASE("mirror: problems by name; a join whose image touches nothing names the object") {
    Client c;
    // The plane x = 100: the image of b1 (x 0..60) is at x 140..200, far from the body.
    const Json steps = Json::array({offsetPlane("f3", originPlane("yz"), 100), mirror("f4", Json::array({"b1"}), construction("f3"), "join", "b1")});
    const Reply r = c.sync(boxDocument(steps));
    CHECK(problemOf(r, "f4") == "mirror_overlap_none");
    CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"b1"}));
    CHECK(bodyResult(r, "b1")["featureId"] == "f2");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1).epsilon(1e-9));

    // As a new body the same image is fine: it simply stands apart.
    const Json apart = Json::array({offsetPlane("f3", originPlane("yz"), 100), mirror("f4", Json::array({"b1"}), construction("f3"), "newBody", "b2")});
    const Reply fine = c.sync(boxDocument(apart, bodies({"b2"}, "f4")));
    CHECK(stateOf(fine, "f4") == "ok");
    CHECK(facePlaneOf(fine, "b2", "f2:side:l4@f4.m").point.X() == doctest::Approx(200.0));

    // Intersect: of b1 only what lies in its image is left, and here the image is apart from b1: nothing would be left.
    const Reply none = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), 100), mirror("f4", Json::array({"b1"}), construction("f3"), "intersect", "b1")})));
    CHECK(problemOf(none, "f4") == "intersect_empty");

    // Objects of a failed step: upstream_failed names that step; the step is not built and the document is not refused.
    const Json broken = Json::array({offsetPlane("f3", originPlane("yz"), 100), mirror("f4", Json::array({"b1"}), construction("f3"), "join", "b1"),
                                     mirror("f5", Json::array({"f4"}), originPlane("xz"), "cut", "b1", "steps")});
    const Reply upstream = c.sync(boxDocument(broken));
    CHECK(problemOf(upstream, "f5") == "upstream_failed");
}

TEST_CASE("mirror: the cache keeps the step while nothing changed and rebuilds it when the plane moves") {
    Client c;
    const Json doc = boxDocument(Json::array({offsetPlane("f3", originPlane("yz"), 20), mirror("f4", Json::array({"b1"}), construction("f3"), "join", "b1")}));
    const Reply first = c.sync(doc);
    REQUIRE(stateOf(first, "f4") == "ok");
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f4").value("cached", false));
    CHECK(again.payload == first.payload);
    Json moved = doc;
    stepOf(moved, "f3")["definition"]["distance"] = mm(10);
    const Reply shifted = c.sync(moved);
    CHECK_FALSE(stepResult(shifted, "f4").value("cached", false));
    // The plane x = 10: the image of x 0..60 stands at x -40..20, the union reaches x -40..60.
    CHECK(volumeOf(shifted, "b1") == doctest::Approx(100.0 * 40.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("mirror: documents the engine refuses, each with the field and the reason") {
    const auto with = [](const std::function<void(Json&)>& change, const Json& extra = bodies({"b2"}, "f3")) {
        Json m = mirror("f3", Json::array({"b1"}), originPlane("yz"), "newBody", "b2");
        change(m);
        return boxDocument(Json::array({m}), extra);
    };
    refused(with([](Json& m) { m["objects"] = Json::array(); }), "is empty; the step needs at least one object to copy");
    refused(with([](Json& m) { m["objects"] = Json::array({"b1", "b1"}); }, Json::array({body("b2", "f3"), body("b3", "f3")})), "names \"b1\" twice");
    refused(with([](Json& m) { m["objects"] = Json::array({"b9"}); }), "names the body \"b9\", which no earlier step of the timeline creates");
    refused(with([](Json& m) { m["source"] = "steps"; m["objects"] = Json::array({"f9"}); }), "no step earlier in the timeline");
    refused(with([](Json& m) { m["plane"] = Json{{"kind", "originAxis"}, {"axis", "x"}}; }), "plane");
    refused(with([](Json&) {}, Json::array({body("b2", "f3"), body("b3", "f3")})), "makes 1 new bodies, but the components list 2 bodies created by it (b2, b3)");
    refused(with([](Json& m) { m["objects"] = Json::array({"b1", "b2"}); }), "b2");
    refused(with([](Json& m) { m["operation"] = "join"; m["body"] = "b9"; }, Json::array()), "b9");
}

// ---------------------------------------------------------------------------------------------- cancel and fuzz

TEST_CASE("mirror cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    // A new body, a join of what exists then, and the mirror of a step cut from the first image (the hole lands at x -10, inside b2).
    const Json hole = sketchStep("f5", disc("h", 10, 10, 3));
    const Json doc = boxDocument(Json::array({mirror("f3", Json::array({"b1"}), originPlane("yz"), "newBody", "b2"), mirror("f4", Json::array({"b1", "b2"}), originPlane("xz"), "join", "b1"),
                                              hole, profileExtrude("f6", "f5", "ch", 10, "cut", "b1"), mirror("f7", Json::array({"f6"}), originPlane("yz"), "cut", "b2", "steps")}),
                                 bodies({"b2"}, "f3"));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 7);
        for (const auto& s : answer.message.steps) REQUIRE_MESSAGE(s.state == "ok", s.featureId);
    }
    REQUIRE(total > 7);

    // The checks run into the thousands (every mesh and every copy is checked); every check of the first steps and then an even stride that
    // still lands in every step keeps the run short.
    const int stride = std::max(1, total / 250);
    for (int stopAt = 1; stopAt <= total; stopAt += (stopAt < 200 ? 1 : stride)) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("check " << stopAt << " did not cancel the rebuild");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        // Nothing half-done is left in the model: the same document builds.
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 7);
        for (const auto& s : answer.message.steps) CHECK(s.state == "ok");
    }
}

TEST_CASE("mirror fuzz: 20 random bodies and planes give a mirror that holds its volumes or a clean problem, never a crash") {
    // A fixed seed, so a failure is the same every run. A box of random size; the plane an origin plane, an offset plane at a random
    // distance on either side, or a random planar face of the box; the result a new body or a join into the box.
    std::mt19937 rng(20261203u);
    const auto uniform = [&](double lo, double hi) { return std::uniform_real_distribution<double>(lo, hi)(rng); };
    const auto pick = [&](std::size_t n) { return std::uniform_int_distribution<std::size_t>(0, n - 1)(rng); };
    const char* const origins[] = {"xy", "xz", "yz"};
    const char* const faces[] = {"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"};

    Client c;
    int built = 0, refusedByName = 0;
    for (int i = 0; i < 20; ++i) {
        const double w = std::round(uniform(10, 80)), h = std::round(uniform(10, 60)), depth = std::round(uniform(5, 40));
        const double volume = w * h * depth;
        Json steps = Json::array();
        Json plane;
        switch (pick(3)) {
        case 0: plane = originPlane(origins[pick(3)]); break;
        case 1:
            steps.push_back(offsetPlane("f3", originPlane(origins[pick(3)]), std::round(uniform(-100, 100))));
            plane = construction("f3");
            break;
        default: plane = faceOf("b1", faces[pick(6)]); break;
        }
        const bool joins = pick(2) == 0;
        steps.push_back(mirror("f4", Json::array({"b1"}), plane, joins ? "join" : "newBody", joins ? "b1" : "b2"));
        Json doc = boxDocument(steps, joins ? Json::array() : bodies({"b2"}, "f4"), rectangle(w, h));
        stepOf(doc, "f2")["distance"] = mm(depth);
        INFO("round " << i << ": " << (joins ? "join" : "newBody") << " about " << plane.dump() << " (box " << w << " x " << h << " x " << depth << ")");
        const Reply r = c.sync(doc);
        REQUIRE(r.header["type"] == "modelResult");
        const Json& s = stepResult(r, "f4");
        INFO("step: " << s.dump());
        if (s["state"] == "ok") {
            REQUIRE(s.contains("check"));
            CHECK(s["check"]["valid"] == true);
            if (joins) {
                CHECK(volumeOf(r, "b1") > volume * (1.0 + 1e-9));
                CHECK(volumeOf(r, "b1") <= 2.0 * volume * (1.0 + 1e-9));
            } else {
                CHECK(volumeOf(r, "b2") == doctest::Approx(volume).epsilon(1e-9));
                CHECK(volumeOf(r, "b1") == doctest::Approx(volume).epsilon(1e-9));
            }
            ++built;
        } else {
            // Only a join can fail: its image touches nothing or adds nothing.
            REQUIRE(joins);
            REQUIRE(s.contains("problem"));
            const std::string code = s["problem"]["code"].get<std::string>();
            CHECK((code == "mirror_overlap_none" || code == "join_adds_nothing"));
            CHECK(volumeOf(r, "b1") == doctest::Approx(volume).epsilon(1e-9));
            ++refusedByName;
        }
    }
    INFO(built << " built, " << refusedByName << " refused by name");
    CHECK(built > 0);
}
