// Real display meshes of shapes with seams, poles, tangent face borders and fillets, made by the engine's own meshBody. The 3D view's
// edge and silhouette tests read them as fixtures (tests/fixtures/meshes/): the shapes the sketch tools cannot make yet (sphere,
// torus, cone, filleted box, arcs in a profile) exist only here, as a test path that never ships.
//
// Running the tests checks the engine side (valid shapes, seams and poles never become edge lines, the face names add up) and, when
// the folder named by the environment variable HC_WRITE_MESH_FIXTURES exists, writes every fixture there (<name>.json is the
// BodyResult of the answer, <name>.bin the payload). Without that variable it compares the meshes with the committed fixtures, so a
// change of the tessellation shows up as a failing test and the fixtures get written again on purpose.
#include "model/geometry.hpp"

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Tool.hxx>
#include <Geom_Curve.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Ax3.hxx>
#include <gp_Circ.hxx>
#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <numbers>
#include <sstream>
#include <string>
#include <vector>

using namespace hc;

namespace {

constexpr double kPi = std::numbers::pi;

using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;

// A profile built from straight lines and arcs (what a sketch with arcs will hand to the extrusion), as a planar face.
struct ProfileBuilder {
    BRepBuilderAPI_MakeWire wire;
    void line(gp_Pnt a, gp_Pnt b) { wire.Add(BRepBuilderAPI_MakeEdge(a, b).Edge()); }
    // Counter-clockwise arc of the circle at (cx, cy) in the xy plane from angle a0 to a1 (radians).
    void arc(double cx, double cy, double r, double a0, double a1) {
        const gp_Circ c(gp_Ax2(gp_Pnt(cx, cy, 0), gp_Dir(0, 0, 1)), r);
        wire.Add(BRepBuilderAPI_MakeEdge(c, a0, a1).Edge());
    }
};

gp_Pnt at(double x, double y) { return gp_Pnt(x, y, 0); }

TopoDS_Shape extrude(const TopoDS_Wire& outer, double height, const std::vector<TopoDS_Wire>& holes = {}) {
    BRepBuilderAPI_MakeFace face(gp_Pln(gp_Ax3(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1), gp_Dir(1, 0, 0))), outer, true);
    for (const TopoDS_Wire& h : holes) face.Add(h);
    return BRepPrimAPI_MakePrism(face.Face(), gp_Vec(0, 0, height), false, true).Shape();
}

TopoDS_Wire circleWire(double cx, double cy, double r, bool reversed) {
    const gp_Circ c(gp_Ax2(gp_Pnt(cx, cy, 0), gp_Dir(0, 0, 1)), r);
    const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(c).Edge();
    return BRepBuilderAPI_MakeWire(reversed ? TopoDS::Edge(e.Reversed()) : e).Wire();
}

TopoDS_Shape roundedRectangle(double w, double h, double r, double height) {
    ProfileBuilder p;
    p.line(at(r, 0), at(w - r, 0));
    p.arc(w - r, r, r, -kPi / 2, 0);
    p.line(at(w, r), at(w, h - r));
    p.arc(w - r, h - r, r, 0, kPi / 2);
    p.line(at(w - r, h), at(r, h));
    p.arc(r, h - r, r, kPi / 2, kPi);
    p.line(at(0, h - r), at(0, r));
    p.arc(r, r, r, kPi, 3 * kPi / 2);
    return extrude(p.wire.Wire(), height);
}

TopoDS_Shape slot(double length, double width, double height) {
    const double r = width / 2;
    ProfileBuilder p;
    p.line(at(r, 0), at(length - r, 0));
    p.arc(length - r, r, r, -kPi / 2, kPi / 2);
    p.line(at(length - r, width), at(r, width));
    p.arc(r, r, r, kPi / 2, 3 * kPi / 2);
    return extrude(p.wire.Wire(), height);
}

// A half disc: a straight edge and one semicircle (an arc that ends in two sharp corners).
TopoDS_Shape halfDisc(double r, double height) {
    ProfileBuilder p;
    p.line(at(-r, 0), at(r, 0));
    p.arc(0, 0, r, 0, kPi);
    return extrude(p.wire.Wire(), height);
}

// A pie piece of 120 degrees: two radii and an arc (a sharp apex next to a curved side).
TopoDS_Shape pie(double r, double height) {
    ProfileBuilder p;
    const double a = 2 * kPi / 3;
    p.line(at(0, 0), at(r, 0));
    p.arc(0, 0, r, 0, a);
    p.line(at(r * std::cos(a), r * std::sin(a)), at(0, 0));
    return extrude(p.wire.Wire(), height);
}

TopoDS_Shape plateWithHole(double w, double h, double r, double height) {
    ProfileBuilder p;
    p.line(at(0, 0), at(w, 0));
    p.line(at(w, 0), at(w, h));
    p.line(at(w, h), at(0, h));
    p.line(at(0, h), at(0, 0));
    return extrude(p.wire.Wire(), height, {circleWire(w / 2, h / 2, r, true)});
}

TopoDS_Shape circleDisc(double r, double height) {
    return extrude(circleWire(0, 0, r, false), height);
}

TopoDS_Shape filletedBox(bool all) {
    BRepPrimAPI_MakeBox box(30, 20, 10);
    BRepFilletAPI_MakeFillet fillet(box.Shape());
    int n = 0;
    for (TopExp_Explorer ex(box.Shape(), TopAbs_EDGE); ex.More(); ex.Next()) {
        if (!all && n++ > 0) break;
        fillet.Add(all ? 3.0 : 4.0, TopoDS::Edge(ex.Current()));
    }
    return fillet.Shape();
}

TopoDS_Shape filletedCylinder() {
    const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(10, 20).Shape();
    BRepFilletAPI_MakeFillet fillet(cyl);
    // The top circle only (the edge whose points lie at z = 20).
    for (TopExp_Explorer ex(cyl, TopAbs_EDGE); ex.More(); ex.Next()) {
        const TopoDS_Edge e = TopoDS::Edge(ex.Current());
        if (BRep_Tool::Degenerated(e)) continue;
        double f = 0, l = 0;
        const occ::handle<Geom_Curve> c = BRep_Tool::Curve(e, f, l);
        if (!c.IsNull() && std::abs(c->Value((f + l) / 2).Z() - 20) < 1e-9) fillet.Add(2.0, e);
    }
    return fillet.Shape();
}

// A sphere whose pole axis is tilted, so the poles do not sit on the z axis.
TopoDS_Shape tiltedSphere() {
    TopoDS_Shape s = BRepPrimAPI_MakeSphere(15).Shape();
    gp_Trsf t;
    t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(1, 1, 0)), 0.9);
    t.SetTranslationPart(gp_Vec(3, -2, 5));
    return s.Moved(TopLoc_Location(t));
}

struct Fixture {
    const char* name;
    TopoDS_Shape (*make)();
    // The edge lines the view must get: every B-rep edge that is no seam (closed on a face) and no degenerate edge (sphere pole,
    // cone tip). Worked out by hand from the shape, so it checks the engine's selection and not only the engine against itself.
    int edgeLines;
};

const std::vector<Fixture>& fixtures() {
    static const std::vector<Fixture> list = {
        {"cylinder", [] { return BRepPrimAPI_MakeCylinder(10, 20).Shape(); }, 2},
        {"disc-extruded", [] { return circleDisc(12, 6); }, 2},
        {"plate-hole", [] { return plateWithHole(60, 40, 5, 8); }, 14},
        {"rounded-rectangle", [] { return roundedRectangle(40, 30, 6, 10); }, 24},
        {"slot", [] { return slot(40, 10, 6); }, 12},
        {"half-disc", [] { return halfDisc(15, 8); }, 6},
        {"pie", [] { return pie(20, 8); }, 9},
        {"sphere", [] { return BRepPrimAPI_MakeSphere(15).Shape(); }, 0},
        {"sphere-tilted", [] { return tiltedSphere(); }, 0},
        {"torus", [] { return BRepPrimAPI_MakeTorus(20, 5).Shape(); }, 0},
        {"cone", [] { return BRepPrimAPI_MakeCone(10, 0, 20).Shape(); }, 1},
        {"cone-truncated", [] { return BRepPrimAPI_MakeCone(10, 5, 20).Shape(); }, 2},
        {"box-fillet-one", [] { return filletedBox(false); }, 15},
        {"box-fillet-all", [] { return filletedBox(true); }, 48},
        {"cylinder-fillet", [] { return filletedCylinder(); }, 3},
    };
    return list;
}

// Every face and every edge named in order, as the extrusion names them (the engine names every edge of an extrusion).
model::BodyShape named(const TopoDS_Shape& shape) {
    model::BodyShape body;
    body.shape = shape;
    ShapeMap faces, edges;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    for (int i = 1; i <= faces.Extent(); ++i) body.faces.push_back({"face" + std::to_string(i), faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) body.edges.push_back({"edge" + std::to_string(i), edges(i)});
    return body;
}

std::string environment(const char* name) {
#if defined(_MSC_VER)
    char* value = nullptr;
    std::size_t length = 0;
    if (_dupenv_s(&value, &length, name) != 0 || value == nullptr) return {};
    std::string out(value);
    std::free(value);
    return out;
#else
    const char* value = std::getenv(name);
    return value ? value : "";
#endif
}

std::vector<std::uint8_t> readBytes(const std::filesystem::path& p) {
    std::ifstream in(p, std::ios::binary);
    return std::vector<std::uint8_t>((std::istreambuf_iterator<char>(in)), std::istreambuf_iterator<char>());
}

} // namespace

TEST_CASE("mesh fixtures: every shape is valid and its mesh is consistent") {
    for (const Fixture& f : fixtures()) {
        CAPTURE(f.name);
        const TopoDS_Shape shape = f.make();
        REQUIRE_FALSE(shape.IsNull());
        CHECK(BRepCheck_Analyzer(shape).IsValid());
        const model::MeshedBody m = model::meshBody(named(shape), "b1", "f1", "key");
        const auto& info = m.info;
        CHECK(info.mesh.triangleCount > 0);
        CHECK(info.mesh.vertexCount > 0);
        // Every triangle belongs to a face, and the faces' triangle ranges tile the list.
        std::int64_t next = 0;
        for (const auto& face : info.faces) {
            CHECK(face.triangleStart == next);
            next += face.triangleCount;
        }
        CHECK(next == info.mesh.triangleCount);
        // Seams and degenerate edges (sphere poles, cone tip) are never delivered as edge lines, every other edge is, once.
        CHECK(static_cast<int>(info.edges.size()) == f.edgeLines);
        NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher> ancestors;
        TopExp::MapShapesAndAncestors(shape, TopAbs_EDGE, TopAbs_FACE, ancestors);
        int expected = 0;
        for (int i = 1; i <= ancestors.Extent(); ++i) {
            const TopoDS_Edge e = TopoDS::Edge(ancestors.FindKey(i));
            bool seam = false;
            for (const TopoDS_Shape& face : ancestors(i)) seam = seam || BRep_Tool::IsClosed(e, TopoDS::Face(face));
            if (!BRep_Tool::Degenerated(e) && !seam) ++expected;
        }
        CHECK(static_cast<int>(info.edges.size()) == expected);
        for (const auto& e : info.edges) CHECK(e.pointCount >= 2);
    }
}

TEST_CASE("mesh fixtures: written on request, otherwise equal to the committed ones") {
    const std::string writeTo = environment("HC_WRITE_MESH_FIXTURES");
    for (const Fixture& f : fixtures()) {
        CAPTURE(f.name);
        const model::MeshedBody m = model::meshBody(named(f.make()), std::string("b-") + f.name, "f1", "key");
        const std::string json = protocol::toJsonValue(m.info).dump(1);
        if (!writeTo.empty()) {
            const std::filesystem::path dir(writeTo);
            REQUIRE(std::filesystem::is_directory(dir));
            std::ofstream(dir / (std::string(f.name) + ".json"), std::ios::binary) << json << "\n";
            std::ofstream(dir / (std::string(f.name) + ".bin"), std::ios::binary).write(reinterpret_cast<const char*>(m.block.data()), static_cast<std::streamsize>(m.block.size()));
            continue;
        }
#if defined(HC_MESH_FIXTURES_DIR)
        const std::filesystem::path dir = std::filesystem::path(HC_MESH_FIXTURES_DIR);
        if (!std::filesystem::exists(dir / (std::string(f.name) + ".bin"))) continue;
        // The same counts and the same positions within the tolerance of a float: the maths library of another machine may
        // differ in the last bit of a coordinate, never in the structure of the mesh.
        const protocol::Json committed = protocol::Json::parse(readBytes(dir / (std::string(f.name) + ".json")));
        CHECK(committed["mesh"]["triangleCount"] == m.info.mesh.triangleCount);
        CHECK(committed["mesh"]["vertexCount"] == m.info.mesh.vertexCount);
        CHECK(committed["mesh"]["edgePointCount"] == m.info.mesh.edgePointCount);
        CHECK(committed["faces"].size() == m.info.faces.size());
        CHECK(committed["edges"].size() == m.info.edges.size());
        const std::vector<std::uint8_t> bin = readBytes(dir / (std::string(f.name) + ".bin"));
        REQUIRE(bin.size() == m.block.size());
        const std::int64_t at = committed["mesh"]["positions"]["offset"].get<std::int64_t>();
        const std::int64_t len = committed["mesh"]["positions"]["byteLength"].get<std::int64_t>();
        float a = 0, b = 0;
        double worst = 0;
        for (std::int64_t i = 0; i + 4 <= len; i += 4) {
            std::memcpy(&a, bin.data() + at + i, 4);
            std::memcpy(&b, m.block.data() + at + i, 4);
            worst = std::max(worst, static_cast<double>(std::abs(a - b)));
        }
        CHECK(worst < 1e-4);
#endif
    }
}
