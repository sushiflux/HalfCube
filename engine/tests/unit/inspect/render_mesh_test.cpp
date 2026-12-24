// render.mesh: the fine triangles of a body for a picture. What counts: the display mesh of the body is untouched, the triangles look outwards and
// enclose the volume of the body, every face is there, and through the engine the next rebuild still finds its display mesh.
#include "inspect/commands.hpp"
#include "inspect/inspect_fixture.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRep_Tool.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp.hxx>
#include <TopLoc_Location.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Ax2.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <cstdint>
#include <cstring>
#include <map>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

template <class T> std::vector<T> values(const std::vector<std::uint8_t>& payload, const protocol::BufferRef& at) {
    std::vector<T> out(static_cast<std::size_t>(at.byteLength) / sizeof(T));
    REQUIRE(static_cast<std::size_t>(at.offset + at.byteLength) <= payload.size());
    if (!out.empty()) std::memcpy(out.data(), payload.data() + at.offset, out.size() * sizeof(T));
    return out;
}

// A block with a hole through it, far enough from the origin that its points are sent relative to one of their own (localOriginFreeMm), with the coarse triangles of a display mesh on its faces.
TopoDS_Shape block() {
    const TopoDS_Shape box = BRepPrimAPI_MakeBox(gp_Pnt(50000, 0, 0), 40.0, 40.0, 20.0).Shape();
    const TopoDS_Shape hole = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(50020, 20, -5), gp_Dir(0, 0, 1)), 10.0, 30.0).Shape();
    const TopoDS_Shape shape = BRepAlgoAPI_Cut(box, hole).Shape();
    BRepMesh_IncrementalMesh(shape, 1.0, false, 0.5, false);
    return shape;
}

}  // namespace

TEST_CASE("render.mesh cuts finer than the display mesh and leaves that one as it is") {
    model::BodyShape shape;
    shape.shape = block();
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faces;
    TopExp::MapShapes(shape.shape, TopAbs_FACE, faces);
    std::vector<const Poly_Triangulation*> before;
    std::int64_t coarse = 0;
    for (int i = 1; i <= faces.Extent(); ++i) {
        shape.faces.push_back({"f" + std::to_string(i - 1), faces(i)});
        TopLoc_Location at;
        before.push_back(BRep_Tool::Triangulation(TopoDS::Face(faces(i)), at).get());
        REQUIRE(before.back() != nullptr);
        coarse += before.back()->NbTriangles();
    }
    model::MeshedBody display;
    display.info.meshKey = "mesh-key-1";
    std::map<std::string, inspect::BuiltBody> bodies;
    bodies.emplace("b1", inspect::BuiltBody{"b1", &shape, &display});
    const inspect::InspectContext context("render.mesh", std::move(bodies), 7, model::DisplayAccuracy::Normal, [] { return false; });

    protocol::RenderMeshCommand command;
    command.body = "b1";
    const auto answer = inspect::renderMesh(command, context);
    CHECK(answer.message.meshKey == "mesh-key-1");
    CHECK(answer.message.revision == 7);
    CHECK(answer.message.triangleCount > coarse);

    std::int64_t still = 0;
    for (int i = 1; i <= faces.Extent(); ++i) {
        TopLoc_Location at;
        const Poly_Triangulation* now = BRep_Tool::Triangulation(TopoDS::Face(faces(i)), at).get();
        CHECK(now == before[static_cast<std::size_t>(i - 1)]);
        still += now->NbTriangles();
    }
    CHECK(still == coarse);

    // Closed and outwards: the volume by the divergence theorem is that of the block; the normals look the way the triangles do.
    const auto p = values<float>(answer.payload, answer.message.positions);
    const auto n = values<float>(answer.payload, answer.message.normals);
    const auto t = values<std::uint32_t>(answer.payload, answer.message.indices);
    const auto f = values<std::uint32_t>(answer.payload, answer.message.triangleFace);
    REQUIRE(p.size() == static_cast<std::size_t>(answer.message.vertexCount) * 3);
    REQUIRE(n.size() == p.size());
    REQUIRE(t.size() == static_cast<std::size_t>(answer.message.triangleCount) * 3);
    REQUIRE(f.size() * 3 == t.size());
    const auto vec = [](const std::vector<float>& from, std::uint32_t i) { return gp_Vec(from[i * 3], from[i * 3 + 1], from[i * 3 + 2]); };
    double volume = 0;
    bool outwards = true;
    for (std::size_t i = 0; i < t.size(); i += 3) {
        REQUIRE(t[i] * 3 < p.size());
        REQUIRE(t[i + 1] * 3 < p.size());
        REQUIRE(t[i + 2] * 3 < p.size());
        const gp_Vec a = vec(p, t[i]), b = vec(p, t[i + 1]), c = vec(p, t[i + 2]);
        volume += a.Dot(b.Crossed(c)) / 6.0;
        outwards = outwards && (b - a).Crossed(c - a).Dot(vec(n, t[i])) > 0;
    }
    CHECK(outwards);
    CHECK(volume == doctest::Approx((1600.0 - std::numbers::pi * 100.0) * 20.0).epsilon(1e-3));
    CHECK(std::set<std::uint32_t>(f.begin(), f.end()).size() == static_cast<std::size_t>(faces.Extent()));
    // Far from the origin, but the numbers stay small.
    CHECK(answer.message.origin.x > 49900);
    for (const float v : p) REQUIRE(std::abs(v) < 100.0f);
}

TEST_CASE("render.mesh stops when it is cancelled") {
    model::BodyShape shape;
    shape.shape = block();
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faces;
    TopExp::MapShapes(shape.shape, TopAbs_FACE, faces);
    for (int i = 1; i <= faces.Extent(); ++i) shape.faces.push_back({"f" + std::to_string(i - 1), faces(i)});
    model::MeshedBody display;
    std::map<std::string, inspect::BuiltBody> bodies;
    bodies.emplace("b1", inspect::BuiltBody{"b1", &shape, &display});
    const inspect::InspectContext context("render.mesh", std::move(bodies), 1, model::DisplayAccuracy::Normal, [] { return true; });
    protocol::RenderMeshCommand command;
    command.body = "b1";
    CHECK_THROWS(inspect::renderMesh(command, context));
}

TEST_CASE("render.mesh through the engine: an unknown body is refused") {
    InspectClient client;
    const Reply r = client.call(Json{{"type", "render.mesh"}, {"body", "b1"}});
    CHECK(r.header["type"] == "error");
}
