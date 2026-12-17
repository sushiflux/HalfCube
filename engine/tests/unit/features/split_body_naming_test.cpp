// The naming rules for the split body step: a step that stands on a face of a piece keeps it when a value before the
// split changes (survives: the cut face keeps its name f3:cut when the box grows), a face the split cut in two is a
// piece <name>#k in each body and the whole name finds the one piece of its body (pieces), a face that went to the other body is
// reference_lost for a step on the first and never replaced (loss), and a rebuild gives the same bytes (determinism).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json originPlane(const char* plane) { return Json{{"kind", "originPlane"}, {"plane", plane}}; }

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return Json{{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

// f3: the plane x = d, f4: the box split by it (b1 the part x > d, b2 the part x < d), then the given steps.
Json splitDocument(double d, const Json& after = Json::array(), const Json& extraBodies = Json::array()) {
    Json steps = Json::array({offsetPlane("f3", originPlane("yz"), d),
                              Json{{"id", "f4"}, {"type", "splitBody"}, {"name", "f4"}, {"component", "root"}, {"body", "b1"},
                                   {"tools", Json::array({{{"kind", "plane"}, {"plane", {{"kind", "construction"}, {"step", "f3"}}}}})}, {"extendTool", false}}});
    for (const Json& s : after) steps.push_back(s);
    Json bodies = Json::array({body("b2", "f4")});
    for (const Json& b : extraBodies) bodies.push_back(b);
    return boxDocument(steps, bodies);
}

// A sketch on a vertical face: +Z up, since the helper's +Y would lie across the face.
Json wallSketch(const std::string& id, const std::string& bodyId, const std::string& face) {
    Json s = faceSketchStep(id, bodyId, face, disc("1", 0, 0, 1));
    s["plane"]["up"] = Json{{"x", 0.0}, {"y", 0.0}, {"z", 1.0}};
    return s;
}

} // namespace

TEST_CASE("split body naming: steps on the cut face of both bodies survive a move of the plane and a longer box (N7)") {
    // f5 grows b2 from its side of the cut, f6 grows b1 from its side.
    Json doc = splitDocument(25, Json::array({faceExtrude("f5", "b2", "f4:cut", 5, "join", "b2"), faceExtrude("f6", "b1", "f4:cut", 5, "join", "b1")}));
    Client c;
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f5");
    checkResolved(before, "f6");
    CHECK(volumeOf(before, "b2") == doctest::Approx((25.0 + 5.0) * 400.0).epsilon(1e-9));
    CHECK(volumeOf(before, "b1") == doctest::Approx((35.0 + 5.0) * 400.0).epsilon(1e-9));

    stepOf(doc, "f3")["definition"]["distance"] = mm(40);
    const Reply moved = c.sync(doc);
    REQUIRE(moved.header["outcome"] == "ok");
    checkResolved(moved, "f5");
    checkResolved(moved, "f6");
    CHECK(volumeOf(moved, "b2") == doctest::Approx((40.0 + 5.0) * 400.0).epsilon(1e-9));

    // A longer box (the sketch's width 60 -> 80): the cut face is the same face with the same name.
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80);
    const Reply longer = c.sync(doc);
    REQUIRE(longer.header["outcome"] == "ok");
    checkResolved(longer, "f5");
    checkResolved(longer, "f6");
    CHECK(faceNames(longer, "b1").count("f2:side:l2") == 1);
    CHECK(volumeOf(longer, "b1") == doctest::Approx((40.0 + 5.0) * 400.0).epsilon(1e-9));
}

TEST_CASE("split body naming: a face the split cut is a piece in each body, and the whole name finds the piece of its own body") {
    Client c;
    const Reply r = c.sync(splitDocument(25, Json::array({faceSketchStep("f5", "b1", "f2:end", disc("1", 40, 20, 3)),
                                                          faceSketchStep("f6", "b2", "f2:end", disc("2", 10, 20, 3))})));
    REQUIRE(r.header["outcome"] == "ok");
    // The top face is in two pieces, one in each body; neither body has the whole name.
    const auto top1 = faceNames(r, "b1"), top2 = faceNames(r, "b2");
    CHECK(top1.count("f2:end") == 0);
    CHECK(top2.count("f2:end") == 0);
    CHECK((top1.count("f2:end#1") + top1.count("f2:end#2")) == 1);
    CHECK((top2.count("f2:end#1") + top2.count("f2:end#2")) == 1);
    CHECK(top1.count("f2:end#1") != top2.count("f2:end#1"));
    // A sketch on f2:end of either body stands on the one piece that body has (rule 2: one piece is found).
    checkResolved(r, "f5");
    checkResolved(r, "f6");
}

TEST_CASE("split body naming: a face that went to the other body is reference_lost for a step on the first, never replaced") {
    Client c;
    // f2:side:l4 (x = 0) lies in b2 after the split; a sketch on it naming b1 finds nothing there.
    const Reply r = c.sync(splitDocument(25, Json::array({wallSketch("f5", "b1", "f2:side:l4")})));
    checkLost(r, "f5", "plane.face");
    // On b2 the same face is found.
    const Reply right = c.sync(splitDocument(25, Json::array({wallSketch("f5", "b2", "f2:side:l4")})));
    checkResolved(right, "f5");
}

TEST_CASE("split body naming: a rebuild gives the same bytes, in a fresh engine and from the cache; the box before keeps its key") {
    const Json doc = splitDocument(25);
    Client a;
    const Reply first = a.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Reply cached = a.sync(doc);
    CHECK(cached.payload == first.payload);
    Client b;
    const Reply fresh = b.sync(doc);
    CHECK(fresh.payload == first.payload);
    for (const char* id : {"b1", "b2"}) {
        CHECK(meshKeyOf(fresh, id) == meshKeyOf(first, id));
        CHECK(faceNames(fresh, id) == faceNames(first, id));
        CHECK(edgeNames(fresh, id) == edgeNames(first, id));
    }
    // The extrusion before the split is the cached step it was, and the plain box keeps the key of earlier versions.
    const Reply plain = a.sync(boxDocument());
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
    const Reply split = a.sync(doc);
    CHECK(stepResult(split, "f2")["cached"] == true);
    CHECK(meshKeyOf(split, "b1") != meshKeyOf(plain, "b1"));
}
