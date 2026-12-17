// Meshes the bodies of a rebuild (meshBody), those that have nothing in common on several threads at once.
//
// Every body gets the same mesh, to the last byte, as when they are meshed one after the other: the mesher writes the triangles into the
// faces and edges and takes over what it finds there, so bodies that share a face or an edge (copies of a pattern, moved bodies) stay on one
// thread, in their order. Everything else is only read.
#pragma once

#include "core/errors.hpp"
#include "model/geometry.hpp"

#include <cstddef>
#include <functional>
#include <string>
#include <vector>

namespace hc::model {

struct BodyToMesh {
    const BodyShape* body = nullptr;  // a body of the kernel or one made of triangles (BodyShape::mesh)
    std::string bodyId;
    std::string stepId;  // the step whose result it is
    std::string meshKey;
};

// The time the calling thread spent, split by the shares the meshes and their answers had in the work of all threads.
struct MeshTimes {
    double meshMs = 0.0;
    double encodeMs = 0.0;
};

// store(i, mesh) is called for every finished body, starting(done) before a piece of work starts, done: how many are finished; both, and
// `cancelled`, only on the calling thread. Throws what meshBody throws, of several failures the one of the first body; the bodies that were
// finished are stored before, the others' shapes are as they were.
MeshTimes meshBodies(const std::vector<BodyToMesh>& bodies, DisplayAccuracy accuracy, const CancelCheck& cancelled,
                     const std::function<void(std::size_t i, MeshedBody mesh)>& store, const std::function<void(std::size_t done)>& starting);

} // namespace hc::model
