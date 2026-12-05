// The seam that changes a body in place (features/modify_body.hpp) and what lies around it:
//
//   - role names (naming::carryBody with RolePart): a fillet face is <step>:fillet:<edge name>, a corner face
//     <step>:corner:<vertex name>, and they keep these names when the body changes size;
//   - the ModifiedShape adapter (naming::ModifiedShapeHistory) that keeps the names of faces a BRepBuilderAPI_ModifyShape tilts;
//   - a reference to an edge a step before removed is reference_lost, never a guess;
//   - every kind that changes bodies in one document (it loads, every step is built or fails with a named problem, a kind that
//     is still a stub fails with unsupported_feature), and their structural refusals;
//   - a body an earlier step ended is body_ended for every kind, a body whose step failed upstream_failed (missingBodyProblem);
//   - BodyEdge.chain (features/edge_chains.hpp) and what it costs;
//   - model.sync crashedSteps and the crash note (core/crash_note.hpp).
//
// The fillet and the draft of the first tests are test kinds over the seam (a few lines of OCCT each), independent of the real
// kinds (features/fillet.cpp, features/draft.cpp).
#include "core/crash_note.hpp"
#include "features/edge_chains.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "features/naming_fixture.hpp"
#include "model/model.hpp"
#include "naming/carry.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepFilletAPI_MakeChamfer.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRep_Tool.hxx>
#include <TopLoc_Location.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <NCollection_List.hxx>
#include <TopoDS.hxx>
#include <TopExp_Explorer.hxx>
#include <gp_Ax2.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>

#include <doctest/doctest.h>

#include <chrono>
#include <cmath>
#include <map>
#include <memory>
#include <numbers>
#include <string>
#include <string_view>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// ------------------------------------------------------------------------------------------------ test kinds

// A fillet with the radius of its first set on every edge of every set, over the seam: the edges found as a set, the fillet
// faces named by their edge and the corner faces by their vertex.
class TestFillet final : public features::FeatureKind {
public:
    const char* type() const override { return "fillet"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { stub().check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return stub().needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        const auto& f = features::as<protocol::FilletFeature>(feature);
        features::StepKey k;
        k.text = "test fillet\n" + protocol::toJsonValue(feature).dump() + "\n" + ctx.stateKey(f.sets[0].edges[0].body);
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        const auto& f = features::as<protocol::FilletFeature>(feature);
        features::ModifyParams p;
        p.step = f.id;
        p.what = "Fillet " + f.id;
        p.bodyId = f.sets[0].edges[0].body;
        features::PartList edges{"sets[0].edges", {}, hc::naming::RefKind::Edge};
        for (const auto& set : f.sets)
            for (const auto& e : set.edges) edges.names.push_back(e.edge);
        p.lists.push_back(std::move(edges));
        const double radius = f.sets[0].radius.value;
        return features::modifyBody(p, ctx, [&](const features::ModifyInput& in) {
            features::KernelStep k;
            auto fillet = std::make_shared<BRepFilletAPI_MakeFillet>(in.body.shape);
            for (const model::Named* e : in.parts[0]) fillet->Add(radius, TopoDS::Edge(e->shape));
            fillet->Build();
            if (!fillet->IsDone()) {
                k.problem = features::makeProblem(protocol::problem::kFilletFailed, "Fillet " + f.id + " failed.", {f.id});
                return k;
            }
            k.shape = fillet->Shape();
            k.history = hc::naming::historyOf(*fillet);
            for (const model::Named* e : in.parts[0]) k.roles.push_back({f.id + ":fillet:" + e->name, e->name, fillet->Generated(e->shape)});
            for (const model::Named& v : in.body.vertices)
                if (const auto& made = fillet->Generated(v.shape); !made.IsEmpty()) k.roles.push_back({f.id + ":corner:" + v.name, v.name, made});
            k.keep = fillet;
            return k;
        });
    }

private:
    static const features::FeatureKind& stub() { return *features::builtinRegistry().find("fillet"); }
};

Json filletStep(const std::string& id, std::vector<std::string> edgeNames, double radius, const std::string& body = "b1") {
    Json edges = Json::array();
    for (const auto& e : edgeNames) edges.push_back({{"body", body}, {"edge", e}});
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"}, {"sets", Json::array({{{"edges", edges}, {"radius", mm(radius)}}})}};
}

struct Fixture {
    TestFillet fillet;
    ReplacedRegistry kinds{&fillet};
    model::Model m{kinds.registry()};
    std::int64_t revision = 0;
    Reply sync(const Json& doc, Json extra = Json::object()) { return syncModel(m, doc, ++revision, std::move(extra)); }
};

std::set<std::string> withPrefix(const std::set<std::string>& names, std::string_view prefix) {
    std::set<std::string> out;
    for (const auto& n : names)
        if (n.starts_with(prefix)) out.insert(n);
    return out;
}

std::string joinedNames(const std::set<std::string>& names) {
    std::string s;
    for (const auto& n : names) s += (s.empty() ? "" : ", ") + n;
    return s;
}

// ------------------------------------------------------------------------------------------------ OCCT bodies for the chains

model::BodyShape namedAnyhow(const TopoDS_Shape& shape) {
    model::BodyShape b;
    b.shape = shape;
    int i = 0;
    for (const auto& [kind, list] : {std::pair{TopAbs_FACE, &b.faces}, std::pair{TopAbs_EDGE, &b.edges}, std::pair{TopAbs_VERTEX, &b.vertices}}) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> parts;
        TopExp::MapShapes(shape, kind, parts);
        for (int k = 1; k <= parts.Extent(); ++k) list->push_back({"s" + std::to_string(++i), parts(k)});
    }
    return b;
}

// A box with its four vertical edges rounded: the top and the bottom outline are each one tangent chain of eight edges.
TopoDS_Shape roundedBox(double x, double y, double w, double d, double h, double r) {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(x, y, 0), gp_Pnt(x + w, y + d, h)).Shape();
    BRepFilletAPI_MakeFillet fillet(box);
    for (TopExp_Explorer e(box, TopAbs_EDGE); e.More(); e.Next()) {
        TopoDS_Vertex a, b;
        TopExp::Vertices(TopoDS::Edge(e.Current()), a, b);
        if (std::abs(BRep_Tool::Pnt(a).Z() - BRep_Tool::Pnt(b).Z()) > 1e-9) fillet.Add(r, TopoDS::Edge(e.Current()));
    }
    fillet.Build();
    REQUIRE(fillet.IsDone());
    return fillet.Shape();
}

std::map<int, int> chainSizes(const std::vector<int>& chains) {
    std::map<int, int> sizes;
    for (const int c : chains)
        if (c > 0) ++sizes[c];
    return sizes;
}

double msSince(std::chrono::steady_clock::time_point t0) {
    return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
}

} // namespace

// ------------------------------------------------------------------------------------------------ role names

TEST_CASE("modify body: a fillet face is named after its edge, and keeps that name when the box gets wider") {
    for (const double width : {60.0, 80.0}) {
        INFO("width " << width);
        Fixture fx;
        const Reply r = fx.sync(boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 2)}), Json::array(), rectangle(width, 40)));
        REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
        const auto faces = faceNames(r, "b1");
        INFO(joinedNames(faces));
        CHECK(faces.count("f3:fillet:f2:end:l1") == 1);
        // The faces the fillet trimmed keep their names; nothing is named by its place among new faces.
        for (const char* kept : {"f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l4", "f2:start"}) CHECK(faces.count(kept) == 1);
        CHECK(withPrefix(faces, "f3:face").empty());
        CHECK(faces.size() == 7);
        // Volume: the box minus the corner strip (r^2 - pi r^2 / 4) along the edge.
        CHECK(volumeOf(r, "b1") == doctest::Approx(width * 40 * 10 - (4.0 - std::numbers::pi) * width).epsilon(1e-6));
        // The edges of the fillet face are named after it (nameTheRest), and the check of the seam passed.
        int namedAfterFillet = 0;
        for (const auto& e : edgeNames(r, "b1")) namedAfterFillet += e.find("|f3:fillet:f2:end:l1") != std::string::npos ? 1 : 0;
        CHECK(namedAfterFillet == 4);
        CHECK(stepResult(r, "f3").contains("check"));
    }
}

TEST_CASE("modify body: three rounded edges at one corner make a corner face named after the vertex") {
    Fixture fx;
    // l1 and l2 of the rectangle meet at p2; f2:lateral:p2 is the vertical edge there.
    const Reply r = fx.sync(boxDocument(Json::array({filletStep("f3", {"f2:end:l1", "f2:end:l2", "f2:lateral:p2"}, 2)})));
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    const auto faces = faceNames(r, "b1");
    INFO(joinedNames(faces));
    for (const char* edge : {"f2:end:l1", "f2:end:l2", "f2:lateral:p2"}) CHECK(faces.count(std::string("f3:fillet:") + edge) == 1);
    const auto corners = withPrefix(faces, "f3:corner:");
    CHECK(corners.size() == 1);
    CHECK(withPrefix(faces, "f3:face").empty());
}

TEST_CASE("modify body: an edge a cut before removed is reference_lost with its field, never another edge") {
    Fixture fx;
    // A strip 5 mm deep along l1 is cut away, with the edge f2:end:l1 on it.
    Json doc = boxDocument(Json::array({sketchStep("f3", suffixed(rectangle(70, 5), "c")), profileExtrude("f4", "f3", "l1c,l2c,l3c,l4c", 10, "cut", "b1"),
                                        filletStep("f5", {"f2:end:l2", "f2:end:l1"}, 2)}));
    const Reply r = fx.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f4") == "ok", stepResult(r, "f4").dump());
    CHECK_FALSE(edgeNames(r, "b1").count("f2:end:l1"));
    checkLost(r, "f5", "sets[0].edges[1]");
    // The body stays as the cut left it.
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 35 * 10).epsilon(1e-6));
}

// ------------------------------------------------------------------------------------------------ ModifiedShape adapter

TEST_CASE("modify body: a draft keeps the names of the faces it tilts through ModifiedShapeHistory, not through Modified()") {
    const model::BodyShape box = namedBox("s", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    BRepOffsetAPI_DraftAngle draft(box.shape);
    const gp_Pln neutral(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1));
    for (const model::Named& f : box.faces)
        if (f.name == "s:x0" || f.name == "s:x1" || f.name == "s:y0" || f.name == "s:y1") draft.Add(TopoDS::Face(f.shape), gp_Dir(0, 0, 1), 5.0 * std::numbers::pi / 180.0, neutral);
    draft.Build();
    REQUIRE(draft.IsDone());

    std::set<std::string> expected;
    for (const model::Named& f : box.faces) expected.insert(f.name);

    const hc::naming::ModifiedShapeHistory adapter(draft);
    model::OpHistory history;
    history.step = "t";
    const model::BodyShape kept = hc::naming::carryBody(draft.Shape(), box, adapter.history(), {}, "t", true, history);
    std::set<std::string> keptFaces;
    for (const model::Named& f : kept.faces) keptFaces.insert(f.name);
    CHECK(keptFaces == expected);
    CHECK(kept.edges.size() == box.edges.size());
    // Every edge and vertex keeps its name as well (the draft replaces each by exactly one).
    for (const model::Named& e : kept.edges) CHECK(e.name.starts_with("s:"));

    // Modified() of the draft has no record of a tilted face: through it the four sides would not keep their names.
    std::set<std::string> viaModified;
    try {
        model::OpHistory h2;
        h2.step = "t";
        for (const model::Named& f : hc::naming::carryBody(draft.Shape(), box, hc::naming::historyOf(draft), {}, "t", true, h2).faces) viaModified.insert(f.name);
    } catch (const hc::naming::NamingLost&) {
    }
    INFO(joinedNames(viaModified));
    CHECK_FALSE(viaModified == expected);

    // A part that is no part of the input has no image (ModifiedShape throws; the adapter answers with nothing).
    const TopoDS_Shape other = BRepPrimAPI_MakeBox(1, 1, 1).Shape();
    CHECK(adapter.history().modified(other).IsEmpty());
    CHECK_FALSE(adapter.history().removed(other));
}

// ------------------------------------------------------------------------------------------------ fillet and chamfer builders

namespace {

// The vertical edge of a 10 x 10 x 10 box at (x, y), and whether an edge shares a vertex with another.
const model::Named& verticalEdgeAt(const model::BodyShape& box, double x, double y) {
    for (const model::Named& e : box.edges) {
        TopoDS_Vertex a, b;
        TopExp::Vertices(TopoDS::Edge(e.shape), a, b);
        const gp_Pnt p = BRep_Tool::Pnt(a), q = BRep_Tool::Pnt(b);
        if (std::abs(p.X() - x) < 1e-9 && std::abs(p.Y() - y) < 1e-9 && std::abs(q.X() - x) < 1e-9 && std::abs(q.Y() - y) < 1e-9) return e;
    }
    FAIL("no vertical edge at " << x << ", " << y);
    return box.edges.front();
}

bool touches(const TopoDS_Shape& e, const TopoDS_Shape& other) {
    TopoDS_Vertex a, b, c, d;
    TopExp::Vertices(TopoDS::Edge(e), a, b);
    TopExp::Vertices(TopoDS::Edge(other), c, d);
    return a.IsSame(c) || a.IsSame(d) || b.IsSame(c) || b.IsSame(d);
}

// One edge rounded or chamfered by the builder, the names carried through filletBuilderHistory and, for comparison, through the
// builder's own IsDeleted (naming::historyOf).
void checkBuilderHistory(BRepFilletAPI_LocalOperation& mk, const model::BodyShape& box, const model::Named& cut) {
    mk.Build();
    REQUIRE(mk.IsDone());
    const TopoDS_Shape result = mk.Shape();
    const hc::naming::ShapeHistory corrected = hc::naming::filletBuilderHistory(mk, result);
    const hc::naming::ShapeHistory raw = hc::naming::historyOf(mk);

    // The edge the builder took away is removed in both; an edge far from it is still in the result, but the builder's own IsDeleted
    // calls it deleted (its map knows only the faces of the result). The corrected history keeps it.
    CHECK(corrected.removed(cut.shape));
    const model::Named& far = verticalEdgeAt(box, 10, 10);
    CHECK(raw.removed(far.shape));
    CHECK_FALSE(corrected.removed(far.shape));
    // Faces are answered by the builder as it is.
    for (const model::Named& f : box.faces) CHECK(corrected.removed(f.shape) == mk.IsDeleted(f.shape));

    model::OpHistory history;
    history.step = "t";
    const model::BodyShape carried = hc::naming::carryBody(result, box, corrected, {}, "t", true, history);
    std::set<std::string> edges;
    for (const model::Named& e : carried.edges) edges.insert(e.name);
    INFO(joinedNames(edges));
    // Every edge that does not touch the cut edge keeps its name (seven of the twelve); the cut edge's name is gone.
    int untouched = 0;
    for (const model::Named& e : box.edges) {
        if (e.shape.IsSame(cut.shape) || touches(e.shape, cut.shape)) continue;
        ++untouched;
        CHECK(edges.count(e.name) == 1);
    }
    CHECK(untouched == 7);
    CHECK(edges.count(cut.name) == 0);
}

} // namespace

TEST_CASE("modify body: fillet and chamfer builders keep the names of the edges they do not touch (filletBuilderHistory)") {
    const model::BodyShape box = namedBox("s", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    const model::Named& cut = verticalEdgeAt(box, 0, 0);
    SUBCASE("fillet") {
        BRepFilletAPI_MakeFillet fillet(box.shape);
        fillet.Add(2, TopoDS::Edge(cut.shape));
        checkBuilderHistory(fillet, box, cut);
    }
    SUBCASE("chamfer") {
        BRepFilletAPI_MakeChamfer chamfer(box.shape);
        chamfer.Add(2, TopoDS::Edge(cut.shape));
        checkBuilderHistory(chamfer, box, cut);
    }
}

// ------------------------------------------------------------------------------------------------ every body-modifying kind in one document

namespace {

bool isStub(std::string_view type) { return dynamic_cast<const features::StubKind*>(features::builtinRegistry().find(type)) != nullptr; }

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
Json scalar(double v) { return Json{{"value", v}}; }
Json kindStep(const std::string& id, const std::string& type, Json fields) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    return fields;
}

const Json kEdge{{"body", "b1"}, {"edge", "f2:end:l1"}};
const Json kFace{{"body", "b1"}, {"face", "f2:end"}};
const Json kXy{{"kind", "originPlane"}, {"plane", "xy"}};
const Json kZ{{"kind", "originAxis"}, {"axis", "z"}};
const Json kOrigin{{"kind", "originPoint"}};

// One step of every body-modifying kind after the box of boxDocument (b1) and a second box b3 for the kinds with two bodies.
Json everyModifyKind() {
    const Json steps = Json::array({
        sketchStep("f3", suffixed(rectangle(10, 10), "a")),
        profileExtrude("f4", "f3", "l1a,l2a,l3a,l4a", 5, "newBody", "b3"),
        kindStep("f5", "fillet", {{"sets", {{{"edges", {kEdge}}, {"radius", mm(2)}}}}}),
        kindStep("f6", "chamfer", {{"sets", {{{"edges", {kEdge}}, {"kind", "equal"}, {"distance", mm(1)}}}}}),
        kindStep("f7", "shell", {{"body", "b1"}, {"openFaces", {kFace}}, {"thickness", mm(1)}, {"side", "inside"}}),
        kindStep("f8", "draft", {{"faces", {{{"body", "b1"}, {"face", "f2:side:l1"}}}}, {"pull", kXy}, {"angle", deg(3)}, {"neutral", kXy}}),
        kindStep("f9", "scale", {{"bodies", {"b1"}}, {"point", kOrigin}, {"factor", scalar(2)}}),
        kindStep("f10", "combine", {{"target", "b1"}, {"tools", {"b3"}}, {"operation", "join"}, {"keepTools", false}}),
        kindStep("f11", "offsetFace", {{"faces", {kFace}}, {"distance", mm(1)}, {"tool", "offsetFace"}}),
        kindStep("f12", "replaceFace", {{"faces", {kFace}}, {"target", kXy}}),
        kindStep("f13", "splitFace", {{"faces", {kFace}}, {"tool", {{"kind", "plane"}, {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}}}}}),
        kindStep("f14", "splitBody", {{"body", "b1"}, {"tools", {{{"kind", "plane"}, {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}}}}}, {"extendTool", false}}),
        kindStep("f15", "splitSilhouette", {{"body", "b1"}, {"direction", kZ}}),
        kindStep("f16", "move", {{"objects", {"b3"}}, {"transform", {{"kind", "translate"}, {"vector", {{"x", mm(1)}, {"y", mm(0)}, {"z", mm(0)}}}}}, {"copy", false}}),
        kindStep("f17", "align", {{"objects", {"b3"}}, {"from", kXy}, {"to", kXy}, {"flip", false}, {"copy", false}}),
        kindStep("f18", "remove", {{"bodies", {"b3"}}}),
    });
    return boxDocument(steps, Json::array({body("b3", "f4")}));
}

} // namespace

TEST_CASE("body-modifying kinds: a document with every kind loads, and every step has a result: built, or failed with a named problem") {
    Client c;
    const Json doc = everyModifyKind();
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    REQUIRE(r.header["steps"].size() == doc["timeline"].size());
    CHECK(stateOf(r, "f2") == "ok");
    CHECK(stateOf(r, "f4") == "ok");
    for (const Json& s : doc["timeline"]) {
        const std::string id = s["id"].get<std::string>();
        const std::string type = s["type"].get<std::string>();
        const Json& result = stepResult(r, id);
        INFO(id << " " << type << ": " << result.dump());
        const std::string state = result["state"].get<std::string>();
        CHECK((state == "ok" || state == "warning" || state == "error"));
        if (state == "error") {
            // A failure always names its cause: a code, a message that says what failed, and refs to look at.
            REQUIRE(result.contains("problem"));
            CHECK_FALSE(result["problem"]["code"].get<std::string>().empty());
            CHECK_FALSE(result["problem"]["message"].get<std::string>().empty());
            CHECK_FALSE(result["problem"].value("refs", Json::array()).empty());
        } else {
            // A built step of a kind that checks its result carries the check values.
            if (type != "sketch" && type != "remove") CHECK(result.contains("check"));
        }
        // A kind that is still a stub says so by name; a built kind never answers unsupported_feature.
        if (type == "sketch" || type == "extrude") continue;
        if (isStub(type)) {
            CHECK(state == "error");
            CHECK(problemOf(r, id) == "unsupported_feature");
            CHECK(result["problem"]["refs"] == Json::array({id}));
        } else if (state == "error") {
            CHECK(problemOf(r, id) != "unsupported_feature");
        }
    }
    // The body all steps work on is there, with a real volume, whatever the chain of steps made of it.
    REQUIRE(hasBody(r, "b1"));
    CHECK(std::isfinite(volumeOf(r, "b1")));
    CHECK(volumeOf(r, "b1") > 0);
}

namespace {

// A box b1 (f1, f2), a second box b3 (f3, f4) and a remove step f5 that takes b3 out of the result, then the given steps.
Json withRemovedB3(const Json& steps) {
    Json all = Json::array({sketchStep("f3", suffixed(rectangle(10, 10), "a")), profileExtrude("f4", "f3", "l1a,l2a,l3a,l4a", 5, "newBody", "b3"),
                            kindStep("f5", "remove", {{"bodies", {"b3"}}})});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b3", "f4")}));
}

} // namespace

TEST_CASE("missing bodies: a body an earlier step ended is body_ended for every kind that takes it, naming the body and that step") {
    Client c;
    const Json b3Edge{{"body", "b3"}, {"edge", "f4:end:l1a"}};
    const Json b3Face{{"body", "b3"}, {"face", "f4:end"}};
    const Json doc = withRemovedB3(Json::array({
        kindStep("f6", "fillet", {{"sets", {{{"edges", {b3Edge}}, {"radius", mm(1)}}}}}),
        kindStep("f7", "shell", {{"body", "b3"}, {"openFaces", {b3Face}}, {"thickness", mm(1)}, {"side", "inside"}}),
        kindStep("f8", "scale", {{"bodies", {"b3"}}, {"point", kOrigin}, {"factor", scalar(2)}}),
        kindStep("f9", "move", {{"objects", {"b3"}}, {"transform", {{"kind", "translate"}, {"vector", {{"x", mm(1)}, {"y", mm(0)}, {"z", mm(0)}}}}}, {"copy", false}}),
        kindStep("f10", "splitBody", {{"body", "b3"}, {"tools", {{{"kind", "plane"}, {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}}}}}, {"extendTool", false}}),
        kindStep("f11", "combine", {{"target", "b1"}, {"tools", {"b3"}}, {"operation", "join"}, {"keepTools", false}}),
        kindStep("f12", "remove", {{"bodies", {"b3"}}}),
        profileExtrude("f13", "f3", "l1a,l2a,l3a,l4a", 5, "join", "b3"),
    }));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    CHECK(stateOf(r, "f5") == "ok");
    CHECK_FALSE(hasBody(r, "b3"));
    for (const char* id : {"f6", "f7", "f8", "f9", "f10", "f11", "f12", "f13"}) {
        INFO(id << ": " << stepResult(r, id).dump());
        CHECK(stateOf(r, id) == "error");
        CHECK(problemOf(r, id) == "body_ended");
        CHECK(stepResult(r, id)["problem"]["refs"] == Json::array({"b3", "f5"}));
        CHECK(stepResult(r, id)["problem"]["message"].get<std::string>().find("ended by step f5") != std::string::npos);
    }
    // b1 is untouched by all of them.
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40 * 10));
}

TEST_CASE("missing bodies: a body whose step failed stays upstream_failed, and the cache never mixes up the two causes") {
    Client c;
    Json doc = withRemovedB3(Json::array({kindStep("f6", "scale", {{"bodies", {"b3"}}, {"point", kOrigin}, {"factor", scalar(2)}})}));
    stepOf(doc, "f4")["distance"] = mm(0);
    const Reply failed = c.sync(doc);
    INFO(failed.header.dump());
    CHECK(problemOf(failed, "f4") == "extrude_zero_distance");
    CHECK(problemOf(failed, "f5") == "upstream_failed");
    CHECK(problemOf(failed, "f6") == "upstream_failed");
    CHECK(stepResult(failed, "f6")["problem"]["refs"] == Json::array({"f4"}));

    // The same client: b3 is built again and the remove takes it out. The scale step's key changes with the cause (the body is not
    // there in both rebuilds), so its answer is built again and is body_ended, not the cached upstream_failed.
    stepOf(doc, "f4")["distance"] = mm(5);
    const Reply ended = c.sync(doc);
    INFO(ended.header.dump());
    CHECK(stateOf(ended, "f5") == "ok");
    CHECK(problemOf(ended, "f6") == "body_ended");
    CHECK(stepResult(ended, "f6")["problem"]["refs"] == Json::array({"b3", "f5"}));
    CHECK(stepResult(ended, "f6")["cached"] == false);
}

TEST_CASE("body-modifying kinds: structural errors are refused with the path") {
    Client c;
    const auto refused = [&](const Json& doc, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    {
        Json doc = everyModifyKind();
        stepOf(doc, "f5")["sets"].push_back({{"edges", {kEdge}}, {"radius", mm(3)}});
        refused(doc, "names the edge \"f2:end:l1\" that another set names");
    }
    {
        Json doc = everyModifyKind();
        stepOf(doc, "f6")["sets"][0]["kind"] = "twoDistances";
        refused(doc, "distance2 (f6) is missing");
    }
    {
        Json doc = everyModifyKind();
        stepOf(doc, "f9")["factors"] = {{"x", scalar(1)}, {"y", scalar(1)}, {"z", scalar(1)}};
        refused(doc, "has both factor and factors");
    }
    {
        Json doc = everyModifyKind();
        stepOf(doc, "f10")["tools"] = Json::array({"b1"});
        refused(doc, "is the target body \"b1\"");
    }
    {
        Json doc = everyModifyKind();
        stepOf(doc, "f14")["tools"] = Json::array({{{"kind", "body"}, {"body", "b1"}}});
        refused(doc, "a body cannot split itself");
    }
    {
        Json doc = everyModifyKind();
        stepOf(doc, "f15").erase("body");
        refused(doc, "has neither faces nor body");
    }
    {
        Json doc = everyModifyKind();
        stepOf(doc, "f16")["transform"] = {{"kind", "free"}, {"matrix", Json::array({1, 0, 0, 0})}};
        refused(doc, "has 4 numbers; a free move needs exactly 12");
    }
    {
        Json doc = everyModifyKind();
        stepOf(doc, "f17")["to"] = kOrigin;
        refused(doc, "is the origin point, which is never a plane");
    }
}

// ------------------------------------------------------------------------------------------------ BodyEdge.chain

TEST_CASE("edge chains: a box has none; a box with rounded vertical edges has two chains of eight edges") {
    const model::BodyShape box = namedBox("s", gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 10));
    CHECK(chainSizes(features::edgeChains(box)).empty());

    const model::BodyShape rounded = namedAnyhow(roundedBox(0, 0, 60, 40, 10, 5));
    const std::vector<int> chains = features::edgeChains(rounded);
    REQUIRE(chains.size() == rounded.edges.size());
    CHECK(chainSizes(chains) == std::map<int, int>{{1, 8}, {2, 8}});
    // Numbered in the order the chains first appear in the edge list.
    int first = 0;
    for (const int c : chains)
        if (c > 0) {
            first = c;
            break;
        }
    CHECK(first == 1);
}

TEST_CASE("edge chains: sent with the mesh, only on edges of a chain of two or more") {
    Fixture fx;
    Json doc = boxDocument(Json::array({filletStep("f3", {"f2:lateral:p1", "f2:lateral:p2", "f2:lateral:p3", "f2:lateral:p4"}, 5)}));
    const Reply r = fx.sync(doc);
    REQUIRE_MESSAGE(stateOf(r, "f3") == "ok", stepResult(r, "f3").dump());
    std::map<int, int> sizes;
    for (const Json& e : bodyResult(r, "b1")["edges"])
        if (e.contains("chain")) ++sizes[e["chain"].get<int>()];
    CHECK(sizes == std::map<int, int>{{1, 8}, {2, 8}});
    // The plain box before the fillet: no edge carries a chain.
    stepOf(doc, "f3")["suppressed"] = true;
    const Reply plain = fx.sync(doc);
    for (const Json& e : bodyResult(plain, "b1")["edges"]) CHECK_FALSE(e.contains("chain"));
}

TEST_CASE("edge chains: what they cost") {
    // A plate with 20 x 20 holes: no vertex where a chain can continue, so one tangency test per edge.
    TopoDS_Shape holes = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(400, 400, 10)).Shape();
    {
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(holes);
        for (int i = 0; i < 20; ++i)
            for (int j = 0; j < 20; ++j) tools.Append(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(10 + 20.0 * i, 10 + 20.0 * j, -1), gp_Dir(0, 0, 1)), 4, 12).Shape());
        BRepAlgoAPI_Cut cut;
        cut.SetArguments(args);
        cut.SetTools(tools);
        cut.Build();
        REQUIRE(cut.IsDone());
        holes = cut.Shape();
    }
    // A plate with 10 x 10 pockets with rounded corners: 200 chains (top rim and floor of each pocket) plus the plate's own.
    TopoDS_Shape pockets = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(400, 400, 20)).Shape();
    {
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(pockets);
        for (int i = 0; i < 10; ++i)
            for (int j = 0; j < 10; ++j) {
                TopoDS_Shape pocket = roundedBox(10 + 40.0 * i, 10 + 40.0 * j, 20, 20, 30, 4);
                gp_Trsf up;
                up.SetTranslation(gp_Vec(0, 0, 10));
                tools.Append(pocket.Moved(TopLoc_Location(up)));
            }
        BRepAlgoAPI_Cut cut;
        cut.SetArguments(args);
        cut.SetTools(tools);
        cut.Build();
        REQUIRE(cut.IsDone());
        pockets = cut.Shape();
    }
    for (const auto& [label, shape] : {std::pair<const char*, TopoDS_Shape>{"400 holes", holes}, {"100 rounded pockets", pockets}}) {
        const model::BodyShape body = namedAnyhow(shape);
        const auto t0 = std::chrono::steady_clock::now();
        const std::vector<int> chains = features::edgeChains(body);
        const double ms = msSince(t0);
        const auto t1 = std::chrono::steady_clock::now();
        const std::vector<int> reference = features::edgeChainsOfBuilder(body);
        const double builderMs = msSince(t1);
        MESSAGE(std::string(label) << ": " << body.edges.size() << " edges, " << chainSizes(chains).size() << " chains, " << ms << " ms (the fillet builder: "
                      << builderMs << " ms)");
        if (std::string_view(label) == "400 holes") CHECK(chainSizes(chains).empty());
        else CHECK(chainSizes(chains).size() == 200);
        CHECK(chains == reference);
        // The bound the display mesh can live with: a fraction of what meshing such a body takes.
        CHECK(ms < 100.0);
    }
}

TEST_CASE("edge chains: the same chains as the fillet builder's own contours") {
    const auto same = [](const char* label, const TopoDS_Shape& shape) {
        INFO(label);
        const model::BodyShape body = namedAnyhow(shape);
        const std::vector<int> chains = features::edgeChains(body);
        CHECK(chains == features::edgeChainsOfBuilder(body));
        return chainSizes(chains);
    };
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 10)).Shape();
    CHECK(same("box", box).empty());
    CHECK(same("cylinder", BRepPrimAPI_MakeCylinder(10, 20).Shape()).empty());
    CHECK(same("rounded box", roundedBox(0, 0, 60, 40, 10, 5)) == std::map<int, int>{{1, 8}, {2, 8}});
    // Every edge rounded: all edges between tangent faces, nothing sharp is left.
    {
        BRepFilletAPI_MakeFillet all(box);
        for (TopExp_Explorer e(box, TopAbs_EDGE); e.More(); e.Next()) all.Add(2, TopoDS::Edge(e.Current()));
        all.Build();
        REQUIRE(all.IsDone());
        CHECK(same("box with every edge rounded", all.Shape()).empty());
    }
    // One top edge rounded: the vertical edges at its ends continue over the ends of the fillet into the next top edges.
    {
        BRepFilletAPI_MakeFillet one(box);
        for (TopExp_Explorer e(box, TopAbs_EDGE); e.More(); e.Next()) {
            TopoDS_Vertex a, b;
            TopExp::Vertices(TopoDS::Edge(e.Current()), a, b);
            const gp_Pnt pa = BRep_Tool::Pnt(a), pb = BRep_Tool::Pnt(b);
            if (std::abs(pa.Z() - 10) < 1e-9 && std::abs(pb.Z() - 10) < 1e-9 && std::abs(pa.Y()) < 1e-9 && std::abs(pb.Y()) < 1e-9) one.Add(2, TopoDS::Edge(e.Current()));
        }
        one.Build();
        REQUIRE(one.IsDone());
        CHECK(same("box with one top edge rounded", one.Shape()) == std::map<int, int>{{1, 3}, {2, 3}});
    }
    // A cylinder boss on a plate, its rim rounded: the closed rim edges are single edges, no chain of two.
    {
        TopoDS_Shape boss = BRepAlgoAPI_Fuse(box, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, 10), gp_Dir(0, 0, 1)), 8, 10).Shape()).Shape();
        same("plate with a boss", boss);
    }
}

// ------------------------------------------------------------------------------------------------ crashedSteps and the crash note

TEST_CASE("crashed steps: a step listed in crashedSteps is not built and fails with step_crashed; left out again, it is built") {
    Fixture fx;
    const Json doc = boxDocument(Json::array({filletStep("f3", {"f2:end:l1"}, 2), faceExtrude("f4", "b1", "f2:start", 5, "join")}));
    const Reply crashed = fx.sync(doc, {{"crashedSteps", Json::array({"f3", "f99"})}});
    REQUIRE_MESSAGE(crashed.header.contains("steps"), crashed.header.dump());
    CHECK(stateOf(crashed, "f3") == "error");
    CHECK(problemOf(crashed, "f3") == "step_crashed");
    CHECK(stepResult(crashed, "f3")["problem"]["refs"] == Json::array({"f3"}));
    CHECK_FALSE(stepResult(crashed, "f3").value("cached", true));
    // The rebuild goes on as after any failed step: the body as the steps before left it, the join after it on that body.
    CHECK(stateOf(crashed, "f4") == "ok");
    CHECK(volumeOf(crashed, "b1") == doctest::Approx(60.0 * 40 * 15).epsilon(1e-6));
    CHECK(crashed.header["outcome"] == "error");

    const Reply built = fx.sync(doc);
    CHECK(stateOf(built, "f3") == "ok");
    CHECK_FALSE(stepResult(built, "f3").value("cached", true));
    CHECK(faceNames(built, "b1").count("f3:fillet:f2:end:l1") == 1);

    // Listed again, it is not taken from the cache either.
    const Reply again = fx.sync(doc, {{"crashedSteps", Json::array({"f3"})}});
    CHECK(problemOf(again, "f3") == "step_crashed");
}

TEST_CASE("crashed steps: a listed sketch fails with step_crashed and the steps that use its regions fail with upstream_failed") {
    Fixture fx;
    // A disc sketch f3 beside the box: a new body b2 from it (f4) and a cut through b1 from it (f5).
    const Json doc = boxDocument(Json::array({sketchStep("f3", disc("a", 30, 20, 5)), profileExtrude("f4", "f3", "ca", 5, "newBody", "b2"),
                                              profileExtrude("f5", "f3", "ca", 10, "cut", "b1")}),
                                 Json::array({body("b2", "f4")}));
    const Reply crashed = fx.sync(doc, {{"crashedSteps", Json::array({"f3"})}});
    // The rebuild answers; the missing data of the sketch is no internal error of the whole command.
    REQUIRE_MESSAGE(crashed.header.contains("steps"), crashed.header.dump());
    CHECK(problemOf(crashed, "f3") == "step_crashed");
    CHECK(problemOf(crashed, "f4") == "upstream_failed");
    CHECK(stepResult(crashed, "f4")["problem"]["refs"] == Json::array({"f3"}));
    CHECK(problemOf(crashed, "f5") == "upstream_failed");
    CHECK(stateOf(crashed, "f2") == "ok");
    CHECK(crashed.header["bodies"].size() == 1);
    CHECK(volumeOf(crashed, "b1") == doctest::Approx(60.0 * 40 * 10).epsilon(1e-6));
    CHECK(crashed.header["outcome"] == "error");

    // Left out of the list, the sketch is built and both steps that use it with it.
    const Reply built = fx.sync(doc);
    REQUIRE_MESSAGE(built.header.contains("steps"), built.header.dump());
    CHECK(stateOf(built, "f3") == "ok");
    CHECK(stateOf(built, "f4") == "ok");
    CHECK(stateOf(built, "f5") == "ok");
    CHECK(volumeOf(built, "b2") == doctest::Approx(3.14159265358979 * 25 * 5).epsilon(1e-3));
}

TEST_CASE("crash note: the line names the step, and only while it is built") {
    CHECK(crash_note::line().empty());
    {
        const crash_note::Scope note("f7", "building it");
        CHECK(crash_note::line() == std::string(protocol::kCrashNotePrefix) + "f7 (building it)\n");
        // The step id ends at the first space, as the application reads it.
        const std::string_view rest = crash_note::line().substr(protocol::kCrashNotePrefix.size());
        CHECK(rest.substr(0, rest.find(' ')) == "f7");
    }
    CHECK(crash_note::line().empty());
    // A very long text is cut to the buffer and still ends the line.
    crash_note::set("f8", std::string(2000, 'x'));
    CHECK(crash_note::line().size() == crash_note::kCapacity);
    CHECK(crash_note::line().back() == '\n');
    crash_note::clear();
}
