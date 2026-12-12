#include "mesh/mesh_body.hpp"

#include "model/local_points.hpp"
#include "model/payload.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <limits>
#include <utility>
#include <vector>

namespace hc::mesh {

namespace {

// How many triangles are worked through between two looks at the cancel check.
constexpr std::size_t kCancelStride = 65536;

Point minus(const Point& a, const Point& b) { return {a[0] - b[0], a[1] - b[1], a[2] - b[2]}; }
Point cross(const Point& a, const Point& b) { return {a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]}; }
double dot(const Point& a, const Point& b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

// The corners of the box around the points; both 0 for a mesh without points.
std::pair<Point, Point> boxOf(const TriangleMesh& mesh) {
    if (mesh.points.empty()) return {};
    constexpr double kFar = std::numeric_limits<double>::infinity();
    Point lo{kFar, kFar, kFar}, hi{-kFar, -kFar, -kFar};
    for (const Point& p : mesh.points)
        for (std::size_t i = 0; i < 3; ++i) {
            lo[i] = std::min(lo[i], p[i]);
            hi[i] = std::max(hi[i], p[i]);
        }
    return {lo, hi};
}

} // namespace

std::optional<MeshMass> massOf(const TriangleMesh& mesh) {
    if (!mesh.closed || mesh.triangles.empty()) return std::nullopt;
    // The common point lies in the middle of the box, so the sums stay of the size of the mesh wherever it stands.
    const auto [lo, hi] = boxOf(mesh);
    const Point from{0.5 * (lo[0] + hi[0]), 0.5 * (lo[1] + hi[1]), 0.5 * (lo[2] + hi[2])};
    double volume6 = 0.0;                // 6 times the volume
    Point first{};                       // 24 times the integral of x, y, z
    std::array<std::array<double, 3>, 3> second{};  // 120 times the integral of x_i x_j
    for (const Triangle& t : mesh.triangles) {
        const std::array<Point, 3> c{minus(mesh.points[t[0]], from), minus(mesh.points[t[1]], from), minus(mesh.points[t[2]], from)};
        const double det = dot(c[0], cross(c[1], c[2]));
        volume6 += det;
        const Point sum{c[0][0] + c[1][0] + c[2][0], c[0][1] + c[1][1] + c[2][1], c[0][2] + c[1][2] + c[2][2]};
        for (std::size_t i = 0; i < 3; ++i) {
            first[i] += det * sum[i];
            // The integral of x_i x_j over a tetrahedron with one corner at 0: det / 120 times (sum_i sum_j + the sum over the corners).
            for (std::size_t j = i; j < 3; ++j) second[i][j] += det * (sum[i] * sum[j] + c[0][i] * c[0][j] + c[1][i] * c[1][j] + c[2][i] * c[2][j]);
        }
    }
    // A mesh that faces inwards gives every sum with the opposite sign.
    const double sign = volume6 < 0.0 ? -1.0 : 1.0;
    MeshMass out;
    out.volume = sign * volume6 / 6.0;
    if (!std::isfinite(out.volume) || !(out.volume > 0.0)) return std::nullopt;
    Point c{};
    for (std::size_t i = 0; i < 3; ++i) {
        c[i] = sign * first[i] / 24.0 / out.volume;
        out.center[i] = from[i] + c[i];
    }
    // The integrals about the centre (parallel axis theorem).
    const auto moment = [&](std::size_t i, std::size_t j) { return sign * second[i][j] / 120.0 - out.volume * c[i] * c[j]; };
    const double xx = moment(0, 0), yy = moment(1, 1), zz = moment(2, 2);
    out.inertia = {yy + zz, xx + zz, xx + yy, -moment(0, 1), -moment(0, 2), -moment(1, 2)};
    return out;
}

double areaOf(const TriangleMesh& mesh) {
    double twice = 0.0;
    for (const Triangle& t : mesh.triangles) {
        const Point n = cross(minus(mesh.points[t[1]], mesh.points[t[0]]), minus(mesh.points[t[2]], mesh.points[t[0]]));
        twice += std::sqrt(dot(n, n));
    }
    return 0.5 * twice;
}

bool facesInwards(const TriangleMesh& mesh) {
    if (!mesh.closed || mesh.triangles.empty()) return false;
    const Point from = mesh.points.front();
    double volume6 = 0.0;
    for (const Triangle& t : mesh.triangles)
        volume6 += dot(minus(mesh.points[t[0]], from), cross(minus(mesh.points[t[1]], from), minus(mesh.points[t[2]], from)));
    return volume6 < 0.0;
}

model::MeshedBody describeMeshBody(const TriangleMesh& mesh, const std::string& bodyId, const std::string& featureId, const std::string& meshKey,
                                   const CancelCheck& cancelled) {
    const auto t0 = std::chrono::steady_clock::now();
    const std::string what = "Showing the mesh body " + bodyId;
    throwIfCancelled(cancelled, what);
    const std::size_t count = mesh.triangles.size();
    // Positions relative to one origin near the mesh (BodyMesh.origin), collected in 64-bit floats.
    model::LocalPoints pos;
    std::vector<float> nrm;
    std::vector<std::uint32_t> idx;
    pos.reserve(count * 3);
    nrm.reserve(count * 9);
    idx.reserve(count * 3);
    for (std::size_t k = 0; k < count; ++k) {
        if (k % kCancelStride == 0) throwIfCancelled(cancelled, what);
        const Triangle& t = mesh.triangles[k];
        Point n = cross(minus(mesh.points[t[1]], mesh.points[t[0]]), minus(mesh.points[t[2]], mesh.points[t[0]]));
        const double length = std::sqrt(dot(n, n));
        // A triangle without an area has no normal; any unit vector will do, nothing of it is seen.
        n = length > 0.0 ? Point{n[0] / length, n[1] / length, n[2] / length} : Point{0.0, 0.0, 1.0};
        for (const std::uint32_t corner : t) {
            idx.push_back(static_cast<std::uint32_t>(pos.size()));
            const Point& p = mesh.points[corner];
            pos.add(p[0], p[1], p[2]);
            for (const double v : n) nrm.push_back(static_cast<float>(v));
        }
    }
    const std::vector<std::uint32_t> triangleFace(count, 0u);

    model::MeshedBody out;
    protocol::BodyResult& info = out.info;
    info.bodyId = bodyId;
    info.featureId = featureId;
    info.meshKey = meshKey;
    info.preview = false;
    info.kind = "mesh";
    protocol::BodyFace face;
    face.name = featureId + ":mesh";
    face.surface = "other";
    face.triangleStart = 0;
    face.triangleCount = static_cast<std::int64_t>(count);
    info.faces.push_back(std::move(face));
    info.vertices = std::vector<protocol::BodyVertex>{};

    model::PayloadWriter w;
    info.mesh.vertexCount = static_cast<std::int64_t>(pos.size());
    info.mesh.triangleCount = static_cast<std::int64_t>(count);
    info.mesh.edgePointCount = 0;
    info.mesh.origin = pos.origin();
    info.mesh.positions = w.add(pos.relativeTo(info.mesh.origin));
    info.mesh.normals = w.add(nrm);
    info.mesh.indices = w.add(idx);
    info.mesh.triangleFace = w.add(triangleFace);
    info.mesh.edgePoints = w.add(std::vector<float>{});
    out.block = std::move(w.bytes());

    info.area = areaOf(mesh);
    info.volume = 0.0;
    if (const std::optional<MeshMass> mass = massOf(mesh)) {
        info.volume = mass->volume;
        protocol::BodyMass m;
        m.center.x = mass->center[0];
        m.center.y = mass->center[1];
        m.center.z = mass->center[2];
        m.inertia.xx = mass->inertia[0];
        m.inertia.yy = mass->inertia[1];
        m.inertia.zz = mass->inertia[2];
        m.inertia.xy = mass->inertia[3];
        m.inertia.xz = mass->inertia[4];
        m.inertia.yz = mass->inertia[5];
        info.mass = m;
    }
    const auto [lo, hi] = boxOf(mesh);
    info.bbox.min.x = lo[0];
    info.bbox.min.y = lo[1];
    info.bbox.min.z = lo[2];
    info.bbox.max.x = hi[0];
    info.bbox.max.y = hi[1];
    info.bbox.max.z = hi[2];
    out.encodeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    return out;
}

} // namespace hc::mesh
