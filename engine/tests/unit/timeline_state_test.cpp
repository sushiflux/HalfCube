// States of timeline steps in model.sync: suppressed steps and the steps that need them, the rollback marker, a rebuild
// without the cache, cache keys that never return a wrong cached result, and bodies a step ends (shown with a test step
// kind, since no kind of today ends a body).
#include "features/feature.hpp"
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kBox = 60.0 * 40.0 * 10.0;

double volumeOf(const Reply& r, const char* body) { return bodyResult(r, body)["volume"].get<double>(); }

// Box b1 (f1, f2), then f3 extrudes its top 5 mm (join), f4 extrudes the top of that 5 mm more, f5 extrudes the right
// side f2:side:l2 7 mm. f3 and f4 depend on each other through the face f3:end; f5 only needs b1 and f2's face.
Json chainDocument() {
    return boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceExtrude("f4", "b1", "f3:end", 5), faceExtrude("f5", "b1", "f2:side:l2", 7)}));
}

} // namespace

TEST_CASE("suppressed: a switched-off step is not built and reports suppressed; the body is built without it") {
    Client c;
    Json doc = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5)}));
    const Reply all = c.sync(doc);
    REQUIRE(all.header["outcome"] == "ok");
    CHECK(volumeOf(all, "b1") == doctest::Approx(60.0 * 40.0 * 15.0).epsilon(1e-9));

    stepOf(doc, "f3")["suppressed"] = true;
    const Reply off = c.sync(doc);
    CHECK(off.header["outcome"] == "ok");
    const Json& f3 = stepResult(off, "f3");
    CHECK(f3["state"] == "suppressed");
    CHECK(f3["cached"] == false);
    CHECK_FALSE(f3.contains("problem"));
    CHECK_FALSE(f3.contains("check"));
    CHECK(volumeOf(off, "b1") == doctest::Approx(kBox).epsilon(1e-9));
    // The body is f2's result again, with f2's mesh key.
    CHECK(bodyResult(off, "b1")["featureId"] == "f2");
    const Reply box = Client().sync(boxDocument());
    CHECK(bodyResult(off, "b1")["meshKey"] == bodyResult(box, "b1")["meshKey"]);
    CHECK(off.payload == box.payload);
}

TEST_CASE("suppressed: steps that need a switched-off step are suppressed too, naming it") {
    Client c;
    SUBCASE("the sketch: its extrusion, and every step on the body that extrusion creates") {
        Json doc = boxDocument(Json::array({faceExtrude("f3", "b1", "f2:end", 5), faceSketchStep("f4", "b1", "f2:end", disc("1", 10, 10, 3))}));
        stepOf(doc, "f1")["suppressed"] = true;
        const Reply r = c.sync(doc);
        CHECK(r.header["outcome"] == "ok");
        CHECK(r.header["bodies"].empty());
        CHECK(stepResult(r, "f1")["state"] == "suppressed");
        CHECK_FALSE(stepResult(r, "f1").contains("problem"));
        for (const char* id : {"f2", "f3", "f4"}) {
            INFO(id);
            const Json& s = stepResult(r, id);
            CHECK(s["state"] == "suppressed");
            CHECK(s["problem"]["code"] == "upstream_suppressed");
            CHECK(s["problem"]["refs"] == Json::array({"f1"}));  // the switched-off step, also through f2
        }
        CHECK(stepResult(r, "f2")["problem"]["message"].get<std::string>().find("needs step f1, which is suppressed") != std::string::npos);
        CHECK(stepResult(r, "f3")["problem"]["message"].get<std::string>().find("needs step f2, which is not built because it needs the suppressed step f1") !=
              std::string::npos);
    }
    SUBCASE("a join: the step that extrudes its face needs it, a step on a face of the box does not") {
        Json doc = chainDocument();
        stepOf(doc, "f3")["suppressed"] = true;
        const Reply r = c.sync(doc);
        CHECK(r.header["outcome"] == "ok");
        CHECK(stepResult(r, "f3")["state"] == "suppressed");
        CHECK(stepResult(r, "f4")["state"] == "suppressed");
        CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"f3"}));
        // f5 builds on the box as f2 left it: the box plus 7 x 40 x 10 on the right.
        CHECK(stepResult(r, "f5")["state"] == "ok");
        CHECK(volumeOf(r, "b1") == doctest::Approx(kBox + 7.0 * 40.0 * 10.0).epsilon(1e-9));
        CHECK(bodyResult(r, "b1")["featureId"] == "f5");
    }
    SUBCASE("a suppressed step is not a failed one: no error, the outcome stays ok") {
        Json doc = boxDocument(Json::array({faceExtrude("f3", "b1", "f9:end", 5)}));
        stepOf(doc, "f3")["suppressed"] = true;
        const Reply r = c.sync(doc);
        CHECK(r.header["outcome"] == "ok");  // the lost face is not looked at
        CHECK(stepResult(r, "f3")["state"] == "suppressed");
    }
}

TEST_CASE("rolled back: steps from the marker on are not built; the bodies are those at the marker") {
    Client c;
    Json doc = chainDocument();
    doc["rollbackBefore"] = "f4";
    const Reply r = c.sync(doc);
    CHECK(r.header["outcome"] == "ok");
    CHECK(stepResult(r, "f3")["state"] == "ok");
    for (const char* id : {"f4", "f5"}) {
        INFO(id);
        CHECK(stepResult(r, id)["state"] == "rolledBack");
        CHECK(stepResult(r, id)["cached"] == false);
        CHECK_FALSE(stepResult(r, id).contains("problem"));
    }
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40.0 * 15.0).epsilon(1e-9));
    CHECK(bodyResult(r, "b1")["featureId"] == "f3");

    SUBCASE("a marker before the first step builds nothing") {
        doc["rollbackBefore"] = "f1";
        const Reply none = c.sync(doc);
        CHECK(none.header["outcome"] == "ok");
        CHECK(none.header["bodies"].empty());
        for (const Json& s : none.header["steps"]) CHECK(s["state"] == "rolledBack");
    }
    SUBCASE("behind the marker a suppressed or broken step is just rolled back") {
        stepOf(doc, "f4")["suppressed"] = true;
        stepOf(doc, "f5")["face"]["face"] = "f9:end";
        const Reply behind = c.sync(doc);
        CHECK(behind.header["outcome"] == "ok");
        CHECK(stepResult(behind, "f4")["state"] == "rolledBack");
        CHECK(stepResult(behind, "f5")["state"] == "rolledBack");
    }
    SUBCASE("moving the marker back to the end takes the built steps from the cache") {
        doc.erase("rollbackBefore");
        const Reply end = c.sync(doc);
        CHECK(stepResult(end, "f3")["cached"] == true);
        CHECK(stepResult(end, "f4")["cached"] == false);
        CHECK(volumeOf(end, "b1") == doctest::Approx(60.0 * 40.0 * 20.0 + 7.0 * 40.0 * 20.0).epsilon(1e-9));
    }
    SUBCASE("an unknown id is a bad document") {
        doc["rollbackBefore"] = "f99";
        const Reply bad = c.sync(doc);
        CHECK(bad.header["type"] == "error");
        CHECK(bad.header["code"] == "bad_document");
        CHECK(bad.header["message"].get<std::string>().find("rollbackBefore") != std::string::npos);
        CHECK(bad.header["message"].get<std::string>().find("f99") != std::string::npos);
    }
}

TEST_CASE("noCache: every step is built again, with the same result, and the result is the new cache") {
    Client c;
    const Json doc = chainDocument();
    const Reply first = c.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Reply fresh = c.sync(doc, Json{{"noCache", true}});
    for (const Json& s : fresh.header["steps"]) CHECK(s["cached"] == false);
    CHECK(fresh.header["bodies"] == first.header["bodies"]);
    CHECK(fresh.payload == first.payload);
    const Reply cached = c.sync(doc, Json{{"noCache", false}});
    for (const Json& s : cached.header["steps"]) CHECK(s["cached"] == true);
    CHECK(cached.payload == first.payload);
}

TEST_CASE("cache keys: suppressing and switching back never returns a wrong cached step") {
    Client c;
    Json doc = chainDocument();
    const Reply all = c.sync(doc);
    REQUIRE(all.header["outcome"] == "ok");
    const double full = 60.0 * 40.0 * 20.0 + 7.0 * 40.0 * 20.0;  // f5 extrudes the merged side face, 20 mm high
    CHECK(volumeOf(all, "b1") == doctest::Approx(full).epsilon(1e-9));

    // f3 off: f4 needs it, f5 now builds on the box as f2 left it - a new input, so it is built, not cached.
    stepOf(doc, "f3")["suppressed"] = true;
    const Reply off = c.sync(doc);
    CHECK(stepResult(off, "f2")["cached"] == true);
    CHECK(stepResult(off, "f3")["cached"] == false);
    CHECK(stepResult(off, "f5")["cached"] == false);
    CHECK(stepResult(off, "f5")["state"] == "ok");
    CHECK(volumeOf(off, "b1") == doctest::Approx(kBox + 7.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(bodyResult(off, "b1")["meshKey"] != bodyResult(all, "b1")["meshKey"]);

    // Back on: f3 and f4 have their old inputs and come from the cache; f5 has the inputs of the first sync again, and the cache
    // still holds its result of the first sync besides the suppressed variant (several results per step), so it comes from the
    // cache too - with the first result.
    stepOf(doc, "f3").erase("suppressed");
    const Reply on = c.sync(doc);
    CHECK(stepResult(on, "f3")["cached"] == true);
    CHECK(stepResult(on, "f4")["cached"] == true);
    CHECK(stepResult(on, "f5")["cached"] == true);
    CHECK(volumeOf(on, "b1") == doctest::Approx(full).epsilon(1e-9));
    CHECK(bodyResult(on, "b1")["meshKey"] == bodyResult(all, "b1")["meshKey"]);
    CHECK(on.payload == all.payload);

    // The same with a switched-off sketch on a face: the sketch is never reported cached while it is off.
    Json withSketch = boxDocument(Json::array({faceSketchStep("f3", "b1", "f2:end", disc("1", 10, 10, 3)), profileExtrude("f4", "f3", "c1", 4, "join", "b1")}));
    const Reply s1 = c.sync(withSketch);
    REQUIRE(s1.header["outcome"] == "ok");
    stepOf(withSketch, "f3")["suppressed"] = true;
    const Reply s2 = c.sync(withSketch);
    CHECK(stepResult(s2, "f3")["state"] == "suppressed");
    CHECK(stepResult(s2, "f3")["cached"] == false);
    CHECK(stepResult(s2, "f4")["state"] == "suppressed");
    CHECK(volumeOf(s2, "b1") == doctest::Approx(kBox).epsilon(1e-9));
    stepOf(withSketch, "f3").erase("suppressed");
    const Reply s3 = c.sync(withSketch);
    CHECK(stepResult(s3, "f3")["cached"] == true);
    CHECK(stepResult(s3, "f4")["cached"] == true);
    CHECK(s3.payload == s1.payload);
}

// ---------------------------------------------------------------------------------------------- test step kinds

namespace {

// The built-in extrusion with three test behaviours chosen by the step's name: "consume" ends its target body (a join
// that uses the body up, like a combine with a tool body), "split" creates its new body and a second one (b9), "broken"
// fails but still reports a body. Everything else is the built-in kind.
class TestExtrude final : public features::FeatureKind {
public:
    explicit TestExtrude(const features::FeatureKind& real) : real_(real) {}
    const char* type() const override { return "extrude"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override {
        real_.check(f, scan, path);
        if (features::as<protocol::ExtrudeFeature>(f).name == "split") scan.create("b9");
    }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return real_.needs(f, ctx); }
    features::StepKey key(const protocol::Feature& f, const features::StepContext& ctx) const override {
        features::StepKey k = real_.key(f, ctx);
        k.text += "\ntest " + features::as<protocol::ExtrudeFeature>(f).name;
        return k;
    }
    features::StepOutcome build(const protocol::Feature& f, const features::StepContext& ctx, const features::Resolved* resolved) const override {
        const auto& ef = features::as<protocol::ExtrudeFeature>(f);
        if (ef.name == "consume") {
            features::StepOutcome out;
            out.status.state = "ok";
            out.ended.push_back(ef.body);
            return out;
        }
        features::StepOutcome out = real_.build(f, ctx, resolved);
        if (ef.name == "split" && !out.bodies.empty()) out.bodies.emplace_back("b9", out.bodies.front().second);
        if (ef.name == "broken") out.status.state = "error";
        return out;
    }

private:
    const features::FeatureKind& real_;
};

struct TestRegistry {
    TestExtrude extrude{*features::builtinRegistry().find("extrude")};
    features::Registry registry;
    TestRegistry() {
        registry.add(*features::builtinRegistry().find("sketch"));
        registry.add(extrude);
    }
};

Json named(Json step, const std::string& name) {
    step["name"] = name;
    return step;
}

} // namespace

TEST_CASE("ended bodies: a step that ends a body removes it from the result and lists it in endedBodies") {
    TestRegistry t;
    model::Model m(t.registry);
    // b1 box, b2 a disc beside it, f5 ends b2.
    const Json doc = document(Json::array({sketchStep("f1", rectangle()), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"),
                                           sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2"),
                                           named(profileExtrude("f5", "f3", "c1", 10, "join", "b2"), "consume")}),
                              Json::array({body("b1", "f2"), body("b2", "f4")}));
    const Reply r = syncModel(m, doc, 1);
    CHECK(r.header["outcome"] == "ok");
    REQUIRE(r.header["bodies"].size() == 1);
    CHECK(r.header["bodies"][0]["bodyId"] == "b1");
    REQUIRE(r.header.contains("endedBodies"));
    CHECK(r.header["endedBodies"] == Json::array({{{"body", "b2"}, {"step", "f5"}}}));

    // From the cache: the same.
    const Reply again = syncModel(m, doc, 2);
    CHECK(again.header["steps"][4]["cached"] == true);
    CHECK(again.header["endedBodies"] == r.header["endedBodies"]);
    CHECK(again.payload == r.payload);

    // Rolled back before the step that ends it, the body is there and nothing is ended.
    Json before = doc;
    before["rollbackBefore"] = "f5";
    const Reply back = syncModel(m, before, 3);
    CHECK(back.header["bodies"].size() == 2);
    CHECK_FALSE(back.header.contains("endedBodies"));

    // A later step that reads the ended body finds no body.
    Json later = doc;
    later["timeline"].push_back(faceExtrude("f6", "b2", "f4:end", 3, "join", "b2"));
    const Reply after = syncModel(m, later, 4);
    CHECK(after.header["steps"][5]["state"] == "error");
}

TEST_CASE("several bodies: a step may create more than one, each with its own mesh key") {
    TestRegistry t;
    model::Model m(t.registry);
    const Json doc = document(Json::array({sketchStep("f1", rectangle()), named(profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"), "split")}),
                              Json::array({body("b1", "f2"), body("b9", "f2")}));
    const Reply r = syncModel(m, doc, 1);
    CHECK(r.header["outcome"] == "ok");
    REQUIRE(r.header["bodies"].size() == 2);
    CHECK(r.header["bodies"][0]["bodyId"] == "b1");
    CHECK(r.header["bodies"][1]["bodyId"] == "b9");
    CHECK(r.header["bodies"][0]["meshKey"] != r.header["bodies"][1]["meshKey"]);
    CHECK(r.header["bodies"][1]["featureId"] == "f2");
}

TEST_CASE("a step kind that breaks the rules of an outcome is an internal error, never a wrong result") {
    TestRegistry t;
    model::Model m(t.registry);
    const Json doc = document(Json::array({sketchStep("f1", rectangle()), named(profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"), "broken")}),
                              Json::array({body("b1", "f2")}));
    try {
        (void)syncModel(m, doc, 1);
        FAIL("a failed step that reports a body was accepted");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kInternal);
    }
}

// The timeline is rebuilt in the order of the document: a step the user dragged to another place is built there. The app refuses a move that puts a
// step before something it builds on; the engine answers for a document that does it anyway (an old file, another client) without guessing.
namespace {

// The document with its steps in the order of the ids (the entries are the same objects, only their places change).
Json reorderedTo(const Json& doc, const std::vector<std::string>& ids) {
    Json out = doc;
    out["timeline"] = Json::array();
    for (const std::string& id : ids) {
        for (const Json& s : doc["timeline"])
            if (s["id"] == id) out["timeline"].push_back(s);
    }
    return out;
}

std::vector<std::string> stepOrder(const Reply& r) {
    std::vector<std::string> out;
    for (const Json& s : r.header["steps"]) out.push_back(s["featureId"].get<std::string>());
    return out;
}

} // namespace

TEST_CASE("reordered timeline: independent steps are built in their new places, the earlier ones come from the cache") {
    Client c;
    const Json doc = chainDocument();  // f1 f2 f3 f4 f5; f5 builds on the box only, f3 and f4 on each other
    REQUIRE(c.sync(doc).header["outcome"] == "ok");

    // f5 moved in front of f3 and f4.
    const Json moved = reorderedTo(doc, {"f1", "f2", "f5", "f3", "f4"});
    const Reply r = c.sync(moved);
    CHECK(r.header["outcome"] == "ok");
    CHECK(stepOrder(r) == std::vector<std::string>{"f1", "f2", "f5", "f3", "f4"});
    for (const Json& s : r.header["steps"]) {
        INFO(s["featureId"]);
        CHECK(s["state"] == "ok");
    }
    // The steps before the first changed place are not built again.
    CHECK(stepResult(r, "f1")["cached"] == true);
    CHECK(stepResult(r, "f2")["cached"] == true);
    CHECK(stepResult(r, "f5")["cached"] == false);
    // What the cache gives is what a fresh engine gives for the same order.
    Client other;
    const Reply fresh = other.sync(moved);
    CHECK(fresh.header["outcome"] == "ok");
    CHECK(r.payload == fresh.payload);
    CHECK(volumeOf(r, "b1") == doctest::Approx(volumeOf(fresh, "b1")).epsilon(1e-12));

    SUBCASE("and back: the original order gives the original result") {
        const Reply back = c.sync(doc);
        CHECK(stepOrder(back) == std::vector<std::string>{"f1", "f2", "f3", "f4", "f5"});
        Client second;
        CHECK(back.payload == second.sync(doc).payload);
    }
}

TEST_CASE("reordered timeline: a step in front of the step it builds on fails by itself and does not change what is before it") {
    Client c;
    const Json doc = chainDocument();
    // f4 extrudes the face f3:end, which f3 makes; in front of f3 that face does not exist yet.
    const Json wrong = reorderedTo(doc, {"f1", "f2", "f4", "f3", "f5"});
    const Reply r = c.sync(wrong);
    CHECK(stepOrder(r) == std::vector<std::string>{"f1", "f2", "f4", "f3", "f5"});
    CHECK(stepResult(r, "f2")["state"] == "ok");
    CHECK(stepResult(r, "f4")["state"] == "error");
    // The step that comes after it, which needs nothing of it, still builds.
    CHECK(stepResult(r, "f3")["state"] == "ok");
}
