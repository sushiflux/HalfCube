// Float32 buffers of model coordinates relative to a Float64 origin (BodyMesh.origin and the other origin fields, constant
// localOriginFreeMm): the rule for the origin, the body mesh of a cylinder far from the model origin straight from meshBody (also at
// 5 000 000 mm, ten times the model extent, where float32 model coordinates keep only half a millimetre), the same through model.sync at
// the edge of the model extent with its edge points, the analysis mesh, the comb and the isocurves of that body, a mesh body, and that
// a body near the model origin is sent exactly as before (origin zero, the same float32 model coordinates).
#include "features/naming_fixture.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_body.hpp"
#include "model/geometry.hpp"
#include "model/local_points.hpp"

#include <BRepPrimAPI_MakeCylinder.hxx>
#include <NCollection_IndexedMap.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <gp_Ax2.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using hc::testing::naming::hasBody;

namespace {

template <class T>
std::vector<T> readBuffer(const std::vector<std::uint8_t>& payload, const protocol::BufferRef& ref) {
    REQUIRE(ref.offset >= 0);
    REQUIRE(static_cast<std::size_t>(ref.offset + ref.byteLength) <= payload.size());
    std::vector<T> out(static_cast<std::size_t>(ref.byteLength) / sizeof(T));
    if (!out.empty()) std::memcpy(out.data(), payload.data() + ref.offset, static_cast<std::size_t>(ref.byteLength));
    return out;
}

// A part of an answer header read as the generated reader reads messages.
template <class T>
T parsed(const Json& j) {
    T out;
    protocol::read(j, out, "test", "answer");
    return out;
}

// Model coordinates of a buffer: origin + value, added in 64-bit floats as the application does.
std::vector<double> modelCoordinates(const std::vector<float>& local, const protocol::Vec3& origin) {
    std::vector<double> out(local.size());
    const double o[3] = {origin.x, origin.y, origin.z};
    for (std::size_t k = 0; k < local.size(); ++k) out[k] = o[k % 3] + static_cast<double>(local[k]);
    return out;
}

struct Cylinder {
    double cx, cy, z0, radius, height;
};

// How far the points are from the surface of the cylinder, mm: every point from the plane of the nearer cap, and a point on the rim or the
// side (within half a mm of the radius; the faces of a cylinder at display accuracy have their points there, a cap may have some inside)
// also from the side. The same for the points rounded to float32 model coordinates, the way they were sent before the origin.
struct Deviation {
    double worst = 0.0;
    double worstAsFloat32 = 0.0;
};
double offSurface(const Cylinder& c, double x, double y, double z) {
    const double cap = std::min(std::abs(z - c.z0), std::abs(z - (c.z0 + c.height)));
    const double side = std::abs(std::hypot(x - c.cx, y - c.cy) - c.radius);
    if (side < 0.5) return cap < 0.5 ? std::max(side, cap) : side;  // the rim, or the side between the rims
    return cap;                                                      // inside a cap
}
Deviation deviationOf(const Cylinder& c, const std::vector<double>& xyz) {
    Deviation d;
    for (std::size_t k = 0; k + 2 < xyz.size(); k += 3) {
        const double x = xyz[k], y = xyz[k + 1], z = xyz[k + 2];
        d.worst = std::max(d.worst, offSurface(c, x, y, z));
        d.worstAsFloat32 = std::max(d.worstAsFloat32, offSurface(c, static_cast<float>(x), static_cast<float>(y), static_cast<float>(z)));
    }
    return d;
}

model::BodyShape namedShape(const TopoDS_Shape& shape) {
    model::BodyShape body;
    body.shape = shape;
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faces, edges;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    for (int i = 1; i <= faces.Extent(); ++i) body.faces.push_back({"face" + std::to_string(i), faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) body.edges.push_back({"edge" + std::to_string(i), edges(i)});
    return body;
}

TopoDS_Shape cylinderShape(const Cylinder& c) {
    return BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(c.cx, c.cy, c.z0), gp_Dir(0, 0, 1)), c.radius, c.height).Shape();
}

// 1 um: what the far meshes must keep at least. What they do keep is far finer (the asserts below say how much).
constexpr double kMicrometre = 1e-3;

} // namespace

TEST_CASE("local origin: zero near the model origin, otherwise the bounding box centre rounded to a whole mm") {
    const double free = protocol::kLocalOriginFreeMm;
    CHECK(model::localOriginAxis(-10.0, 10.0) == 0.0);
    CHECK(model::localOriginAxis(-free, free) == 0.0);
    CHECK(model::localOriginAxis(0.0, free + 1.0) == std::round(0.5 * (free + 1.0)));
    CHECK(model::localOriginAxis(4999990.25, 5000010.75) == 5000001.0);
    CHECK(model::localOriginAxis(-500000.0, -499950.0) == -499975.0);
    // Each axis for itself: a part far out along x keeps a zero origin in y and z.
    model::LocalPoints p;
    p.add(500000.0, 1.0, -2.0);
    p.add(500100.0, 3.0, 4.0);
    const protocol::Vec3 o = p.origin();
    CHECK(o.x == 500050.0);
    CHECK(o.y == 0.0);
    CHECK(o.z == 0.0);
    // Empty buffers have the zero vector.
    const protocol::Vec3 none = model::LocalPoints{}.origin();
    CHECK((none.x == 0.0 && none.y == 0.0 && none.z == 0.0));
    // One origin for two buffers comes from the points of both.
    model::LocalPoints q;
    q.add(500200.0, 0.0, 0.0);
    CHECK(model::LocalPoints::originOf({&p, &q}).x == 500100.0);
    // Every value is (point - origin) rounded once.
    const std::vector<float> local = p.relativeTo(o);
    REQUIRE(local.size() == 6);
    CHECK(local[0] == -50.0f);
    CHECK(local[3] == 50.0f);
    CHECK(local[5] == 4.0f);
}

TEST_CASE("local origin: the mesh of a body far from the model origin keeps its points to well below 1 um") {
    // 500 000 mm is the model extent (maxModelExtentMm); 5 000 000 mm is beyond what a document may hold, but meshBody itself has no limit,
    // and it is where float32 model coordinates had become coarser than half a millimetre.
    for (const double far : {500000.0 - 100.0, 5000000.0}) {
        CAPTURE(far);
        const Cylinder c{far, -far, far / 10.0, 40.0, 30.0};
        const model::MeshedBody m = model::meshBody(namedShape(cylinderShape(c)), "b1", "f1", "key", model::DisplayAccuracy::Normal);
        const protocol::Vec3& origin = m.info.mesh.origin;
        // The centre of the bounding box (from the mesh points), rounded to a whole mm.
        CHECK(origin.x == far);
        CHECK(origin.y == -far);
        CHECK(origin.z == std::round(far / 10.0 + 15.0));
        const std::vector<double> positions = modelCoordinates(readBuffer<float>(m.block, m.info.mesh.positions), origin);
        const std::vector<double> edgePoints = modelCoordinates(readBuffer<float>(m.block, m.info.mesh.edgePoints), origin);
        REQUIRE(positions.size() == static_cast<std::size_t>(3 * m.info.mesh.vertexCount));
        REQUIRE(edgePoints.size() == static_cast<std::size_t>(3 * m.info.mesh.edgePointCount));
        REQUIRE(m.info.mesh.edgePointCount > 0);
        const Deviation onMesh = deviationOf(c, positions);
        const Deviation onEdges = deviationOf(c, edgePoints);
        MESSAGE("far " << far << " mm: mesh points off the surface " << onMesh.worst << " mm (float32 model coordinates: " << onMesh.worstAsFloat32
                       << " mm), edge points " << onEdges.worst << " mm (" << onEdges.worstAsFloat32 << " mm)");
        // The local values are at most about 40 mm, so a float32 keeps them to 2^-19 mm and better; the triangulation nodes themselves lie on
        // the surface to the rounding of 64-bit floats.
        CHECK(onMesh.worst < 1e-5);
        CHECK(onEdges.worst < 1e-5);
        CHECK(onMesh.worst < kMicrometre);
        // Without the origin the same points would be off by up to half a float32 step of the model coordinate.
        CHECK(onMesh.worstAsFloat32 > 100.0 * kMicrometre * (far > 1e6 ? 1.0 : 0.05));
    }
}

TEST_CASE("local origin: a body near the model origin is sent as before, float32 model coordinates with the zero origin") {
    const Cylinder c{100.0, -200.0, 0.0, 40.0, 30.0};
    const model::MeshedBody m = model::meshBody(namedShape(cylinderShape(c)), "b1", "f1", "key", model::DisplayAccuracy::Normal);
    CHECK(m.info.mesh.origin.x == 0.0);
    CHECK(m.info.mesh.origin.y == 0.0);
    CHECK(m.info.mesh.origin.z == 0.0);
    const std::vector<float> positions = readBuffer<float>(m.block, m.info.mesh.positions);
    const Deviation d = deviationOf(c, modelCoordinates(positions, m.info.mesh.origin));
    CHECK(d.worst == d.worstAsFloat32);
}

TEST_CASE("local origin: model.sync, analysis mesh, comb and isocurves of a body at the edge of the model extent") {
    // A disc of radius 25 around (499 000, -499 000), 10 high: its points reach 499 025 mm, within maxModelExtentMm.
    const double far = 499000.0;
    const Cylinder c{far, -far, 0.0, 25.0, 10.0};
    const Json doc = document(Json::array({sketchStep("f1", disc("1", far, -far, 25.0)), profileExtrude("f2", "f1", "c1", 10.0, "newBody", "b1")}),
                              Json::array({body("b1", "f2")}));
    InspectClient client;
    const Reply r = client.sync(doc);
    REQUIRE(r.header["type"] == "modelResult");
    REQUIRE(hasBody(r, "b1"));
    const Json& b = bodyResult(r, "b1");
    const protocol::BodyMesh mesh = parsed<protocol::BodyMesh>(b["mesh"]);
    CHECK(mesh.origin.x == far);
    CHECK(mesh.origin.y == -far);
    CHECK(mesh.origin.z == 0.0);  // the body stays within localOriginFreeMm in z
    const Deviation onMesh = deviationOf(c, modelCoordinates(readBuffer<float>(r.payload, mesh.positions), mesh.origin));
    const Deviation onEdges = deviationOf(c, modelCoordinates(readBuffer<float>(r.payload, mesh.edgePoints), mesh.origin));
    MESSAGE("model.sync at 499 000 mm: mesh " << onMesh.worst << " mm (float32 model coordinates " << onMesh.worstAsFloat32 << " mm), edges " << onEdges.worst << " mm");
    CHECK(onMesh.worst < 1e-5);
    CHECK(onEdges.worst < 1e-5);
    CHECK(onMesh.worstAsFloat32 > 5.0 * kMicrometre);

    // Zebra and curvature map: the analysis mesh has an origin of its own (from its own points).
    const Reply curvature = client.call(Json{{"type", "analysis.surfaceCurvature"}, {"body", "b1"}, {"accuracy", "fine"}});
    REQUIRE(curvature.header["type"] == "surfaceCurvatureResult");
    const auto analysis = parsed<protocol::CurvatureMesh>(curvature.header["mesh"]);
    CHECK(analysis.origin.x == far);
    CHECK(analysis.origin.y == -far);
    const Deviation onAnalysis = deviationOf(c, modelCoordinates(readBuffer<float>(curvature.payload, analysis.positions), analysis.origin));
    CHECK(onAnalysis.worst < 1e-5);

    // The comb of the top rim: points on the circle.
    std::string rim;
    for (const Json& e : b["edges"])
        if (e.value("curve", "") == "circle" && rim.empty()) rim = e["name"].get<std::string>();
    REQUIRE_FALSE(rim.empty());
    const Reply comb = client.call(Json{{"type", "analysis.edgeComb"}, {"edges", Json::array({{{"body", "b1"}, {"edge", rim}}})}, {"teeth", 64}});
    REQUIRE(comb.header["type"] == "edgeCombResult");
    const auto samples = parsed<protocol::CombSamples>(comb.header["samples"]);
    CHECK(samples.origin.x == far);
    const Deviation onComb = deviationOf(c, modelCoordinates(readBuffer<float>(comb.payload, samples.points), samples.origin));
    CHECK(onComb.worst < 1e-5);

    // Isocurves lie on the faces.
    const Reply iso = client.call(Json{{"type", "analysis.isocurves"}, {"body", "b1"}, {"count", 4}});
    REQUIRE(iso.header["type"] == "isocurvesResult");
    const auto lines = parsed<protocol::IsocurveLines>(iso.header["lines"]);
    CHECK(lines.origin.x == far);
    const std::vector<double> isoPoints = modelCoordinates(readBuffer<float>(iso.payload, lines.points), lines.origin);
    REQUIRE_FALSE(isoPoints.empty());
    CHECK(deviationOf(c, isoPoints).worst < 1e-5);
}

TEST_CASE("local origin: a mesh body far from the model origin") {
    mesh::TriangleMesh m;
    const double at = 450000.0;
    for (int i = 0; i < 8; ++i) m.points.push_back({at + (i & 1 ? 10.0 : 0.0) + 0.001, (i & 2 ? 10.0 : 0.0), -at + (i & 4 ? 10.0 : 0.0) - 0.001});
    m.triangles = {{0, 2, 1}, {1, 2, 3}, {4, 5, 6}, {5, 7, 6}, {0, 1, 4}, {1, 5, 4}, {2, 6, 3}, {3, 6, 7}, {0, 4, 2}, {2, 4, 6}, {1, 3, 5}, {3, 7, 5}};
    m.closed = true;
    const model::MeshedBody body = mesh::describeMeshBody(m, "b1", "f1", "key", [] { return false; });
    CHECK(body.info.mesh.origin.x == 450005.0);
    CHECK(body.info.mesh.origin.y == 0.0);
    CHECK(body.info.mesh.origin.z == -449995.0);
    const std::vector<double> xyz = modelCoordinates(readBuffer<float>(body.block, body.info.mesh.positions), body.info.mesh.origin);
    // The corners keep their thousandth of a mm, which float32 model coordinates at 450 000 mm (steps of 1/32 mm) would lose.
    for (std::size_t k = 0; k + 2 < xyz.size(); k += 3) {
        const double fx = xyz[k] - at - 0.001, fz = xyz[k + 2] + at + 0.001;
        CHECK(std::min(std::abs(fx), std::abs(fx - 10.0)) < 1e-6);
        CHECK(std::min(std::abs(fz), std::abs(fz - 10.0)) < 1e-6);
    }
}
