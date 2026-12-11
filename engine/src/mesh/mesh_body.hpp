// A body made of the triangles of a mesh file, as the reply of model.sync describes it, and its volume, centre and inertia.
#pragma once

#include "core/errors.hpp"
#include "mesh/mesh_data.hpp"
#include "model/geometry.hpp"

#include <array>
#include <optional>
#include <string>

namespace hc::mesh {

// Volume, centre of mass and inertia of a closed mesh at density 1, exact for its triangles (the sum over the tetrahedra between each
// triangle and one common point).
struct MeshMass {
    double volume = 0.0;  // mm^3, positive also for a mesh whose triangles all face inwards
    Point center{};       // mm
    // About the centre, along the model axes: xx, yy, zz, xy, xz, yz with the signs of the inertia tensor (xy is minus the integral of
    // x y), mm^5.
    std::array<double, 6> inertia{};
};
// Nothing for a mesh that is not closed or encloses no volume.
std::optional<MeshMass> massOf(const TriangleMesh& mesh);

double areaOf(const TriangleMesh& mesh);

// Whether the triangles of a closed mesh face inwards as a whole (files with the other winding). Never for a mesh that is not closed.
bool facesInwards(const TriangleMesh& mesh);

// The body of the reply: kind "mesh", one face "<step>:mesh" (surface other, no plane) with every triangle, flat normals (each triangle
// has its own three corners), no edges and no vertices. Volume and mass are those of the closed surface; a mesh that is not closed has
// the volume 0 and no mass.
model::MeshedBody describeMeshBody(const TriangleMesh& mesh, const std::string& bodyId, const std::string& featureId, const std::string& meshKey,
                                   const CancelCheck& cancelled = {});

} // namespace hc::mesh
