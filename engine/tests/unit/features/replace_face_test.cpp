// The replace face step: planar faces of one body replaced by a target surface, the body extended up to it or cut
// back to it along the faces' normals. Two layers:
//
//   - the kernel callback (features/replace_face_ops.hpp) on bodies built here from OCCT directly: the volumes against the closed forms of
//     cases R1 to R7 (planes above, below and tilted, a cylinder, a target that does not cover the face, the drafted
//     box as the documented limit, the plate with 20 holes) and further cases (a cylinder standing in front of the face, an arm above
//     a slot, two faces at once, a face with a hole around its centre), what is refused and under which code;
//   - the step through model.sync on documents (the box of the timeline tests): a construction plane, a face of another body (planar and
//     curved) as the target, the walls merged into the side faces, the refusals and the document check.
#include "features/naming_fixture.hpp"
#include "features/replace_face_ops.hpp"
#include "kernel/shape_check.hpp"
#include "model/geometry.hpp"
#include "model/shape_tools.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <NCollection_IndexedMap.hxx>
#include <ShapeUpgrade_UnifySameDomain.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Pln.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace fr = hc::features::face_replace;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kA = 60.0, kB = 40.0, kH = 10.0;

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

fr::Target plane(gp_Pnt at, gp_Dir n) {
    fr::Target t;
    t.plane = gp_Pln(at, n);
    return t;
}

fr::Target surfaceOf(const TopoDS_Face& face) {
    fr::Target t;
    t.face = face;
    return t;
}

// The lateral face of a cylinder (axis through `base` along `dir`, radius r, length h).
TopoDS_Face cylinderFace(gp_Pnt base, gp_Dir dir, double r, double h) {
    const TopoDS_Shape c = BRepPrimAPI_MakeCylinder(gp_Ax2(base, dir), r, h).Shape();
    for (TopExp_Explorer ex(c, TopAbs_FACE); ex.More(); ex.Next())
        if (BRepAdaptor_Surface(TopoDS::Face(ex.Current())).GetType() == GeomAbs_Cylinder) return TopoDS::Face(ex.Current());
    FAIL("the cylinder has no lateral face");
    return {};
}

fr::Params paramsOf(const fr::Target& target) {
    fr::Params p;
    p.step = "f9";
    p.what = "Replace face f9";
    p.bodyId = "b1";
    p.target = target;
    return p;
}

struct Replaced {
    features::KernelStep step;
    double volume = 0.0;
    int faces = 0;
};

// The kernel callback on the faces through the points; a result must be a valid solid (or solids) within the step's own expectation.
Replaced replaceOf(const model::BodyShape& body, const std::vector<gp_Pnt>& at, const fr::Target& target) {
    std::vector<const model::Named*> chosen;
    for (const gp_Pnt& p : at) chosen.push_back(faceAt(body, p));
    Replaced out;
    out.step = fr::replaceFaces(features::ModifyInput{body, {chosen}}, paramsOf(target));
    if (out.step.shape) {
        const kernel::ShapeFacts facts = kernel::inspectShape(*out.step.shape);
        CHECK(facts.valid);
        out.volume = facts.volume;
        out.faces = facts.faceCount;
        CHECK(kernel::checkPlausible(facts, out.step.expect, "replace") == "");
    }
    return out;
}

Replaced checkVolume(const model::BodyShape& body, const std::vector<gp_Pnt>& at, const fr::Target& target, double want, double epsilon = 1e-9) {
    Replaced r = replaceOf(body, at, target);
    REQUIRE_MESSAGE(r.step.shape.has_value(), (r.step.problem ? r.step.problem->message : std::string("no problem")));
    CHECK(r.volume == doctest::Approx(want).epsilon(epsilon));
    return r;
}

// The step must be refused with the code; the refs are the body and then the faces the code is about.
void checkRefused(const model::BodyShape& body, const std::vector<gp_Pnt>& at, const fr::Target& target, const char* code) {
    const Replaced r = replaceOf(body, at, target);
    CHECK_FALSE(r.step.shape.has_value());
    REQUIRE(r.step.problem.has_value());
    CHECK(r.step.problem->code == code);
    if (std::string(code) != protocol::problem::kKernelFailed) {
        REQUIRE(r.step.problem->refs.has_value());
        REQUIRE(r.step.problem->refs->size() == at.size() + 1);
        CHECK((*r.step.problem->refs)[0] == "b1");
        for (std::size_t i = 0; i < at.size(); ++i) CHECK((*r.step.problem->refs)[i + 1] == faceAt(body, at[i])->name);
    }
}

const gp_Pnt kTop(30, 20, kH);

// The number of faces of the role <step>:target the kernel step hands to the seam.
int targetFaces(const features::KernelStep& step) {
    for (const auto& role : step.roles)
        if (role.name == "f9:target") return static_cast<int>(role.shapes.Size());
    return 0;
}

} // namespace

TEST_CASE("replace face kernel: the top of a box up to a plane above and down to one below (R1, R2)") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    const Replaced up = checkVolume(b, {kTop}, plane(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1)), kA * kB * 15);
    // The walls of the column are not merged here (the step merges them): four walls on the four sides.
    CHECK(up.faces == 10);
    CHECK(targetFaces(up.step) == 1);
    const Replaced down = checkVolume(b, {kTop}, plane(gp_Pnt(0, 0, 6), gp_Dir(0, 0, 1)), kA * kB * 6);
    CHECK(down.faces == 6);
    CHECK(targetFaces(down.step) == 1);
    // The normal of the plane does not matter.
    checkVolume(b, {kTop}, plane(gp_Pnt(0, 0, 15), gp_Dir(0, 0, -1)), kA * kB * 15);
}

TEST_CASE("replace face kernel: tilted planes, also one that crosses the old top (R3, R3b)") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    // z = 12 + 0.1 x lies above the old top everywhere.
    checkVolume(b, {kTop}, plane(gp_Pnt(0, 0, 12), gp_Dir(-0.1, 0, 1)), kB * (12 * kA + 0.05 * kA * kA));
    // z = 4 + 0.2 x: below the old top for x < 30, above it beyond; the body is cut back on one side and grows on the other.
    const Replaced both = checkVolume(b, {kTop}, plane(gp_Pnt(0, 0, 4), gp_Dir(-0.2, 0, 1)), kB * (4 * kA + 0.1 * kA * kA));
    CHECK(targetFaces(both.step) == 2);
}

TEST_CASE("replace face kernel: a cylinder surface (R4) and a cylinder too small to cover the face (R5)") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    // Axis along y through (30, *, -40), radius 52: the top becomes the arc z = -40 + sqrt(52^2 - (x - 30)^2), above the old top in the
    // middle and below it at the ends. The lower half of the cylinder crosses the column too, far below: the nearer crossing counts.
    const double R = 52, zc = -40;
    const auto F = [&](double u) { return 0.5 * u * std::sqrt(R * R - u * u) + 0.5 * R * R * std::asin(u / R); };
    checkVolume(b, {kTop}, surfaceOf(cylinderFace(gp_Pnt(30, -100, zc), gp_Dir(0, 1, 0), R, 200)), kB * (zc * kA + F(30) - F(-30)));
    // r = 25 around (30, *, -15) ends inside the outline of the face (x 5 to 55): refused, naming the face.
    checkRefused(b, {kTop}, surfaceOf(cylinderFace(gp_Pnt(30, -100, -15), gp_Dir(0, 1, 0), 25, 200)), protocol::problem::kReplaceFaceMisses);
}

TEST_CASE("replace face kernel: a cylinder standing in front of the face: the body grows to its near side, not through it") {
    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    // The side x = 60 up to a cylinder around (100, 20), radius 30, upright: its near side is x = 100 - sqrt(900 - (y - 20)^2).
    const double R = 30;
    const double band = 20.0 * std::sqrt(R * R - 400.0) + R * R * std::asin(20.0 / R);  // the integral of sqrt(R^2 - u^2) from -20 to 20
    const Replaced r = checkVolume(b, {gp_Pnt(kA, 20, 5)}, surfaceOf(cylinderFace(gp_Pnt(100, 20, -50), gp_Dir(0, 0, 1), R, 100)), kH * (100.0 * kB - band));
    CHECK(targetFaces(r.step) == 1);
}

TEST_CASE("replace face kernel: a drafted box keeps its walls straight above the old top (R6, the documented limit)") {
    const TopoDS_Shape B3 = box(0, 0, 0, kA, kB, 30);
    BRepOffsetAPI_DraftAngle draft(B3);
    for (TopExp_Explorer e(B3, TopAbs_FACE); e.More(); e.Next())
        if (std::abs(BRepAdaptor_Surface(TopoDS::Face(e.Current())).Plane().Axis().Direction().Z()) < 0.5)
            draft.Add(TopoDS::Face(e.Current()), gp_Dir(0, 0, 1), 3 * kPi / 180, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)));
    draft.Build();
    REQUIRE(draft.IsDone());
    const model::BodyShape b = named(draft.Shape());
    const double k = std::tan(3 * kPi / 180);
    const auto A = [&](double z) { return (kA - 2 * z * k) * (kB - 2 * z * k); };
    const double upTo30 = 30.0 / 6 * (A(0) + 4 * A(15) + A(30));
    // The walls of the column stand straight: the drafted body up to 30 and the top face's prism up to 35.
    const Replaced r = checkVolume(b, {gp_Pnt(30, 20, 30)}, plane(gp_Pnt(0, 0, 35), gp_Dir(0, 0, 1)), upTo30 + A(30) * 5);
    // Against the value along the draft the difference is 1.57e-3.
    const double alongDraft = 35.0 / 6 * (A(0) + 4 * A(17.5) + A(35));
    const double off = (r.volume - alongDraft) / alongDraft;
    CHECK(off > 1.5e-3);
    CHECK(off < 1.65e-3);
}

TEST_CASE("replace face kernel: a plate with 20 holes up to z = 13, the holes continue (R7); a hole around the face's centre") {
    TopoDS_Shape P = box(0, 0, 0, 100, 60, 10);
    for (int i = 0; i < 5; ++i)
        for (int j = 0; j < 4; ++j)
            P = BRepAlgoAPI_Cut(P, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(15 + i * 17.5, 12 + j * 12, -1), gp_Dir(0, 0, 1)), 3, 12).Shape()).Shape();
    checkVolume(named(P), {gp_Pnt(1, 1, 10)}, plane(gp_Pnt(0, 0, 13), gp_Dir(0, 0, 1)), (6000 - 20 * 9 * kPi) * 13);
    // The centre of area of a face with a hole around it lies in the hole; the column does not need it on the face.
    const TopoDS_Shape holed = BRepAlgoAPI_Cut(box(0, 0, 0, kA, kB, kH), BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -1), gp_Dir(0, 0, 1)), 5, 12).Shape()).Shape();
    checkVolume(named(holed), {gp_Pnt(1, 1, kH)}, plane(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1)), (kA * kB - 25 * kPi) * 15);
    checkVolume(named(holed), {gp_Pnt(1, 1, kH)}, plane(gp_Pnt(0, 0, 4), gp_Dir(0, 0, 1)), (kA * kB - 25 * kPi) * 4);
}

TEST_CASE("replace face kernel: material beyond the target on the far side of the face stays (an arm above the face)") {
    // A plate 60 x 40 x 10, a wall at x 50..60 up to 35 and an arm x 20..60 at z 30..35 over the plate's top (x 0..50).
    const TopoDS_Shape s = unify(BRepAlgoAPI_Fuse(BRepAlgoAPI_Fuse(box(0, 0, 0, 60, 40, 10), box(50, 0, 10, 60, 40, 35)).Shape(), box(20, 0, 30, 50, 40, 35)).Shape());
    const model::BodyShape b = named(s);
    REQUIRE(model::detail::volumeOf(s) == doctest::Approx(40000.0).epsilon(1e-12));
    // The top of the plate up to z = 32: the arm's lower 2 mm are filled already, its upper 3 mm stay as they are.
    checkVolume(b, {gp_Pnt(10, 20, 10)}, plane(gp_Pnt(0, 0, 32), gp_Dir(0, 0, 1)), 40000.0 + 50 * 40 * 22 - 30 * 40 * 2);
}

TEST_CASE("replace face kernel: two faces of a step up to one plane, the face's own plane changes nothing, a plane along the normal misses") {
    const TopoDS_Shape step = unify(BRepAlgoAPI_Fuse(box(0, 0, 0, 60, 40, 10), box(0, 0, 0, 30, 40, 20)).Shape());
    const model::BodyShape b = named(step);
    checkVolume(b, {gp_Pnt(45, 20, 10), gp_Pnt(15, 20, 20)}, plane(gp_Pnt(0, 0, 25), gp_Dir(0, 0, 1)), 60.0 * 40 * 25);
    // Down to z = 15: the high part is cut back, the low part grows.
    checkVolume(b, {gp_Pnt(45, 20, 10), gp_Pnt(15, 20, 20)}, plane(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1)), 60.0 * 40 * 15);

    const model::BodyShape plain = named(box(0, 0, 0, kA, kB, kH));
    const Replaced same = checkVolume(plain, {kTop}, plane(gp_Pnt(0, 0, kH), gp_Dir(0, 0, 1)), kA * kB * kH);
    CHECK(same.faces == 6);
    // The plane x = 30 runs along the normal of the top: no line of the column meets it.
    checkRefused(plain, {kTop}, plane(gp_Pnt(30, 0, 0), gp_Dir(1, 0, 0)), protocol::problem::kReplaceFaceMisses);
}

TEST_CASE("replace face kernel: the refusals: a curved face, nothing of the body left, a cancel") {
    const TopoDS_Shape cylinder = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 10, 20).Shape();
    checkRefused(named(cylinder), {gp_Pnt(10, 0, 5)}, plane(gp_Pnt(0, 0, 30), gp_Dir(0, 0, 1)), protocol::problem::kReplaceFaceUnsupported);

    const model::BodyShape b = named(box(0, 0, 0, kA, kB, kH));
    // A plane under the whole box: the top is cut back past the bottom.
    checkRefused(b, {kTop}, plane(gp_Pnt(0, 0, -5), gp_Dir(0, 0, 1)), protocol::problem::kKernelFailed);

    fr::Params p = paramsOf(plane(gp_Pnt(0, 0, 15), gp_Dir(0, 0, 1)));
    p.cancelled = [] { return true; };
    const std::vector<const model::Named*> chosen{faceAt(b, kTop)};
    CHECK_THROWS_AS(fr::replaceFaces(features::ModifyInput{b, {chosen}}, p), EngineError);
}

// ------------------------------------------------------------------------------------------------ the step in a document

namespace {

Json faceRef(const std::string& body, const std::string& face) { return Json{{"kind", "bodyFace"}, {"face", {{"body", body}, {"face", face}}}}; }
Json originPlane(const char* p) { return Json{{"kind", "originPlane"}, {"plane", p}}; }
Json construction(const char* step) { return Json{{"kind", "construction"}, {"step", step}}; }

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return Json{{"id", id},
                {"type", "constructionPlane"},
                {"name", id},
                {"component", "root"},
                {"visible", true},
                {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

Json replaceStep(const std::string& id, const std::vector<std::pair<std::string, std::string>>& faces, const Json& target) {
    Json refs = Json::array();
    for (const auto& [body, face] : faces) refs.push_back({{"body", body}, {"face", face}});
    return Json{{"id", id}, {"type", "replaceFace"}, {"name", id}, {"component", "root"}, {"faces", refs}, {"target", target}};
}

// The box and a disc of radius r around (100, 20) extruded 25 as body b2 (faces f4:end, f4:start, f4:side:c1), then the steps.
Json withDisc(double r, const Json& steps) {
    Json all = Json::array({sketchStep("f3", disc("1", 100, 20, r)), profileExtrude("f4", "f3", "c1", 25, "newBody", "b2")});
    for (const auto& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4")}));
}

} // namespace

TEST_CASE("replace face: the top of the box up to a construction plane; the walls become the side faces again") {
    Client c;
    const Reply r = c.sync(boxDocument(Json::array({offsetPlane("f3", originPlane("xy"), 15), replaceStep("f4", {{"b1", "f2:end"}}, construction("f3"))})));
    INFO(stepResult(r, "f4").dump());
    REQUIRE(stateOf(r, "f4") == "ok");
    const Json& check = stepResult(r, "f4")["check"];
    CHECK(check["valid"] == true);
    CHECK(check["solids"] == 1);
    CHECK(check["faces"] == 6);
    CHECK(volumeOf(r, "b1") == doctest::Approx(kA * kB * 15).epsilon(1e-9));
    CHECK(faceNames(r, "b1") == std::set<std::string>{"f2:start", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4", "f4:target"});
    CHECK(facePlaneOf(r, "b1", "f4:target").point.Z() == doctest::Approx(15.0).epsilon(1e-12));
}

TEST_CASE("replace face: a face of another body as the target, planar and curved") {
    Client c;
    // The top of b1 up to the top of the disc body (z = 25).
    const Reply flat = c.sync(withDisc(5, Json::array({replaceStep("f5", {{"b1", "f2:end"}}, faceRef("b2", "f4:end"))})));
    INFO(stepResult(flat, "f5").dump());
    REQUIRE(stateOf(flat, "f5") == "ok");
    CHECK(volumeOf(flat, "b1") == doctest::Approx(kA * kB * 25).epsilon(1e-9));
    // The disc body stays as it is.
    CHECK(volumeOf(flat, "b2") == doctest::Approx(25 * kPi * 25).epsilon(1e-9));

    // The side x = 60 of b1 up to the near side of the disc body of radius 30 (x = 100 - sqrt(900 - (y - 20)^2)).
    const Reply round = c.sync(withDisc(30, Json::array({replaceStep("f5", {{"b1", "f2:side:l2"}}, faceRef("b2", "f4:side:c1"))})));
    INFO(stepResult(round, "f5").dump());
    REQUIRE(stateOf(round, "f5") == "ok");
    const double band = 20.0 * std::sqrt(500.0) + 900.0 * std::asin(2.0 / 3.0);
    CHECK(volumeOf(round, "b1") == doctest::Approx(kH * (100.0 * kB - band)).epsilon(1e-9));
    CHECK(stepResult(round, "f5")["check"]["faces"] == 6);
    CHECK(faceNames(round, "b1") == std::set<std::string>{"f2:start", "f2:end", "f2:side:l1", "f2:side:l3", "f2:side:l4", "f5:target"});
}

TEST_CASE("replace face: the refusals of the step: a target that misses, a curved face, a target that is gone") {
    Client c;
    // The plane xz runs along the normal of the top.
    const Reply misses = c.sync(boxDocument(Json::array({replaceStep("f3", {{"b1", "f2:end"}}, originPlane("xz"))})));
    CHECK(stateOf(misses, "f3") == "error");
    CHECK(problemOf(misses, "f3") == "replace_face_misses");
    const Json& problem = stepResult(misses, "f3")["problem"];
    CHECK(problem["refs"] == Json::array({"b1", "f2:end"}));
    // The body stays as the steps before left it.
    CHECK(volumeOf(misses, "b1") == doctest::Approx(kA * kB * kH).epsilon(1e-9));

    const Reply curved = c.sync(withDisc(5, Json::array({replaceStep("f5", {{"b2", "f4:side:c1"}}, originPlane("xy"))})));
    CHECK(problemOf(curved, "f5") == "replace_face_unsupported");
    CHECK(stepResult(curved, "f5")["problem"]["refs"] == Json::array({"b2", "f4:side:c1"}));

    const Reply lost = c.sync(boxDocument(Json::array({replaceStep("f3", {{"b1", "f2:end"}}, faceRef("b1", "f2:side:l9"))})));
    checkLost(lost, "f3", "target");
}

TEST_CASE("replace face: the document check: an empty list, a face named twice, faces of two bodies, a body no step makes") {
    Client c;
    const auto refused = [&](const Json& doc) {
        const Reply r = c.sync(doc);
        INFO(r.header.dump());
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
    };
    refused(boxDocument(Json::array({replaceStep("f3", {}, originPlane("xy"))})));
    refused(boxDocument(Json::array({replaceStep("f3", {{"b1", "f2:end"}, {"b1", "f2:end"}}, originPlane("xy"))})));
    refused(withDisc(5, Json::array({replaceStep("f5", {{"b1", "f2:end"}, {"b2", "f4:end"}}, originPlane("xy"))})));
    refused(boxDocument(Json::array({replaceStep("f3", {{"b9", "f2:end"}}, originPlane("xy"))})));
    refused(boxDocument(Json::array({replaceStep("f3", {{"b1", "f2:end"}}, faceRef("b9", "f2:end"))})));
}
