// The draft step: faces of one body tilted against a pull direction about the line where each meets the neutral plane,
// on one side of it or on both. Two layers:
//
//   - the kernel callback (features/draft_ops.hpp) on bodies built here, where the body comes from OCCT directly (a box with rounded edges, a
//     spline, a sphere): the volumes against the closed forms (Simpson's rule, exact for these), the faces the kernel tilts along,
//     what is refused and under which problem code;
//   - the step through model.sync on documents (box and cylinder bodies): the pull direction and the neutral plane from every kind of
//     reference, flip, both sides, and what the document check refuses.
//
// On a 60 x 40 x 30 box with 3 degrees the relative deviation of the volume from the closed form is
// at most 4e-16; the same here against the closed forms below.
#include "features/draft_ops.hpp"
#include "features/naming_fixture.hpp"
#include "kernel/shape_check.hpp"
#include "model/geometry.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepLib.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <NCollection_HArray1.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Pln.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <functional>
#include <numbers>
#include <optional>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

double tanDeg(double deg) { return std::tan(deg * kPi / 180.0); }

// The box a x b x h whose four sides lean inward by k per unit of height on a stretch of height h, measured from the neutral plane:
// the cross section is (a - 2kt)(b - 2kt) at the distance t, so the volume is its integral. A negative k leans outward.
double taperedBox(double a, double b, double h, double k) { return a * b * h - k * (a + b) * h * h + 4.0 / 3.0 * k * k * h * h * h; }

// Simpson's rule: exact for a polynomial up to degree 3, which every cross section of these bodies is (degree 2).
double simpson(const std::function<double(double)>& area, double z0, double z1) { return (z1 - z0) / 6.0 * (area(z0) + 4.0 * area((z0 + z1) / 2.0) + area(z1)); }

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

const Json kXy{{"kind", "originPlane"}, {"plane", "xy"}};
const Json kZ{{"kind", "originAxis"}, {"axis", "z"}};

Json faceRef(const std::string& body, const std::string& face) { return Json{{"body", body}, {"face", face}}; }
Json faceGeom(const std::string& body, const std::string& face) { return Json{{"kind", "bodyFace"}, {"face", faceRef(body, face)}}; }

Json draftStep(const std::string& id, const std::vector<std::string>& faces, const Json& pull, double angle, const Json& neutral, std::optional<double> angle2 = std::nullopt,
               bool flip = false, const std::string& body = "b1") {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back(faceRef(body, f));
    Json step{{"id", id}, {"type", "draft"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"pull", pull}, {"angle", deg(angle)}, {"neutral", neutral}};
    if (angle2) step["twoSided"] = Json{{"angle2", deg(*angle2)}};
    if (flip) step["flip"] = true;
    return step;
}

// A plane parallel to the xy plane at the height z, as a construction step (the neutral plane at a place the box has no face).
Json heightPlane(const std::string& id, double z) {
    return Json{{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"definition", {{"kind", "offset"}, {"plane", kXy}, {"distance", mm(z)}}}};
}
Json constructionRef(const std::string& step) { return Json{{"kind", "construction"}, {"step", step}}; }

const std::vector<std::string> kSides{"f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"};

// The box 60 x 40 x 30, the steps after it.
Json box30(const Json& steps) {
    Json doc = boxDocument(steps);
    stepOf(doc, "f2")["distance"] = mm(30);
    return doc;
}

constexpr double kA = 60.0, kB = 40.0, kH = 30.0;

void checkBuilt(const Reply& r, std::string_view step, std::int64_t faces) {
    INFO("step " << step << ": " << stepResult(r, step).dump());
    REQUIRE(r.header["type"] == "modelResult");
    REQUIRE(stateOf(r, step) == "ok");
    const Json& check = stepResult(r, step)["check"];
    CHECK(check["valid"] == true);
    CHECK(check["faces"] == faces);
    CHECK(check["solids"] == 1);
}

// ------------------------------------------------------------------------------------------------ bodies for the kernel callback

model::BodyShape named(const TopoDS_Shape& shape) {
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

// A box 60 x 40 x 30 with its four vertical edges rounded (radius 5).
TopoDS_Shape roundedBox(double r = 5.0) {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(kA, kB, kH)).Shape();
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

bool isPlane(const TopoDS_Shape& face) { return BRepAdaptor_Surface(TopoDS::Face(face)).GetType() == GeomAbs_Plane; }

bool isHorizontalPlane(const TopoDS_Shape& face) {
    const BRepAdaptor_Surface s(TopoDS::Face(face));
    return s.GetType() == GeomAbs_Plane && std::abs(s.Plane().Axis().Direction().Z()) > 0.99;
}

std::vector<const model::Named*> facesWhere(const model::BodyShape& body, const std::function<bool(const TopoDS_Shape&)>& pick) {
    std::vector<const model::Named*> out;
    for (const model::Named& f : body.faces)
        if (pick(f.shape)) out.push_back(&f);
    return out;
}

features::draft::Params paramsOf(double angle, std::optional<double> angle2 = std::nullopt, double neutralZ = 0.0) {
    features::draft::Params p;
    p.step = "f9";
    p.what = "Draft f9";
    p.pull = gp_Dir(0, 0, 1);
    p.neutral = gp_Pln(gp_Pnt(0, 0, neutralZ), gp_Dir(0, 0, 1));
    p.angle = angle;
    p.angle2 = angle2;
    return p;
}

features::KernelStep draftOf(const model::BodyShape& body, const std::vector<const model::Named*>& chosen, const features::draft::Params& p) {
    const features::ModifyInput in{body, {chosen}};
    return features::draft::draftFaces(in, p);
}

int countFacesOf(const TopoDS_Shape& shape, GeomAbs_SurfaceType type) {
    int n = 0;
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faces;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    for (int i = 1; i <= faces.Extent(); ++i)
        if (BRepAdaptor_Surface(TopoDS::Face(faces(i))).GetType() == type) ++n;
    return n;
}

// A body whose side faces are a plane and a B-spline surface that join smoothly: 50 x 30 with a rounded right end made of a spline, 20 high.
TopoDS_Shape splineEndBody(double height = 20.0) {
    auto points = new NCollection_HArray1<gp_Pnt>(1, 3);
    points->SetValue(1, gp_Pnt(50, 0, 0));
    points->SetValue(2, gp_Pnt(62, 15, 0));
    points->SetValue(3, gp_Pnt(50, 30, 0));
    GeomAPI_Interpolate interpolate(points, false, 1e-7);
    interpolate.Load(gp_Vec(10, 0, 0), gp_Vec(-10, 0, 0), false);
    interpolate.Perform();
    REQUIRE(interpolate.IsDone());
    BRepBuilderAPI_MakeWire wire;
    wire.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(50, 0, 0)).Edge());
    wire.Add(BRepBuilderAPI_MakeEdge(interpolate.Curve()).Edge());
    wire.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(50, 30, 0), gp_Pnt(0, 30, 0)).Edge());
    wire.Add(BRepBuilderAPI_MakeEdge(gp_Pnt(0, 30, 0), gp_Pnt(0, 0, 0)).Edge());
    REQUIRE(wire.IsDone());
    const TopoDS_Shape solid = BRepPrimAPI_MakePrism(BRepBuilderAPI_MakeFace(wire.Wire()).Face(), gp_Vec(0, 0, height)).Shape();
    // The kernel finds the faces that join smoothly through the continuity stored on their edges; a prism does not store it.
    BRepLib::EncodeRegularity(solid);
    return solid;
}

} // namespace

// ------------------------------------------------------------------------------------------------ the step: one side

TEST_CASE("draft: the four sides of a box tilt inward against the pull direction, exact volume, every face keeps its name") {
    Client c;
    const double k = tanDeg(3);
    const Json doc = box30(Json::array({draftStep("f3", kSides, kXy, 3, kXy)}));
    const Reply r = c.sync(doc);
    checkBuilt(r, "f3", 6);
    CHECK(volumeOf(r, "b1") == doctest::Approx(taperedBox(kA, kB, kH, k)).epsilon(1e-9));
    CHECK(stepResult(r, "f3")["check"]["expectedFaces"] == 6);
    // The same six faces as before the draft: a tilted face is the same face.
    const Reply before = c.sync(box30(Json::array()));
    CHECK(faceNames(r, "b1") == faceNames(before, "b1"));
    // The tilted sides are no longer vertical: the plane of the side at x = 60 leans toward the pull direction (its normal gets a +Z part).
    CHECK(facePlaneOf(r, "b1", "f2:side:l2").normal.Z() == doctest::Approx(std::sin(3.0 * kPi / 180.0)).epsilon(1e-9));
    // The bottom stays where the neutral plane is.
    CHECK(facePlaneOf(r, "b1", "f2:start").point.Z() == doctest::Approx(0.0).epsilon(1e-9));
}

// The 60 x 40 x 30 box drafted by 3 degrees: a relative deviation of the volume from the closed form of at most 4e-16 and
// 0.2 to 1.7 ms for the kernel call. The step as the engine runs it also builds the box, names the result and checks it, so its time is
// a few milliseconds more; the hard limits here are loose on purpose (a busy machine), the numbers go to the report through the messages.
TEST_CASE("draft: the volume deviates from the closed form by rounding only, and the step takes a few milliseconds") {
    Client c;
    double worst = 0.0, best = 1e9;
    for (int run = 0; run < 8; ++run) {
        // A different angle each time, so no answer is taken from the cache.
        const double angle = 3.0 + 0.25 * run;
        const Reply r = c.sync(box30(Json::array({draftStep("f3", kSides, kXy, angle, kXy)})));
        checkBuilt(r, "f3", 6);
        const double want = taperedBox(kA, kB, kH, tanDeg(angle));
        worst = std::max(worst, std::abs(volumeOf(r, "b1") - want) / want);
        best = std::min(best, stepResult(r, "f3")["ms"].get<double>());
    }
    MESSAGE("draft of the four sides: worst relative deviation of the volume " << worst << ", best step time " << best << " ms");
    CHECK(worst < 1e-12);
    CHECK(best < 100.0);
}

TEST_CASE("draft: a negative angle tilts outward") {
    Client c;
    const Reply r = c.sync(box30(Json::array({draftStep("f3", kSides, kXy, -3, kXy)})));
    checkBuilt(r, "f3", 6);
    CHECK(volumeOf(r, "b1") == doctest::Approx(taperedBox(kA, kB, kH, -tanDeg(3))).epsilon(1e-9));
}

TEST_CASE("draft: one face alone tilts, the others stay") {
    Client c;
    const double k = tanDeg(3);
    const Reply r = c.sync(box30(Json::array({draftStep("f3", {"f2:side:l2"}, kXy, 3, kXy)})));
    checkBuilt(r, "f3", 6);
    // Only the side at x = 60 leans in: a wedge of 0.5 x h x (h k) x b off the box.
    CHECK(volumeOf(r, "b1") == doctest::Approx(kA * kB * kH - 0.5 * kH * kH * k * kB).epsilon(1e-9));
    CHECK(facePlaneOf(r, "b1", "f2:side:l1").normal.Z() == doctest::Approx(0.0).epsilon(1e-9));
}

TEST_CASE("draft: the neutral plane in the middle: the faces keep their line there, wider below, narrower above") {
    Client c;
    const double k = tanDeg(3);
    const Reply r = c.sync(box30(Json::array({heightPlane("f3", 15), draftStep("f4", kSides, kXy, 3, constructionRef("f3"))})));
    checkBuilt(r, "f4", 6);
    CHECK(volumeOf(r, "b1") == doctest::Approx(taperedBox(kA, kB, 15, k) + taperedBox(kA, kB, 15, -k)).epsilon(1e-9));
}

TEST_CASE("draft: the neutral plane and the pull direction from a face, an axis and a flip") {
    Client c;
    const double k = tanDeg(3);
    const double want = taperedBox(kA, kB, kH, k);
    // The pull direction is the normal of the top face (+Z), the neutral plane the bottom face's plane.
    const Reply faces = c.sync(box30(Json::array({draftStep("f3", kSides, faceGeom("b1", "f2:end"), 3, faceGeom("b1", "f2:start"))})));
    checkBuilt(faces, "f3", 6);
    CHECK(volumeOf(faces, "b1") == doctest::Approx(want).epsilon(1e-9));
    // The pull direction is an axis (the z axis).
    const Reply axis = c.sync(box30(Json::array({draftStep("f3", kSides, kZ, 3, kXy)})));
    checkBuilt(axis, "f3", 6);
    CHECK(volumeOf(axis, "b1") == doctest::Approx(want).epsilon(1e-9));
    // The neutral plane at the top, the pull direction reversed by flip: the box gets narrower toward the bottom, the same volume.
    const Reply flipped = c.sync(box30(Json::array({draftStep("f3", kSides, kXy, 3, faceGeom("b1", "f2:end"), std::nullopt, true)})));
    checkBuilt(flipped, "f3", 6);
    CHECK(volumeOf(flipped, "b1") == doctest::Approx(want).epsilon(1e-9));
    CHECK(facePlaneOf(flipped, "b1", "f2:end").point.Z() == doctest::Approx(kH));
    // The pull direction is the outward normal of the bottom face (-Z), the neutral plane the top face: the same again.
    const Reply down = c.sync(box30(Json::array({draftStep("f3", kSides, faceGeom("b1", "f2:start"), 3, faceGeom("b1", "f2:end"))})));
    checkBuilt(down, "f3", 6);
    CHECK(volumeOf(down, "b1") == doctest::Approx(want).epsilon(1e-9));
}

TEST_CASE("draft: the wall of a cylinder becomes a cone, the volume of the frustum") {
    Client c;
    const double radius = 10.0, h = 30.0, k = tanDeg(2);
    Json doc = document(Json::array({sketchStep("f1", disc("1", 0, 0, radius)), profileExtrude("f2", "f1", "c1", h, "newBody", "b1"),
                                     draftStep("f3", {"f2:side:c1"}, kXy, 2, kXy)}),
                        Json::array({body("b1", "f2")}));
    const Reply r = c.sync(doc);
    checkBuilt(r, "f3", 3);
    const double r1 = radius - k * h;
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * h / 3.0 * (radius * radius + radius * r1 + r1 * r1)).epsilon(1e-9));
    // A cone: the wall's own name stays.
    CHECK(faceNames(r, "b1").count("f2:side:c1") == 1);
}

TEST_CASE("draft: the walls of holes widen toward the pull direction, as a mould needs") {
    Client c;
    // A plate 100 x 60 x 10 (the box of boxDocument, bigger) with three round holes cut through it.
    Json doc = boxDocument(Json::array(), Json::array(), rectangle(100, 60));
    const double r0 = 4.0, h = 10.0, k = tanDeg(2);
    int step = 2;
    for (int i = 0; i < 3; ++i) {
        const std::string sketch = "f" + std::to_string(++step), cut = "f" + std::to_string(++step);
        doc["timeline"].push_back(sketchStep(sketch, disc(std::to_string(i + 1), 20 + 25 * i, 30, r0)));
        doc["timeline"].push_back(profileExtrude(cut, sketch, "c" + std::to_string(i + 1), h, "cut", "b1"));
    }
    const Reply plate = c.sync(doc);
    REQUIRE(plate.header["type"] == "modelResult");
    std::vector<std::string> walls;
    for (const Json& f : bodyResult(plate, "b1")["faces"])
        if (f["surface"] == "cylinder") walls.push_back(f["name"].get<std::string>());
    REQUIRE(walls.size() == 3);
    const double holes = 3.0 * kPi * r0 * r0 * h;
    CHECK(volumeOf(plate, "b1") == doctest::Approx(100.0 * 60.0 * h - holes).epsilon(1e-9));
    // The faces of the holes face the hole axis; tilted by 2 degrees toward the pull direction their cones open toward +Z.
    doc["timeline"].push_back(draftStep("f20", walls, kXy, 2, kXy));
    const Reply r = c.sync(doc);
    checkBuilt(r, "f20", stepResult(plate, "f" + std::to_string(step))["check"]["faces"].get<std::int64_t>());
    const double r1 = r0 + k * h;
    CHECK(volumeOf(r, "b1") == doctest::Approx(100.0 * 60.0 * h - 3.0 * kPi * h / 3.0 * (r0 * r0 + r0 * r1 + r1 * r1)).epsilon(1e-9));
}

// ------------------------------------------------------------------------------------------------ the step: both sides

TEST_CASE("draft: both sides of a neutral plane in the middle, every side face cut in two and tilted away from the plane") {
    Client c;
    const double k = tanDeg(3);
    const Reply r = c.sync(box30(Json::array({heightPlane("f3", 15), draftStep("f4", kSides, kXy, 3, constructionRef("f3"), 3.0)})));
    // The four sides are cut at z = 15: eight side faces, the top and the bottom.
    checkBuilt(r, "f4", 10);
    CHECK(volumeOf(r, "b1") == doctest::Approx(2.0 * taperedBox(kA, kB, 15, k)).epsilon(1e-9));
    // The halves are the pieces of the cut face by position; the faces the draft did not choose keep their names.
    const auto names = faceNames(r, "b1");
    for (const std::string& side : kSides) {
        CHECK(names.count(side + "#1") == 1);
        CHECK(names.count(side + "#2") == 1);
        CHECK(names.count(side) == 0);
    }
    CHECK(names.count("f2:start") == 1);
    CHECK(names.count("f2:end") == 1);
}

TEST_CASE("draft: both sides with two angles, and with 0 on one of them") {
    Client c;
    const Json plane = heightPlane("f3", 15);
    const double k3 = tanDeg(3), k5 = tanDeg(5);
    const Reply two = c.sync(box30(Json::array({plane, draftStep("f4", kSides, kXy, 3, constructionRef("f3"), 5.0)})));
    checkBuilt(two, "f4", 10);
    CHECK(volumeOf(two, "b1") == doctest::Approx(taperedBox(kA, kB, 15, k3) + taperedBox(kA, kB, 15, k5)).epsilon(1e-9));
    // 0 below: the lower half stays vertical.
    const Reply upperOnly = c.sync(box30(Json::array({plane, draftStep("f4", kSides, kXy, 3, constructionRef("f3"), 0.0)})));
    checkBuilt(upperOnly, "f4", 10);
    CHECK(volumeOf(upperOnly, "b1") == doctest::Approx(taperedBox(kA, kB, 15, k3) + kA * kB * 15.0).epsilon(1e-9));
    // The pull direction reversed: the sides' roles swap, the angles with them.
    const Reply flipped = c.sync(box30(Json::array({plane, draftStep("f4", kSides, kXy, 3, constructionRef("f3"), 5.0, true)})));
    checkBuilt(flipped, "f4", 10);
    CHECK(volumeOf(flipped, "b1") == doctest::Approx(taperedBox(kA, kB, 15, k3) + taperedBox(kA, kB, 15, k5)).epsilon(1e-9));
}

TEST_CASE("draft: both sides with the neutral plane at the bottom cut nothing and tilts like one side") {
    Client c;
    const Reply r = c.sync(box30(Json::array({draftStep("f3", kSides, kXy, 3, kXy, 4.0)})));
    checkBuilt(r, "f3", 6);
    CHECK(volumeOf(r, "b1") == doctest::Approx(taperedBox(kA, kB, kH, tanDeg(3))).epsilon(1e-9));
}

TEST_CASE("draft: both sides, only some of the faces chosen") {
    Client c;
    const double k = tanDeg(3);
    const Reply r = c.sync(box30(Json::array({heightPlane("f3", 15), draftStep("f4", {"f2:side:l2"}, kXy, 3, constructionRef("f3"), 3.0)})));
    // One side face of the four is cut: seven faces. Above the plane it leans in, below it leans out (the same wedge twice).
    checkBuilt(r, "f4", 7);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kA * kB * kH - 0.5 * 15 * 15 * k * kB * 2.0).epsilon(1e-9));
    const auto names = faceNames(r, "b1");
    CHECK(names.count("f2:side:l2#1") == 1);
    CHECK(names.count("f2:side:l1") == 1);
}

// ------------------------------------------------------------------------------------------------ the step: what is refused

TEST_CASE("draft: an angle of 0, of 90 degrees or a wrong unit is refused by the document check with its path") {
    Client c;
    const auto refused = [&](Json step, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(box30(Json::array({step})));
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    refused(draftStep("f3", kSides, kXy, 0, kXy), "angle.value (f3) is 0 degrees; a draft angle is greater than -90 and less than 90 and not 0");
    refused(draftStep("f3", kSides, kXy, 90, kXy), "angle.value (f3) is 90 degrees");
    refused(draftStep("f3", kSides, kXy, -120, kXy), "angle.value (f3) is -120 degrees");
    refused(draftStep("f3", kSides, kXy, 3, kXy, 90.0), "twoSided.angle2.value (f3) is 90 degrees");
    Json mmAngle = draftStep("f3", kSides, kXy, 3, kXy);
    mmAngle["angle"] = mm(3);
    refused(mmAngle, "needs the unit deg");
    Json noFaces = draftStep("f3", {}, kXy, 3, kXy);
    refused(noFaces, "faces");
}

TEST_CASE("draft: a face parallel to the neutral plane is refused by name, the body stays as it was") {
    Client c;
    const Reply r = c.sync(box30(Json::array({draftStep("f3", {"f2:end"}, kXy, 3, kXy)})));
    INFO(r.header.dump());
    REQUIRE(r.header["type"] == "modelResult");
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "draft_failed");
    const Json& problem = stepResult(r, "f3")["problem"];
    CHECK(problem["refs"].size() == 1);
    CHECK(problem["refs"][0] == "f2:end");
    CHECK(problem["values"]["angle"] == 3.0);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kA * kB * kH));
}

TEST_CASE("draft: a draft on both sides about a neutral plane that contains the pull direction is refused") {
    Client c;
    // Two-sided about a plane that contains the pull direction: no side of it is the one the pull points to.
    const Reply both = c.sync(box30(Json::array({draftStep("f3", kSides, kXy, 3, {{"kind", "originPlane"}, {"plane", "xz"}}, 3.0)})));
    REQUIRE(both.header["type"] == "modelResult");
    CHECK(stateOf(both, "f3") == "error");
    CHECK(problemOf(both, "f3") == "draft_failed");
    CHECK(stepResult(both, "f3")["problem"]["message"].get<std::string>().find("contains the pull direction") != std::string::npos);
}

TEST_CASE("draft: a face that is gone is reference_lost with its field, a neutral face that is gone with its own") {
    Client c;
    Json lostFace = box30(Json::array({draftStep("f3", {"f2:side:l9"}, kXy, 3, kXy)}));
    const Reply a = c.sync(lostFace);
    checkLost(a, "f3", "faces[0]");
    Json lostNeutral = box30(Json::array({draftStep("f3", kSides, kXy, 3, faceGeom("b1", "f2:gone"))}));
    const Reply b = c.sync(lostNeutral);
    checkLost(b, "f3", "neutral");
    // Faces of two bodies in one draft are refused by the document check.
    Json two = box30(Json::array({draftStep("f3", kSides, kXy, 3, kXy)}));
    stepOf(two, "f3")["faces"][1]["body"] = "b2";
    const Reply d = c.sync(two);
    CHECK(d.header["code"] == "bad_document");
}

TEST_CASE("draft: a step that changes a face before the draft is followed, a changed angle rebuilds") {
    Client c;
    Json doc = box30(Json::array({draftStep("f3", kSides, kXy, 3, kXy)}));
    const Reply first = c.sync(doc);
    checkBuilt(first, "f3", 6);
    stepOf(doc, "f2")["distance"] = mm(20);
    const Reply lower = c.sync(doc);
    checkBuilt(lower, "f3", 6);
    CHECK(volumeOf(lower, "b1") == doctest::Approx(taperedBox(kA, kB, 20, tanDeg(3))).epsilon(1e-9));
    stepOf(doc, "f3")["angle"] = deg(6);
    const Reply wider = c.sync(doc);
    checkBuilt(wider, "f3", 6);
    CHECK(volumeOf(wider, "b1") == doctest::Approx(taperedBox(kA, kB, 20, tanDeg(6))).epsilon(1e-9));
    // The same document again is answered from the cache with the same mesh.
    const Reply again = c.sync(doc);
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(wider, "b1"));
}

// ------------------------------------------------------------------------------------------------ the kernel callback

TEST_CASE("draft kernel: the smooth neighbours of the chosen faces tilt along, chosen or not, and give the same body") {
    const model::BodyShape body = named(roundedBox());
    const double k = tanDeg(3), r = 5.0;
    // The cross section at the height z: the 60 x 40 rectangle taken in by k z on every side, its four corners rounded by r - k z.
    const auto area = [&](double z) { return (kA - 2 * k * z) * (kB - 2 * k * z) - (4.0 - kPi) * (r - k * z) * (r - k * z); };
    const double want = simpson(area, 0, kH);

    const auto planes = facesWhere(body, [](const TopoDS_Shape& f) { return isPlane(f) && !isHorizontalPlane(f); });
    REQUIRE(planes.size() == 4);
    const features::KernelStep onlyPlanes = draftOf(body, planes, paramsOf(3));
    REQUIRE_MESSAGE(onlyPlanes.shape.has_value(), (onlyPlanes.problem ? onlyPlanes.problem->message : "no problem"));
    const kernel::ShapeFacts a = kernel::inspectShape(*onlyPlanes.shape);
    CHECK(a.valid);
    CHECK(a.faceCount == 10);
    CHECK(a.volume == doctest::Approx(want).epsilon(1e-9));
    // The fillets became cones: the kernel tilted them without being told to.
    CHECK(countFacesOf(*onlyPlanes.shape, GeomAbs_Cone) == 4);
    CHECK(countFacesOf(*onlyPlanes.shape, GeomAbs_Cylinder) == 0);

    // Chosen as well: the same body.
    const auto everySide = facesWhere(body, [](const TopoDS_Shape& f) { return !isHorizontalPlane(f); });
    REQUIRE(everySide.size() == 8);
    const features::KernelStep all = draftOf(body, everySide, paramsOf(3));
    REQUIRE(all.shape.has_value());
    CHECK(kernel::inspectShape(*all.shape).volume == doctest::Approx(want).epsilon(1e-9));
    CHECK(countFacesOf(*all.shape, GeomAbs_Cone) == 4);
}

TEST_CASE("draft kernel: a rounded box on both sides of the plane, the fillets cut and tilted with their sides") {
    const model::BodyShape body = named(roundedBox());
    const double k = tanDeg(3), r = 5.0;
    const auto area = [&](double z) {
        const double t = std::abs(z - 15.0);
        return (kA - 2 * k * t) * (kB - 2 * k * t) - (4.0 - kPi) * (r - k * t) * (r - k * t);
    };
    const auto sides = facesWhere(body, [](const TopoDS_Shape& f) { return isPlane(f) && !isHorizontalPlane(f); });
    const features::KernelStep step = draftOf(body, sides, paramsOf(3, 3.0, 15.0));
    REQUIRE_MESSAGE(step.shape.has_value(), (step.problem ? step.problem->message : "no problem"));
    const kernel::ShapeFacts facts = kernel::inspectShape(*step.shape);
    CHECK(facts.valid);
    CHECK(facts.solidCount == 1);
    // Eight side faces (four planes, four fillets) in two halves each, the top and the bottom.
    CHECK(facts.faceCount == 18);
    CHECK(facts.volume == doctest::Approx(simpson(area, 0, 15) + simpson(area, 15, 30)).epsilon(1e-9));
    CHECK(countFacesOf(*step.shape, GeomAbs_Cone) == 8);
}

TEST_CASE("draft kernel: faces the kernel cannot tilt are refused by name before and after the kernel is asked, never a crash") {
    // A sphere: its only face is of a kind the kernel does not tilt.
    {
        const model::BodyShape sphere = named(BRepPrimAPI_MakeSphere(10.0).Shape());
        const auto faces = facesWhere(sphere, [](const TopoDS_Shape&) { return true; });
        REQUIRE_FALSE(faces.empty());
        const features::KernelStep step = draftOf(sphere, {faces.front()}, paramsOf(3));
        REQUIRE(step.problem.has_value());
        CHECK(step.problem->code == "draft_unsupported");
        CHECK_FALSE(step.shape.has_value());
        REQUIRE(step.problem->refs.has_value());
        CHECK((*step.problem->refs)[0] == faces.front()->name);
        CHECK(step.problem->message.find(faces.front()->name) != std::string::npos);
    }
    // A plane that joins a B-spline surface smoothly: the kernel tilts the neighbour along, cannot, and refuses the Add. The step reports the
    // face by name; the builder is not asked again (its next call after a refused Add throws Standard_NoSuchObject).
    {
        const model::BodyShape body = named(splineEndBody());
        const auto first = facesWhere(body, [](const TopoDS_Shape& f) {
            const BRepAdaptor_Surface s(TopoDS::Face(f));
            return s.GetType() == GeomAbs_Plane && std::abs(s.Plane().Axis().Direction().Y()) > 0.99 && std::abs(s.Plane().Location().Y()) < 1e-9;
        });
        REQUIRE(first.size() == 1);
        const features::KernelStep step = draftOf(body, {first.front()}, paramsOf(3));
        REQUIRE_MESSAGE(step.problem.has_value(), "the kernel tilted a plane that joins a spline smoothly");
        INFO(step.problem->code << ": " << step.problem->message);
        CHECK(step.problem->code == "draft_unsupported");
        CHECK(step.problem->message.find(first.front()->name) != std::string::npos);
        // The same with the neutral plane in the middle and two sides: the probe refuses it before anything is cut.
        const features::KernelStep both = draftOf(body, {first.front()}, paramsOf(3, 3.0, 10.0));
        REQUIRE(both.problem.has_value());
        CHECK(both.problem->code == "draft_unsupported");
    }
    // A face that is a B-spline surface itself.
    {
        const model::BodyShape body = named(splineEndBody());
        const auto spline = facesWhere(body, [](const TopoDS_Shape& f) { return BRepAdaptor_Surface(TopoDS::Face(f)).GetType() != GeomAbs_Plane; });
        REQUIRE_FALSE(spline.empty());
        const features::KernelStep step = draftOf(body, {spline.front()}, paramsOf(3));
        REQUIRE(step.problem.has_value());
        CHECK(step.problem->code == "draft_unsupported");
    }
}

TEST_CASE("draft kernel: a cylinder whose axis is not along the pull direction is refused by name") {
    const TopoDS_Shape pin = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), 5.0, 20.0).Shape();
    const model::BodyShape body = named(pin);
    const auto wall = facesWhere(body, [](const TopoDS_Shape& f) { return BRepAdaptor_Surface(TopoDS::Face(f)).GetType() == GeomAbs_Cylinder; });
    REQUIRE(wall.size() == 1);
    const features::KernelStep step = draftOf(body, {wall.front()}, paramsOf(3));
    REQUIRE(step.problem.has_value());
    CHECK(step.problem->code == "draft_failed");
    CHECK(step.problem->message.find(wall.front()->name) != std::string::npos);
    CHECK(step.problem->values.has_value());
}

TEST_CASE("draft kernel: the angles are checked again at the kernel, 0 and 90 degrees make no step") {
    const model::BodyShape body = named(BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), gp_Pnt(kA, kB, kH)).Shape());
    const auto sides = facesWhere(body, [](const TopoDS_Shape& f) { return !isHorizontalPlane(f); });
    for (const double angle : {0.0, 90.0, -90.0, 120.0}) {
        INFO("angle " << angle);
        const features::KernelStep step = draftOf(body, sides, paramsOf(angle));
        REQUIRE(step.problem.has_value());
        CHECK(step.problem->code == "draft_failed");
    }
    const features::KernelStep second = draftOf(body, sides, paramsOf(3, 90.0));
    REQUIRE(second.problem.has_value());
    CHECK(second.problem->code == "draft_failed");
}
