// The naming rules for the offset face step: a moved face is the same face, so it keeps its name, and so does every edge
// and vertex of the body (each is told apart by the faces it lies between: the edge between the moved top and a side is still the edge
// between them); a step that stands on a moved face keeps it when a value before it changes (survives); a face the steps before cut in two
// moves with both pieces (a set), and the pieces keep their names; a face that is gone is reference_lost; a failed step leaves the key of
// the body as it was; and the key of a moved body is recorded byte for byte.
#include "features/face_offset_ops.hpp"
#include "features/naming_fixture.hpp"
#include "naming/carry.hpp"

#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace fo = hc::features::face_offset;

namespace {

Json offsetStep(const std::string& id, const std::vector<std::string>& faces, double distance) {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back({{"body", "b1"}, {"face", f}});
    return Json{{"id", id}, {"type", "offsetFace"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"distance", mm(distance)}, {"tool", "offsetFace"}};
}

// The box 60 x 40 x 30.
Json box30(const Json& steps) {
    Json doc = boxDocument(steps);
    stepOf(doc, "f2")["distance"] = mm(30);
    return doc;
}

// A sketch on a wall: its up direction is +Z.
Json wallSketch(const std::string& id, const std::string& face, const Json& sketch) {
    Json s = faceSketchStep(id, "b1", face, sketch);
    s["plane"]["up"] = Json{{"x", 0.0}, {"y", 0.0}, {"z", 1.0}};
    return s;
}

// A post across the box: x 20..30, y -5..45 (a rectangle with every corner fixed; region "bm1,bm2,bm3,bm4"). Cut through the whole height it
// parts the box in two and cuts its front and back in two.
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

const model::Named* faceAt(const model::BodyShape& body, gp_Pnt p) {
    const TopoDS_Shape vertex = BRepBuilderAPI_MakeVertex(p).Shape();
    for (const model::Named& f : body.faces) {
        BRepExtrema_DistShapeShape d(f.shape, vertex);
        if (d.IsDone() && d.Value() < 1e-6) return &f;
    }
    FAIL("no face through the point");
    return nullptr;
}

std::set<std::string> namesOf(const std::vector<model::Named>& parts) {
    std::set<std::string> out;
    for (const model::Named& n : parts) out.insert(n.name);
    return out;
}

// The names carried onto the result through the step's own history, with no part left for its neighbours to name (newParts off: a part
// no history reaches throws NamingLost).
model::BodyShape carried(const model::BodyShape& body, const std::vector<gp_Pnt>& at, double distance) {
    std::vector<const model::Named*> chosen;
    for (const gp_Pnt& p : at) chosen.push_back(faceAt(body, p));
    fo::Params p;
    p.step = "f9";
    p.what = "Offset face f9";
    p.bodyId = "b1";
    p.distance = distance;
    const features::KernelStep k = fo::offsetFaces(features::ModifyInput{body, {chosen}}, p);
    REQUIRE(k.shape.has_value());
    model::OpHistory history;
    history.step = "f9";
    return hc::naming::carryBody(*k.shape, body, k.history, "f9", false, history);
}

} // namespace

TEST_CASE("offset face naming: every face, edge and vertex keeps its name, none is named after the step") {
    Client c;
    const Reply before = c.sync(box30(Json::array()));
    for (const double d : {5.0, -12.0}) {
        const Reply after = c.sync(box30(Json::array({offsetStep("f3", {"f2:end", "f2:side:l2"}, d)})));
        INFO(after.header.dump());
        REQUIRE(after.header["outcome"] == "ok");
        CHECK(faceNames(after, "b1") == faceNames(before, "b1"));
        CHECK(edgeNames(after, "b1") == edgeNames(before, "b1"));
        CHECK(vertexNames(after, "b1") == vertexNames(before, "b1"));
        CHECK(withPrefix(faceNames(after, "b1"), "f3:").empty());
        CHECK(withPrefix(edgeNames(after, "b1"), "f3:").empty());
    }
}

TEST_CASE("offset face naming: a step on a moved face survives a change of the distance, the height and the width (60 to 80)") {
    Client c;
    Json doc = box30(Json::array({offsetStep("f3", {"f2:side:l1"}, 4), wallSketch("f4", "f2:side:l1", disc("1", 30, 12, 3))}));
    const Reply first = c.sync(doc);
    INFO(first.header.dump());
    REQUIRE(first.header["outcome"] == "ok");
    checkResolved(first, "f3");
    checkResolved(first, "f4");
    // The front face (y = 0) moved out by 4: it lies at y = -4.
    CHECK(facePlaneOf(first, "b1", "f2:side:l1").point.Y() == doctest::Approx(-4.0).epsilon(1e-12));

    stepOf(doc, "f3")["distance"] = mm(-7);
    checkResolved(c.sync(doc), "f4");
    stepOf(doc, "f2")["distance"] = mm(20);
    checkResolved(c.sync(doc), "f4");
    stepOf(doc, "f1")["sketch"] = rectangle(80, 40);
    const Reply wider = c.sync(doc);
    checkResolved(wider, "f3");
    checkResolved(wider, "f4");
    CHECK(volumeOf(wider, "b1") == doctest::Approx(80.0 * 33.0 * 20.0).epsilon(1e-9));
}

TEST_CASE("offset face naming: an offset after an offset finds the faces by their names") {
    Client c;
    const Reply r = c.sync(box30(Json::array({offsetStep("f3", {"f2:end"}, 5), offsetStep("f4", {"f2:end", "f2:side:l3"}, 2)})));
    REQUIRE(r.header["outcome"] == "ok");
    checkResolved(r, "f4");
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 42.0 * 37.0).epsilon(1e-9));
}

TEST_CASE("offset face naming: a face the steps before cut in two moves with both pieces, the pieces keep their names") {
    Client c;
    // The post cuts the box into two solids and its front face (f2:side:l1, y = 0) into two pieces; the offset takes both.
    const Json doc = box30(Json::array({postSketch("f7"), profileExtrude("f8", "f7", "bm1,bm2,bm3,bm4", 30, "cut", "b1"), offsetStep("f9", {"f2:side:l1"}, 5)}));
    const Reply r = c.sync(doc);
    INFO(r.header.dump());
    REQUIRE(r.header["outcome"] == "ok");
    REQUIRE(stateOf(r, "f9") == "ok");
    const auto front = withPrefix(faceNames(r, "b1"), "f2:side:l1");
    REQUIRE(front == std::set<std::string>{"f2:side:l1#1", "f2:side:l1#2"});
    for (const std::string& piece : front) CHECK(facePlaneOf(r, "b1", piece).point.Y() == doctest::Approx(-5.0).epsilon(1e-12));
    // Both halves (20 and 30 wide) grew by 5 toward the front.
    CHECK(volumeOf(r, "b1") == doctest::Approx(50.0 * 45.0 * 30.0).epsilon(1e-9));
    CHECK(stepResult(r, "f9")["check"]["solids"] == 2);
}

TEST_CASE("offset face naming: a face that is gone is reference_lost for the offset, never replaced by another") {
    Client c;
    Json doc = box30(Json::array({offsetStep("f3", {"f2:side:l1", "f2:side:l5"}, 3)}));
    checkLost(c.sync(doc), "f3", "faces[1]");
    stepOf(doc, "f3")["faces"] = Json::array({{{"body", "b1"}, {"face", "f2:side:l1"}}});
    CHECK(stateOf(c.sync(doc), "f3") == "ok");
}

TEST_CASE("offset face naming: a failed offset leaves the key of the body as it was; the key of a moved body is recorded") {
    Client c;
    const Reply plain = c.sync(boxDocument());
    const Reply failed = c.sync(boxDocument(Json::array({offsetStep("f3", {"f2:end"}, -10)})));
    CHECK(stateOf(failed, "f3") == "error");
    CHECK(meshKeyOf(failed, "b1") == meshKeyOf(plain, "b1"));
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
    // Byte for byte, in a fresh engine and from the cache.
    checkMeshKey(boxDocument(Json::array({offsetStep("f3", {"f2:end"}, 5)})), "b1", "8cb6d277c1b8c72844771ec21fda9b67ba09260e6d350591d2857e40cfde0ed5");
}

// ------------------------------------------------------------------------------------------------ the names at the kernel

TEST_CASE("offset face naming kernel: the history reaches every part of the result, also for a smooth group and a body with a hole") {
    // A box: every part keeps its name, nothing is left for the neighbours to name (carryBody with newParts off throws otherwise).
    {
        const model::BodyShape b = namedAll(BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 30)).Shape());
        for (const double d : {5.0, -5.0}) {
            const model::BodyShape out = carried(b, {gp_Pnt(30, 20, 30), gp_Pnt(60, 20, 15)}, d);
            CHECK(namesOf(out.faces) == namesOf(b.faces));
            CHECK(namesOf(out.edges) == namesOf(b.edges));
            CHECK(namesOf(out.vertices) == namesOf(b.vertices));
        }
    }
    // A box with a rounded vertical edge: side, fillet and side together.
    {
        const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 30)).Shape();
        BRepFilletAPI_MakeFillet mf(box);
        for (TopExp_Explorer e(box, TopAbs_EDGE); e.More(); e.Next()) {
            BRepExtrema_DistShapeShape d(e.Current(), BRepBuilderAPI_MakeVertex(gp_Pnt(60, 40, 15)).Shape());
            if (d.Value() < 1e-9) mf.Add(5.0, TopoDS::Edge(e.Current()));
        }
        mf.Build();
        REQUIRE(mf.IsDone());
        const model::BodyShape b = namedAll(mf.Shape());
        const double c = 5.0 * std::cos(std::numbers::pi / 4);
        const model::BodyShape out = carried(b, {gp_Pnt(60, 10, 15), gp_Pnt(55 + c, 35 + c, 15), gp_Pnt(30, 40, 15)}, 3.0);
        CHECK(namesOf(out.faces) == namesOf(b.faces));
        CHECK(namesOf(out.edges) == namesOf(b.edges));
        CHECK(namesOf(out.vertices) == namesOf(b.vertices));
    }
}

TEST_CASE("offset face naming kernel: the edge between the moved top and a side is still the edge between them") {
    const model::BodyShape b = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 30));
    const model::BodyShape out = carried(b, {gp_Pnt(30, 20, 30)}, 5.0);
    // namedBox names an edge after the two faces it lies between: z1|x1 is the edge of the top at x = 60, now at z = 35.
    for (const model::Named& e : out.edges)
        if (e.name == "f2:x1|z1") {
            const gp_Pnt centre = model::detail::centreOf(e.shape);
            CHECK(centre.X() == doctest::Approx(60.0).epsilon(1e-12));
            CHECK(centre.Z() == doctest::Approx(35.0).epsilon(1e-12));
        }
    for (const model::Named& v : out.vertices)
        if (v.name == "f2:x0|y0|z1") {
            const gp_Pnt centre = model::detail::centreOf(v.shape);
            CHECK(centre.Distance(gp_Pnt(0, 0, 35)) < 1e-9);
        }
    CHECK(namesOf(out.edges).count("f2:x1|z1") == 1);
    CHECK(namesOf(out.vertices).count("f2:x0|y0|z1") == 1);
}
