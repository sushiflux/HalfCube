// The remove step: bodies taken out of the result from this point of the timeline on.
//
//   - a remove ends the bodies it names (ModelResult.endedBodies); the other bodies are exactly as they were (mesh key, names);
//   - several bodies in one step end in the order of the list, each with the step;
//   - the answer comes from the cache and keeps its ended list; a change before it, or in the list, is built again;
//   - undo (the step switched off, the timeline rolled back before it) gives the body back unchanged, the steps that made the
//     body having stayed in the timeline;
//   - what is refused: a body an earlier step already ended (a remove, or a combine that used it up) is body_ended naming the
//     step; a body whose own step failed is upstream_failed naming that step; nothing is guessed or replaced;
//   - a later step no longer finds the body;
//   - structural errors are refused with the path (an empty list, a body twice, a body that no earlier step creates);
//   - the step builds no geometry, so the engine does no kernel work for it (no check of the shape, no mesh).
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

Json combineStep(const std::string& id, const std::string& target, const std::string& tool, const std::string& operation) {
    return Json{{"id", id}, {"type", "combine"}, {"name", id}, {"component", "root"}, {"target", target}, {"tools", Json::array({tool})},
                {"operation", operation}, {"keepTools", false}};
}

// b1 = the box of boxDocument (f1, f2: 60 x 40 x 10), b2 = a disc of radius 5 beside it (f3, f4: 10 high), then the given steps.
Json twoBodies(const Json& steps = Json::array()) {
    Json doc = boxDocument(Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")}),
                           Json::array({body("b2", "f4")}));
    for (const Json& s : steps) doc["timeline"].push_back(s);
    return doc;
}

// The same with a third body b3 (f5, f6) after b2; the given steps come after it.
Json threeBodies(const Json& steps = Json::array()) {
    Json doc = boxDocument(Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2"),
                                        sketchStep("f5", disc("2", 130, 20, 5)), profileExtrude("f6", "f5", "c2", 10, "newBody", "b3")}),
                           Json::array({body("b2", "f4"), body("b3", "f6")}));
    for (const Json& s : steps) doc["timeline"].push_back(s);
    return doc;
}

std::string messageOf(const Reply& r, std::string_view step) { return stepResult(r, step)["problem"]["message"].get<std::string>(); }

} // namespace

TEST_CASE("remove: takes a body out of the result from its step on; the other bodies are exactly as they were") {
    Client c;
    const Reply plain = c.sync(twoBodies());
    REQUIRE(plain.header["outcome"] == "ok");
    CHECK(plain.header["bodies"].size() == 2);
    CHECK_FALSE(plain.header.contains("endedBodies"));

    const Reply r = c.sync(twoBodies(Json::array({removeStep("f5", {"b1"})})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f5") == "ok");
    CHECK_FALSE(stepResult(r, "f5").contains("problem"));
    REQUIRE(r.header["bodies"].size() == 1);
    CHECK_FALSE(hasBody(r, "b1"));
    REQUIRE(hasBody(r, "b2"));
    REQUIRE(r.header.contains("endedBodies"));
    CHECK(r.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f5"}}}));

    // The survivor: same mesh key (the key is the content), same volume, same names; its steps came from the cache.
    CHECK(meshKeyOf(r, "b2") == meshKeyOf(plain, "b2"));
    CHECK(volumeOf(r, "b2") == doctest::Approx(volumeOf(plain, "b2")).epsilon(1e-12));
    CHECK(faceNames(r, "b2") == faceNames(plain, "b2"));
    CHECK(edgeNames(r, "b2") == edgeNames(plain, "b2"));
    CHECK(stepResult(r, "f4")["cached"] == true);
    // The steps that made the removed body are still built and still ok.
    CHECK(stateOf(r, "f2") == "ok");
}

TEST_CASE("remove: the step is not built twice, a second sync keeps the ended list and the bytes") {
    Client c;
    Json doc = twoBodies(Json::array({removeStep("f5", {"b1"})}));
    const Reply first = c.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    CHECK(stepResult(first, "f5")["cached"] == false);

    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f5")["cached"] == true);
    CHECK(again.header["endedBodies"] == first.header["endedBodies"]);
    CHECK(meshKeyOf(again, "b2") == meshKeyOf(first, "b2"));
    CHECK(again.payload == first.payload);

    SUBCASE("a change before the removed body builds the step again; the ended list stays") {
        stepOf(doc, "f2")["distance"] = mm(14);
        const Reply higher = c.sync(doc);
        REQUIRE(higher.header["outcome"] == "ok");
        CHECK(stepResult(higher, "f5")["cached"] == false);
        CHECK(stepResult(higher, "f4")["cached"] == true);
        CHECK(higher.header["endedBodies"] == first.header["endedBodies"]);
        CHECK(meshKeyOf(higher, "b2") == meshKeyOf(first, "b2"));
    }
    SUBCASE("a change in a body the step does not name leaves it cached") {
        stepOf(doc, "f4")["distance"] = mm(12);
        const Reply taller = c.sync(doc);
        REQUIRE(taller.header["outcome"] == "ok");
        CHECK(stepResult(taller, "f5")["cached"] == true);
        CHECK(volumeOf(taller, "b2") != volumeOf(first, "b2"));
    }
    SUBCASE("another body in the list takes the other body out") {
        stepOf(doc, "f5")["bodies"] = Json::array({"b2"});
        const Reply other = c.sync(doc);
        REQUIRE(other.header["outcome"] == "ok");
        CHECK(stepResult(other, "f5")["cached"] == false);
        CHECK(hasBody(other, "b1"));
        CHECK_FALSE(hasBody(other, "b2"));
        CHECK(other.header["endedBodies"] == Json::array({{{"body", "b2"}, {"step", "f5"}}}));
    }
}

TEST_CASE("remove: several bodies in one step end in the order of the list, each with the step") {
    Client c;
    const Reply r = c.sync(threeBodies(Json::array({removeStep("f7", {"b3", "b1"})})));
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    REQUIRE(r.header["bodies"].size() == 1);
    CHECK(hasBody(r, "b2"));
    CHECK(r.header["endedBodies"] == Json::array({{{"body", "b3"}, {"step", "f7"}}, {{"body", "b1"}, {"step", "f7"}}}));

    SUBCASE("two steps: each lists its own") {
        const Reply two = c.sync(threeBodies(Json::array({removeStep("f7", {"b1"}), removeStep("f8", {"b3"})})));
        REQUIRE(two.header["outcome"] == "ok");
        CHECK(two.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f7"}}, {{"body", "b3"}, {"step", "f8"}}}));
        CHECK(two.header["bodies"].size() == 1);
    }
    SUBCASE("all bodies out: nothing is left and that is no error") {
        const Reply none = c.sync(threeBodies(Json::array({removeStep("f7", {"b1", "b2", "b3"})})));
        REQUIRE(none.header["outcome"] == "ok");
        CHECK(none.header["bodies"].empty());
        CHECK(none.header["endedBodies"].size() == 3);
    }
}

TEST_CASE("remove: switched off or rolled back before it, the body is back unchanged; switched on again the answer is the same as before") {
    Client c;
    Json doc = twoBodies(Json::array({removeStep("f5", {"b1"})}));
    const Reply removed = c.sync(doc);
    REQUIRE(removed.header["outcome"] == "ok");
    const Reply plain = c.sync(twoBodies());

    SUBCASE("suppressed") {
        stepOf(doc, "f5")["suppressed"] = true;
        const Reply off = c.sync(doc);
        REQUIRE(off.header["outcome"] == "ok");
        CHECK(stateOf(off, "f5") == "suppressed");
        CHECK(off.header["bodies"].size() == 2);
        CHECK_FALSE(off.header.contains("endedBodies"));
        CHECK(meshKeyOf(off, "b1") == meshKeyOf(plain, "b1"));
        CHECK(faceNames(off, "b1") == faceNames(plain, "b1"));
        CHECK(off.payload == plain.payload);

        stepOf(doc, "f5").erase("suppressed");
        const Reply on = c.sync(doc);
        REQUIRE(on.header["outcome"] == "ok");
        // The suppressed step leaves no cache entry of its own; the steps of the other body still come from the cache.
        CHECK(stepResult(on, "f4")["cached"] == true);
        CHECK(on.header["endedBodies"] == removed.header["endedBodies"]);
        CHECK(on.payload == removed.payload);
    }
    SUBCASE("rolled back") {
        doc["rollbackBefore"] = "f5";
        const Reply back = c.sync(doc);
        REQUIRE(back.header["outcome"] == "ok");
        CHECK(stateOf(back, "f5") == "rolledBack");
        CHECK(back.header["bodies"].size() == 2);
        CHECK_FALSE(back.header.contains("endedBodies"));
        CHECK(back.payload == plain.payload);
    }
    SUBCASE("the step is gone from the timeline: the document without it is the plain one") {
        const Reply without = c.sync(twoBodies());
        CHECK(without.header["bodies"].size() == 2);
        CHECK_FALSE(without.header.contains("endedBodies"));
    }
}

TEST_CASE("remove: a body an earlier remove took out is body_ended naming the step; nothing takes its place") {
    Client c;
    const Reply r = c.sync(twoBodies(Json::array({removeStep("f5", {"b1"}), removeStep("f6", {"b1"})})));
    INFO(r.header.dump());
    CHECK(r.header["outcome"] == "error");
    CHECK(stateOf(r, "f5") == "ok");
    CHECK(stateOf(r, "f6") == "error");
    CHECK(problemOf(r, "f6") == "body_ended");
    CHECK(stepResult(r, "f6")["problem"]["refs"] == Json::array({"b1", "f5"}));
    CHECK(messageOf(r, "f6").find("b1") != std::string::npos);
    CHECK(messageOf(r, "f6").find("step f5") != std::string::npos);
    // The failed step ended nothing: the list names the first remove only, and b2 is untouched.
    CHECK(r.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f5"}}}));
    CHECK(hasBody(r, "b2"));
    CHECK(r.header["bodies"].size() == 1);

    SUBCASE("the same step with the body listed beside one that is still there: the failure names the one that is gone") {
        const Reply mixed = c.sync(twoBodies(Json::array({removeStep("f5", {"b1"}), removeStep("f6", {"b2", "b1"})})));
        CHECK(problemOf(mixed, "f6") == "body_ended");
        CHECK(stepResult(mixed, "f6")["problem"]["refs"] == Json::array({"b1", "f5"}));
        // All or nothing: b2 stays, because the step that tried to end it failed.
        CHECK(hasBody(mixed, "b2"));
        CHECK(mixed.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f5"}}}));
    }
    SUBCASE("a rollback before the first remove: the second one is rolled back with it") {
        Json doc = twoBodies(Json::array({removeStep("f5", {"b1"}), removeStep("f6", {"b1"})}));
        doc["rollbackBefore"] = "f5";
        const Reply back = c.sync(doc);
        CHECK(back.header["outcome"] == "ok");
        CHECK(stateOf(back, "f6") == "rolledBack");
        CHECK(back.header["bodies"].size() == 2);
    }
    SUBCASE("switching the first remove off makes the second one work") {
        Json doc = twoBodies(Json::array({removeStep("f5", {"b1"}), removeStep("f6", {"b1"})}));
        stepOf(doc, "f5")["suppressed"] = true;
        const Reply off = c.sync(doc);
        // f6 needs the body, not the step f5: it is built and takes the body out itself.
        INFO(off.header.dump());
        CHECK(off.header["outcome"] == "ok");
        CHECK(stateOf(off, "f6") == "ok");
        CHECK(off.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f6"}}}));
    }
}

TEST_CASE("remove: a body a combine used up as its tool is body_ended naming the combine") {
    Client c;
    // b2 is a disc standing on the plane z = 0 inside the box, so cutting b1 with it makes a pocket from below and ends b2.
    Json doc = boxDocument(Json::array({sketchStep("f3", disc("1", 30, 20, 5)), profileExtrude("f4", "f3", "c1", 5, "newBody", "b2"),
                                        combineStep("f5", "b1", "b2", "cut"), removeStep("f6", {"b2"})}),
                           Json::array({body("b2", "f4")}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    REQUIRE(stateOf(r, "f5") == "ok");
    CHECK(r.header["endedBodies"] == Json::array({{{"body", "b2"}, {"step", "f5"}}}));
    CHECK(stateOf(r, "f6") == "error");
    CHECK(problemOf(r, "f6") == "body_ended");
    CHECK(stepResult(r, "f6")["problem"]["refs"] == Json::array({"b2", "f5"}));
    // b1 (the target of the combine) is still there with its pocket.
    CHECK(hasBody(r, "b1"));
    CHECK(volumeOf(r, "b1") < 60.0 * 40.0 * 10.0);
}

TEST_CASE("remove: a body whose own step failed is upstream_failed naming that step") {
    Client c;
    Json doc = twoBodies(Json::array({removeStep("f5", {"b2"})}));
    stepOf(doc, "f4")["distance"] = mm(0);
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    CHECK(r.header["outcome"] == "error");
    CHECK(problemOf(r, "f4") == "extrude_zero_distance");
    CHECK(stateOf(r, "f5") == "error");
    CHECK(problemOf(r, "f5") == "upstream_failed");
    CHECK(stepResult(r, "f5")["problem"]["refs"] == Json::array({"f4"}));
    CHECK_FALSE(r.header.contains("endedBodies"));
    CHECK(hasBody(r, "b1"));

    SUBCASE("a good body in the list does not rescue the step: the whole step fails and ends nothing") {
        stepOf(doc, "f5")["bodies"] = Json::array({"b1", "b2"});
        const Reply both = c.sync(doc);
        CHECK(problemOf(both, "f5") == "upstream_failed");
        CHECK(hasBody(both, "b1"));
        CHECK_FALSE(both.header.contains("endedBodies"));
    }
    SUBCASE("the failed step switched off: the remove is suppressed with it, not failed") {
        stepOf(doc, "f4")["suppressed"] = true;
        const Reply off = c.sync(doc);
        CHECK(stateOf(off, "f5") == "suppressed");
        CHECK(problemOf(off, "f5") == "upstream_suppressed");
    }
}

TEST_CASE("remove: a later step no longer finds the body") {
    Client c;
    const Reply r = c.sync(twoBodies(Json::array({removeStep("f5", {"b1"}), faceExtrude("f6", "b1", "f2:end", 3, "join", "b1")})));
    INFO(r.header.dump());
    CHECK(r.header["outcome"] == "error");
    CHECK(stateOf(r, "f5") == "ok");
    CHECK(stateOf(r, "f6") == "error");
    // The body does not come back in the answer by the failed step, and the extrusion built nothing.
    CHECK_FALSE(hasBody(r, "b1"));
    CHECK(r.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f5"}}}));

    SUBCASE("a step before the remove still sees it") {
        const Reply before = c.sync(twoBodies(Json::array({faceExtrude("f6", "b1", "f2:end", 3, "join", "b1"), removeStep("f7", {"b1"})})));
        INFO(before.header.dump());
        CHECK(before.header["outcome"] == "ok");
        CHECK(stateOf(before, "f6") == "ok");
        CHECK(before.header["endedBodies"] == Json::array({{{"body", "b1"}, {"step", "f7"}}}));
    }
}

TEST_CASE("remove: structural errors are refused with the path") {
    Client c;
    const auto refused = [&](const Json& doc, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    refused(twoBodies(Json::array({removeStep("f5", {})})), "has 0 bodies; it needs at least 1");
    refused(twoBodies(Json::array({removeStep("f5", {"b1", "b1"})})), "names the body \"b1\" a second time");
    refused(twoBodies(Json::array({removeStep("f5", {"b9"})})), "names the body \"b9\", which no component lists");
    // A body that a later step creates is not there yet at the remove.
    refused(boxDocument(Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2"), removeStep("f5", {"b3"}),
                                     sketchStep("f6", disc("2", 130, 20, 5)), profileExtrude("f7", "f6", "c2", 10, "newBody", "b3")}),
                        Json::array({body("b2", "f4"), body("b3", "f7")})),
            "which no earlier step of the timeline creates");
}

TEST_CASE("remove: a body made by a step that is itself switched off cannot be removed; the remove is suppressed with its step") {
    Client c;
    Json doc = twoBodies(Json::array({removeStep("f5", {"b2"})}));
    stepOf(doc, "f4")["suppressed"] = true;
    const Reply r = c.sync(doc);
    CHECK(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f4") == "suppressed");
    CHECK(stateOf(r, "f5") == "suppressed");
    CHECK(hasBody(r, "b1"));
    CHECK_FALSE(r.header.contains("endedBodies"));
}

TEST_CASE("remove: the step makes no geometry, so it has no check and no mesh of its own") {
    Client c;
    const Reply r = c.sync(twoBodies(Json::array({removeStep("f5", {"b1"})})));
    REQUIRE(r.header["outcome"] == "ok");
    const Json& s = stepResult(r, "f5");
    CHECK_FALSE(s.contains("check"));
    CHECK_FALSE(s.contains("bodies"));
    // Only the surviving body has a mesh in the payload.
    const Reply plain = c.sync(twoBodies());
    CHECK(r.payload.size() < plain.payload.size());
}
