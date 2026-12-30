// The scene of a picture as the picture program holds it: its own copy of everything the message "scene" brought, checked completely, so the
// code that calculates (Renderer in renderer.hpp) can rely on every index and count. Metres, right-handed, Z up, the middle of the scene is 0.
#pragma once

#include "generated/render_protocol.hpp"

#include <cstdint>
#include <optional>
#include <span>
#include <vector>

namespace hc::render {

struct Mesh {
    std::vector<float> positions;            // x, y, z per point
    std::vector<float> normals;              // x, y, z per point
    std::vector<std::uint32_t> indices;      // three per triangle, counter-clockwise from outside, each below the number of points
    std::uint32_t look = 0;                  // surface of every triangle when triangleLooks is empty
    std::vector<std::uint32_t> triangleLooks;  // one per triangle or empty, each below Scene::looks.size()
    RenderVec3 origin{};                     // where the origin of the positions lies in the coordinates of the body (for textures)
};

// A decoded picture on a surface: raw pixels, the uppermost row first.
struct Texture {
    std::size_t width = 0;
    std::size_t height = 0;
    std::size_t channels = 0;                // 4: red, green, blue in sRGB and one unused; 1: a value
    std::vector<std::uint8_t> pixels;        // width * height * channels
};

// A decoded picture of everything around the scene.
struct Surroundings {
    std::size_t width = 0;
    std::size_t height = 0;
    std::vector<std::uint8_t> pixels;        // width * height * 4: red, green, blue, exponent (RenderSurroundings.pixels), the uppermost row first
    double rotation = 0;                     // degrees, as RenderSurroundings
    double strength = 1;
};

struct Scene {
    std::int64_t id = 0;
    std::vector<Mesh> meshes;
    std::vector<RenderInstance> instances;
    std::vector<RenderLook> looks;           // the textures they name are there and of the right kind
    std::vector<Texture> textures;
    RenderLight light;
    std::optional<Surroundings> surroundings;  // instead of the sky of the light
    RenderGround ground;
    RenderCamera camera;
    std::vector<RenderOwnLamp> lamps;        // of the user
    std::optional<double> radius;            // of the ball the bodies stay in, in every picture
};

// Copies the scene out of the message and its payload. Throws ProtocolError when the counts, the buffers and the indices do not fit together
// or a number in a buffer is not finite or beyond maxRenderExtent, and std::bad_alloc.
Scene readScene(const SceneMessage& message, std::span<const std::uint8_t> payload);

// Checks places, a camera and the lamps of the user, those of a scene or of one picture. `path`: what they belong to ("scene" or "render"). Throws ProtocolError.
void checkInstances(std::span<const RenderInstance> instances, std::size_t meshes, const std::string& path);
void checkCamera(const RenderCamera& camera, const std::string& path);
void checkOwnLamps(std::span<const RenderOwnLamp> lamps, const std::string& path);

// Checks what the limits of single fields cannot: the number of pixels. Throws ProtocolError.
void checkSize(const RenderSize& size, const std::string& path);

} // namespace hc::render
