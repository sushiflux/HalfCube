// The naming rules for the draft step: a tilted face is the same face, so it keeps its name, and so does every edge and
// vertex of it (the history of BRepOffsetAPI_DraftAngle is its ModifiedShape(), never its Modified(), which has no record of a tilted face:
// through it the four sides of a box were named <step>:face#1..4); a step that stands on a tilted face keeps it when
// a value before it changes (survives); a face the steps before cut in two is tilted with both pieces (a set); on both sides of the neutral
// plane the cut faces are named <name>#1 and <name>#2 by position and the whole name is ambiguous, never a guess; a face that is gone is
// reference_lost; and the draft leaves the key of the steps before it as it was.
#include "features/draft_ops.hpp"
#include "features/naming_fixture.hpp"
#include "naming/carry.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRep_Tool.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Pln.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <optional>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

const Json kXy{{"kind", "originPlane"}, {"plane", "xy"}};

Json draftStep(const std::string& id, const std::vector<std::string>& faces, double angle, std::optional<double> angle2 = std::nullopt, const Json& neutral = kXy) {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back({{"body", "b1"}, {"face", f}});
    Json step{{"id", id}, {"type", "draft"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"pull", kXy}, {"angle", deg(angle)}, {"neutral", neutral}};
    if (angle2) step["twoSided"] = Json{{"angle2", deg(*angle2)}};
    return step;
}

Json faceGeomOf(const std::string& body, const std::string& face) { return Json{{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}}; }

Json heightPlane(const std::string& id, double z) {
    return Json{{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"definition", {{"kind", "offset"}, {"plane", kXy}, {"distance", mm(z)}}}};
}

const std::vector<std::string> kSides{"f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"};

// The box 60 x 40 x 30.
Json box30(const Json& steps) {
    Json doc = boxDocument(steps);
    stepOf(doc, "f2")["distance"] = mm(30);
    return doc;
}

// A sketch on a wall: its up direction is +Z (the wall is steep, +Y of the helper would be its normal).
Json wallSketch(const std::string& id, const std::string& face, const Json& sketch) {
    Json s = faceSketchStep(id, "b1", face, sketch);
    s["plane"]["up"] = Json{{"x", 0.0}, {"y", 0.0}, {"z", 1.0}};
    return s;
}

// A post across the box: x 20..30, y -5..45 (a rectangle with every corner fixed; region "bm1,bm2,bm3,bm4").
Json postSketch(const std::string& id) {
    Json s{{"points", Json::array({point("bq1", 20, -5), point("bq2", 30, -5), point("bq3", 30, 45), point("bq4", 20, 45)})},
           {"lines", Json::array({line("bm1", "bq1", "bq2"), line("bm2", "bq2", "bq3"), line("bm3", "bq3", "bq4"), line("bm4", "bq4", "bq1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"bq1", "bq2", "bq3", "bq4"}) s["constraints"].push_back(constraint("kb" + std::to_string(++k), "fix", {p}));
    return sketchStep(id, s, "xy");
}

std::set<std::string> withPrefix(const std::set<std::string>& names, const std::string& prefix) {
    std::set<std::string> out;
    for (const auto& n : names)
        if (n.starts_with(prefix)) out.insert(n);
    return out;
}

double sinDeg(double d) { return std::sin(d * std::numbers::pi / 180.0); }

// ------------------------------------------------------------------------------------------------ OCCT bodies for the names

model::BodyShape namedAll(const TopoDS_Shape& shape) {
    model::BodyShape b;
    b.shape = shape;
    b.history.step = "s";
    int i = 0;
    for (const auto& [kind, list] : {std::pair{TopAbs_FACE, &b.faces}, std::pair{TopAbs_EDGE, &b.edges}, std::pair{TopAbs_VERTEX, &b.vertices}}) {
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> parts;
        TopExp::MapShapes(shape, kind, parts);
        for (int k = 1; k <= parts.Extent(); ++k) list->push_back({"s:" + std::to_string(++i), parts(k)});
    }
    return b;
}

TopoDS_Shape roundedBox() {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 30)).Shape();
    BRepFilletAPI_MakeFillet fillet(box);
    for (TopExp_Explorer e(box, TopAbs_EDGE); e.More(); e.Next()) {
        TopoDS_Vertex a, b;
        TopExp::Vertices(TopoDS::Edge(e.Current()), a, b);
        if (std::abs(BRep_Tool::Pnt(a).Z() - BRep_Tool::Pnt(b).Z()) > 1e-9) fillet.Add(5.0, TopoDS::Edge(e.Current()));
    }
    fillet.Build();
    REQUIRE(fillet.IsDone());
    return fillet.Shape();
}

std::set<std::string> namesOf(const std::vector<model::Named>& parts) {
    std::set<std::string> out;
    for (const model::Named& n : parts) out.insert(n.name);
    return out;
}

} // namespace

TEST_CASE("draft naming: every face, edge and vertex keeps its name, none is named after the step") {
    Client c;
    const Reply before = c.sync(box30(Json::array()));
    const Reply after = c.sync(box30(Json::array({draftStep("f3", kSides, 3)})));
    REQUIRE(after.header["outcome"] == "ok");
    CHECK(faceNames(after, "b1") == faceNames(before, "b1"));
    CHECK(edgeNames(after, "b1") == edgeNames(before, "b1"));
    CHECK(vertexNames(after, "b1") == vertexNames(before, "b1"));
    // Through Modified() alone the four sides would be named f3:face#1..4.
    CHECK(withPrefix(faceNames(after, "b1"), "f3:").empty());
}

TEST_CASE("draft naming: a step on a tilted face survives a change of the angle, the height and the neutral plane") {
    Client c;
    Json doc = box30(Json::array({draftStep("f3", kSides, 3), wallSketch("f4", "f2:side:l1", disc("1", 30, 12, 3))}));
    const Reply first = c.sync(doc);
    INFO(first.header.dump());
    REQUIRE(first.header["outcome"] == "ok");
    checkResolved(first, "f4");

    stepOf(doc, "f3")["angle"] = deg(6);
    const Reply steeper = c.sync(doc);
    checkResolved(steeper, "f4");
    // The sketch lies on the tilted face: its plane leans with the face (the face's normal gets a +Z part of sin(6 degrees)).
    CHECK(facePlaneOf(steeper, "b1", "f2:side:l1").normal.Z() == doctest::Approx(sinDeg(6)).epsilon(1e-9));

    stepOf(doc, "f2")["distance"] = mm(20);
    checkResolved(c.sync(doc), "f4");

    stepOf(doc, "f3")["neutral"] = faceGeomOf("b1", "f2:end");
    checkResolved(c.sync(doc), "f4");
}

TEST_CASE("draft naming: a draft after a draft finds the faces by their names, a reference to a face of the first one is kept") {
    Client c;
    const Reply r = c.sync(box30(Json::array({draftStep("f3", {"f2:side:l1"}, 3), draftStep("f4", {"f2:side:l1", "f2:side:l2"}, 2)})));
    REQUIRE(r.header["outcome"] == "ok");
    checkResolved(r, "f4");
    CHECK(faceNames(r, "b1").count("f2:side:l1") == 1);
    // The angle is the angle of the face with the pull direction, not an addition to the lean the face has: the second draft makes the face
    // 2 degrees off the vertical, where the first had made it 3 (measured; the manual says so).
    CHECK(facePlaneOf(r, "b1", "f2:side:l1").normal.Z() == doctest::Approx(sinDeg(2)).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b1", "f2:side:l2").normal.Z() == doctest::Approx(sinDeg(2)).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b1", "f2:side:l3").normal.Z() == doctest::Approx(0.0).epsilon(1e-9));
}

TEST_CASE("draft naming: a face the steps before cut in two is tilted with both pieces, the pieces keep their names") {
    Client c;
    const Json doc = box30(Json::array({postSketch("f7"), profileExtrude("f8", "f7", "bm1,bm2,bm3,bm4", 30, "cut", "b1"), draftStep("f9", {"f2:side:l1"}, 3)}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    const auto sides = withPrefix(faceNames(r, "b1"), "f2:side:l1");
    REQUIRE(sides == std::set<std::string>{"f2:side:l1#1", "f2:side:l1#2"});
    for (const std::string& piece : sides) CHECK(facePlaneOf(r, "b1", piece).normal.Z() == doctest::Approx(sinDeg(3)).epsilon(1e-9));
    // The walls of the post stay vertical: they were not chosen and no smooth join carries the tilt to them.
    for (const std::string& name : faceNames(r, "b1"))
        if (name.starts_with("f8:")) CHECK(facePlaneOf(r, "b1", name).normal.Z() == doctest::Approx(0.0).epsilon(1e-9));
}

TEST_CASE("draft naming: on both sides the cut faces are named by position, the whole name is ambiguous and a piece is found") {
    Client c;
    Json doc = box30(Json::array({heightPlane("f3", 15), draftStep("f4", kSides, 3, 3.0, Json{{"kind", "construction"}, {"step", "f3"}}),
                                  wallSketch("f5", "f2:side:l1#2", disc("1", 30, 22, 3))}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    checkResolved(r, "f5");
    // #1 and #2 by position: the lower half (smaller z) first.
    CHECK(facePlaneOf(r, "b1", "f2:side:l1#1").point.Z() < 15.0);
    CHECK(facePlaneOf(r, "b1", "f2:side:l1#2").point.Z() > 15.0);
    // Away from the plane both halves lean inward: the upper one goes in as z grows (its normal gets a +Z part), the lower one as z falls (a -Z part).
    CHECK(facePlaneOf(r, "b1", "f2:side:l1#2").normal.Z() == doctest::Approx(sinDeg(3)).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b1", "f2:side:l1#1").normal.Z() == doctest::Approx(-sinDeg(3)).epsilon(1e-9));

    // A step on the whole name is ambiguous now and names the pieces; nothing is picked.
    Json whole = box30(Json::array({heightPlane("f3", 15), draftStep("f4", kSides, 3, 3.0, Json{{"kind", "construction"}, {"step", "f3"}}),
                                    wallSketch("f5", "f2:side:l1", disc("1", 30, 22, 3))}));
    const Reply ambiguous = c.sync(whole);
    checkLost(ambiguous, "f5", "plane.face", "reference_ambiguous");
    REQUIRE(stepResult(ambiguous, "f5")["problem"]["reference"].contains("pieces"));
    CHECK(stepResult(ambiguous, "f5")["problem"]["reference"]["pieces"].size() == 2);

    // The piece survives a change of the angles and of the height; the draft stays ok.
    stepOf(doc, "f4")["angle"] = deg(5);
    stepOf(doc, "f4")["twoSided"]["angle2"] = deg(2);
    checkResolved(c.sync(doc), "f5");
}

TEST_CASE("draft naming: a face that is gone is reference_lost for the draft, never replaced by another") {
    Client c;
    Json doc = box30(Json::array({draftStep("f3", {"f2:side:l1", "f2:side:l5"}, 3)}));
    checkLost(c.sync(doc), "f3", "faces[1]");
    // A step that stood on a face of the draft's body keeps working when the draft is lost: the body is as the steps before left it.
    stepOf(doc, "f3")["faces"] = Json::array({{{"body", "b1"}, {"face", "f2:side:l1"}}});
    const Reply fine = c.sync(doc);
    CHECK(stateOf(fine, "f3") == "ok");
}

TEST_CASE("draft naming: a draft that fails leaves the key of the body as it was") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply failed = c.sync(boxDocument(Json::array({draftStep("f3", {"f2:side:l9"}, 3)})));
    CHECK(stateOf(failed, "f3") == "error");
    CHECK(meshKeyOf(failed, "b1") == meshKeyOf(plain, "b1"));
    // The key of an extrusion of the earlier blocks, recorded: it never changes for a document of an earlier version.
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}

// ------------------------------------------------------------------------------------------------ the names at the kernel

TEST_CASE("draft naming kernel: the faces tilted along keep their names too, and the cut faces of both sides get #1 and #2") {
    const model::BodyShape body = namedAll(roundedBox());
    std::vector<const model::Named*> sides;
    for (const model::Named& f : body.faces) {
        const BRepAdaptor_Surface s(TopoDS::Face(f.shape));
        if (s.GetType() == GeomAbs_Plane && std::abs(s.Plane().Axis().Direction().Z()) < 0.01) sides.push_back(&f);
    }
    REQUIRE(sides.size() == 4);

    features::draft::Params p;
    p.step = "s9";
    p.what = "Draft s9";
    p.pull = gp_Dir(0, 0, 1);
    p.neutral = gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1));
    p.angle = 3.0;

    // One side: the four planes are chosen; the four fillets tilt along and keep their names with all edges and vertices.
    {
        const features::ModifyInput in{body, {sides}};
        const features::KernelStep k = features::draft::draftFaces(in, p);
        REQUIRE(k.shape.has_value());
        model::OpHistory history;
        history.step = "s9";
        const model::BodyShape out = hc::naming::carryBody(*k.shape, body, k.history, {}, "s9", true, history);
        CHECK(namesOf(out.faces) == namesOf(body.faces));
        CHECK(namesOf(out.edges) == namesOf(body.edges));
        CHECK(namesOf(out.vertices) == namesOf(body.vertices));
    }
    // Both sides: the 8 side faces are cut at the plane at z = 15, each half named after its face with #1 and #2 (the lower one first); the top
    // and the bottom keep their names.
    {
        p.angle2 = 3.0;
        p.neutral = gp_Pln(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1));
        std::vector<const model::Named*> every;
        for (const model::Named& f : body.faces) {
            const BRepAdaptor_Surface s(TopoDS::Face(f.shape));
            if (!(s.GetType() == GeomAbs_Plane && std::abs(s.Plane().Axis().Direction().Z()) > 0.99)) every.push_back(&f);
        }
        REQUIRE(every.size() == 8);
        const features::ModifyInput in{body, {every}};
        const features::KernelStep k = features::draft::draftFaces(in, p);
        REQUIRE_MESSAGE(k.shape.has_value(), (k.problem ? k.problem->message : "no problem"));
        model::OpHistory history;
        history.step = "s9";
        const model::BodyShape out = hc::naming::carryBody(*k.shape, body, k.history, {}, "s9", true, history);
        const std::set<std::string> names = namesOf(out.faces);
        CHECK(out.faces.size() == 18);
        CHECK(names.size() == 18);
        for (const model::Named* f : every) {
            CHECK(names.count(f->name + "#1") == 1);
            CHECK(names.count(f->name + "#2") == 1);
            CHECK(names.count(f->name) == 0);
        }
        for (const model::Named& f : body.faces) {
            const BRepAdaptor_Surface s(TopoDS::Face(f.shape));
            if (s.GetType() == GeomAbs_Plane && std::abs(s.Plane().Axis().Direction().Z()) > 0.99) CHECK(names.count(f.name) == 1);
        }
        // Every edge and vertex is named exactly once (carryBody checks it), and the edges the cut made have names after their neighbours.
        CHECK(namesOf(out.edges).size() == out.edges.size());
    }
}
