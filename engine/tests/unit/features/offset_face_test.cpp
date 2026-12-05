// The offset face step: faces of one body moved along their normals, the neighbours
// growing or shrinking with them. Two layers:
//
//   - the kernel callback and the checks before it (features/face_offset_ops.hpp) on bodies built here from OCCT directly: the volumes
//     against the closed forms (cases P1 to P8 and steps, pockets, slots, bosses, holes and
//     cylinders), what is refused before the kernel and under which code, and the largest distance a refusal names;
//   - the step through model.sync on documents (the box of the timeline tests): the result, the refusals, what tool changes (nothing).
//
// The limits below are where the kernel's result stops being right (each case in its own process): a top face of a
// 30 high box is exact down to -29.999 and invalid at -30, gives a null shape at -35 (reading it ends the process); the
// checks refuse 0.01 mm before each such limit.
#include "features/face_offset_ops.hpp"
#include "features/naming_fixture.hpp"
#include "kernel/shape_check.hpp"
#include "model/geometry.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <NCollection_IndexedMap.hxx>
#include <ShapeUpgrade_UnifySameDomain.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax2.hxx>
#include <gp_Pln.hxx>

#include <doctest/doctest.h>

#include <atomic>
#include <cmath>
#include <functional>
#include <limits>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace fo = hc::features::face_offset;

namespace {

constexpr double kPi = std::numbers::pi;

// The area a rounding of radius r takes off a right-angled corner.
double cornerArea(double r) { return r * r - kPi * r * r / 4.0; }

double simpson(const std::function<double(double)>& area, double z0, double z1) { return (z1 - z0) / 6.0 * (area(z0) + 4.0 * area((z0 + z1) / 2.0) + area(z1)); }

TopoDS_Shape box(double x0, double y0, double z0, double x1, double y1, double z1) { return BRepPrimAPI_MakeBox(gp_Pnt(x0, y0, z0), gp_Pnt(x1, y1, z1)).Shape(); }

TopoDS_Shape unify(const TopoDS_Shape& s) {
    ShapeUpgrade_UnifySameDomain u(s, true, true, true);
    u.Build();
    return u.Shape();
}

model::BodyShape named(const TopoDS_Shape& shape) {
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

// The named face of the body that passes through the point.
const model::Named* faceAt(const model::BodyShape& body, gp_Pnt p) {
    const TopoDS_Shape vertex = BRepBuilderAPI_MakeVertex(p).Shape();
    for (const model::Named& f : body.faces) {
        BRepExtrema_DistShapeShape d(f.shape, vertex);
        if (d.IsDone() && d.Value() < 1e-6) return &f;
    }
    FAIL("no face through (" << p.X() << ", " << p.Y() << ", " << p.Z() << ")");
    return nullptr;
}

fo::Params paramsOf(double distance) {
    fo::Params p;
    p.step = "f9";
    p.what = "Offset face f9";
    p.bodyId = "b1";
    p.distance = distance;
    return p;
}

struct Moved {
    features::KernelStep step;
    double volume = 0.0;
};

// The kernel callback on the faces through the points; a result must be a valid solid whose volume is within the step's own expectation.
Moved offsetOf(const model::BodyShape& body, const std::vector<gp_Pnt>& at, double distance) {
    std::vector<const model::Named*> chosen;
    for (const gp_Pnt& p : at) chosen.push_back(faceAt(body, p));
    Moved out;
    out.step = fo::offsetFaces(features::ModifyInput{body, {chosen}}, paramsOf(distance));
    if (out.step.shape) {
        const kernel::ShapeFacts facts = kernel::inspectShape(*out.step.shape);
        CHECK(facts.valid);
        out.volume = facts.volume;
        CHECK(kernel::checkPlausible(facts, out.step.expect, "offset") == "");
    }
    return out;
}

// The step must give the volume (relative 1e-9).
void checkVolume(const model::BodyShape& body, const std::vector<gp_Pnt>& at, double distance, double want) {
    INFO("distance " << distance);
    const Moved m = offsetOf(body, at, distance);
    REQUIRE_MESSAGE(m.step.shape.has_value(), (m.step.problem ? m.step.problem->message : std::string("no problem")));
    CHECK(m.volume == doctest::Approx(want).epsilon(1e-9));
}

// The step must be refused before the kernel with the code, and (offset_face_through) name the largest distance checked as safe.
void checkRefused(const model::BodyShape& body, const std::vector<gp_Pnt>& at, double distance, const char* code, double allowed = -1.0) {
    INFO("distance " << distance);
    std::vector<const model::Named*> chosen;
    for (const gp_Pnt& p : at) chosen.push_back(faceAt(body, p));
    const fo::Reach reach = fo::checkReach(body, chosen, paramsOf(distance));
    REQUIRE(reach.problem.has_value());
    CHECK(reach.problem->code == code);
    if (allowed >= 0.0) {
        CHECK(reach.allowed == doctest::Approx(allowed).epsilon(1e-9));
        REQUIRE(reach.problem->values.has_value());
        CHECK(reach.problem->values->at("allowed") == doctest::Approx(allowed).epsilon(1e-9));
        CHECK(reach.problem->values->at("distance") == distance);
    }
    // The kernel callback gives the same problem and no shape.
    const features::KernelStep k = fo::offsetFaces(features::ModifyInput{body, {chosen}}, paramsOf(distance));
    CHECK_FALSE(k.shape.has_value());
    REQUIRE(k.problem.has_value());
    CHECK(k.problem->code == code);
}

constexpr double kA = 60.0, kB = 40.0, kH = 30.0;

const gp_Pnt kTop(30, 20, kH), kBottom(30, 20, 0), kRight(kA, 20, 15), kFront(30, 0, 15);

TopoDS_Shape filletedBox(double r = 5.0) {
    const TopoDS_Shape b = box(0, 0, 0, kA, kB, kH);
    BRepFilletAPI_MakeFillet mf(b);
    for (TopExp_Explorer e(b, TopAbs_EDGE); e.More(); e.Next()) {
        BRepExtrema_DistShapeShape d(e.Current(), BRepBuilderAPI_MakeVertex(gp_Pnt(kA, kB, 15)).Shape());
        if (d.Value() < 1e-9) mf.Add(r, TopoDS::Edge(e.Current()));
    }
    mf.Build();
    REQUIRE(mf.IsDone());
    return mf.Shape();
}

gp_Pnt onFillet(double r = 5.0) { return gp_Pnt(kA - r + r * std::cos(kPi / 4), kB - r + r * std::sin(kPi / 4), 15); }

} // namespace

// ------------------------------------------------------------------------------------------------ the kernel: cases P1 to P8

TEST_CASE("offset face kernel: the top of a box moves up and down, exact (P1, P1b, P7c)") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    checkVolume(b, {kTop}, 5.0, kA * kB * (kH + 5));
    checkVolume(b, {kTop}, -5.0, kA * kB * (kH - 5));
    checkVolume(b, {kTop}, -29.9, kA * kB * 0.1);
    checkVolume(b, {kTop}, -29.99, kA * kB * 0.01);
    checkVolume(b, {kTop}, 10.0, kA * kB * (kH + 10));
}

TEST_CASE("offset face kernel: two faces that meet at an edge move together, the corner between them grows with them") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    checkVolume(b, {kTop, kRight}, 5.0, (kA + 5) * kB * (kH + 5));
    checkVolume(b, {kTop, kRight}, -5.0, (kA - 5) * kB * (kH - 5));
}

TEST_CASE("offset face kernel: leaning neighbours keep leaning (P2, a box drafted by 3 degrees)") {
    const double k = std::tan(3 * kPi / 180);
    const TopoDS_Shape plain = box(0, 0, 0, kA, kB, kH);
    BRepOffsetAPI_DraftAngle dr(plain);
    for (TopExp_Explorer e(plain, TopAbs_FACE); e.More(); e.Next()) {
        const BRepAdaptor_Surface sf(TopoDS::Face(e.Current()));
        if (std::abs(sf.Plane().Axis().Direction().Z()) < 0.5) dr.Add(TopoDS::Face(e.Current()), gp_Dir(0, 0, 1), 3 * kPi / 180, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)));
    }
    dr.Build();
    REQUIRE(dr.IsDone());
    const model::BodyShape b = named(dr.Shape());
    const auto area = [&](double z) { const double d = z * k; return (kA - 2 * d) * (kB - 2 * d); };
    checkVolume(b, {kTop}, 5.0, simpson(area, 0, kH + 5));
    checkVolume(b, {kTop}, -10.0, simpson(area, 0, kH - 10));
}

TEST_CASE("offset face kernel: a face with a hole and the hole's wall (P3, P3b, P3c, and the limits of the wall)") {
    const TopoDS_Shape withHole = BRepAlgoAPI_Cut(box(0, 0, 0, kA, kB, kH), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -1), gp_Dir(0, 0, 1)), 5, kH + 2).Shape()).Shape();
    const model::BodyShape b = named(withHole);
    const gp_Pnt wall(35, 20, 15);
    const auto holeOf = [&](double r) { return (kA * kB - kPi * r * r) * kH; };
    checkVolume(b, {gp_Pnt(5, 5, kH)}, 5.0, (kA * kB - 25 * kPi) * (kH + 5));
    // The wall's outward normal points into the hole: a negative distance makes the hole larger, a positive one smaller.
    checkVolume(b, {wall}, -2.0, holeOf(7));
    checkVolume(b, {wall}, 2.0, holeOf(3));
    checkVolume(b, {wall}, -14.9, holeOf(19.9));
    checkVolume(b, {wall}, 4.9, holeOf(0.1));
    // Up to the sides of the box 15 mm away (null shape at 15 and 18), and down to the axis (null at 5, a meaningless solid at 6).
    checkRefused(b, {wall}, -15.0, "offset_face_through", 15.0 - fo::kSafetyGapMm);
    checkRefused(b, {wall}, -18.0, "offset_face_through", 15.0 - fo::kSafetyGapMm);
    checkRefused(b, {wall}, 5.0, "offset_face_through", 5.0 - fo::kSafetyGapMm);
    checkRefused(b, {wall}, 6.0, "offset_face_through", 5.0 - fo::kSafetyGapMm);
}

TEST_CASE("offset face kernel: the side of a cylinder (P4) and its limit at the axis") {
    const model::BodyShape b = named(BRepPrimAPI_MakeCylinder(20, kH).Shape());
    const gp_Pnt side(20, 0, 15);
    checkVolume(b, {side}, 2.0, kPi * 22 * 22 * kH);
    checkVolume(b, {side}, -10.0, kPi * 10 * 10 * kH);
    checkVolume(b, {side}, -19.9, kPi * 0.1 * 0.1 * kH);
    // At 20 a null shape, at 25 a valid solid of radius 5 turned inside out.
    checkRefused(b, {side}, -20.0, "offset_face_through", 20.0 - fo::kSafetyGapMm);
    checkRefused(b, {side}, -25.0, "offset_face_through", 20.0 - fo::kSafetyGapMm);
}

TEST_CASE("offset face kernel: a rounded face or a face meeting one smoothly is refused, the smooth group together works (P5, P6)") {
    const TopoDS_Shape filleted = filletedBox();
    const model::BodyShape b = named(filleted);
    const double before = kA * kB * kH - cornerArea(5) * kH;
    // The fillet face alone, out or in: both its flat neighbours meet it smoothly.
    for (const double d : {2.0, -2.0}) {
        std::vector<const model::Named*> chosen{faceAt(b, onFillet())};
        const fo::Reach reach = fo::checkReach(b, chosen, paramsOf(d));
        REQUIRE(reach.problem.has_value());
        CHECK(reach.problem->code == "offset_face_tangent");
        // refs: the body, then the two neighbours that stay.
        REQUIRE(reach.problem->refs->size() == 3);
        CHECK((*reach.problem->refs)[0] == "b1");
        const std::set<std::string> neighbours{(*reach.problem->refs)[1], (*reach.problem->refs)[2]};
        CHECK(neighbours == std::set<std::string>{faceAt(b, gp_Pnt(kA, 10, 15))->name, faceAt(b, gp_Pnt(30, kB, 15))->name});
    }
    // The side next to the fillet: the fillet is the one smooth neighbour.
    {
        std::vector<const model::Named*> chosen{faceAt(b, gp_Pnt(kA, 10, 15))};
        const fo::Reach reach = fo::checkReach(b, chosen, paramsOf(3.0));
        REQUIRE(reach.problem.has_value());
        CHECK(reach.problem->code == "offset_face_tangent");
        REQUIRE(reach.problem->refs->size() == 2);
        CHECK((*reach.problem->refs)[1] == faceAt(b, onFillet())->name);
    }
    checkRefused(b, {gp_Pnt(kA, 10, 15)}, -3.0, "offset_face_tangent");
    // The top next to the fillet's end meets it at a right angle: exact.
    checkVolume(b, {kTop}, 5.0, before + (kA * kB - cornerArea(5)) * 5);
    // Side, fillet and the other side together, out by 3: a box 63 x 43 x 30 with the corner rounded by 8.
    checkVolume(b, {gp_Pnt(kA, 10, 15), onFillet(), gp_Pnt(30, kB, 15)}, 3.0, (kA + 3) * (kB + 3) * kH - cornerArea(8) * kH);
    // And in by 3: the rounding gets the radius 2.
    checkVolume(b, {gp_Pnt(kA, 10, 15), onFillet(), gp_Pnt(30, kB, 15)}, -3.0, (kA - 3) * (kB - 3) * kH - cornerArea(2) * kH);
}

TEST_CASE("offset face kernel: through the body is refused before the kernel is called (P7, P7b), 0 moves nothing") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    // -30: an invalid solid; -35: a null shape (reading it ends the process). Both are refused by the checks alone.
    checkRefused(b, {kTop}, -30.0, "offset_face_through", kH - fo::kSafetyGapMm);
    checkRefused(b, {kTop}, -35.0, "offset_face_through", kH - fo::kSafetyGapMm);
    checkRefused(b, {kTop}, -29.995, "offset_face_through", kH - fo::kSafetyGapMm);
    checkRefused(b, {kRight}, -60.0, "offset_face_through", kA - fo::kSafetyGapMm);
    checkVolume(b, {kRight}, -59.9, 0.1 * kB * kH);
    // A distance of 0 (or below the smallest step) moves nothing.
    checkRefused(b, {kTop}, 0.0, "offset_face_failed");
    checkRefused(b, {kTop}, 1e-9, "offset_face_failed");
    // The reach of a move out of a box is not limited.
    const fo::Reach out = fo::checkReach(b, {faceAt(b, kTop)}, paramsOf(1000.0));
    CHECK_FALSE(out.problem.has_value());
    CHECK(out.allowed == std::numeric_limits<double>::infinity());
}

TEST_CASE("offset face kernel: the top and the bottom together close in at half the height, out they are free") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    checkVolume(b, {kTop, kBottom}, -14.0, kA * kB * 2);
    // -15: invalid, -16: null shape (measured).
    checkRefused(b, {kTop, kBottom}, -15.0, "offset_face_through", 15.0 - fo::kSafetyGapMm);
    checkRefused(b, {kTop, kBottom}, -16.0, "offset_face_through", 15.0 - fo::kSafetyGapMm);
    checkVolume(b, {kTop, kBottom}, 20.0, kA * kB * (kH + 40));
}

TEST_CASE("offset face kernel: a step, a pocket from below, a slot and a boss: each stops at the face it would reach") {
    // A step: the lower top (z = 10, x 0..40) and the tall part (x 40..60) up to 30.
    {
        const model::BodyShape b = named(unify(BRepAlgoAPI_Fuse(box(0, 0, 0, kA, kB, 10), box(40, 0, 0, kA, kB, kH)).Shape()));
        const gp_Pnt lower(20, 20, 10);
        const auto want = [](double d) { return 40 * kB * (10 + d) + 20 * kB * kH; };
        checkVolume(b, {lower}, 15.0, want(15));
        checkVolume(b, {lower}, 19.9, want(19.9));
        // Up to the top of the tall part: at 20 the face would lie in its plane, at 25 a null shape.
        checkRefused(b, {lower}, 20.0, "offset_face_through", 20.0 - fo::kSafetyGapMm);
        checkRefused(b, {lower}, 25.0, "offset_face_through", 20.0 - fo::kSafetyGapMm);
        checkVolume(b, {lower}, -9.9, want(-9.9));
        checkRefused(b, {lower}, -10.0, "offset_face_through", 10.0 - fo::kSafetyGapMm);
    }
    // A pocket 20 x 20 from below up to z = 20: the top moving down meets its ceiling after 10.
    {
        const model::BodyShape b = named(BRepAlgoAPI_Cut(box(0, 0, 0, kA, kB, kH), box(20, 10, -1, 40, 30, 20)).Shape());
        const gp_Pnt top(5, 5, kH);
        const auto want = [](double d) { return kA * kB * (kH + d) - 400 * 20; };
        checkVolume(b, {top}, -5.0, want(-5));
        checkVolume(b, {top}, -9.9, want(-9.9));
        // At 10, 12 and 25 the kernel gives valid solids of a volume that looks right but is not: the ceiling is passed.
        checkRefused(b, {top}, -10.0, "offset_face_through", 10.0 - fo::kSafetyGapMm);
        checkRefused(b, {top}, -12.0, "offset_face_through", 10.0 - fo::kSafetyGapMm);
    }
    // A slot 20 wide (x 20..40) from z = 10 up, through in y: its wall at x = 20 moves into the slot up to the other wall, 20 away. The floor of
    // the box beside the way is no obstacle (a looser test refused this at 10).
    {
        const model::BodyShape b = named(BRepAlgoAPI_Cut(box(0, 0, 0, kA, kB, kH), box(20, -1, 10, 40, kB + 1, kH + 1)).Shape());
        const gp_Pnt wall(20, 20, 20);
        const auto want = [](double d) { return kA * kB * kH - (20 - d) * kB * 20; };
        checkVolume(b, {wall}, 10.0, want(10));
        checkVolume(b, {wall}, 19.9, want(19.9));
        checkRefused(b, {wall}, 20.0, "offset_face_through", 20.0 - fo::kSafetyGapMm);
        checkRefused(b, {wall}, 25.0, "offset_face_through", 20.0 - fo::kSafetyGapMm);
    }
    // A boss 20 x 20 x 10 on a plate 60 x 40 x 10: the plate's top (with the boss as its inner loop) up to the top of the boss.
    {
        const model::BodyShape b = named(unify(BRepAlgoAPI_Fuse(box(0, 0, 0, kA, kB, 10), box(20, 10, 10, 40, 30, 20)).Shape()));
        const gp_Pnt base(5, 5, 10);
        const auto want = [](double d) { return kA * kB * (10 + d) + 400 * (10 - d); };
        checkVolume(b, {base}, 5.0, want(5));
        checkVolume(b, {base}, 9.9, want(9.9));
        checkRefused(b, {base}, 10.0, "offset_face_through", 10.0 - fo::kSafetyGapMm);
        checkRefused(b, {base}, 12.0, "offset_face_through", 10.0 - fo::kSafetyGapMm);
    }
}

TEST_CASE("offset face kernel: a plate with 20 holes, the top up by 3, the holes follow (P8)") {
    TopoDS_Shape plate = box(0, 0, 0, 100, 60, 10);
    for (int i = 0; i < 5; ++i)
        for (int j = 0; j < 4; ++j)
            plate = BRepAlgoAPI_Cut(plate, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(15 + i * 17.5, 12 + j * 12, -1), gp_Dir(0, 0, 1)), 3, 12).Shape()).Shape();
    const model::BodyShape b = named(plate);
    checkVolume(b, {gp_Pnt(1, 1, 10)}, 3.0, (6000 - 20 * 9 * kPi) * 13);
}

TEST_CASE("offset face kernel: a body of two solids: only the solid with the chosen face changes") {
    TopoDS_Compound two;
    BRep_Builder builder;
    builder.MakeCompound(two);
    builder.Add(two, box(0, 0, 0, 20, 20, 10));
    builder.Add(two, box(40, 0, 0, 60, 20, 10));
    const model::BodyShape b = named(two);
    const Moved m = offsetOf(b, {gp_Pnt(10, 10, 10)}, 5.0);
    REQUIRE(m.step.shape.has_value());
    CHECK(m.volume == doctest::Approx(400 * 15 + 400 * 10).epsilon(1e-9));
    CHECK(m.step.expect.solidCount == 2);
    // The other solid is the very same shape: its parts keep their names because nothing became of them.
    CHECK_FALSE(m.step.history.removed(faceAt(b, gp_Pnt(50, 10, 10))->shape));
    CHECK(m.step.history.modified(faceAt(b, gp_Pnt(50, 10, 10))->shape).IsEmpty());
}

TEST_CASE("offset face kernel: a cancel during the step ends it with cancelled") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    fo::Params p = paramsOf(5.0);
    p.cancelled = [] { return true; };
    const std::vector<const model::Named*> chosen{faceAt(b, kTop)};
    CHECK_THROWS_AS(fo::offsetFaces(features::ModifyInput{b, {chosen}}, p), EngineError);
    CHECK_THROWS_AS(fo::checkReach(b, chosen, p), EngineError);
}

// ------------------------------------------------------------------------------------------------ the step in a document

namespace {

Json offsetStep(const std::string& id, const std::vector<std::string>& faces, double distance, const std::string& tool = "offsetFace") {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back({{"body", "b1"}, {"face", f}});
    return Json{{"id", id}, {"type", "offsetFace"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"distance", mm(distance)}, {"tool", tool}};
}

} // namespace

TEST_CASE("offset face: the top of the box up by 5, the body keeps its id and every face its name") {
    Client c;
    const Reply before = c.sync(boxDocument());
    const Reply r = c.sync(boxDocument(Json::array({offsetStep("f3", {"f2:end"}, 5)})));
    INFO(stepResult(r, "f3").dump());
    REQUIRE(stateOf(r, "f3") == "ok");
    const Json& check = stepResult(r, "f3")["check"];
    CHECK(check["valid"] == true);
    CHECK(check["solids"] == 1);
    CHECK(check["faces"] == 6);
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40.0 * 15.0).epsilon(1e-9));
    CHECK(faceNames(r, "b1") == faceNames(before, "b1"));
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(15.0).epsilon(1e-12));
}

TEST_CASE("offset face: press-pull writes the same step; tool only names it") {
    Client c;
    const Reply a = c.sync(boxDocument(Json::array({offsetStep("f3", {"f2:end", "f2:side:l2"}, -4)})));
    const Reply b = c.sync(boxDocument(Json::array({offsetStep("f3", {"f2:end", "f2:side:l2"}, -4, "pressPull")})));
    REQUIRE(stateOf(a, "f3") == "ok");
    REQUIRE(stateOf(b, "f3") == "ok");
    CHECK(volumeOf(a, "b1") == doctest::Approx(56.0 * 40.0 * 6.0).epsilon(1e-9));
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
}

TEST_CASE("offset face: the refusals of the step: through the body, 0, a face meeting the moved one smoothly") {
    Client c;
    const Reply through = c.sync(boxDocument(Json::array({offsetStep("f3", {"f2:end"}, -10)})));
    CHECK(stateOf(through, "f3") == "error");
    CHECK(problemOf(through, "f3") == "offset_face_through");
    const Json& problem = stepResult(through, "f3")["problem"];
    CHECK(problem["values"]["allowed"].get<double>() == doctest::Approx(10.0 - fo::kSafetyGapMm).epsilon(1e-12));
    CHECK(problem["values"]["distance"].get<double>() == -10.0);
    CHECK(problem["refs"][0] == "b1");

    const Reply zero = c.sync(boxDocument(Json::array({offsetStep("f3", {"f2:end"}, 0)})));
    CHECK(problemOf(zero, "f3") == "offset_face_failed");
    // The body stays as the steps before left it.
    CHECK(volumeOf(zero, "b1") == doctest::Approx(60.0 * 40.0 * 10.0).epsilon(1e-9));
}

TEST_CASE("offset face: the document check: an empty list, a face named twice, a distance in degrees, a face of a body no step makes") {
    Client c;
    const auto refused = [&](const Json& step) {
        const Reply r = c.sync(boxDocument(Json::array({step})));
        INFO(r.header.dump());
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
    };
    refused(offsetStep("f3", {}, 5));
    Json twice = offsetStep("f3", {"f2:end", "f2:end"}, 5);
    refused(twice);
    Json degrees = offsetStep("f3", {"f2:end"}, 5);
    degrees["distance"] = Json{{"value", 5}, {"unit", "deg"}};
    refused(degrees);
    Json other = offsetStep("f3", {"f2:end"}, 5);
    other["faces"][0]["body"] = "b9";
    refused(other);
}
