// The combine step through a whole rebuild, as a client sends it: join, cut and intersect of a target body with one or
// more tool bodies, the tools ending with the step (or staying with keepTools), the volumes worked out by hand, the problems by their
// codes, the structural refusals with their paths, the cache, and a cancel at any check. The boolean itself (features/combine_ops.hpp) has its
// own tests in ../combine_test.cpp; here it is driven by the step.
#include "core/errors.hpp"
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/naming_fixture.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

#include <doctest/doctest.h>

#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A rectangle x0..x1 by y0..y1 whose corners are all fixed (so a body of it has the same place whatever else changes). Ids carry the tag:
// points p<tag>1..4, lines l<tag>1 (y0 side), l<tag>2 (x1 side), l<tag>3 (y1 side), l<tag>4 (x0 side).
Json rectSketch(const std::string& tag, double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("p" + tag + "1", x0, y0), point("p" + tag + "2", x1, y0), point("p" + tag + "3", x1, y1), point("p" + tag + "4", x0, y1)})},
           {"lines", Json::array({line("l" + tag + "1", "p" + tag + "1", "p" + tag + "2"), line("l" + tag + "2", "p" + tag + "2", "p" + tag + "3"),
                                  line("l" + tag + "3", "p" + tag + "3", "p" + tag + "4"), line("l" + tag + "4", "p" + tag + "4", "p" + tag + "1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    for (int i = 1; i <= 4; ++i) s["constraints"].push_back(constraint("k" + tag + std::to_string(i), "fix", {"p" + tag + std::to_string(i)}));
    return s;
}

std::string regionOf(const std::string& tag) { return "l" + tag + "1,l" + tag + "2,l" + tag + "3,l" + tag + "4"; }

// A box body: the sketch step, the extrusion that makes the body from z = 0 up to its height.
struct Box {
    std::string body, sketch, extrude, tag;
    double x0, y0, x1, y1, height = 10;
    double volume() const { return (x1 - x0) * (y1 - y0) * height; }
};

Json boxSteps(const Box& b) {
    return Json::array({sketchStep(b.sketch, rectSketch(b.tag, b.x0, b.y0, b.x1, b.y1)),
                        profileExtrude(b.extrude, b.sketch, regionOf(b.tag), b.height, "newBody", b.body)});
}

// b1 is boxDocument's 60 x 40 x 10 (x 0..60). The tools overlap it or not:
const Box kB2{"b2", "f3", "f4", "b", 40, 0, 100, 40};   // x 40..100: overlaps b1 by 20 in x
const Box kB3{"b3", "f5", "f6", "c", 90, 0, 130, 40};   // x 90..130: touches b2 (overlap 10), not b1
const Box kB4{"b4", "f7", "f8", "d", 200, 0, 220, 40};  // far away: reaches nothing
const Box kB5{"b5", "f9", "f10", "e", 50, 0, 80, 40};   // x 50..80: overlaps b1 by 10 and b2 by 50
constexpr double kB1 = 60.0 * 40.0 * 10.0;

Json combineStep(const std::string& id, const std::string& target, const std::vector<std::string>& tools, const std::string& operation, bool keepTools = false) {
    return Json{{"id", id}, {"type", "combine"}, {"name", id}, {"component", "root"}, {"target", target}, {"tools", tools}, {"operation", operation}, {"keepTools", keepTools}};
}

// b1 and the given boxes (each its sketch and extrusion in the order given), then the given steps.
Json docWith(const std::vector<Box>& boxes, const Json& more = Json::array()) {
    Json steps = Json::array();
    Json bodies = Json::array();
    for (const Box& b : boxes) {
        for (const Json& s : boxSteps(b)) steps.push_back(s);
        bodies.push_back(body(b.body, b.extrude));
    }
    for (const Json& s : more) steps.push_back(s);
    return boxDocument(steps, bodies);
}

std::set<std::string> endedOf(const Reply& r) {
    std::set<std::string> out;
    if (r.header.contains("endedBodies"))
        for (const Json& e : r.header["endedBodies"]) out.insert(e["body"].get<std::string>());
    return out;
}

std::string endedByStep(const Reply& r, const std::string& bodyId) {
    if (r.header.contains("endedBodies"))
        for (const Json& e : r.header["endedBodies"])
            if (e["body"] == bodyId) return e["step"].get<std::string>();
    return "";
}

// A problem's message, for INFO lines.
std::string messageOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    return s.contains("problem") ? s["problem"]["message"].get<std::string>() : std::string();
}

} // namespace

// ------------------------------------------------------------------------------------------------ the three operations

TEST_CASE("combine join: the tool is fused into the target, which keeps its id; the tool ends with the step") {
    Client c;
    const Reply r = c.sync(docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "join")})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f5").dump());
    CHECK(stateOf(r, "f5") == "ok");
    // 60 x 40 and 60 x 40 overlapping by 20: 100 x 40 x 10.
    CHECK(volumeOf(r, "b1") == doctest::Approx(100.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK_FALSE(hasBody(r, "b2"));
    CHECK(endedOf(r) == std::set<std::string>{"b2"});
    CHECK(endedByStep(r, "b2") == "f5");
    const Json& check = stepResult(r, "f5")["check"];
    CHECK(check["valid"] == true);
    CHECK(check["solids"] == 1);
    CHECK(check["volume"].get<double>() == doctest::Approx(40000.0).epsilon(1e-9));
}

TEST_CASE("combine join: the target's names win, the tool's faces that lie on the target's surfaces are merged into them") {
    Client c;
    const Reply r = c.sync(docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "join")})));
    REQUIRE(r.header["outcome"] == "ok");
    // One 100 x 40 x 10 block: six faces. Top, bottom and the two long sides were two faces each (one of the target, one of the tool) and are
    // one face now, with the name of the target's face; the end at x = 100 is the tool's own, the end at x = 0 the target's.
    CHECK(faceNames(r, "b1") == std::set<std::string>{"f2:start", "f2:end", "f2:side:l1", "f2:side:l3", "f2:side:l4", "f4:side:lb2"});
    CHECK(bodyResult(r, "b1")["faces"].size() == 6);
    CHECK(bodyResult(r, "b1")["edges"].size() == 12);
    // The names of the faces the merge took away are gone (the tool's top, bottom and long sides): nothing stands in for them.
    for (const char* gone : {"f4:end", "f4:start", "f4:side:lb1", "f4:side:lb3", "f4:side:lb4"}) CHECK(faceNames(r, "b1").count(gone) == 0);
}

TEST_CASE("combine cut: the tool is removed from the target; the tool's faces that become walls keep their names") {
    Client c;
    const Reply r = c.sync(docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "cut")})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f5").dump());
    // b1 loses x 40..60: 40 x 40 x 10.
    CHECK(volumeOf(r, "b1") == doctest::Approx(40.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK_FALSE(hasBody(r, "b2"));
    CHECK(endedByStep(r, "b2") == "f5");
    // The new end wall at x = 40 is the tool's face on that side.
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:side:lb4") == 1);
    CHECK(faces.count("f2:side:l2") == 0);
    CHECK(faces.size() == 6);
    CHECK(facePlaneOf(r, "b1", "f4:side:lb4").point.X() == doctest::Approx(40.0));
}

TEST_CASE("combine intersect: only what target and tool share is left") {
    Client c;
    const Reply r = c.sync(docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "intersect")})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f5").dump());
    // x 40..60 of both: 20 x 40 x 10.
    CHECK(volumeOf(r, "b1") == doctest::Approx(20.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK_FALSE(hasBody(r, "b2"));
    CHECK(endedByStep(r, "b2") == "f5");
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f4:side:lb4") == 1);  // the tool's face at x = 40
    CHECK(faces.count("f2:side:l2") == 1);   // the target's face at x = 60
    CHECK(faces.size() == 6);
}

TEST_CASE("combine keepTools: the tool stays as it was, nothing is reported ended") {
    Client c;
    for (const char* operation : {"join", "cut", "intersect"}) {
        INFO(operation);
        const Reply r = c.sync(docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, operation, true)})));
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(hasBody(r, "b2"));
        CHECK(endedOf(r).empty());
        CHECK(volumeOf(r, "b2") == doctest::Approx(kB2.volume()).epsilon(1e-9));
        CHECK(stateOf(r, "f5") == "ok");
    }
}

// ------------------------------------------------------------------------------------------------ several tools, in order

TEST_CASE("combine join with two tools: one after the other on the running body, both end") {
    Client c;
    // b1 + b2 reaches x 100, b3 (x 90..130) touches that: 130 x 40 x 10.
    const Reply r = c.sync(docWith({kB2, kB3}, Json::array({combineStep("f7", "b1", {"b2", "b3"}, "join")})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f7").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(130.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(endedOf(r) == std::set<std::string>{"b2", "b3"});
    CHECK(bodyResult(r, "b1")["faces"].size() == 6);
}

TEST_CASE("combine join: the order of the tools counts, a tool that does not touch the body so far is join_disjoint and named") {
    Client c;
    // b3 touches b2 but not b1: first in the list it meets b1 alone.
    const Reply r = c.sync(docWith({kB2, kB3}, Json::array({combineStep("f7", "b1", {"b3", "b2"}, "join")})));
    REQUIRE(r.header["outcome"] == "error");
    CHECK(stateOf(r, "f7") == "error");
    CHECK(problemOf(r, "f7") == "join_disjoint");
    CHECK(messageOf(r, "f7").find("tool body b3") != std::string::npos);
    // A failed step ends nothing and changes nothing.
    CHECK(hasBody(r, "b2"));
    CHECK(hasBody(r, "b3"));
    CHECK(endedOf(r).empty());
    CHECK(volumeOf(r, "b1") == doctest::Approx(kB1));
}

TEST_CASE("combine cut with two tools: a tool that reaches nothing is skipped and still ends; no tool reaching it is cut_misses") {
    Client c;
    const Reply some = c.sync(docWith({kB2, kB4}, Json::array({combineStep("f9", "b1", {"b2", "b4"}, "cut")})));
    REQUIRE(some.header["outcome"] == "ok");
    CHECK(volumeOf(some, "b1") == doctest::Approx(40.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(endedOf(some) == std::set<std::string>{"b2", "b4"});

    const Reply none = c.sync(docWith({kB4}, Json::array({combineStep("f5", "b1", {"b4"}, "cut")})));
    CHECK(problemOf(none, "f5") == "cut_misses");
    CHECK(stepResult(none, "f5")["problem"]["refs"] == Json::array({"b1"}));
    CHECK(messageOf(none, "f5").find("tool body b4") != std::string::npos);
    CHECK(hasBody(none, "b4"));
    CHECK(endedOf(none).empty());
    CHECK(volumeOf(none, "b1") == doctest::Approx(kB1));
}

TEST_CASE("combine intersect with two tools: what the target has in common with every tool") {
    Client c;
    // b1 x 0..60, b2 x 40..100, b5 x 50..80: common x 50..60.
    const Reply r = c.sync(docWith({kB2, kB5}, Json::array({combineStep("f7", "b1", {"b2", "b5"}, "intersect")})));
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f7").dump());
    CHECK(volumeOf(r, "b1") == doctest::Approx(10.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(endedOf(r) == std::set<std::string>{"b2", "b5"});
}

// ------------------------------------------------------------------------------------------------ problems

TEST_CASE("combine problems: join_adds_nothing, join_disjoint, intersect_empty, each with its codes and the bodies named") {
    Client c;
    // A small box inside b1 adds nothing to it.
    const Box inside{"b2", "f3", "f4", "b", 10, 10, 20, 20};
    const Reply adds = c.sync(docWith({inside}, Json::array({combineStep("f5", "b1", {"b2"}, "join")})));
    CHECK(problemOf(adds, "f5") == "join_adds_nothing");
    CHECK(stepResult(adds, "f5")["problem"]["refs"] == Json::array({"b1"}));

    // A box far away does not touch it.
    const Reply disjoint = c.sync(docWith({kB4}, Json::array({combineStep("f5", "b1", {"b4"}, "join")})));
    CHECK(problemOf(disjoint, "f5") == "join_disjoint");
    CHECK(stepResult(disjoint, "f5")["problem"]["values"]["solids"] == 2);

    // Nothing in common.
    const Reply empty = c.sync(docWith({kB4}, Json::array({combineStep("f5", "b1", {"b4"}, "intersect")})));
    CHECK(problemOf(empty, "f5") == "intersect_empty");
    CHECK(stepResult(empty, "f5")["problem"]["refs"] == Json::array({"b1"}));
    CHECK(hasBody(empty, "b4"));
    CHECK(endedOf(empty).empty());

    // Two tools: the second empties what the first left.
    const Reply second = c.sync(docWith({kB2, kB4}, Json::array({combineStep("f9", "b1", {"b2", "b4"}, "intersect")})));
    CHECK(problemOf(second, "f9") == "intersect_empty");
    CHECK(messageOf(second, "f9").find("tool body b4") != std::string::npos);
}

TEST_CASE("combine: a body that an earlier step ended is body_ended, naming the body and that step; a body whose step failed is upstream_failed") {
    Client c;
    // f5 consumes b2; f6 wants it again as a tool.
    Json doc = docWith({kB2, kB3}, Json::array({combineStep("f7", "b1", {"b2"}, "join"), combineStep("f8", "b1", {"b2", "b3"}, "join")}));
    const Reply r = c.sync(doc);
    INFO(stepResult(r, "f8").dump());
    CHECK(stateOf(r, "f7") == "ok");
    CHECK(stateOf(r, "f8") == "error");
    CHECK(problemOf(r, "f8") == "body_ended");
    CHECK(stepResult(r, "f8")["problem"]["refs"] == Json::array({"b2", "f7"}));
    CHECK(messageOf(r, "f8").find("ended by step f7") != std::string::npos);
    // Never a reference of a face: body_ended carries no reference record.
    CHECK_FALSE(stepResult(r, "f8")["problem"].contains("reference"));
    // The same for the target: b2 as the target of a second combine.
    stepOf(doc, "f8") = combineStep("f8", "b2", {"b3"}, "join");
    const Reply target = c.sync(doc);
    CHECK(problemOf(target, "f8") == "body_ended");
    CHECK(stepResult(target, "f8")["problem"]["refs"] == Json::array({"b2", "f7"}));
    CHECK(messageOf(target, "f8").find("target body b2") != std::string::npos);

    // A tool of a step that failed (a profile that does not exist): upstream_failed, naming the step.
    Json broken = docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "join")}));
    stepOf(broken, "f4")["profile"]["region"] = "nothing";
    const Reply failed = c.sync(broken);
    CHECK(stateOf(failed, "f4") == "error");
    CHECK(problemOf(failed, "f5") == "upstream_failed");
    CHECK(stepResult(failed, "f5")["problem"]["refs"] == Json::array({"f4"}));
}

// ------------------------------------------------------------------------------------------------ the rebuild around it

TEST_CASE("combine: a suppressed step changes nothing and ends nothing; suppressing the tool's step suppresses the combine") {
    Client c;
    Json doc = docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "join")}));
    stepOf(doc, "f5")["suppressed"] = true;
    const Reply off = c.sync(doc);
    CHECK(stateOf(off, "f5") == "suppressed");
    CHECK(hasBody(off, "b2"));
    CHECK(endedOf(off).empty());
    CHECK(volumeOf(off, "b1") == doctest::Approx(kB1));

    doc = docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "join")}));
    stepOf(doc, "f4")["suppressed"] = true;
    const Reply toolOff = c.sync(doc);
    CHECK(stateOf(toolOff, "f5") == "suppressed");
    CHECK(problemOf(toolOff, "f5") == "upstream_suppressed");
    CHECK(volumeOf(toolOff, "b1") == doctest::Approx(kB1));
}

TEST_CASE("combine: rolled back before the step, the tool is still there") {
    Client c;
    Json doc = docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "join")}));
    doc["rollbackBefore"] = "f5";
    const Reply r = c.sync(doc);
    CHECK(stateOf(r, "f5") == "rolledBack");
    CHECK(hasBody(r, "b2"));
    CHECK(endedOf(r).empty());
}

TEST_CASE("combine: the second rebuild takes the step from the cache, with its ended bodies; a change of the tool rebuilds it") {
    Client c;
    Json doc = docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "join")}));
    const Reply first = c.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    CHECK(stepResult(first, "f5")["cached"] == false);
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f5")["cached"] == true);
    CHECK(endedOf(again) == std::set<std::string>{"b2"});
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(first, "b1"));
    CHECK(again.payload == first.payload);

    // The tool gets longer by 10: the target grows with it.
    doc["timeline"][2] = sketchStep("f3", rectSketch("b", 40, 0, 110, 40));
    const Reply longer = c.sync(doc);
    CHECK(stepResult(longer, "f5")["cached"] == false);
    CHECK(volumeOf(longer, "b1") == doctest::Approx(110.0 * 40.0 * 10.0).epsilon(1e-9));
    CHECK(meshKeyOf(longer, "b1") != meshKeyOf(first, "b1"));
    // Operation and keepTools are part of the key.
    stepOf(doc, "f5")["operation"] = "cut";
    const Reply cut = c.sync(doc);
    CHECK(volumeOf(cut, "b1") == doctest::Approx(40.0 * 40.0 * 10.0).epsilon(1e-9));
    stepOf(doc, "f5")["keepTools"] = true;
    const Reply kept = c.sync(doc);
    CHECK(hasBody(kept, "b2"));
    // keepTools is in the step's key, so the same body has another key (the geometry is the same).
    CHECK(meshKeyOf(kept, "b1") != meshKeyOf(cut, "b1"));
    CHECK(volumeOf(kept, "b1") == doctest::Approx(volumeOf(cut, "b1")).epsilon(1e-9));
}

TEST_CASE("combine: a step after it works on the combined body") {
    Client c;
    // A hole through the combined block at x 70 (only the tool's part of the block is there): a disc sketch on the top, cut through.
    Json doc = docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "join"), faceSketchStep("f6", "b1", "f2:end", disc("1", 70, 20, 4)),
                                           profileExtrude("f7", "f6", "c1", -10, "cut", "b1")}));
    const Reply r = c.sync(doc);
    INFO(r.header["steps"].dump());
    REQUIRE(r.header["outcome"] == "ok");
    CHECK(stateOf(r, "f6") == "ok");
    CHECK(stateOf(r, "f7") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(40000.0 - 3.14159265358979323846 * 16.0 * 10.0).epsilon(1e-9));
}

// ------------------------------------------------------------------------------------------------ structure

TEST_CASE("combine structure: refused with the path and the id of the step, before anything is built") {
    Client c;
    const auto refused = [&](const Json& doc, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        INFO(r.header["message"].dump());
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    // The target as a tool.
    refused(docWith({kB2}, Json::array({combineStep("f5", "b1", {"b1"}, "join")})), "is the target body \"b1\"");
    // No tools.
    refused(docWith({kB2}, Json::array({combineStep("f5", "b1", {}, "join")})), "has 0 bodies; it needs at least 1");
    // A body named twice.
    refused(docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2", "b2"}, "join")})), "names the body \"b2\" a second time");
    // A body no earlier step creates (b3's step comes after the combine).
    Json later = docWith({kB2}, Json::array({combineStep("f5", "b1", {"b3"}, "join")}));
    later["components"][0]["bodies"].push_back(body("b3", "f6"));
    refused(later, "which no earlier step of the timeline creates");
    // A target no component lists.
    refused(docWith({kB2}, Json::array({combineStep("f5", "b9", {"b2"}, "join")})), "which no component lists");
    // newBody is no operation of a combine (the schema of the step lists three); neither is anything else.
    refused(docWith({kB2}, Json::array({combineStep("f5", "b1", {"b2"}, "newBody")})), "document.timeline[4].operation\" must be one of \"join\", \"cut\", \"intersect\"");
}

// ------------------------------------------------------------------------------------------------ naming clashes

namespace {

// The box kind of body_operation_test.cpp with one difference: every box carries the names of one step "s" (<s>:x0 ...), whatever its own id, so
// two such bodies carry the same names. No step of the program does that today; the combine must not stop on it.
class SameNamesBox final : public features::FeatureKind {
public:
    const char* type() const override { return "box"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { stub().check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return stub().needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        features::StepKey k;
        k.text = "same names box\n" + protocol::toJsonValue(feature).dump();
        (void)ctx;
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        const auto& f = features::as<protocol::BoxFeature>(feature);
        const double w = f.width.value / 2.0, d = f.depth.value / 2.0;
        model::BodyShape tool = namedBox("s", gp_Pnt(f.center.x - w, f.center.y - d, 0.0), gp_Pnt(f.center.x + w, f.center.y + d, f.height.value));
        return features::applyBodyOperation(std::move(tool), features::bodyOperationOf(f), ctx, {f.id, "Box " + f.id, "the box"});
    }

private:
    static const features::FeatureKind& stub() { return *features::builtinRegistry().find("box"); }
};

Json sameNamesBox(const std::string& id, double cx, const std::string& body) {
    return Json{{"id", id}, {"type", "box"}, {"name", id}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                {"center", {{"x", cx}, {"y", 0.0}}}, {"width", mm(20)}, {"depth", mm(20)}, {"height", mm(10)}, {"operation", "newBody"}, {"body", body}};
}

} // namespace

TEST_CASE("combine: two bodies that carry the same names are combined, the tool's clashing names get @<tool id>") {
    SameNamesBox box;
    ReplacedRegistry kinds{&box};
    model::Model m{kinds.registry()};
    // Two boxes 20 x 20 x 10, centres 10 apart in x: they overlap by 10.
    Json timeline = Json::array({sameNamesBox("f1", 0, "b1"), sameNamesBox("f2", 10, "b2"), combineStep("f3", "b1", {"b2"}, "join")});
    const Json doc = document(timeline, Json::array({body("b1", "f1"), body("b2", "f2")}));
    const Reply r = syncModel(m, doc, 1);
    REQUIRE(r.header["outcome"] == "ok");
    INFO(stepResult(r, "f3").dump());
    CHECK(stateOf(r, "f3") == "ok");
    CHECK(volumeOf(r, "b1") == doctest::Approx(30.0 * 20.0 * 10.0).epsilon(1e-9));
    // The target's names are as they were; the tool's end face at x = 20 carries its own name with the tool's id.
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("s:x0") == 1);
    CHECK(faces.count("s:x1@b2") == 1);
}

// ------------------------------------------------------------------------------------------------ cancel

TEST_CASE("combine cancel: a cancel at any check ends the rebuild with cancelled, and the same model builds the document afterwards") {
    const Json doc = docWith({kB2, kB3}, Json::array({combineStep("f7", "b1", {"b2", "b3"}, "join")}));
    Json msg{{"revision", 1}, {"document", doc}, {"purpose", "commit"}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    int total = 0;
    {
        model::Model m;
        const auto answer = m.sync(command, [&total] { return ++total, false; });
        REQUIRE(answer.message.steps.size() == 7);
        REQUIRE(answer.message.steps[6].state == "ok");
    }
    REQUIRE(total > 3);

    // Every check up to the end of the combine; a long rebuild is sampled so the test stays quick.
    const int stride = std::max(1, total / 60);
    for (int stopAt = 1; stopAt <= total; stopAt += stride) {
        INFO("cancelled at check " << stopAt << " of " << total);
        model::Model m;
        int calls = 0;
        try {
            (void)m.sync(command, [&calls, stopAt] { return ++calls == stopAt; });
            FAIL("check " << stopAt << " did not cancel the rebuild");
        } catch (const EngineError& e) {
            CHECK(e.code() == protocol::err::kCancelled);
        }
        protocol::ModelSyncCommand next = command;
        next.revision = 2;
        const auto answer = m.sync(next, [] { return false; });
        REQUIRE(answer.message.steps.size() == 7);
        CHECK(answer.message.steps[6].state == "ok");
        REQUIRE(answer.message.bodies.size() == 1);
        CHECK(answer.message.bodies[0].volume == doctest::Approx(130.0 * 40.0 * 10.0).epsilon(1e-9));
    }
}
