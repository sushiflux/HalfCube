// The shared body operation (features/body_operation.hpp) through a whole rebuild: a test kind replaces the stub
// of the box primitive, makes a named box from its fields and hands it to applyBodyOperation, so new body, join, cut and
// intersect run exactly as every body-building kind runs them (document checks, needs, key, build, cache).
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// The box primitive on the xy origin plane only: centred on its center in x and y, from z = 0 up to its height. Checks and
// needs are the stub's (features/primitive.cpp); the key adds the states of the target bodies (bodyOperationKey).
class TestBox final : public features::FeatureKind {
public:
    const char* type() const override { return "box"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { stub().check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return stub().needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        const auto& f = features::as<protocol::BoxFeature>(feature);
        features::StepKey k;
        k.text = "test box\n" + protocol::toJsonValue(feature).dump() + "\n" + features::bodyOperationKey(features::bodyOperationOf(f), ctx);
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        const auto& f = features::as<protocol::BoxFeature>(feature);
        const double w = f.width.value / 2.0, d = f.depth.value / 2.0;
        model::BodyShape tool = namedBox(f.id, gp_Pnt(f.center.x - w, f.center.y - d, 0.0), gp_Pnt(f.center.x + w, f.center.y + d, f.height.value));
        return features::applyBodyOperation(std::move(tool), features::bodyOperationOf(f), ctx, {f.id, "Box " + f.id, "the box"});
    }

private:
    static const features::FeatureKind& stub() { return *features::builtinRegistry().find("box"); }
};

Json boxStep(const std::string& id, double cx, double cy, double width, double depth, double height, const std::string& operation, const std::string& body,
             const Json& moreTargets = Json()) {
    Json s{{"id", id},
           {"type", "box"},
           {"name", id},
           {"component", "root"},
           {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
           {"center", {{"x", cx}, {"y", cy}}},
           {"width", mm(width)},
           {"depth", mm(depth)},
           {"height", mm(height)},
           {"operation", operation},
           {"body", body}};
    if (!moreTargets.is_null()) s["moreTargets"] = moreTargets;
    return s;
}

struct Fixture {
    TestBox box;
    ReplacedRegistry kinds{&box};
    model::Model m{kinds.registry()};
    std::int64_t revision = 0;
    Reply sync(const Json& doc) { return syncModel(m, doc, ++revision); }
};

constexpr double kB1 = 60.0 * 40.0 * 10.0;  // boxDocument: b1 is 60 x 40 x 10 from the origin

// b1 from boxDocument and a second box b2 (f3: x 90..110, y 10..30, z 0..10), then the given steps.
Json twoBodies(const Json& steps) {
    Json all = Json::array({boxStep("f3", 100, 20, 20, 20, 10, "newBody", "b2")});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f3")}));
}

} // namespace

TEST_CASE("body operation newBody: the tool becomes the named body; nothing else changes") {
    Fixture t;
    const Reply plain = t.sync(boxDocument());
    const Reply r = t.sync(twoBodies(Json::array()));
    CHECK(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b2") == doctest::Approx(4000.0).epsilon(1e-9));
    CHECK(bodyResult(r, "b2")["featureId"] == "f3");
    CHECK(faceNames(r, "b2") == std::set<std::string>{"f3:x0", "f3:x1", "f3:y0", "f3:y1", "f3:z0", "f3:z1"});
    // The corners come with their names (BodyResult.vertices).
    CHECK(vertexNames(r, "b2").size() == 8);
    CHECK(vertexNames(r, "b2").count("f3:x1|y1|z1") == 1);
    // b1 is untouched: the same mesh key as without the box.
    CHECK(meshKeyOf(r, "b1") == meshKeyOf(plain, "b1"));
}

TEST_CASE("body operation join: the tool is fused into the body; the new faces keep the tool's names") {
    Fixture t;
    // x 50..70, y 15..25: half of it sticks out of b1.
    const Reply r = t.sync(boxDocument(Json::array({boxStep("f3", 60, 20, 20, 10, 10, "join", "b1")})));
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(r.header["bodies"].size() == 1);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1 + 1000.0).epsilon(1e-9));
    CHECK(bodyResult(r, "b1")["featureId"] == "f3");
    CHECK(faceNames(r, "b1").count("f3:x1") == 1);
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
}

TEST_CASE("body operation cut: a slab through the middle leaves two pieces in one body, named #1 and #2") {
    Fixture t;
    // x 28..32 through the whole body.
    const Reply r = t.sync(boxDocument(Json::array({boxStep("f3", 30, 20, 4, 42, 30, "cut", "b1")})));
    CHECK(stateOf(r, "f3") == "ok");
    REQUIRE(r.header["bodies"].size() == 1);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1 - 4.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(stepResult(r, "f3")["check"]["solids"] == 2);
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f2:end#1") == 1);
    CHECK(faces.count("f2:end#2") == 1);
    CHECK(faces.count("f3:x0") == 1);
    CHECK(faces.count("f3:x1") == 1);
}

TEST_CASE("body operation intersect: only what the body and the tool have in common is left") {
    Fixture t;
    const Reply r = t.sync(boxDocument(Json::array({boxStep("f3", 60, 20, 20, 10, 10, "intersect", "b1")})));
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(1000.0).epsilon(1e-9));
    CHECK(faceNames(r, "b1").count("f3:x0") == 1);  // the tool's wall at x 50
    CHECK(faceNames(r, "b1").count("f2:side:l2") == 1);  // b1's wall at x 60
}

TEST_CASE("body operation with several targets: one tool cuts body and moreTargets; a target it misses stays as it was") {
    Fixture t;
    const Reply before = t.sync(twoBodies(Json::array()));
    // x 50..110, y 18..22: through b1 (x 50..60) and b2 (x 90..110).
    const Reply both = t.sync(twoBodies(Json::array({boxStep("f4", 80, 20, 60, 4, 30, "cut", "b1", Json::array({"b2"}))})));
    CHECK(stateOf(both, "f4") == "ok");
    CHECK(volumeOf(both, "b1") == doctest::Approx(kB1 - 10.0 * 4.0 * 10.0).epsilon(1e-9));
    CHECK(volumeOf(both, "b2") == doctest::Approx(4000.0 - 20.0 * 4.0 * 10.0).epsilon(1e-9));
    CHECK(bodyResult(both, "b1")["featureId"] == "f4");
    CHECK(bodyResult(both, "b2")["featureId"] == "f4");

    // x 98..102: only b2. b1 keeps its state and its mesh key.
    const Reply one = t.sync(twoBodies(Json::array({boxStep("f4", 100, 20, 4, 4, 30, "cut", "b1", Json::array({"b2"}))})));
    CHECK(stateOf(one, "f4") == "ok");
    CHECK(bodyResult(one, "b1")["featureId"] == "f2");
    CHECK(meshKeyOf(one, "b1") == meshKeyOf(before, "b1"));
    CHECK(volumeOf(one, "b2") == doctest::Approx(4000.0 - 4.0 * 4.0 * 10.0).epsilon(1e-9));

    // Intersect with both: each keeps only what it has in common with the tool.
    const Reply common = t.sync(twoBodies(Json::array({boxStep("f4", 80, 20, 60, 4, 30, "intersect", "b1", Json::array({"b2"}))})));
    CHECK(stateOf(common, "f4") == "ok");
    CHECK(volumeOf(common, "b1") == doctest::Approx(10.0 * 4.0 * 10.0).epsilon(1e-9));
    CHECK(volumeOf(common, "b2") == doctest::Approx(20.0 * 4.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("body operation: a cut that reaches no target and an intersection with nothing in common fail by name") {
    Fixture t;
    const Reply before = t.sync(twoBodies(Json::array()));
    const Reply misses = t.sync(twoBodies(Json::array({boxStep("f4", 300, 20, 4, 4, 30, "cut", "b1", Json::array({"b2"}))})));
    CHECK(stateOf(misses, "f4") == "error");
    CHECK(problemOf(misses, "f4") == "cut_misses");
    CHECK(stepResult(misses, "f4")["problem"]["refs"] == Json::array({"b1", "b2"}));
    // A failed step leaves every body as it was.
    CHECK(meshKeyOf(misses, "b1") == meshKeyOf(before, "b1"));
    CHECK(meshKeyOf(misses, "b2") == meshKeyOf(before, "b2"));

    const Reply empty = t.sync(twoBodies(Json::array({boxStep("f4", 300, 20, 4, 4, 30, "intersect", "b1")})));
    CHECK(stateOf(empty, "f4") == "error");
    CHECK(problemOf(empty, "f4") == "intersect_empty");
    CHECK(stepResult(empty, "f4")["problem"]["refs"] == Json::array({"b1"}));
    CHECK(meshKeyOf(empty, "b1") == meshKeyOf(before, "b1"));

    // A join that does not touch the body (combine's own problem).
    const Reply apart = t.sync(twoBodies(Json::array({boxStep("f4", 300, 20, 4, 4, 30, "join", "b1")})));
    CHECK(problemOf(apart, "f4") == "join_disjoint");
}

TEST_CASE("body operation: a target whose step failed gives upstream_failed naming that step") {
    Fixture t;
    // b2 comes from an extrusion of a sketch with a contradicting dimension: the sketch fails, so does the extrusion, and the
    // cut cannot run.
    Json conflict = rectangle();
    conflict["constraints"].push_back(dimension("d3", "distance", {"l3"}, mm(50)));
    const Reply r = t.sync(boxDocument(Json::array({sketchStep("f3", suffixed(conflict, "a")), profileExtrude("f5", "f3", "l1a,l2a,l3a,l4a", 10, "newBody", "b2"),
                                                    boxStep("f4", 30, 20, 4, 4, 30, "cut", "b1", Json::array({"b2"}))}),
                                       Json::array({body("b2", "f5")})));
    CHECK(stateOf(r, "f3") == "error");
    CHECK(stateOf(r, "f5") == "error");
    CHECK(problemOf(r, "f4") == "upstream_failed");
    CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"f5"}));
    CHECK(bodyResult(r, "b1")["featureId"] == "f2");
}

TEST_CASE("body operation: the cache keeps a step whose targets did not change and rebuilds it when one did") {
    Fixture t;
    const Json doc = twoBodies(Json::array({boxStep("f4", 80, 20, 60, 4, 30, "cut", "b1", Json::array({"b2"}))}));
    const Reply first = t.sync(doc);
    const Reply again = t.sync(doc);
    CHECK(stepResult(again, "f4").value("cached", false));
    CHECK(again.payload == first.payload);
    // b2 wider (x 85..115): f4 must be built again and cuts more of it (x 85..110).
    Json wider = doc;
    stepOf(wider, "f3")["width"] = mm(30.0);
    const Reply changed = t.sync(wider);
    CHECK_FALSE(stepResult(changed, "f4").value("cached", false));
    CHECK(volumeOf(changed, "b2") == doctest::Approx(30.0 * 20.0 * 10.0 - 25.0 * 4.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("body operation: documents with impossible targets are refused with the path") {
    Fixture t;
    const auto refused = [&](const Json& doc, const std::string& text) {
        INFO(text);
        Json msg{{"revision", ++t.revision}, {"document", doc}, {"purpose", "commit"}};
        protocol::ModelSyncCommand command;
        protocol::parse(msg, command);
        try {
            (void)t.m.sync(command, [] { return false; });
            FAIL("not refused");
        } catch (const EngineError& e) {
            CHECK(e.code() == "bad_document");
            CHECK(std::string(e.what()).find(text) != std::string::npos);
        }
    };
    refused(twoBodies(Json::array({boxStep("f4", 60, 20, 20, 10, 10, "join", "b1", Json::array({"b2"}))})),
            "moreTargets (f4) is only allowed with cut and intersect; a join changes exactly one body");
    refused(boxDocument(Json::array({boxStep("f3", 100, 20, 4, 4, 4, "newBody", "b2", Json::array({"b1"}))}), Json::array({body("b2", "f3")})),
            "only allowed with cut and intersect, not with newBody");
    refused(twoBodies(Json::array({boxStep("f4", 60, 20, 20, 10, 10, "cut", "b1", Json::array({"b1"}))})), "names the body \"b1\" twice as a target");
    // A target created only after the step.
    refused(boxDocument(Json::array({boxStep("f3", 60, 20, 20, 10, 10, "cut", "b2"), boxStep("f4", 100, 20, 20, 20, 10, "newBody", "b2")}),
                        Json::array({body("b2", "f4")})),
            "names the body \"b2\" to cut, which no earlier step of the timeline creates");
    // A new body listed as made by another step.
    refused(boxDocument(Json::array({boxStep("f3", 100, 20, 4, 4, 4, "newBody", "b2")}), Json::array({body("b2", "f2")})),
            "is listed as created by \"f2\"");
}
