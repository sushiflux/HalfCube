// Shared helpers of the step kinds through a whole rebuild and on their own:
//   resolvePlane   (features/geom_ref.hpp): a test kind replaces the box primitive, resolves its PlaneRef and reports the frame
//                  as StepStatus.frame, so it is compared with the frame of a sketch on the same plane;
//   findBodyPart   (features/geom_ref.hpp): a test thicken finds its first face as a single field ("faces", not "faces[0]");
//   addWarning     (features/feature.hpp): the test thicken warns, the step still builds its body;
//   StepStatus.threads: the test thicken reports one ThreadGeometry, which the answer carries;
//   publishTools   (features/body_operation.hpp): on its own.
#include "core/errors.hpp"
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/naming_fixture.hpp"
#include "model/document.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

const features::FeatureKind& builtin(const char* type) { return *features::builtinRegistry().find(type); }

features::StepOutcome failedWith(protocol::Problem p) {
    features::StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(p);
    return out;
}

// A box primitive that only resolves its plane: a small box far away as its new body, the frame as StepStatus.frame.
class PlacedBox final : public features::FeatureKind {
public:
    const char* type() const override { return "box"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin("box").check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin("box").needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        const auto& f = features::as<protocol::BoxFeature>(feature);
        auto plane = std::make_unique<features::ResolvedPlane>(resolve(f, ctx));
        features::StepKey k;
        k.text = "test placed box\n" + protocol::toJsonValue(feature).dump() + "\n" + plane->key;
        k.resolved = std::move(plane);
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved* resolved) const override {
        const auto& f = features::as<protocol::BoxFeature>(feature);
        // The plane resolved by key() comes back here (resolved may be null: then it is resolved again).
        features::ResolvedPlane own;
        const auto* plane = dynamic_cast<const features::ResolvedPlane*>(resolved);
        if (!plane) {
            own = resolve(f, ctx);
            plane = &own;
        }
        if (plane->problem) return failedWith(*plane->problem);
        model::BodyShape tool = namedBox(f.id, gp_Pnt(300, 0, 0), gp_Pnt(310, 10, 10));
        features::StepOutcome out = features::applyBodyOperation(std::move(tool), features::bodyOperationOf(f), ctx, {f.id, "Box " + f.id, "the box"});
        out.status.frame = model::toProtocol(plane->frame);
        return out;
    }

private:
    static features::ResolvedPlane resolve(const protocol::BoxFeature& f, const features::StepContext& ctx) {
        return features::resolvePlane(f.plane, ctx, {"Box " + f.id, f.id, "plane"}, "a primitive");
    }
};

// A thicken that finds its first face with findBodyPart; with side "both" it warns and reports a thread.
class WarningThicken final : public features::FeatureKind {
public:
    const char* type() const override { return "thicken"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin("thicken").check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin("thicken").needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        const auto& f = features::as<protocol::ThickenFeature>(feature);
        features::StepKey k;
        k.text = "test warning thicken\n" + protocol::toJsonValue(feature).dump() + "\n" + features::bodyOperationKey(features::bodyOperationOf(f), ctx);
        if (const auto state = ctx.body(f.faces.front().body)) k.text += "\n" + state->stepKeyHash;
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        const auto& f = features::as<protocol::ThickenFeature>(feature);
        const features::FoundParts found = features::findBodyPart(f.faces.front().body, f.faces.front().face, hc::naming::RefKind::Face,
                                                                  hc::naming::RefUse::Single, ctx, {"Thicken " + f.id, f.id, "faces"});
        if (!found.found()) return failedWith(*found.problem);
        model::BodyShape tool = namedBox(f.id, gp_Pnt(400, 0, 0), gp_Pnt(410, 10, 10));
        features::StepOutcome out = features::applyBodyOperation(std::move(tool), features::bodyOperationOf(f), ctx, {f.id, "Thicken " + f.id, "the test body"});
        if (f.side == "both") {
            protocol::ThreadGeometry thread;
            thread.face = {f.faces.front().body, found.parts.front()->name};
            thread.origin = {0.0, 0.0, 10.0};
            thread.direction = {0.0, 0.0, 1.0};
            thread.length = 12.0;
            thread.faceDiameter = 10.0;
            thread.majorDiameter = 10.0;
            thread.minorDiameter = 8.5;
            thread.pitch = 1.5;
            out.status.threads = std::vector<protocol::ThreadGeometry>{thread};
            CHECK(features::addWarning(out, features::makeProblem("sketch_plane_turned", "Thicken " + f.id + ": a test remark.", {f.id})));
        }
        return out;
    }
};

struct Fixture {
    PlacedBox box;
    WarningThicken thicken;
    ReplacedRegistry kinds{&box, &thicken};
    model::Model m{kinds.registry()};
    std::int64_t revision = 0;
    Reply sync(const Json& doc) { return syncModel(m, doc, ++revision); }
};

const Json kUp{{"x", 0.0}, {"y", 1.0}, {"z", 0.0}};

Json boxOn(const std::string& id, const Json& plane, const std::string& body) {
    return {{"id", id},
            {"type", "box"},
            {"name", id},
            {"component", "root"},
            {"plane", plane},
            {"center", {{"x", 0.0}, {"y", 0.0}}},
            {"width", mm(10)},
            {"depth", mm(10)},
            {"height", mm(10)},
            {"operation", "newBody"},
            {"body", body}};
}

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return {{"id", id},
            {"type", "constructionPlane"},
            {"name", id},
            {"component", "root"},
            {"visible", true},
            {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

Json sketchOn(const std::string& id, const Json& plane, const std::string& suffix) {
    return {{"id", id}, {"type", "sketch"}, {"name", id}, {"component", "root"}, {"visible", true}, {"plane", plane}, {"sketch", suffixed(rectangle(10, 10), suffix)}};
}

Json originPlane(const char* p) { return {{"kind", "originPlane"}, {"plane", p}}; }
Json onConstruction(const char* step) { return {{"kind", "construction"}, {"step", step}, {"up", kUp}}; }
Json onFace(const char* b, const char* f) { return {{"kind", "bodyFace"}, {"face", {{"body", b}, {"face", f}}}, {"up", kUp}}; }

Json thickenStep(const std::string& id, const std::string& face, const std::string& side) {
    return {{"id", id},
            {"type", "thicken"},
            {"name", id},
            {"component", "root"},
            {"faces", Json::array({{{"body", "b1"}, {"face", face}}})},
            {"thickness", mm(2.0)},
            {"side", side},
            {"operation", "newBody"},
            {"body", "bt"}};
}

} // namespace

TEST_CASE("plane resolver: an origin plane, a construction plane and a planar face give the frame a sketch on that plane has") {
    Fixture t;
    const Json doc = boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 5.0), sketchOn("f4", onConstruction("f3"), "a"),
                                              boxOn("f5", onConstruction("f3"), "b2"), sketchOn("f6", onFace("b1", "f2:end"), "b"),
                                              boxOn("f7", onFace("b1", "f2:end"), "b3"), sketchOn("f8", originPlane("xz"), "c"), boxOn("f9", originPlane("xz"), "b4")}),
                                 Json::array({body("b2", "f5"), body("b3", "f7"), body("b4", "f9")}));
    const Reply r = t.sync(doc);
    for (const auto& [sketch, box] : {std::pair{"f4", "f5"}, std::pair{"f6", "f7"}, std::pair{"f8", "f9"}}) {
        INFO(box);
        CHECK(stateOf(r, box) == "ok");
        REQUIRE(stepResult(r, sketch).contains("frame"));
        REQUIRE(stepResult(r, box).contains("frame"));
        CHECK(stepResult(r, box)["frame"] == stepResult(r, sketch)["frame"]);
    }
    // A face plane keeps the sketch rule: the model origin moved perpendicularly onto the face, not the middle of the face.
    const Json& face = stepResult(r, "f7")["frame"];
    CHECK(face["origin"]["x"].get<double>() == doctest::Approx(0.0));
    CHECK(face["origin"]["y"].get<double>() == doctest::Approx(0.0));
    CHECK(face["origin"]["z"].get<double>() == doctest::Approx(10.0));
    CHECK(stepResult(r, "f5")["frame"]["origin"]["z"].get<double>() == doctest::Approx(5.0));

    // The key holds the frame: unchanged, the step comes from the cache; a higher plane builds it again.
    const Reply again = t.sync(doc);
    CHECK(stepResult(again, "f5").value("cached", false));
    Json higher = doc;
    stepOf(higher, "f3")["definition"]["distance"] = mm(7.0);
    const Reply moved = t.sync(higher);
    CHECK_FALSE(stepResult(moved, "f5").value("cached", false));
    CHECK(stepResult(moved, "f5")["frame"]["origin"]["z"].get<double>() == doctest::Approx(7.0));
}

TEST_CASE("plane resolver: a lost face, a face that is not planar and a failed construction plane fail by name") {
    Fixture t;
    const Reply lost = t.sync(boxDocument(Json::array({boxOn("f3", onFace("b1", "f2:side:l9"), "b2")}), Json::array({body("b2", "f3")})));
    checkLost(lost, "f3", "plane.face");
    CHECK(stepResult(lost, "f3")["problem"]["reference"]["name"] == "f2:side:l9");

    // b2 is a cylinder (disc c1 extruded by f4); its side is not planar.
    const Json cylinder = Json::array({sketchStep("f3", disc("1", 100, 20, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2"),
                                       boxOn("f5", onFace("b2", "f4:side:c1"), "b3")});
    const Reply round = t.sync(boxDocument(cylinder, Json::array({body("b2", "f4"), body("b3", "f5")})));
    CHECK(problemOf(round, "f5") == "face_not_planar");
    CHECK(stepResult(round, "f5")["problem"]["message"] ==
          "Box f5: the face f4:side:c1 of body b2 is not planar; a primitive stands on a plane or a planar face.");
    CHECK(stepResult(round, "f5")["problem"]["refs"] == Json::array({"b2", "f4:side:c1"}));

    // The construction plane is offset from a face that is gone, so it fails, and the box on it with it.
    const Reply broken = t.sync(boxDocument(Json::array({offsetPlane("f3", {{"kind", "bodyFace"}, {"face", {{"body", "b1"}, {"face", "f2:side:l9"}}}}, 5.0),
                                                         boxOn("f4", onConstruction("f3"), "b2")}),
                                            Json::array({body("b2", "f4")})));
    CHECK(stateOf(broken, "f3") == "error");
    CHECK(problemOf(broken, "f4") == "upstream_failed");
    CHECK(stepResult(broken, "f4")["problem"]["refs"] == Json::array({"f3"}));
}

TEST_CASE("single part: a field that holds one name is named as it is, without [0]") {
    Fixture t;
    const Reply lost = t.sync(boxDocument(Json::array({thickenStep("f3", "f2:side:l9", "outside")}), Json::array({body("bt", "f3")})));
    checkLost(lost, "f3", "faces");
}

TEST_CASE("warning: a step that built with a remark keeps its body; the answer carries its threads") {
    Fixture t;
    const Reply r = t.sync(boxDocument(Json::array({thickenStep("f3", "f2:end", "both")}), Json::array({body("bt", "f3")})));
    CHECK(stateOf(r, "f3") == "warning");
    CHECK(problemOf(r, "f3") == "sketch_plane_turned");
    CHECK(r.header["outcome"] == "warning");
    CHECK(hasBody(r, "bt"));
    CHECK(bodyResult(r, "bt")["featureId"] == "f3");
    const Json& s = stepResult(r, "f3");
    REQUIRE(s.contains("threads"));
    REQUIRE(s["threads"].size() == 1);
    CHECK(s["threads"][0]["length"].get<double>() == doctest::Approx(12.0));
    CHECK(s["threads"][0]["face"]["face"] == "f2:end");
    CHECK(s["threads"][0]["pitch"].get<double>() == doctest::Approx(1.5));
    // Without the remark: ok, no problem, no threads.
    const Reply plain = t.sync(boxDocument(Json::array({thickenStep("f3", "f2:end", "outside")}), Json::array({body("bt", "f3")})));
    CHECK(stateOf(plain, "f3") == "ok");
    CHECK_FALSE(stepResult(plain, "f3").contains("problem"));
    CHECK_FALSE(stepResult(plain, "f3").contains("threads"));
}

TEST_CASE("addWarning: only a step that built takes a remark, and only its first one") {
    features::StepOutcome ok;
    ok.status.state = "ok";
    CHECK(features::addWarning(ok, features::makeProblem("sketch_plane_turned", "first")));
    CHECK(ok.status.state == "warning");
    CHECK_FALSE(features::addWarning(ok, features::makeProblem("sketch_plane_turned", "second")));
    CHECK(ok.status.problem->message == "first");

    features::StepOutcome failed = failedWith(features::makeProblem("kernel_failed", "broken"));
    CHECK_FALSE(features::addWarning(failed, features::makeProblem("sketch_plane_turned", "remark")));
    CHECK(failed.status.state == "error");
    CHECK(failed.status.problem->code == "kernel_failed");
}

TEST_CASE("publishTools: the tools of a step outside applyBodyOperation become its ToolBodyData; a failed step publishes nothing") {
    const model::BodyShape a = namedBox("f5", gp_Pnt(0, 0, 0), gp_Pnt(1, 1, 1));
    const model::BodyShape b = namedBox("f5", gp_Pnt(5, 0, 0), gp_Pnt(6, 1, 1));
    features::StepOutcome out;
    out.status.state = "ok";
    features::publishTools(out, "cut", {a, b});
    const auto* data = dynamic_cast<const features::ToolBodyData*>(out.data.get());
    REQUIRE(data != nullptr);
    CHECK(data->operation == "cut");
    CHECK(data->tool.faces.size() == 6);
    REQUIRE(data->moreTools.size() == 1);
    CHECK(data->moreTools.front().faces.front().name.starts_with("f5:"));

    features::StepOutcome failed = failedWith(features::makeProblem("kernel_failed", "broken"));
    features::publishTools(failed, "cut", {a});
    CHECK(failed.data == nullptr);

    features::StepOutcome empty;
    empty.status.state = "ok";
    CHECK_THROWS_AS(features::publishTools(empty, "join", {}), EngineError);
}
