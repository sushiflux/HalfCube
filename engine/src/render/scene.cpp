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

void checkInstances(std::span<const RenderInstance> instances, std::size_t meshes, const std::string& path) {
    for (std::size_t i = 0; i < instances.size(); ++i) {
        const RenderInstance& in = instances[i];
        const std::string here = path + ".instances[" + std::to_string(i) + "]";
        if (static_cast<std::size_t>(in.mesh) >= meshes) throw ProtocolError(here + ".mesh", "names no mesh");
        // The columns of the turn: unit vectors, square to each other, not mirrored.
        const auto& t = in.matrix;
        const RenderVec3 x{t[0], t[4], t[8]}, y{t[1], t[5], t[9]}, z{t[2], t[6], t[10]};
        checkUnit(x, here + ".matrix");
        checkUnit(y, here + ".matrix");
        checkUnit(z, here + ".matrix");
        checkSquare(x, y, here + ".matrix");
        const double turned = (x.y * y.z - x.z * y.y) * z.x + (x.z * y.x - x.x * y.z) * z.y + (x.x * y.y - x.y * y.x) * z.z;
        if (std::abs(turned - 1.0) > 1e-2) throw ProtocolError(here + ".matrix", "is no turn");
    }
}

void checkCamera(const RenderCamera& camera, const std::string& path) {
    checkUnit(camera.forward, path + ".camera.forward");
    checkUnit(camera.up, path + ".camera.up");
    checkSquare(camera.forward, camera.up, path + ".camera.up");
    if (camera.far <= camera.near) throw ProtocolError(path + ".camera.far", "is not beyond near");
}

void checkOwnLamps(std::span<const RenderOwnLamp> lamps, const std::string& path) {
    for (std::size_t i = 0; i < lamps.size(); ++i) {
        const std::string here = path + ".lamps[" + std::to_string(i) + "]";
        checkUnit(lamps[i].right, here + ".right");
        checkUnit(lamps[i].up, here + ".up");
        checkSquare(lamps[i].right, lamps[i].up, here + ".up");
        if ((lamps[i].kind == "spot") != lamps[i].angle.has_value()) throw ProtocolError(here + ".angle", "belongs to a spot and to nothing else");
    }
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

    std::int64_t pixels = 0;
    for (const RenderTexture& t : m.textures) pixels += t.width * t.height;
    if (pixels > kMaxRenderTexturePixels) throw ProtocolError("scene.textures", "have " + std::to_string(pixels) + " pixels together, allowed are " + std::to_string(kMaxRenderTexturePixels));

    Scene out;
    out.id = m.scene;
    out.textures.reserve(m.textures.size());
    for (std::size_t i = 0; i < m.textures.size(); ++i) {
        const RenderTexture& in = m.textures[i];
        Texture texture{static_cast<std::size_t>(in.width), static_cast<std::size_t>(in.height), in.kind == "color" ? std::size_t{4} : std::size_t{1}, {}};
        texture.pixels = copyOf<std::uint8_t>(in.pixels, payload, in.width * in.height * static_cast<std::int64_t>(texture.channels), "scene.textures[" + std::to_string(i) + "].pixels");
        out.textures.push_back(std::move(texture));
    }
    for (std::size_t i = 0; i < m.looks.size(); ++i) {
        const auto& surface = m.looks[i].surface;
        if (!surface) continue;
        const auto check = [&](const std::optional<std::int64_t>& index, std::size_t channels, const char* name) {
            if (index && (static_cast<std::size_t>(*index) >= out.textures.size() || out.textures[static_cast<std::size_t>(*index)].channels != channels))
                throw ProtocolError("scene.looks[" + std::to_string(i) + "].surface." + name, "names no texture of the right kind");
        };
        check(surface->color, 4, "color");
        check(surface->roughness, 1, "roughness");
        check(surface->height, 1, "height");
    }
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
        if (in.origin) mesh.origin = *in.origin;
        out.meshes.push_back(std::move(mesh));
    }
    checkInstances(m.instances, m.meshes.size(), "scene");
    out.instances = m.instances;
    out.looks = m.looks;
    for (std::size_t i = 0; i < m.light.lamps.size(); ++i) {
        const std::string path = "scene.light.lamps[" + std::to_string(i) + "]";
        checkUnit(m.light.lamps[i].right, path + ".right");
        checkUnit(m.light.lamps[i].up, path + ".up");
        checkSquare(m.light.lamps[i].right, m.light.lamps[i].up, path + ".up");
    }
    out.light = m.light;
    if (m.light.surroundings) {
        const RenderSurroundings& in = *m.light.surroundings;
        Surroundings own{static_cast<std::size_t>(in.width), static_cast<std::size_t>(in.height), {}, in.rotation, in.strength};
        own.pixels = copyOf<std::uint8_t>(in.pixels, payload, in.width * in.height * 4, "scene.light.surroundings.pixels");
        for (std::size_t i = 3; i < own.pixels.size(); i += 4)
            if (own.pixels[i] > kMaxRenderSurroundingsExponent) throw ProtocolError("scene.light.surroundings.pixels", "holds a light that is too bright");
        out.surroundings = std::move(own);
    }
    out.ground = m.ground;
    checkCamera(m.camera, "scene");
    out.camera = m.camera;
    if (m.lamps) {
        checkOwnLamps(*m.lamps, "scene");
        out.lamps = *m.lamps;
    }
    out.radius = m.radius;
    return out;
}

} // namespace hc::render
