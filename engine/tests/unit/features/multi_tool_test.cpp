// Several tool bodies at once (features::applyBodyOperations), the check every kind runs on its tool (features::checkTool) and
// the names of transformed copies (naming/copy.hpp), through a whole rebuild: a test kind replaces the stub of the pattern and
// copies the bodies of `objects` along +x with naming::transformedCopy, so new bodies, join, cut and intersect with several
// tools run as the pattern and mirror kinds run them. A second test kind replaces the box primitive (as in
// body_operation_test.cpp) to make the bodies the patterns copy and cut.
#include "core/errors.hpp"
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/naming_fixture.hpp"
#include "naming/copy.hpp"
#include "naming/resolve.hpp"

#include <BRepGProp.hxx>
#include <GProp_GProps.hxx>
#include <gp_Ax2.hxx>
#include <gp_Trsf.hxx>

#include <doctest/doctest.h>

#include <algorithm>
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

// The box primitive on the xy origin plane: centred on its center in x and y, from z = 0 up to its height.
class TestBox final : public features::FeatureKind {
public:
    const char* type() const override { return "box"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin("box").check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin("box").needs(f, ctx); }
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
        const features::ToolCheck c = features::checkTool(tool, {}, "Box " + f.id, ctx.cancelled());
        if (!c.ok()) return failedWith(*c.problem);
        return features::applyBodyOperation(std::move(tool), features::bodyOperationOf(f), ctx, {f.id, "Box " + f.id, "the box"}, c.check);
    }
};

// A pattern of the first body of `objects` along +x: place i (1 .. count1 - 1, the places of `skipped` left out) is the body
// moved by i x spacing1, named with the copy word i. Every copy is checked with checkTool; then applyBodyOperations.
class TestPattern final : public features::FeatureKind {
public:
    const char* type() const override { return "pattern"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin("pattern").check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin("pattern").needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        const auto& f = features::as<protocol::PatternFeature>(feature);
        features::StepKey k;
        k.text = "test pattern\n" + protocol::toJsonValue(feature).dump() + "\n" + features::bodyOperationKey(features::bodyOperationOf(f), ctx);
        for (const std::string& o : f.objects)
            if (const auto state = ctx.body(o)) k.text += "\n" + o + " " + state->stepKeyHash;
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        const auto& f = features::as<protocol::PatternFeature>(feature);
        const auto source = ctx.body(f.objects.front());
        REQUIRE(source.has_value());
        std::vector<model::BodyShape> tools;
        std::vector<protocol::StepCheck> checks;
        const auto count = static_cast<std::int64_t>(f.count1.value);
        for (std::int64_t i = 1; i < count; ++i) {
            if (f.skipped && std::any_of(f.skipped->begin(), f.skipped->end(), [&](const protocol::PatternPlace& p) { return p.index1 == i; })) continue;
            gp_Trsf move;
            move.SetTranslation(gp_Vec(f.spacing1.value * static_cast<double>(i), 0.0, 0.0));
            model::BodyShape copy = hc::naming::transformedCopy(source->shape, move, std::to_string(i), f.id);
            const features::ToolCheck c = features::checkTool(copy, {}, "Pattern " + f.id + " (copy " + std::to_string(i) + ")", ctx.cancelled());
            if (!c.ok()) return failedWith(*c.problem);
            tools.push_back(std::move(copy));
            checks.push_back(c.check);
        }
        return features::applyBodyOperations(std::move(tools), features::bodyOperationOf(f), ctx, {f.id, "Pattern " + f.id, "the copies"}, checks);
    }
};

Json boxStep(const std::string& id, double cx, double cy, double width, double depth, double height, const std::string& operation, const std::string& body) {
    return {{"id", id},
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
}

Json patternStep(const std::string& id, const std::string& object, int count, double spacing, const std::string& operation, const std::string& body,
                 const Json& moreTargets = Json(), const Json& skipped = Json()) {
    Json s{{"id", id},
           {"type", "pattern"},
           {"name", id},
           {"component", "root"},
           {"source", "bodies"},
           {"objects", Json::array({object})},
           {"layout", "rectangular"},
           {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}},
           {"count1", {{"value", count}}},
           {"distribution", "spacing"},
           {"spacing1", mm(spacing)},
           {"operation", operation},
           {"body", body}};
    if (!moreTargets.is_null()) s["moreTargets"] = moreTargets;
    if (!skipped.is_null()) s["skipped"] = skipped;
    return s;
}

struct Fixture {
    TestBox box;
    TestPattern pattern;
    ReplacedRegistry kinds{&box, &pattern};
    model::Model m{kinds.registry()};
    std::int64_t revision = 0;
    Reply sync(const Json& doc) { return syncModel(m, doc, ++revision); }
    // The document is refused with bad_document and a message holding text.
    void refused(const Json& doc, const std::string& text) {
        INFO(text);
        Json msg{{"revision", ++revision}, {"document", doc}, {"purpose", "commit"}};
        protocol::ModelSyncCommand command;
        protocol::parse(msg, command);
        try {
            (void)m.sync(command, [] { return false; });
            FAIL("not refused");
        } catch (const EngineError& e) {
            CHECK(e.code() == "bad_document");
            CHECK(std::string(e.what()).find(text) != std::string::npos);
        }
    }
};

constexpr double kB1 = 60.0 * 40.0 * 10.0;  // boxDocument: b1 is 60 x 40 x 10 from the origin

// b1, then a tool box b2 (f3: x -40..-20, y 10..30, z 0..30) and a small box b3 (f4) at (x3, 20), 4 x 4 x 4, then the steps.
Json withTools(double x3, const Json& steps) {
    Json all = Json::array({boxStep("f3", -30, 20, 20, 20, 30, "newBody", "b2"), boxStep("f4", x3, 20, 4, 4, 4, "newBody", "b3")});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f3"), body("b3", "f4")}));
}

double volume(const TopoDS_Shape& s) {
    GProp_GProps g;
    BRepGProp::VolumeProperties(s, g);
    return g.Mass();
}

} // namespace

// ---------------------------------------------------------------------------------------------- names of copies

TEST_CASE("copy names: every part keeps its name with @<copy>; the copy word is the place, so leaving one out renames nothing") {
    const model::BodyShape box = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    gp_Trsf move;
    move.SetTranslation(gp_Vec(20, 0, 0));
    const model::BodyShape one = hc::naming::transformedCopy(box, move, "1", "f5");
    move.SetTranslation(gp_Vec(60, 0, 0));
    const model::BodyShape three = hc::naming::transformedCopy(box, move, "3", "f5");

    REQUIRE(one.faces.size() == box.faces.size());
    REQUIRE(one.edges.size() == box.edges.size());
    REQUIRE(one.vertices.size() == box.vertices.size());
    for (std::size_t i = 0; i < box.faces.size(); ++i) {
        CHECK(one.faces[i].name == box.faces[i].name + "@1");
        CHECK(three.faces[i].name == box.faces[i].name + "@3");
    }
    CHECK(one.edges.front().name == box.edges.front().name + "@1");
    CHECK(three.vertices.back().name == box.vertices.back().name + "@3");
    // The history says which source name each copy name came from, in the step that made the copy.
    CHECK(one.history.step == "f5");
    CHECK(one.history.entries.size() == box.faces.size() + box.edges.size() + box.vertices.size());
    CHECK(one.history.entries.front().input == box.faces.front().name);
    CHECK(one.history.entries.front().relation == "generated");
    CHECK(one.history.entries.front().outputs == std::vector<std::string>{box.faces.front().name + "@1"});
    // The copy stands where it was moved to, and its face at the smallest x is the image of the source's.
    const auto x0 = std::find_if(one.faces.begin(), one.faces.end(), [](const model::Named& n) { return n.name == "f2:x0@1"; });
    REQUIRE(x0 != one.faces.end());
    GProp_GProps g;
    BRepGProp::SurfaceProperties(x0->shape, g);
    CHECK(g.CentreOfMass().X() == doctest::Approx(20.0));

    // Pieces of a cut copy follow the copy word: the three rules of naming/resolve.hpp read copy names unchanged.
    CHECK(hc::naming::isPieceOf("f2:x0@1#2", "f2:x0@1"));
    CHECK_FALSE(hc::naming::isPieceOf("f2:x0@12", "f2:x0@1"));

    CHECK(hc::naming::copyName("f3:side:l2", "m") == "f3:side:l2@m");
    CHECK_THROWS_AS(hc::naming::copyName("f3:x0", ""), EngineError);
    CHECK_THROWS_AS(hc::naming::copyName("f3:x0", "1@2"), EngineError);
    CHECK_THROWS_AS(hc::naming::copyName("f3:x0", "1#2"), EngineError);
    CHECK_THROWS_AS(hc::naming::copyName("f3:x0", "a:b"), EngineError);
}

TEST_CASE("copy names: a mirror image and a scaled copy are valid solids that pass the tool check; a wrong expectation fails it") {
    const model::BodyShape box = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    gp_Trsf mirror;
    mirror.SetMirror(gp_Ax2(gp_Pnt(20, 0, 0), gp_Dir(1, 0, 0)));
    const model::BodyShape m = hc::naming::transformedCopy(box, mirror, "m", "f5");
    // A mirror turns the solid inside out unless the copy gets its own geometry: the volume stays positive.
    CHECK(volume(m.shape) == doctest::Approx(1000.0));
    kernel::Expectation same;
    same.volume = 1000.0;
    same.faceCount = 6;
    const features::ToolCheck mc = features::checkTool(m, same, "Mirror f5");
    CHECK(mc.ok());
    CHECK(mc.check.valid);
    CHECK(mc.check.solids == 1);
    CHECK(mc.check.volume == doctest::Approx(1000.0));
    // The mirrored face at the smallest x of the source lies at x = 40 now.
    const auto x0 = std::find_if(m.faces.begin(), m.faces.end(), [](const model::Named& n) { return n.name == "f2:x0@m"; });
    REQUIRE(x0 != m.faces.end());
    GProp_GProps g;
    BRepGProp::SurfaceProperties(x0->shape, g);
    CHECK(g.CentreOfMass().X() == doctest::Approx(40.0));

    gp_Trsf scale;
    scale.SetScale(gp_Pnt(0, 0, 0), 2.0);
    const model::BodyShape s = hc::naming::transformedCopy(box, scale, "2", "f5");
    kernel::Expectation bigger;
    bigger.volume = 8000.0;
    CHECK(features::checkTool(s, bigger, "Pattern f5").ok());
    // The kind expected the source's size: result_implausible with both volumes.
    const features::ToolCheck wrong = features::checkTool(s, same, "Pattern f5");
    REQUIRE_FALSE(wrong.ok());
    CHECK(wrong.problem->code == "result_implausible");
    CHECK(wrong.check.volume == doctest::Approx(8000.0));
    REQUIRE(wrong.check.expectedVolume.has_value());
    CHECK(*wrong.check.expectedVolume == doctest::Approx(1000.0));
}

TEST_CASE("tool check: a part without a name is a bug of the kind (internal); a cancel after the kernel calls is honoured") {
    model::BodyShape box = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    model::BodyShape unnamed = box;
    unnamed.faces.pop_back();
    try {
        (void)features::checkTool(unnamed, {}, "Box f2");
        FAIL("not refused");
    } catch (const EngineError& e) {
        CHECK(e.code() == "internal");
    }
    try {
        (void)features::checkTool(box, {}, "Box f2", [] { return true; });
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(e.code() == "cancelled");
    }
}

// ---------------------------------------------------------------------------------------------- several tools in a rebuild

TEST_CASE("several tools, newBody: one copy = one body, in the order the components list them, with the check of the tools") {
    Fixture t;
    const Reply plain = t.sync(boxDocument());
    // Copies at x 70..130 and 140..200 become b2 and b3.
    const Reply r = t.sync(boxDocument(Json::array({patternStep("f3", "b1", 3, 70, "newBody", "b2")}), Json::array({body("b2", "f3"), body("b3", "f3")})));
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b2") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(volumeOf(r, "b3") == doctest::Approx(kB1).epsilon(1e-9));
    CHECK(bodyResult(r, "b2")["featureId"] == "f3");
    CHECK(bodyResult(r, "b3")["featureId"] == "f3");
    CHECK(faceNames(r, "b2").count("f2:end@1") == 1);
    CHECK(faceNames(r, "b3").count("f2:end@2") == 1);
    CHECK(edgeNames(r, "b3").count("f2:lateral:p2@2") == 1);
    // newBody reports the check of the tools (applyBodyOperation alone leaves it empty).
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);
    CHECK(stepResult(r, "f3")["check"]["solids"] == 1);
    CHECK(meshKeyOf(r, "b1") == meshKeyOf(plain, "b1"));

    // Place 2 left out: copies 1 and 3, so b3 is copy 3 and keeps names that say so; copy 1 keeps its names.
    const Reply skipped = t.sync(boxDocument(Json::array({patternStep("f3", "b1", 4, 70, "newBody", "b2", Json(), Json::array({{{"index1", 2}}}))}),
                                             Json::array({body("b2", "f3"), body("b3", "f3")})));
    CHECK(stateOf(skipped, "f3") == "ok");
    CHECK(faceNames(skipped, "b2") == faceNames(r, "b2"));
    CHECK(faceNames(skipped, "b3").count("f2:end@3") == 1);
    CHECK(faceNames(skipped, "b3").count("f2:end@2") == 0);

    // The box step reports its tool's check too (the overload with the check).
    const Reply single = t.sync(boxDocument(Json::array({boxStep("f3", 100, 20, 20, 20, 10, "newBody", "b2")}), Json::array({body("b2", "f3")})));
    CHECK(stepResult(single, "f3")["check"]["valid"] == true);
    CHECK(stepResult(single, "f3")["check"]["volume"].get<double>() == doctest::Approx(4000.0));
}

TEST_CASE("several tools, newBody: more copies than bodies listed for the step is a document the app wrote wrong") {
    Fixture t;
    t.refused(boxDocument(Json::array({patternStep("f3", "b1", 4, 70, "newBody", "b2")}), Json::array({body("b2", "f3"), body("b3", "f3")})),
              "makes 3 new bodies, but the components list 2 bodies created by it (b2, b3)");
}

TEST_CASE("several tools, join: the copies are fused into the body one after the other; one that does not touch fails by name") {
    Fixture t;
    // Copies at x 50..110 and 100..160: each overlaps what is there by 10 mm.
    const Reply r = t.sync(boxDocument(Json::array({patternStep("f3", "b1", 3, 50, "join", "b1")})));
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(r.header["bodies"].size() == 1);
    CHECK(volumeOf(r, "b1") == doctest::Approx(160.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(faceNames(r, "b1").count("f2:side:l2@2") == 1);  // the wall at x 160
    CHECK(stepResult(r, "f3")["check"]["valid"] == true);

    const Reply apart = t.sync(boxDocument(Json::array({patternStep("f3", "b1", 3, 70, "join", "b1")})));
    CHECK(problemOf(apart, "f3") == "join_disjoint");
    CHECK(bodyResult(apart, "b1")["featureId"] == "f2");
}

TEST_CASE("several tools, cut: every copy cuts every target; a target no copy reaches stays; none reached at all is cut_misses") {
    Fixture t;
    const Reply before = t.sync(withTools(300, Json::array()));
    // Copies of b2 at x -10..10 and 20..40 (y 10..30) cut b1; b3 at x 300 is reached by none and stays as it is.
    const Reply r = t.sync(withTools(300, Json::array({patternStep("f5", "b2", 3, 30, "cut", "b1", Json::array({"b3"}))})));
    CHECK(stateOf(r, "f5") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1 - 10.0 * 20.0 * 10.0 - 20.0 * 20.0 * 10.0).epsilon(1e-9));
    CHECK(bodyResult(r, "b1")["featureId"] == "f5");
    CHECK(bodyResult(r, "b3")["featureId"] == "f4");
    CHECK(meshKeyOf(r, "b3") == meshKeyOf(before, "b3"));
    CHECK(meshKeyOf(r, "b2") == meshKeyOf(before, "b2"));  // the source of the copies is not changed
    // The walls of the pockets carry the copies' names.
    CHECK(faceNames(r, "b1").count("f3:x1@1") == 1);
    CHECK(faceNames(r, "b1").count("f3:x0@2") == 1);

    const Reply misses = t.sync(withTools(300, Json::array({patternStep("f5", "b2", 3, 1000, "cut", "b1", Json::array({"b3"}))})));
    CHECK(problemOf(misses, "f5") == "cut_misses");
    CHECK(stepResult(misses, "f5")["problem"]["refs"] == Json::array({"b1", "b3"}));
    CHECK(stepResult(misses, "f5")["problem"]["message"].get<std::string>().find("none of its 2 tool bodies") != std::string::npos);
    CHECK(meshKeyOf(misses, "b1") == meshKeyOf(before, "b1"));
}

TEST_CASE("several tools, intersect: what lies inside at least one copy is left; a target inside them stays; nothing in common fails") {
    Fixture t;
    // b3 (x 28..32, y 18..22, z 0..4) lies wholly inside copy 2 (x 20..40, y 10..30, z 0..30).
    const Reply before = t.sync(withTools(30, Json::array()));
    const Reply r = t.sync(withTools(30, Json::array({patternStep("f5", "b2", 3, 30, "intersect", "b1", Json::array({"b3"}))})));
    CHECK(stateOf(r, "f5") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(10.0 * 20.0 * 10.0 + 20.0 * 20.0 * 10.0).epsilon(1e-9));
    CHECK(bodyResult(r, "b1")["featureId"] == "f5");
    CHECK(bodyResult(r, "b3")["featureId"] == "f4");
    CHECK(meshKeyOf(r, "b3") == meshKeyOf(before, "b3"));
    CHECK(faceNames(r, "b1").count("f3:x0@2") == 1);  // the wall at x 20 comes from copy 2

    const Reply empty = t.sync(withTools(30, Json::array({patternStep("f5", "b2", 3, 1000, "intersect", "b1")})));
    CHECK(problemOf(empty, "f5") == "intersect_empty");
    CHECK(stepResult(empty, "f5")["problem"]["refs"] == Json::array({"b1"}));
    CHECK(meshKeyOf(empty, "b1") == meshKeyOf(before, "b1"));
}

TEST_CASE("several tools: the cache keeps the step while nothing changed and rebuilds it when the copied body changed") {
    Fixture t;
    const Json doc = withTools(300, Json::array({patternStep("f5", "b2", 3, 30, "cut", "b1")}));
    const Reply first = t.sync(doc);
    const Reply again = t.sync(doc);
    CHECK(stepResult(again, "f5").value("cached", false));
    CHECK(again.payload == first.payload);
    // b2 narrower (x -35..-25): the copies cut less (copy 1 x -5..5, copy 2 x 25..35).
    Json narrower = doc;
    stepOf(narrower, "f3")["width"] = mm(10.0);
    const Reply changed = t.sync(narrower);
    CHECK_FALSE(stepResult(changed, "f5").value("cached", false));
    CHECK(volumeOf(changed, "b1") == doctest::Approx(kB1 - 5.0 * 20.0 * 10.0 - 10.0 * 20.0 * 10.0).epsilon(1e-9));
}
