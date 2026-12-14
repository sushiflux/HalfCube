// Reads mesh files: STL (binary and as text), OBJ and 3MF. The files come from anywhere, so the readers trust nothing in them: every count is
// checked against the length of the file before memory is taken for it, every index before it is used, and the memory and time a file
// can cost are bounded by its length and by maxMeshTriangles. What cannot be read is EngineError(mesh_unreadable) with the reason of the
// protocol and a message that names the place; too many triangles are limit_exceeded (meshTriangles).
#pragma once

#include "core/errors.hpp"
#include "mesh/mesh_data.hpp"

#include <cstdint>
#include <span>
#include <string>

namespace hc::mesh {

struct ReadLimits {
    std::uint64_t maxTriangles;

    // The limit of the protocol.
    static ReadLimits standard();
};

// format: "stl", "obj" or "3mf" (the enum of the protocol). A 3MF file gives a mesh with parts (TriangleMesh::parts), converted to mm. The mesh has the units and the place of the file; its points are joined where they
// are exactly the same, in the order the triangles first use them, and points no triangle uses are left out.
TriangleMesh readMesh(const std::string& format, std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled);

} // namespace hc::mesh
