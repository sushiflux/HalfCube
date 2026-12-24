#include "render/scene.hpp"

#include <bit>
#include <cmath>
#include <cstring>
#include <string>

namespace hc::render {

static_assert(std::endian::native == std::endian::little, "payload buffers are little-endian");

namespace {

template <class T>
std::vector<T> copyOf(const RenderBuffer& b, std::span<const std::uint8_t> payload, std::int64_t count, const std::string& path) {
    if (b.byteLength != count * static_cast<std::int64_t>(sizeof(T)))
        throw ProtocolError(path, "has " + std::to_string(b.byteLength) + " bytes instead of " + std::to_string(count * static_cast<std::int64_t>(sizeof(T))));
    if (static_cast<std::uint64_t>(b.offset) + static_cast<std::uint64_t>(b.byteLength) > payload.size()) throw ProtocolError(path, "does not lie in the payload");
    std::vector<T> out(static_cast<std::size_t>(count));
    if (count > 0) std::memcpy(out.data(), payload.data() + b.offset, static_cast<std::size_t>(b.byteLength));
    return out;
}

void checkNumbers(const std::vector<float>& values, float limit, const std::string& path) {
    for (const float v : values)
        if (!(std::abs(v) <= limit)) throw ProtocolError(path, "holds a number that is not finite or too large");  // also not a number
}

void checkIndices(const std::vector<std::uint32_t>& values, std::size_t count, const std::string& path) {
    for (const std::uint32_t v : values)
        if (v >= count) throw ProtocolError(path, "names entry " + std::to_string(v) + " of " + std::to_string(count));
}

void checkUnit(const RenderVec3& v, const std::string& path) {
    if (std::abs(v.x * v.x + v.y * v.y + v.z * v.z - 1.0) > 1e-3) throw ProtocolError(path, "is no unit vector");
}

void checkSquare(const RenderVec3& a, const RenderVec3& b, const std::string& path) {
    if (std::abs(a.x * b.x + a.y * b.y + a.z * b.z) > 1e-3) throw ProtocolError(path, "is not square to the other direction");
}

} // namespace

void checkSize(const RenderSize& size, const std::string& path) {
    if (size.width * size.height > kMaxRenderPixels)
        throw ProtocolError(path, "has " + std::to_string(size.width * size.height) + " pixels, allowed are " + std::to_string(kMaxRenderPixels));
}

Scene readScene(const SceneMessage& m, std::span<const std::uint8_t> payload) {
    // The sums first, before anything is copied.
    std::int64_t vertices = 0, triangles = 0;
    for (const RenderMesh& mesh : m.meshes) {
        vertices += mesh.vertexCount;
        triangles += mesh.triangleCount;
    }
    if (vertices > kMaxRenderVertices) throw ProtocolError("scene.meshes", "have " + std::to_string(vertices) + " points together, allowed are " + std::to_string(kMaxRenderVertices));
    if (triangles > kMaxRenderTriangles) throw ProtocolError("scene.meshes", "have " + std::to_string(triangles) + " triangles together, allowed are " + std::to_string(kMaxRenderTriangles));

    Scene out;
    out.id = m.scene;
    out.meshes.reserve(m.meshes.size());
    for (std::size_t i = 0; i < m.meshes.size(); ++i) {
        const RenderMesh& in = m.meshes[i];
        const std::string path = "scene.meshes[" + std::to_string(i) + "]";
        Mesh mesh;
        mesh.positions = copyOf<float>(in.positions, payload, in.vertexCount * 3, path + ".positions");
        mesh.normals = copyOf<float>(in.normals, payload, in.vertexCount * 3, path + ".normals");
        mesh.indices = copyOf<std::uint32_t>(in.indices, payload, in.triangleCount * 3, path + ".indices");
        checkNumbers(mesh.positions, static_cast<float>(kMaxRenderExtent), path + ".positions");
        checkNumbers(mesh.normals, 1.01F, path + ".normals");
        checkIndices(mesh.indices, static_cast<std::size_t>(in.vertexCount), path + ".indices");
        if (static_cast<std::size_t>(in.look) >= m.looks.size()) throw ProtocolError(path + ".look", "names no look");
        mesh.look = static_cast<std::uint32_t>(in.look);
        if (in.triangleLooks) {
            mesh.triangleLooks = copyOf<std::uint32_t>(*in.triangleLooks, payload, in.triangleCount, path + ".triangleLooks");
            checkIndices(mesh.triangleLooks, m.looks.size(), path + ".triangleLooks");
        }
        out.meshes.push_back(std::move(mesh));
    }
    for (std::size_t i = 0; i < m.instances.size(); ++i) {
        const RenderInstance& in = m.instances[i];
        const std::string path = "scene.instances[" + std::to_string(i) + "]";
        if (static_cast<std::size_t>(in.mesh) >= m.meshes.size()) throw ProtocolError(path + ".mesh", "names no mesh");
        // The columns of the turn: unit vectors, square to each other, not mirrored.
        const auto& t = in.matrix;
        const RenderVec3 x{t[0], t[4], t[8]}, y{t[1], t[5], t[9]}, z{t[2], t[6], t[10]};
        checkUnit(x, path + ".matrix");
        checkUnit(y, path + ".matrix");
        checkUnit(z, path + ".matrix");
        checkSquare(x, y, path + ".matrix");
        const double turned = (x.y * y.z - x.z * y.y) * z.x + (x.z * y.x - x.x * y.z) * z.y + (x.x * y.y - x.y * y.x) * z.z;
        if (std::abs(turned - 1.0) > 1e-2) throw ProtocolError(path + ".matrix", "is no turn");
    }
    out.instances = m.instances;
    out.looks = m.looks;
    for (std::size_t i = 0; i < m.light.lamps.size(); ++i) {
        const std::string path = "scene.light.lamps[" + std::to_string(i) + "]";
        checkUnit(m.light.lamps[i].right, path + ".right");
        checkUnit(m.light.lamps[i].up, path + ".up");
        checkSquare(m.light.lamps[i].right, m.light.lamps[i].up, path + ".up");
    }
    out.light = m.light;
    out.ground = m.ground;
    checkUnit(m.camera.forward, "scene.camera.forward");
    checkUnit(m.camera.up, "scene.camera.up");
    checkSquare(m.camera.forward, m.camera.up, "scene.camera.up");
    if (m.camera.far <= m.camera.near) throw ProtocolError("scene.camera.far", "is not beyond near");
    out.camera = m.camera;
    return out;
}

} // namespace hc::render
