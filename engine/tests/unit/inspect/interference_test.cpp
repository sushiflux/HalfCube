// inspect.interference: where bodies take up the same space. The volumes are checked against formulas (boxes, two cylinders that cross,
// the lens of two spheres, a body inside another, a comb that goes through a plate in three places), the bodies that only touch against
// the plain facts of their contact, the limits and the refusals by name, and bodies far from the world origin (a coil and a free-form
// body, where a careless rule for the volume takes seconds) against their time. Most cases hand the command shapes of their own making;
// the cases at the end go through the engine core with real documents.
#include "features/coil_ops.hpp"
#include "faulty_surface.hpp"
#include "inspect/commands.hpp"
#include "inspect/interference.hpp"
#include "inspect/inspect_fixture.hpp"
#include "kernel/shape_check.hpp"

#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRep_Builder.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <TopoDS_Shell.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_PointsToBSplineSurface.hxx>
#include <Geom_BSplineSurface.hxx>
#include <NCollection_Array2.hxx>
#include <NCollection_List.hxx>
#include <Poly_Triangulation.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstring>
#include <limits>
#include <map>
#include <memory>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;

double rel(double got, double want) { return std::abs(got - want) / std::abs(want); }

template <class F>
std::string codeOf(F&& f) {
    try {
        f();
    } catch (const EngineError& e) {
        return e.code();
    }
    return {};
}

TopoDS_Shape box(double x0, double y0, double z0, double x1, double y1, double z1) { return BRepPrimAPI_MakeBox(gp_Pnt(x0, y0, z0), gp_Pnt(x1, y1, z1)).Shape(); }

TopoDS_Shape movedBy(const TopoDS_Shape& s, const gp_Vec& v) {
    gp_Trsf t;
    t.SetTranslation(v);
    return BRepBuilderAPI_Transform(s, t, true).Shape();
}

// A body list as the engine hands it to a command: shapes with the volume and the mesh key the last model.sync would have given them.
class Scene {
public:
    void add(const std::string& id, const TopoDS_Shape& shape) {
        model::BodyShape body;
        body.shape = shape;
        shapes_[id] = std::move(body);
        model::MeshedBody shown;
        shown.info.bodyId = id;
        shown.info.meshKey = "key-" + id;
        shown.info.volume = kernel::measureVolume(shape);
        shown_[id] = std::move(shown);
    }
    // A body made of the triangles of a mesh file: it has no shape.
    void addMesh(const std::string& id) {
        model::BodyShape body;
        body.mesh = std::make_shared<const mesh::TriangleMesh>();
        shapes_[id] = std::move(body);
        model::MeshedBody shown;
        shown.info.bodyId = id;
        shown.info.meshKey = "key-" + id;
        shown_[id] = std::move(shown);
    }
    inspect::InspectContext context(CancelCheck cancelled = {}, model::DisplayAccuracy accuracy = model::DisplayAccuracy::Normal, ProgressSink progress = {}) const {
        std::map<std::string, inspect::BuiltBody> built;
        for (const auto& [id, shape] : shapes_) built.emplace(id, inspect::BuiltBody{id, &shape, &shown_.at(id)});
        return inspect::InspectContext("inspect.interference", std::move(built), 7, accuracy, std::move(cancelled), std::move(progress));
    }
    const model::BodyShape& shape(const std::string& id) const { return shapes_.at(id); }

private:
    std::map<std::string, model::BodyShape> shapes_;
    std::map<std::string, model::MeshedBody> shown_;
};

struct Run {
    protocol::InterferenceResult result;
    std::vector<std::uint8_t> payload;
};

Run run(const Scene& scene, std::vector<std::string> ids, bool touching = false, CancelCheck cancelled = {}, model::DisplayAccuracy accuracy = model::DisplayAccuracy::Normal) {
    protocol::InspectInterferenceCommand command;
    command.bodies = std::move(ids);
    command.touching = touching;
    auto answer = inspect::interference(command, scene.context(std::move(cancelled), accuracy));
    return {std::move(answer.message), std::move(answer.payload)};
}

// The mesh of a pair read from the payload.
struct Triangles {
    std::vector<double> positions;  // model coordinates: InspectMesh.origin + the float32 values of the payload
    std::vector<float> normals;
    std::vector<std::uint32_t> indices;
};

template <class T>
std::vector<T> readBuffer(const std::vector<std::uint8_t>& payload, const protocol::BufferRef& ref) {
    REQUIRE(ref.offset >= 0);
    REQUIRE(static_cast<std::size_t>(ref.offset + ref.byteLength) <= payload.size());
    std::vector<T> out(static_cast<std::size_t>(ref.byteLength) / sizeof(T));
    if (!out.empty()) std::memcpy(out.data(), payload.data() + ref.offset, static_cast<std::size_t>(ref.byteLength));
    return out;
}

Triangles trianglesOf(const Run& r, const protocol::InterferencePair& pair) {
    Triangles t;
    const std::vector<float> local = readBuffer<float>(r.payload, pair.mesh.positions);
    const double origin[3] = {pair.mesh.origin.x, pair.mesh.origin.y, pair.mesh.origin.z};
    t.positions.resize(local.size());
    for (std::size_t i = 0; i < local.size(); ++i) t.positions[i] = origin[i % 3] + local[i];
    t.normals = readBuffer<float>(r.payload, pair.mesh.normals);
    t.indices = readBuffer<std::uint32_t>(r.payload, pair.mesh.indices);
    CHECK(static_cast<std::int64_t>(t.positions.size()) == 3 * pair.mesh.vertexCount);
    CHECK(t.normals.size() == t.positions.size());
    CHECK(static_cast<std::int64_t>(t.indices.size()) == 3 * pair.mesh.triangleCount);
    return t;
}

// The volume the triangles enclose (signed: positive when they run counter-clockwise seen from outside), summed about the centre of the
// box of the pair so single precision does not matter far from the origin.
double enclosedBy(const Triangles& t, const protocol::BoundingBox& bbox) {
    const double cx = 0.5 * (bbox.min.x + bbox.max.x), cy = 0.5 * (bbox.min.y + bbox.max.y), cz = 0.5 * (bbox.min.z + bbox.max.z);
    const auto at = [&](std::uint32_t i) { return gp_XYZ(t.positions[3 * i] - cx, t.positions[3 * i + 1] - cy, t.positions[3 * i + 2] - cz); };
    double sum = 0.0;
    for (std::size_t k = 0; k + 2 < t.indices.size(); k += 3) sum += at(t.indices[k]).Dot(at(t.indices[k + 1]).Crossed(at(t.indices[k + 2]))) / 6.0;
    return sum;
}

// Every vertex lies in the box of the pair (within `slack`) and every normal is a unit vector.
void checkMeshInside(const Triangles& t, const protocol::BoundingBox& b, double slack) {
    for (std::size_t i = 0; i + 2 < t.positions.size(); i += 3) {
        CHECK(t.positions[i] >= b.min.x - slack);
        CHECK(t.positions[i] <= b.max.x + slack);
        CHECK(t.positions[i + 1] >= b.min.y - slack);
        CHECK(t.positions[i + 1] <= b.max.y + slack);
        CHECK(t.positions[i + 2] >= b.min.z - slack);
        CHECK(t.positions[i + 2] <= b.max.z + slack);
        const double n = std::sqrt(double{t.normals[i]} * t.normals[i] + double{t.normals[i + 1]} * t.normals[i + 1] + double{t.normals[i + 2]} * t.normals[i + 2]);
        CHECK(std::abs(n - 1.0) < 1e-5);
    }
}

void checkBox(const protocol::BoundingBox& b, std::array<double, 6> want, double tolerance = 1e-9) {
    CHECK(std::abs(b.min.x - want[0]) <= tolerance);
    CHECK(std::abs(b.min.y - want[1]) <= tolerance);
    CHECK(std::abs(b.min.z - want[2]) <= tolerance);
    CHECK(std::abs(b.max.x - want[3]) <= tolerance);
    CHECK(std::abs(b.max.y - want[4]) <= tolerance);
    CHECK(std::abs(b.max.z - want[5]) <= tolerance);
}

TopoDS_Shape waveSolid() {
    NCollection_Array2<gp_Pnt> points(1, 17, 1, 13);
    for (int i = 1; i <= 17; ++i)
        for (int j = 1; j <= 13; ++j) {
            const double x = (i - 1) * 5.0, y = (j - 1) * 5.0;
            points.SetValue(i, j, gp_Pnt(x, y, 6.0 * std::sin(x / 14.0) * std::cos(y / 11.0) + 0.002 * x * y));
        }
    const GeomAPI_PointsToBSplineSurface approx(points, 3, 8, GeomAbs_C2, 1e-6);
    const TopoDS_Face top = BRepBuilderAPI_MakeFace(occ::handle<Geom_Surface>(approx.Surface()), 1e-7).Face();
    return BRepPrimAPI_MakePrism(top, gp_Vec(0, 0, -30)).Shape();
}

TopoDS_Shape coilAt(const model::Vec3d& origin) {
    features::coil::Params p;
    p.step = "f1";
    p.plane = {origin, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    p.diameter = 10.0;
    p.kind = features::coil::Kind::RevolutionsHeight;
    p.revolutions = 3.0;
    p.height = 10.0;
    p.section = features::coil::Section::Circular;
    p.sectionSize = 1.0;
    features::coil::Outcome made = features::coil::buildCoil(p);
    REQUIRE(made.body);
    return made.body->shape;
}

// A box whose top face is missing, wrapped as a solid: its shell is open, so the kernel cannot say what is inside it.
TopoDS_Shape openSolid(double x0, double y0, double z0, double x1, double y1, double z1) {
    const TopoDS_Shape whole = box(x0, y0, z0, x1, y1, z1);
    BRep_Builder builder;
    TopoDS_Shell shell;
    builder.MakeShell(shell);
    int skipped = 0;
    for (TopExp_Explorer it(whole, TopAbs_FACE); it.More(); it.Next())
        if (++skipped != 1) builder.Add(shell, it.Current());
    return BRepBuilderAPI_MakeSolid(shell).Solid();
}

} // namespace

// ------------------------------------------------------------------------------------------------ the shared volume against formulas

TEST_CASE("interference: two boxes share exactly the volume of their overlap, with its box and a closed mesh") {
    Scene s;
    s.add("a", box(0, 0, 0, 10, 20, 30));
    s.add("b", box(6, 15, 5, 16, 25, 12));
    const Run r = run(s, {"a", "b"});
    CHECK(r.result.revision == 7);
    CHECK(r.result.candidates == 1);
    REQUIRE(r.result.bodies.size() == 2);
    CHECK(r.result.bodies[0].body == "a");
    CHECK(r.result.bodies[0].meshKey == "key-a");
    CHECK(r.result.bodies[1].meshKey == "key-b");
    REQUIRE(r.result.pairs.size() == 1);
    CHECK(r.result.touching.empty());
    CHECK(r.result.failed.empty());
    const protocol::InterferencePair& p = r.result.pairs[0];
    CHECK(p.a == "a");
    CHECK(p.b == "b");
    // x 6..10, y 15..20, z 5..12
    CHECK(rel(p.volume, 4.0 * 5.0 * 7.0) < 1e-12);
    checkBox(p.bbox, {6, 15, 5, 10, 20, 12});
    const Triangles t = trianglesOf(r, p);
    CHECK(p.mesh.triangleCount == 12);
    CHECK(rel(enclosedBy(t, p.bbox), 140.0) < 1e-5);
    checkMeshInside(t, p.bbox, 1e-5);
}

TEST_CASE("interference: two cylinders that cross at right angles share 16 r^3 / 3") {
    Scene s;
    constexpr double r = 10.0;
    s.add("x", BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-20, 0, 0), gp_Dir(1, 0, 0)), r, 40).Shape());
    s.add("y", BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, -20, 0), gp_Dir(0, 1, 0)), r, 40).Shape());
    const Run run1 = run(s, {"x", "y"});
    REQUIRE(run1.result.pairs.size() == 1);
    const protocol::InterferencePair& p = run1.result.pairs[0];
    CHECK(rel(p.volume, 16.0 * r * r * r / 3.0) < 1e-8);
    checkBox(p.bbox, {-10, -10, -10, 10, 10, 10}, 1e-6);
    // The mesh is the display mesh of the curved solid: within the chord deviation of the volume, and it runs counter-clockwise from outside.
    const Triangles t = trianglesOf(run1, p);
    CHECK(rel(enclosedBy(t, p.bbox), p.volume) < 2e-2);
    CHECK(enclosedBy(t, p.bbox) > 0.0);
    checkMeshInside(t, p.bbox, 1e-4);
}

TEST_CASE("interference: two spheres share a lens of pi (4R + d) (2R - d)^2 / 12") {
    Scene s;
    constexpr double R = 10.0, d = 12.0;
    s.add("a", BRepPrimAPI_MakeSphere(gp_Pnt(0, 0, 0), R).Shape());
    s.add("b", BRepPrimAPI_MakeSphere(gp_Pnt(d, 0, 0), R).Shape());
    const Run r = run(s, {"a", "b"});
    REQUIRE(r.result.pairs.size() == 1);
    const protocol::InterferencePair& p = r.result.pairs[0];
    CHECK(rel(p.volume, kPi * (4 * R + d) * (2 * R - d) * (2 * R - d) / 12.0) < 1e-7);
    // The lens is cut by the two spheres: it lies between x = d - R and x = R, and as wide as the circle where they meet.
    const double ring = std::sqrt(R * R - (d / 2) * (d / 2));
    checkBox(p.bbox, {d - R, -ring, -ring, R, ring, ring}, 1e-5);
    CHECK(enclosedBy(trianglesOf(r, p), p.bbox) > 0.0);
}

TEST_CASE("interference: a body inside another shares the whole inner body, also when it lies on a wall of the outer one") {
    Scene s;
    s.add("outer", box(0, 0, 0, 30, 30, 30));
    s.add("inner", box(10, 10, 10, 20, 20, 20));
    s.add("wall", box(0, 10, 10, 8, 20, 20));  // touches the face x = 0 from inside
    s.add("round", BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(15, 15, 22), gp_Dir(0, 0, 1)), 3.0, 6.0).Shape());
    const Run r = run(s, {"outer", "inner", "wall", "round"});
    // Each of the three lies inside the outer body, so each shares all of itself with it; they lie apart from each other.
    std::map<std::string, const protocol::InterferencePair*> byInner;
    for (const protocol::InterferencePair& p : r.result.pairs)
        if (p.a == "outer") byInner[p.b] = &p;
    REQUIRE(byInner.size() == 3);
    CHECK(rel(byInner["inner"]->volume, 1000.0) < 1e-12);
    checkBox(byInner["inner"]->bbox, {10, 10, 10, 20, 20, 20});
    CHECK(rel(byInner["wall"]->volume, 8.0 * 10.0 * 10.0) < 1e-12);
    checkBox(byInner["wall"]->bbox, {0, 10, 10, 8, 20, 20});
    CHECK(rel(byInner["round"]->volume, kPi * 9.0 * 6.0) < 1e-9);
    CHECK(r.result.pairs.size() == 3);
    CHECK(r.result.failed.empty());
}

TEST_CASE("interference: several separate overlaps of one pair are one pair with all of them") {
    Scene s;
    s.add("plate", box(0, 0, 0, 100, 20, 10));
    // A comb: three pins through the plate, joined above it by a bar.
    std::vector<TopoDS_Shape> parts;
    for (const double x : {15.0, 50.0, 85.0}) parts.push_back(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, 10, -5), gp_Dir(0, 0, 1)), 3.0, 20.0).Shape());
    parts.push_back(box(10, 8, 15, 90, 12, 20));
    BRepAlgoAPI_Fuse fuse;
    NCollection_List<TopoDS_Shape> arguments, tools;
    arguments.Append(parts[0]);
    for (std::size_t i = 1; i < parts.size(); ++i) tools.Append(parts[i]);
    fuse.SetArguments(arguments);
    fuse.SetTools(tools);
    fuse.Build();
    REQUIRE(fuse.IsDone());
    s.add("comb", fuse.Shape());
    const Run r = run(s, {"plate", "comb"});
    REQUIRE(r.result.pairs.size() == 1);
    const protocol::InterferencePair& p = r.result.pairs[0];
    CHECK(rel(p.volume, 3.0 * kPi * 9.0 * 10.0) < 1e-9);
    checkBox(p.bbox, {12, 7, 0, 88, 13, 10}, 1e-6);
    const Triangles t = trianglesOf(r, p);
    CHECK(rel(enclosedBy(t, p.bbox), p.volume) < 2e-2);
    CHECK(r.result.failed.empty());
}

TEST_CASE("interference: tiny overlaps are found, a hair-thin one as well as a thin one, also far from the origin") {
    for (const double thickness : {1e-6, 1e-3, 0.5}) {
        for (const double far : {0.0, 5000.0}) {
            INFO("thickness " << thickness << ", far " << far);
            Scene s;
            s.add("a", box(far, far, far, far + 10, far + 10, far + 10));
            s.add("b", box(far + 10 - thickness, far, far, far + 20, far + 10, far + 10));
            const Run r = run(s, {"a", "b"});
            REQUIRE(r.result.pairs.size() == 1);
            CHECK(rel(r.result.pairs[0].volume, thickness * 100.0) < 1e-6);
            CHECK(std::abs(r.result.pairs[0].bbox.min.x - (far + 10 - thickness)) < 1e-9);
            CHECK(std::abs(r.result.pairs[0].bbox.max.x - (far + 10)) < 1e-9);
        }
    }
}

// ------------------------------------------------------------------------------------------------ bodies that only touch

TEST_CASE("interference: bodies that only touch share no volume, so they are no pair and appear only when touching is asked for") {
    struct Contact {
        const char* what;
        TopoDS_Shape other;
        gp_Pnt lo, hi;  // the place of the contact: its box
    };
    const std::vector<Contact> contacts = {
        {"a face", box(10, 0, 0, 20, 10, 10), gp_Pnt(10, 0, 0), gp_Pnt(10, 10, 10)},
        {"an edge", box(10, 10, 0, 20, 20, 10), gp_Pnt(10, 10, 0), gp_Pnt(10, 10, 10)},
        {"a corner", box(10, 10, 10, 20, 20, 20), gp_Pnt(10, 10, 10), gp_Pnt(10, 10, 10)},
    };
    for (const Contact& c : contacts) {
        INFO("contact in " << c.what);
        Scene s;
        s.add("a", box(0, 0, 0, 10, 10, 10));
        s.add("b", c.other);
        const Run quiet = run(s, {"a", "b"});
        CHECK(quiet.result.candidates == 1);
        CHECK(quiet.result.pairs.empty());
        CHECK(quiet.result.touching.empty());
        CHECK(quiet.result.failed.empty());
        const Run asked = run(s, {"a", "b"}, true);
        CHECK(asked.result.pairs.empty());
        CHECK(asked.result.failed.empty());
        REQUIRE(asked.result.touching.size() == 1);
        const protocol::TouchingPair& t = asked.result.touching[0];
        CHECK(t.a == "a");
        CHECK(t.b == "b");
        const double slack = 1e-6;
        CHECK(t.point.x >= c.lo.X() - slack);
        CHECK(t.point.x <= c.hi.X() + slack);
        CHECK(t.point.y >= c.lo.Y() - slack);
        CHECK(t.point.y <= c.hi.Y() + slack);
        CHECK(t.point.z >= c.lo.Z() - slack);
        CHECK(t.point.z <= c.hi.Z() + slack);
    }
}

TEST_CASE("interference: a gap of a micrometre is no touch and no overlap; bodies whose boxes meet but that lie apart are neither") {
    Scene gap;
    gap.add("a", box(0, 0, 0, 10, 10, 10));
    gap.add("b", box(10.000001, 0, 0, 20, 10, 10));
    const Run apart = run(gap, {"a", "b"}, true);
    CHECK(apart.result.candidates == 0);
    CHECK(apart.result.pairs.empty());
    CHECK(apart.result.touching.empty());

    // The box of the sphere reaches the box of the block at the line x = 10, but the sphere is 4 mm away from the block.
    Scene s;
    s.add("block", box(0, 0, 0, 10, 10, 10));
    s.add("ball", BRepPrimAPI_MakeSphere(gp_Pnt(20, 20, 5), 10.0).Shape());
    const Run r = run(s, {"block", "ball"}, true);
    CHECK(r.result.candidates == 1);
    CHECK(r.result.pairs.empty());
    CHECK(r.result.touching.empty());
    CHECK(r.result.failed.empty());
}

TEST_CASE("interference: a pair that overlaps is no touching pair, and each kind of pair is listed in the order of the request") {
    Scene s;
    s.add("a", box(0, 0, 0, 10, 10, 10));
    s.add("b", box(5, 0, 0, 15, 10, 10));   // overlaps a
    s.add("c", box(15, 0, 0, 25, 10, 10));  // touches b, apart from a
    s.add("d", box(100, 100, 100, 110, 110, 110));
    // The request names them in another order than the ids sort: b before a, c last.
    const Run r = run(s, {"b", "a", "d", "c"}, true);
    CHECK(r.result.candidates == 2);
    REQUIRE(r.result.pairs.size() == 1);
    CHECK(r.result.pairs[0].a == "b");  // "a comes before b in the request"
    CHECK(r.result.pairs[0].b == "a");
    REQUIRE(r.result.touching.size() == 1);
    CHECK(r.result.touching[0].a == "b");
    CHECK(r.result.touching[0].b == "c");
    REQUIRE(r.result.bodies.size() == 4);
    CHECK(r.result.bodies[0].body == "b");
    CHECK(r.result.bodies[3].body == "c");
}

// ------------------------------------------------------------------------------------------------ many bodies, limits, cancel

TEST_CASE("interference: bounding boxes come first, so many bodies far apart cost no boolean operation and no limit") {
    Scene s;
    std::vector<std::string> ids;
    for (int i = 0; i < 10; ++i)
        for (int j = 0; j < 10; ++j) {
            const std::string id = "b" + std::to_string(i * 10 + j);
            s.add(id, box(i * 30.0, j * 30.0, 0, i * 30.0 + 10, j * 30.0 + 10, 10));
            ids.push_back(id);
        }
    int asked = 0;
    const Run r = run(s, ids, true, [&] { ++asked; return false; });
    CHECK(r.result.candidates == 0);  // 4950 pairs, none of whose boxes meet
    CHECK(r.result.pairs.empty());
    CHECK(r.result.touching.empty());
    // Asked once for each box and once for each row of pairs: a single boolean or distance alone asks far more often.
    CHECK(asked <= 2 * 100 + 10);
}

TEST_CASE("interference: more pairs with meeting boxes than the limit are refused by count, before any pair is computed") {
    Scene s;
    std::vector<std::string> ids;
    for (int i = 0; i < 64; ++i) {  // 64 * 63 / 2 = 2016 pairs, all of whose boxes meet
        const std::string id = "b" + std::to_string(i);
        s.add(id, box(i * 0.01, 0, 0, i * 0.01 + 10, 10, 10));
        ids.push_back(id);
    }
    int asked = 0;
    protocol::InspectInterferenceCommand command;
    command.bodies = ids;
    try {
        (void)inspect::interference(command, s.context([&] { ++asked; return false; }));
        FAIL("the limit did not stop the command");
    } catch (const EngineError& e) {
        CHECK(e.code() == "limit_exceeded");
        REQUIRE(e.limit());
        CHECK(e.limit()->what == "interferencePairs");
        CHECK(e.limit()->actual == 2016.0);
        CHECK(e.limit()->allowed == double{protocol::kMaxInterferencePairs});
        CHECK(std::string(e.what()).find("2016") != std::string::npos);
    }
    // Nothing was computed: the cancel check was asked for each box and each row of pairs only, not by any boolean operation.
    CHECK(asked <= 2 * 64 + 10);
}

TEST_CASE("interference: an overlap that cannot be shown says so instead of coming with holes or ending the command") {
    const CancelCheck never = [] { return false; };
    kernel::Interrupt interrupt(never);
    const auto show = [&](const TopoDS_Shape& shape) { return inspect::overlap::show(shape, model::DisplayAccuracy::Normal, interrupt, "Test"); };
    const auto flat = [](double u, double v) { return gp_Pnt(u, v, 0); };
    BRep_Builder builder;
    const auto together = [&](const TopoDS_Shape& a, const TopoDS_Shape& b) {
        TopoDS_Compound both;
        builder.MakeCompound(both);
        if (!a.IsNull()) builder.Add(both, a);
        if (!b.IsNull()) builder.Add(both, b);
        return both;
    };
    const inspect::overlap::Shown good = show(faultyFace(10.0, flat));
    CHECK(good.failure.empty());
    CHECK(good.indices.size() >= 6);
    // The kernel throws for every point of the face.
    const TopoDS_Face broken = faultyFace(10.0, [](double, double) -> gp_Pnt { throw Standard_Failure("no point here"); });
    CHECK_FALSE(show(broken).failure.empty());
    CHECK_FALSE(show(together(box(0, 0, 0, 10, 10, 10), broken)).failure.empty());
    // Points that are no numbers, and nothing at all.
    const double nan = std::numeric_limits<double>::quiet_NaN();
    CHECK_FALSE(show(faultyFace(10.0, [&](double u, double v) { return u > 4.0 && u < 6.0 ? gp_Pnt(nan, nan, nan) : flat(u, v); })).failure.empty());
    CHECK_FALSE(show(together(TopoDS_Compound(), TopoDS_Compound())).failure.empty());
}

TEST_CASE("interference: a cancel stops the command at the next pair, with the code cancelled and nothing half done") {
    Scene s;
    for (int i = 0; i < 6; ++i) s.add("b" + std::to_string(i), box(i * 2.0, 0, 0, i * 2.0 + 10, 10, 10));
    // The check answers true from its tenth question on: the boxes use six, the pairs the rest.
    int asked = 0;
    const CancelCheck cancel = [&asked] { return ++asked > 10; };
    CHECK(codeOf([&] { (void)run(s, {"b0", "b1", "b2", "b3", "b4", "b5"}, false, cancel); }) == "cancelled");
    CHECK(asked > 10);
    // A cancel that is there from the start stops it at once.
    CHECK(codeOf([&] { (void)run(s, {"b0", "b1"}, false, [] { return true; }); }) == "cancelled");
}

// ------------------------------------------------------------------------------------------------ refusals by name

TEST_CASE("interference: a pair the kernel cannot compare is named as failed, the other pairs are still computed, and nothing is dropped") {
    Scene s;
    s.add("good", box(0, 0, 0, 10, 10, 10));
    s.add("open", openSolid(5, 5, 5, 15, 15, 15));
    s.add("other", box(8, 0, 0, 20, 10, 10));
    const Run r = run(s, {"good", "open", "other"}, true);
    INFO("pairs " << r.result.pairs.size() << " touching " << r.result.touching.size() << " failed " << r.result.failed.size());
    for (const auto& f : r.result.failed) INFO(f.a << " x " << f.b << ": " << f.problem.message);
    // good x other overlap by 2 x 10 x 10 whatever happens to the open body.
    bool found = false;
    for (const auto& p : r.result.pairs)
        if (p.a == "good" && p.b == "other") {
            found = true;
            CHECK(rel(p.volume, 200.0) < 1e-9);
        }
    CHECK(found);
    // Every pair whose boxes meet ends in exactly one list: pairs, touching or failed. None disappears.
    CHECK(r.result.candidates == 3);
    CHECK(static_cast<std::int64_t>(r.result.pairs.size() + r.result.touching.size() + r.result.failed.size()) == r.result.candidates);
    CHECK(r.result.failed.size() >= 1);
    for (const auto& f : r.result.failed) {
        CHECK(f.problem.code == protocol::problem::kKernelFailed);
        CHECK(f.problem.message.find(f.a) != std::string::npos);
        CHECK(f.problem.message.find(f.b) != std::string::npos);
    }
}

TEST_CASE("interference: unknown bodies, mesh bodies, one body and a body named twice are refused, each naming the body") {
    Scene s;
    s.add("a", box(0, 0, 0, 10, 10, 10));
    s.add("b", box(5, 0, 0, 15, 10, 10));
    s.addMesh("m1");
    CHECK(codeOf([&] { (void)run(s, {"a", "zz"}); }) == "unknown_body");
    CHECK(codeOf([&] { (void)run(s, {"a", "m1"}); }) == "unsuitable_body");
    try {
        (void)run(s, {"a", "b", "m1"});
        FAIL("a mesh body was not refused");
    } catch (const EngineError& e) {
        CHECK(std::string(e.what()).find("m1") != std::string::npos);
        CHECK(std::string(e.what()).find("mesh body") != std::string::npos);
    }
    CHECK(codeOf([&] { (void)run(s, {"a"}); }) == "bad_message");
    CHECK(codeOf([&] { (void)run(s, {}); }) == "bad_message");
    CHECK(codeOf([&] { (void)run(s, {"a", "b", "a"}); }) == "bad_message");
    // The refusal leaves the rest as it is: the same bodies without the mesh body are computed.
    CHECK(run(s, {"a", "b"}).result.pairs.size() == 1);
}

// ------------------------------------------------------------------------------------------------ far from the origin, free-form, time

TEST_CASE("interference: a coil far from the origin shares its own volume with a box around it, in a fraction of a second") {
    for (const model::Vec3d& at : {model::Vec3d{50, 40, 0}, model::Vec3d{-800, 600, 300}}) {
        INFO("coil at " << at.x << ", " << at.y << ", " << at.z);
        const TopoDS_Shape coil = coilAt(at);
        Scene s;
        s.add("coil", coil);
        s.add("around", box(at.x - 20, at.y - 20, at.z - 5, at.x + 20, at.y + 20, at.z + 20));
        const auto t0 = std::chrono::steady_clock::now();
        const Run r = run(s, {"coil", "around"});
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        INFO("took " << ms << " ms");
        REQUIRE(r.result.pairs.size() == 1);
        CHECK(rel(r.result.pairs[0].volume, kernel::measureVolume(coil)) < 1e-9);
        // Three turns of a wire of diameter 1 on a helix of diameter 10: Pappus-Guldin gives 3 * 2 pi * 5 * pi / 4 = 74.0 (the turn of the
        // section lowers it a little).
        CHECK(rel(r.result.pairs[0].volume, 3.0 * 2.0 * kPi * 5.0 * kPi / 4.0) < 1e-2);
        CHECK(ms < 3000.0);
        CHECK(r.result.failed.empty());
    }
}

TEST_CASE("interference: a free-form body far from the origin shares footprint x thickness with a box across it, in a fraction of a second") {
    // The prism is 30 thick everywhere under its wavy top, so a box across it from the side holds exactly footprint x 30.
    const gp_Vec shift(1000, 500, 200);
    const TopoDS_Shape wave = movedBy(waveSolid(), shift);
    REQUIRE(kernel::hasFreeForm(wave));
    Scene s;
    s.add("wave", wave);
    s.add("cut", box(900, 400, -1000, 1040, 700, 1000));
    const auto t0 = std::chrono::steady_clock::now();
    const Run r = run(s, {"wave", "cut"});
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    INFO("took " << ms << " ms");
    REQUIRE(r.result.pairs.size() == 1);
    CHECK(rel(r.result.pairs[0].volume, 40.0 * 60.0 * 30.0) < 1e-7);
    CHECK(std::abs(r.result.pairs[0].bbox.min.x - 1000.0) < 1e-6);
    CHECK(std::abs(r.result.pairs[0].bbox.max.x - 1040.0) < 1e-6);
    CHECK(ms < 3000.0);
    CHECK(r.result.failed.empty());
}

// ------------------------------------------------------------------------------------------------ the bodies stay as they were

TEST_CASE("interference: the display meshes of the bodies are never touched, not even by a finer mesh of the overlap") {
    Scene s;
    s.add("outer", box(0, 0, 0, 30, 30, 30));
    s.add("ball", BRepPrimAPI_MakeSphere(gp_Pnt(15, 15, 15), 8.0).Shape());
    // The display mesh the last model.sync left on the faces.
    const model::MeshQuality shown = model::meshQuality(model::DisplayAccuracy::Normal);
    BRepMesh_IncrementalMesh(s.shape("ball").shape, shown.deflection, false, shown.angleDeg * kPi / 180.0, false);
    const auto triangleCounts = [&] {
        std::vector<int> counts;
        for (const char* id : {"outer", "ball"})
            for (TopExp_Explorer it(s.shape(id).shape, TopAbs_FACE); it.More(); it.Next()) {
                TopLoc_Location location;
                const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(TopoDS::Face(it.Current()), location);
                counts.push_back(mesh.IsNull() ? -1 : mesh->NbTriangles() * 100000 + mesh->NbNodes());
            }
        return counts;
    };
    const std::vector<int> before = triangleCounts();
    const Run r = run(s, {"outer", "ball"}, false, {}, model::DisplayAccuracy::VeryFine);
    REQUIRE(r.result.pairs.size() == 1);
    CHECK(rel(r.result.pairs[0].volume, 4.0 / 3.0 * kPi * 512.0) < 1e-9);  // the ball lies inside: its whole volume
    CHECK(triangleCounts() == before);
    // The finer accuracy gives a finer overlap mesh.
    const Run coarse = run(s, {"outer", "ball"});
    CHECK(r.result.pairs[0].mesh.triangleCount > coarse.result.pairs[0].mesh.triangleCount);
    CHECK(triangleCounts() == before);
}

// ------------------------------------------------------------------------------------------------ through the engine core

namespace {

// A sketch of the rectangle (x0, y0) .. (x1, y1) with every corner fixed (lines l1 to l4).
Json block(double x0, double y0, double x1, double y1) {
    Json s{{"points", Json::array({point("p1", x0, y0), point("p2", x1, y0), point("p3", x1, y1), point("p4", x0, y1)})},
           {"lines", Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    for (const char* p : {"p1", "p2", "p3", "p4"}) s["constraints"].push_back(constraint(std::string("k") + p, "fix", {p}));
    return s;
}

// Blocks on the xy plane as new bodies b<n> (sketch s<n>, extrusion e<n>): the rectangle (x0, y0) .. (x1, y1), h high.
struct Blocks {
    Json timeline = Json::array();
    Json bodies = Json::array();
    void add(const std::string& n, double x0, double y0, double x1, double y1, double h) {
        timeline.push_back(sketchStep("s" + n, suffixed(block(x0, y0, x1, y1), n)));
        timeline.push_back(profileExtrude("e" + n, "s" + n, "l1" + n + ",l2" + n + ",l3" + n + ",l4" + n, h, "newBody", "b" + n));
        bodies.push_back(body("b" + n, "e" + n));
    }
    Json document() const { return hc::testing::document(timeline, bodies); }
};

} // namespace

TEST_CASE("interference: through the engine core, the pairs, the stamps of the bodies and the unchanged answers of a second model.sync") {
    Blocks blocks;
    blocks.add("1", 0, 0, 20, 20, 10);
    blocks.add("2", 15, 5, 35, 25, 6);
    blocks.add("3", 40, 0, 50, 10, 10);
    InspectClient c;
    const Reply first = c.sync(blocks.document());
    REQUIRE(first.header["outcome"] == "ok");
    const Json command{{"type", "inspect.interference"}, {"bodies", {"b1", "b2", "b3"}}, {"touching", true}};
    const Reply r = c.call(command);
    INFO(r.header.dump());
    REQUIRE(r.header["type"] == "interferenceResult");
    CHECK(r.header["revision"] == 1);
    CHECK(r.header["candidates"] == 1);
    REQUIRE(r.header["pairs"].size() == 1);
    const Json& pair = r.header["pairs"][0];
    CHECK(pair["a"] == "b1");
    CHECK(pair["b"] == "b2");
    CHECK(rel(pair["volume"].get<double>(), 5.0 * 15.0 * 6.0) < 1e-9);  // x 15..20, y 5..20, z 0..6
    CHECK(pair["bbox"]["min"]["x"].get<double>() == doctest::Approx(15.0));
    CHECK(pair["bbox"]["max"]["z"].get<double>() == doctest::Approx(6.0));
    CHECK(pair["mesh"]["triangleCount"] == 12);
    CHECK(r.header["touching"].size() == 0);
    CHECK(r.header["failed"].size() == 0);
    // The stamps are the mesh keys of the bodies as the last model.sync built them: that is how the application tells an old answer.
    for (const Json& stamp : r.header["bodies"]) CHECK(stamp["meshKey"] == meshKeyOf(first, stamp["body"].get<std::string>()));
    CHECK(pair["mesh"]["positions"]["byteLength"] == 4 * 3 * pair["mesh"]["vertexCount"].get<int>());

    // Looking does not change anything: the same document answers with the same bodies, byte for byte.
    const Reply second = c.sync(blocks.document());
    for (const char* id : {"b1", "b2", "b3"}) CHECK(meshKeyOf(second, id) == meshKeyOf(first, id));
    CHECK(second.payload == first.payload);
    const Reply again = c.call(command);
    CHECK(again.header["pairs"] == r.header["pairs"]);
    CHECK(again.payload == r.payload);
    CHECK(again.header["revision"] == 2);

    // A changed body gets another key; the answer is about the new state.
    Blocks changed;
    changed.add("1", 0, 0, 20, 20, 10);
    changed.add("2", 15, 5, 35, 25, 4);
    changed.add("3", 40, 0, 50, 10, 10);
    const Reply third = c.sync(changed.document());
    REQUIRE(meshKeyOf(third, "b2") != meshKeyOf(first, "b2"));
    const Reply now = c.call(command);
    CHECK(rel(now.header["pairs"][0]["volume"].get<double>(), 5.0 * 15.0 * 4.0) < 1e-9);
    for (const Json& stamp : now.header["bodies"]) CHECK(stamp["meshKey"] == meshKeyOf(third, stamp["body"].get<std::string>()));
}

TEST_CASE("interference: through the engine core, the refusals have their codes and the engine keeps answering") {
    Blocks blocks;
    blocks.add("1", 0, 0, 20, 20, 10);
    blocks.add("2", 15, 5, 35, 25, 6);
    InspectClient c;
    // Before any model.sync no body is built.
    CHECK(c.call(Json{{"type", "inspect.interference"}, {"bodies", {"b1", "b2"}}}).header["code"] == "unknown_body");
    REQUIRE(c.sync(blocks.document()).header["outcome"] == "ok");
    CHECK(c.call(Json{{"type", "inspect.interference"}, {"bodies", {"b1", "zz"}}}).header["code"] == "unknown_body");
    CHECK(c.call(Json{{"type", "inspect.interference"}, {"bodies", {"b1"}}}).header["code"] == "bad_message");
    CHECK(c.call(Json{{"type", "inspect.interference"}, {"bodies", {"b1", "b1"}}}).header["code"] == "bad_message");
    CHECK(c.call(Json{{"type", "inspect.interference"}, {"bodies", {"b1", "b2"}}}).header["type"] == "interferenceResult");
    CHECK(c.call(Json{{"type", "ping"}}).header["type"] == "pong");
}
