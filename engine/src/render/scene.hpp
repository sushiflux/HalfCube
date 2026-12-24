// The scene of a picture as the picture program holds it: its own copy of everything the message "scene" brought, checked completely, so the
// code that calculates (Renderer in renderer.hpp) can rely on every index and count. Metres, right-handed, Z up, the middle of the scene is 0.
#pragma once

#include "generated/render_protocol.hpp"

#include <cstdint>
#include <span>
#include <vector>

namespace hc::render {

struct Mesh {
    std::vector<float> positions;            // x, y, z per point
    std::vector<float> normals;              // x, y, z per point
    std::vector<std::uint32_t> indices;      // three per triangle, counter-clockwise from outside, each below the number of points
    std::uint32_t look = 0;                  // surface of every triangle when triangleLooks is empty
    std::vector<std::uint32_t> triangleLooks;  // one per triangle or empty, each below Scene::looks.size()
};

struct Scene {
    std::int64_t id = 0;
    std::vector<Mesh> meshes;
    std::vector<RenderInstance> instances;
    std::vector<RenderLook> looks;
    RenderLight light;
    RenderGround ground;
    RenderCamera camera;
};

// Copies the scene out of the message and its payload. Throws ProtocolError when the counts, the buffers and the indices do not fit together
// or a number in a buffer is not finite or beyond maxRenderExtent, and std::bad_alloc.
Scene readScene(const SceneMessage& message, std::span<const std::uint8_t> payload);

// Checks what the limits of single fields cannot: the number of pixels. Throws ProtocolError.
void checkSize(const RenderSize& size, const std::string& path);

} // namespace hc::render
