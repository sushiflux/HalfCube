// Curves, chains and sets of body parts (features/geom_ref.hpp: resolveCurve, resolveCurves, resolveChain, findBodyParts)
// through a whole rebuild. Test kinds replace three stubs and keep what they resolved, so the tests read it as the real kinds
// get it:
//   sweep    resolves its path as one chain (resolveChain) and each curve on its own (resolveCurves),
//   thicken  finds its faces with findBodyParts (side "both": RefUse::Set, otherwise RefUse::Single),
//   box      makes the bodies and cuts (as in body_operation_test.cpp).
// Both sweep and thicken make a small box far away as their new body, so the rebuild has a body to show.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/naming_fixture.hpp"

#include <BRepCheck_Analyzer.hxx>
#include <BRepGProp.hxx>
#include <BRep_Tool.hxx>
#include <GProp_GProps.hxx>
#include <TopExp.hxx>
#include <TopoDS_Vertex.hxx>

#include <doctest/doctest.h>

#include <map>
#include <numbers>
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

// A small new body far from everything else, for the kinds that only resolve.
features::StepOutcome placeholder(const std::string& step, const features::BodyOperationFields& op, const features::StepContext& ctx) {
    model::BodyShape tool = namedBox(step, gp_Pnt(500, 0, 0), gp_Pnt(510, 10, 10));
    return features::applyBodyOperation(std::move(tool), op, ctx, {step, "Step " + step, "the test body"});
}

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
        return features::applyBodyOperation(std::move(tool), features::bodyOperationOf(f), ctx, {f.id, "Box " + f.id, "the box"});
    }
};

class TestSweep final : public features::FeatureKind {
public:
    // What the last build of each step resolved.
    mutable std::map<std::string, features::ResolvedChain> chains;
    mutable std::map<std::string, features::ResolvedCurves> curves;

    const char* type() const override { return "sweep"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin("sweep").check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin("sweep").needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        const auto& f = features::as<protocol::SweepFeature>(feature);
        features::StepKey k;
        k.text = "test sweep\n" + protocol::toJsonValue(feature).dump() + "\n" + features::resolveChain(f.path, ctx, site(f)).key + "\n" +
                 features::resolveCurves(f.path, ctx, site(f)).key;
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        const auto& f = features::as<protocol::SweepFeature>(feature);
        curves[f.id] = features::resolveCurves(f.path, ctx, site(f));
        features::ResolvedChain chain = features::resolveChain(f.path, ctx, site(f));
        chains[f.id] = chain;
        if (chain.problem) return failedWith(std::move(*chain.problem));
        return placeholder(f.id, features::bodyOperationOf(f), ctx);
    }

private:
    static features::GeomSite site(const protocol::SweepFeature& f) { return {"Sweep " + f.id, f.id, "path"}; }
};

class TestThicken final : public features::FeatureKind {
public:
    mutable std::map<std::string, std::vector<std::string>> found;  // the names of the faces found, per step

    const char* type() const override { return "thicken"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin("thicken").check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin("thicken").needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        const auto& f = features::as<protocol::ThickenFeature>(feature);
        features::StepKey k;
        k.text = "test thicken\n" + protocol::toJsonValue(feature).dump() + "\n" + features::bodyOperationKey(features::bodyOperationOf(f), ctx);
        if (const auto state = ctx.body(f.faces.front().body)) k.text += "\n" + state->stepKeyHash;
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        const auto& f = features::as<protocol::ThickenFeature>(feature);
        std::vector<std::string> names;
        for (const auto& face : f.faces) names.push_back(face.face);
        const hc::naming::RefUse use = f.side == "both" ? hc::naming::RefUse::Set : hc::naming::RefUse::Single;
        features::FoundParts parts =
            features::findBodyParts(f.faces.front().body, names, hc::naming::RefKind::Face, use, ctx, {"Thicken " + f.id, f.id, "faces"});
        found[f.id].clear();
        if (parts.problem) return failedWith(std::move(*parts.problem));
        REQUIRE(parts.body != nullptr);
        for (const model::Named* p : parts.parts) found[f.id].push_back(p->name);
        return placeholder(f.id, features::bodyOperationOf(f), ctx);
    }
};

struct Fixture {
    TestBox box;
    TestSweep sweep;
    TestThicken thicken;
    ReplacedRegistry kinds{&box, &sweep, &thicken};
    model::Model m{kinds.registry()};
    std::int64_t revision = 0;
    Reply sync(const Json& doc) { return syncModel(m, doc, ++revision); }
};

Json sketchCurve(const char* s, const char* c) { return {{"kind", "sketchCurve"}, {"sketch", s}, {"curve", c}}; }
Json edge(const char* b, const char* e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", b}, {"edge", e}}}}; }

Json sweepStep(const std::string& id, const Json& path) {
    return {{"id", id},
            {"type", "sweep"},
            {"name", id},
            {"component", "root"},
            {"profiles", Json::array({{{"sketch", "f1"}, {"region", "l1,l2,l3,l4"}}})},
            {"path", path},
            {"orientation", "frenet"},
            {"operation", "newBody"},
            {"body", "bs"}};
}

// b1 from boxDocument (sketch f1: l1 bottom (0,0)-(w,0), l2 right, l3 top, l4 left), the given steps before the sweep, then
// the sweep f9 along path.
Json withSweep(const Json& path, const Json& before = Json::array(), double width = 60.0) {
    Json all = before;
    all.push_back(sweepStep("f9", path));
    return boxDocument(all, Json::array({body("bs", "f9")}), rectangle(width));
}

double lengthOf(const TopoDS_Shape& wire) {
    GProp_GProps g;
    BRepGProp::LinearProperties(wire, g);
    return g.Mass();
}

gp_Pnt startOf(const features::ChainCurve& c) { return BRep_Tool::Pnt(TopExp::FirstVertex(c.edge, true)); }
gp_Pnt endOf(const features::ChainCurve& c) { return BRep_Tool::Pnt(TopExp::LastVertex(c.edge, true)); }

void checkPoint(const gp_Pnt& p, double x, double y, double z) {
    CHECK(p.X() == doctest::Approx(x));
    CHECK(p.Y() == doctest::Approx(y));
    CHECK(p.Z() == doctest::Approx(z));
}

const features::ResolvedChain& chainOf(const Fixture& t) {
    const auto it = t.sweep.chains.find("f9");
    REQUIRE(it != t.sweep.chains.end());
    return it->second;
}

// The step failed with reference_unsuitable naming exactly these curves.
void checkUnsuitable(const Reply& r, const Json& refs, const std::string& text) {
    const Json& s = stepResult(r, "f9");
    INFO(s.dump());
    CHECK(s["state"] == "error");
    CHECK(s["problem"]["code"] == "reference_unsuitable");
    CHECK(s["problem"]["refs"] == refs);
    CHECK(s["problem"]["message"].get<std::string>().find(text) != std::string::npos);
}

} // namespace

// ---------------------------------------------------------------------------------------------- chains

TEST_CASE("chain: sketch lines in order become one open wire running along them") {
    Fixture t;
    const Reply r = t.sync(withSweep(Json::array({sketchCurve("f1", "l1"), sketchCurve("f1", "l2"), sketchCurve("f1", "l3")})));
    CHECK(stateOf(r, "f9") == "ok");
    const features::ResolvedChain& c = chainOf(t);
    REQUIRE(c.found());
    REQUIRE(c.wire.has_value());
    CHECK(BRepCheck_Analyzer(*c.wire).IsValid());
    CHECK_FALSE(c.closed);
    CHECK(lengthOf(*c.wire) == doctest::Approx(160.0));
    REQUIRE(c.curves.size() == 3);
    CHECK(c.curves[0].name == "l1");
    CHECK(c.curves[0].sketch == "f1");
    CHECK(c.curves[0].body.empty());
    for (const auto& curve : c.curves) CHECK_FALSE(curve.reversed);
    checkPoint(startOf(c.curves.front()), 0, 0, 0);
    checkPoint(endOf(c.curves.back()), 0, 40, 0);
}

TEST_CASE("chain: the four sides of the rectangle are a closed wire; in reverse order every curve is turned") {
    Fixture t;
    const Reply closed =
        t.sync(withSweep(Json::array({sketchCurve("f1", "l1"), sketchCurve("f1", "l2"), sketchCurve("f1", "l3"), sketchCurve("f1", "l4")})));
    CHECK(stateOf(closed, "f9") == "ok");
    CHECK(chainOf(t).closed);
    CHECK(lengthOf(*chainOf(t).wire) == doctest::Approx(200.0));
    CHECK(BRepCheck_Analyzer(*chainOf(t).wire).IsValid());
    CHECK(BRep_Tool::IsClosed(*chainOf(t).wire));

    const Reply reversed = t.sync(withSweep(Json::array({sketchCurve("f1", "l3"), sketchCurve("f1", "l2"), sketchCurve("f1", "l1")})));
    CHECK(stateOf(reversed, "f9") == "ok");
    const features::ResolvedChain& c = chainOf(t);
    CHECK_FALSE(c.closed);
    for (const auto& curve : c.curves) CHECK(curve.reversed);
    // l3 runs from (60, 40) to (0, 40); turned, the chain starts at (0, 40) and ends at the origin.
    checkPoint(startOf(c.curves.front()), 0, 40, 0);
    checkPoint(endOf(c.curves.front()), 60, 40, 0);
    checkPoint(endOf(c.curves.back()), 0, 0, 0);
    CHECK(lengthOf(*c.wire) == doctest::Approx(160.0));
}

TEST_CASE("chain: a sketch line and a body edge mixed are one wire; the chain follows a change of the sketch") {
    Fixture t;
    const Json path = Json::array({sketchCurve("f1", "l1"), edge("b1", "f2:lateral:p2")});
    const Reply r = t.sync(withSweep(path));
    CHECK(stateOf(r, "f9") == "ok");
    {
        const features::ResolvedChain& c = chainOf(t);
        REQUIRE(c.curves.size() == 2);
        CHECK(c.curves[1].body == "b1");
        CHECK(c.curves[1].name == "f2:lateral:p2");
        CHECK(c.curves[1].sketch.empty());
        CHECK_FALSE(c.curves[0].reversed);
        CHECK_FALSE(c.closed);
        CHECK(lengthOf(*c.wire) == doctest::Approx(70.0));
        CHECK(BRepCheck_Analyzer(*c.wire).IsValid());
        checkPoint(startOf(c.curves[1]), 60, 0, 0);
        checkPoint(endOf(c.curves[1]), 60, 0, 10);
    }
    const std::string key = chainOf(t).key;

    const Reply again = t.sync(withSweep(path));
    CHECK(stepResult(again, "f9").value("cached", false));

    // 80 wide: the reference survives, the chain is longer and its key changed, so the step was built again.
    const Reply wider = t.sync(withSweep(path, Json::array(), 80.0));
    CHECK(stateOf(wider, "f9") == "ok");
    CHECK_FALSE(stepResult(wider, "f9").value("cached", false));
    CHECK(lengthOf(*chainOf(t).wire) == doctest::Approx(90.0));
    checkPoint(endOf(chainOf(t).curves[1]), 80, 0, 10);
    CHECK(chainOf(t).key != key);
}

TEST_CASE("chain: a gap, a branch and a curve named twice fail with reference_unsuitable naming the curves") {
    Fixture t;
    checkUnsuitable(t.sync(withSweep(Json::array({sketchCurve("f1", "l1"), sketchCurve("f1", "l3")}))), Json::array({"l1", "l3"}),
                    "the curve l3 of sketch f1 does not continue where the curve l1 of sketch f1 ends");
    // Each curve on its own is fine: resolveCurves takes them without a chain.
    REQUIRE(t.sweep.curves.count("f9"));
    CHECK(t.sweep.curves["f9"].found());
    CHECK(t.sweep.curves["f9"].curves.size() == 2);

    // l1, l2 and the vertical edge of b1 all end at (60, 0, 0).
    checkUnsuitable(t.sync(withSweep(Json::array({sketchCurve("f1", "l1"), sketchCurve("f1", "l2"), edge("b1", "f2:lateral:p2")}))),
                    Json::array({"l1", "l2", "f2:lateral:p2"}), "branches there");
    checkUnsuitable(t.sync(withSweep(Json::array({sketchCurve("f1", "l1"), sketchCurve("f1", "l2"), sketchCurve("f1", "l1")}))), Json::array({"l1"}),
                    "twice");
}

TEST_CASE("chain: a circle is a closed chain on its own and is refused together with other curves") {
    Fixture t;
    const Json disc3 = Json::array({sketchStep("f3", disc("1", 100, 20, 5))});
    const Reply alone = t.sync(withSweep(Json::array({sketchCurve("f3", "c1")}), disc3));
    CHECK(stateOf(alone, "f9") == "ok");
    CHECK(chainOf(t).closed);
    CHECK(lengthOf(*chainOf(t).wire) == doctest::Approx(2.0 * std::numbers::pi * 5.0));

    checkUnsuitable(t.sync(withSweep(Json::array({sketchCurve("f3", "c1"), sketchCurve("f1", "l1")}), disc3)), Json::array({"c1"}),
                    "a closed curve is a chain on its own");
}

TEST_CASE("chain: a lost body edge names its field; a curve of a failed sketch is upstream_failed") {
    Fixture t;
    const Reply lost = t.sync(withSweep(Json::array({sketchCurve("f1", "l1"), edge("b1", "f2:lateral:p9")})));
    checkLost(lost, "f9", "path[1]");
    CHECK(stepResult(lost, "f9")["problem"]["reference"]["name"] == "f2:lateral:p9");
    // resolveCurves names the same field.
    REQUIRE(t.sweep.curves["f9"].problem.has_value());
    REQUIRE(t.sweep.curves["f9"].problem->reference.has_value());
    CHECK(t.sweep.curves["f9"].problem->reference->field == "path[1]");

    Json conflict = rectangle();
    conflict["constraints"].push_back(dimension("d3", "distance", {"l3"}, mm(50)));
    const Reply failed = t.sync(withSweep(Json::array({sketchCurve("f3", "l1a")}), Json::array({sketchStep("f3", suffixed(conflict, "a"))})));
    CHECK(stateOf(failed, "f3") == "error");
    CHECK(problemOf(failed, "f9") == "upstream_failed");
    CHECK(stepResult(failed, "f9")["problem"]["refs"] == Json::array({"f3"}));
}

// ---------------------------------------------------------------------------------------------- sets of parts

namespace {

Json thickenStep(const std::string& id, const std::vector<std::string>& faces, const std::string& side) {
    Json list = Json::array();
    for (const std::string& f : faces) list.push_back({{"body", "b1"}, {"face", f}});
    return {{"id", id}, {"type", "thicken"}, {"name", id},   {"component", "root"}, {"faces", list},
            {"thickness", mm(2.0)}, {"side", side}, {"operation", "newBody"}, {"body", "bt"}};
}

// b1 cut in two by a slab x 28..32 (f3), so its top face f2:end is in two pieces, then the thicken f4.
Json cutThenThicken(const std::vector<std::string>& faces, const std::string& side) {
    const Json slab{{"id", "f3"},
                    {"type", "box"},
                    {"name", "f3"},
                    {"component", "root"},
                    {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                    {"center", {{"x", 30.0}, {"y", 20.0}}},
                    {"width", mm(4.0)},
                    {"depth", mm(42.0)},
                    {"height", mm(30.0)},
                    {"operation", "cut"},
                    {"body", "b1"}};
    return boxDocument(Json::array({slab, thickenStep("f4", faces, side)}), Json::array({body("bt", "f4")}));
}

} // namespace

TEST_CASE("body parts: a set takes every piece of a cut face, each once; a single reference to it is ambiguous") {
    Fixture t;
    const Reply set = t.sync(cutThenThicken({"f2:end", "f2:end#1", "f2:start"}, "both"));
    CHECK(stateOf(set, "f4") == "ok");
    CHECK(t.thicken.found["f4"] == std::vector<std::string>{"f2:end#1", "f2:end#2", "f2:start#1", "f2:start#2"});

    const Reply single = t.sync(cutThenThicken({"f2:side:l1#1", "f2:end"}, "inside"));
    checkLost(single, "f4", "faces[1]", "reference_ambiguous");
    CHECK(stepResult(single, "f4")["problem"]["reference"]["pieces"] == Json::array({"f2:end#1", "f2:end#2"}));

    const Reply lost = t.sync(cutThenThicken({"f2:end#1", "f2:side:l9"}, "both"));
    checkLost(lost, "f4", "faces[1]");
}
