// Which part of a triangle mesh can be seen along a direction, with the border where it really runs.
//
// The covered part of a triangle is the shadow the covering surfaces throw on it against the direction. Inside a triangle the answer can
// change only along the shadow of the rims of those surfaces (the edges where they end, as seen along the direction) and along the lines
// where one of them passes through the triangle. So the triangles are cut along exactly these lines, and one ray decides for each piece. An
// obstacle that covers no corner of a triangle, or is smaller than any triangle, is therefore found like every other.
//
// The pieces fit together: a point that cuts an edge belongs to the triangles on both sides of it, so the picture has no gaps.
#pragma once

#include "core/errors.hpp"
#include "model/geometry.hpp"

#include <gp_XYZ.hxx>

#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace hc::inspect {

using Corners = std::array<std::uint32_t, 3>;

// The triangles of the body that is looked at, all its faces. Neighbouring faces share their points, but not their vertices (each has its own
// normals).
struct SightMesh {
    std::vector<gp_XYZ> points;              // each place once, mm
    std::vector<std::uint32_t> vertexPoint;  // the place of each vertex
    std::vector<gp_XYZ> vertexNormal;        // the unit normal of the surface at each vertex, out of the material
    std::vector<Corners> triangles;          // vertices, counter-clockwise seen from outside
    std::vector<std::uint32_t> triangleFace;
};

// The triangles of another body. Solid: they bound material and are counter-clockwise seen from outside; otherwise any surface.
struct Obstacle {
    std::vector<gp_XYZ> points;
    std::vector<Corners> triangles;
    bool solid = true;
};

struct SightSettings {
    gp_XYZ direction;                                  // unit vector, from the body towards where it is looked at from
    std::vector<std::uint8_t> askedFaces;              // by face number: 1 = wanted in the answer (the others only cover)
    model::MeshQuality obstacleQuality{0.05, 20.0};    // what the solid obstacles were meshed with
    std::size_t maxCuts = 500000;                      // beyond it everything is cut again with a larger tolerance
};

struct SightAnswer {
    // The asked faces, cut where the answer changes. Every triangle is free or covered as a whole: its three vertices carry the same value.
    protocol::Vec3 origin;                  // what positions are relative to (AccessibilityMesh.origin)
    std::vector<float> positions, normals;  // x y z per vertex, positions relative to origin
    std::vector<std::uint32_t> indices;
    std::vector<std::uint8_t> free;         // per vertex
    double freeArea = 0.0, coveredArea = 0.0;
    // How far the cutting may have moved a border, seen along the direction (mm); what the meshes themselves are off comes on top.
    double tolerance = 0.0;
    std::size_t cuts = 0;
};

// Joins points closer than `tolerance`. `points` is shortened to the places that are left; the answer says which of them each point became.
std::vector<std::uint32_t> joinPoints(std::vector<gp_XYZ>& points, double tolerance);

// Stops with EngineError(cancelled) "<what> was cancelled.".
SightAnswer lookAlong(const SightMesh& mesh, const std::vector<Obstacle>& obstacles, const SightSettings& settings, const CancelCheck& cancelled, const std::string& what);

} // namespace hc::inspect
