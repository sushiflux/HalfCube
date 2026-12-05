// The naming rules for the remove step. A remove holds no reference to a part of a body, only body ids, so the
// rules that matter are the ones around it:
//
//   - names of the bodies that stay are not touched: the same face, edge and vertex names, the same mesh key in a fresh engine, wherever
//     in the timeline the remove stands (byte-identical key);
//   - a step after the remove that stands on a face of a body that stays keeps resolving when a value before it changes (survives);
//   - a step after the remove that stands on a face of the removed body fails, never takes a part of another body (loss), and nothing
//     of the removed body is added to the answer;
//   - the names of the removed body come back unchanged when the remove is switched off: a step that stands on them resolves again;
//   - a remove between steps of other bodies does not change the key of those steps.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json removeStep(const std::string& id, const std::vector<std::string>& bodies) {
    return Json{{"id", id}, {"type", "remove"}, {"name", id}, {"component", "root"}, {"bodies", bodies}};
}

// b1 = the box of boxDocument (f1, f2), b2 = a disc beside it (f3, f4); the given steps follow.
Json twoBodies(const Json& steps = Json::array()) {
    Json doc = boxDocument(Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")}),
                           Json::array({body("b2", "f4")}));
    for (const Json& s : steps) doc["timeline"].push_back(s);
    return doc;
}

} // namespace

TEST_CASE("remove naming: the bodies that stay keep every name and the key of their mesh, wherever the remove stands") {
    Client c;
    const Reply plain = c.sync(twoBodies());
    REQUIRE(plain.header["outcome"] == "ok");

    // After both bodies are made.
    const Json after = twoBodies(Json::array({removeStep("f5", {"b1"})}));
    const Reply r = c.sync(after);
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(faceNames(r, "b2") == faceNames(plain, "b2"));
    CHECK(edgeNames(r, "b2") == edgeNames(plain, "b2"));
    CHECK(vertexNames(r, "b2") == vertexNames(plain, "b2"));
    CHECK(faceNames(r, "b2").count("f4:end") == 1);
    checkMeshKey(after, "b2", meshKeyOf(plain, "b2"));

    // Between the box and the disc: the disc's steps come after the remove and build the same body.
    Json between = boxDocument(Json::array({removeStep("f5", {"b1"}), sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")}),
                               Json::array({body("b2", "f4")}));
    const Reply mid = c.sync(between);
    REQUIRE(mid.header["outcome"] == "ok");
    CHECK(faceNames(mid, "b2") == faceNames(plain, "b2"));
    checkMeshKey(between, "b2", meshKeyOf(plain, "b2"));
    CHECK(mid.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f5"}}}));
}

TEST_CASE("remove naming: a step on a face of a body that stays survives a change before it and before the remove") {
    Client c;
    Json doc = twoBodies(Json::array({removeStep("f5", {"b1"}), faceExtrude("f6", "b2", "f4:end", 3, "join", "b2")}));
    const Reply before = c.sync(doc);
    INFO(before.header.dump());
    REQUIRE(before.header["outcome"] == "ok");
    checkResolved(before, "f6");
    CHECK(volumeOf(before, "b2") == doctest::Approx(3.14159265358979 * 25.0 * 13.0).epsilon(1e-3));

    // The disc gets higher: the face moves, the name stays.
    stepOf(doc, "f4")["distance"] = mm(14);
    const Reply higher = c.sync(doc);
    REQUIRE(higher.header["outcome"] == "ok");
    checkResolved(higher, "f6");
    CHECK(facePlaneOf(higher, "b2", "f6:end").point.Z() == doctest::Approx(14.0 + 3.0));

    // The removed body changes: nothing happens to the other.
    stepOf(doc, "f2")["distance"] = mm(25);
    const Reply box = c.sync(doc);
    REQUIRE(box.header["outcome"] == "ok");
    checkResolved(box, "f6");
    CHECK(volumeOf(box, "b2") == doctest::Approx(volumeOf(higher, "b2")).epsilon(1e-12));
    CHECK(box.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f5"}}}));
}

TEST_CASE("remove naming: a step on a face of the removed body fails; no part of another body is taken, nothing of the body is added") {
    Client c;
    Json doc = twoBodies(Json::array({removeStep("f5", {"b1"}), faceExtrude("f6", "b1", "f2:end", 3, "join", "b1")}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    CHECK(r.header["outcome"] == "error");
    CHECK(stateOf(r, "f5") == "ok");
    CHECK(stateOf(r, "f6") == "error");
    CHECK(problemOf(r, "f6") != "");
    CHECK_FALSE(hasBody(r, "b1"));
    // The other body is exactly what it was without the failing step.
    const Reply plain = c.sync(twoBodies());
    CHECK(meshKeyOf(r, "b2") == meshKeyOf(plain, "b2"));
    CHECK(faceNames(r, "b2") == faceNames(plain, "b2"));

    SUBCASE("a face name that only the other body has is not taken in its place") {
        // f4:end exists on b2 only; the step names it on b1.
        Json other = twoBodies(Json::array({removeStep("f5", {"b1"}), faceExtrude("f6", "b1", "f4:end", 3, "join", "b1")}));
        const Reply o = c.sync(other);
        CHECK(stateOf(o, "f6") == "error");
        CHECK(volumeOf(o, "b2") == doctest::Approx(volumeOf(plain, "b2")).epsilon(1e-12));
    }
}

TEST_CASE("remove naming: switched off, the names of the removed body are there again and a step on them resolves") {
    Client c;
    Json doc = twoBodies(Json::array({removeStep("f5", {"b1"}), faceExtrude("f6", "b1", "f2:end", 3, "join", "b1")}));
    const Reply removed = c.sync(doc);
    CHECK(stateOf(removed, "f6") == "error");

    stepOf(doc, "f5")["suppressed"] = true;
    const Reply back = c.sync(doc);
    INFO(back.header.dump());
    REQUIRE(back.header["outcome"] == "ok");
    CHECK(stateOf(back, "f5") == "suppressed");
    checkResolved(back, "f6");
    CHECK(hasBody(back, "b1"));
    CHECK(volumeOf(back, "b1") == doctest::Approx(60.0 * 40.0 * 13.0).epsilon(1e-9));
    // The extrusion on f2:end joined the face: its end face is named after the extrusion, the old end face is gone.
    CHECK(faceNames(back, "b1").count("f6:end") == 1);
    CHECK_FALSE(back.header.contains("endedBodies"));
}

TEST_CASE("remove naming: a step before the remove keeps the names it made; the remove changes none of them") {
    Client c;
    // The face extrusion before the remove: its end face name exists while the body does, and the remove leaves the earlier steps built.
    Json doc = twoBodies(Json::array({faceExtrude("f5", "b1", "f2:end", 3, "join", "b1"), removeStep("f6", {"b1"})}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    checkResolved(r, "f5");
    CHECK(stateOf(r, "f6") == "ok");
    CHECK_FALSE(hasBody(r, "b1"));

    // Switched off, the body is the box with the extrusion: 13 mm high, its end face named after the extrusion.
    stepOf(doc, "f6")["suppressed"] = true;
    const Reply back = c.sync(doc);
    REQUIRE(back.header["outcome"] == "ok");
    CHECK(volumeOf(back, "b1") == doctest::Approx(60.0 * 40.0 * 13.0).epsilon(1e-9));
    CHECK(faceNames(back, "b1").count("f5:end") == 1);
}
