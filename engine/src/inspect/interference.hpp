// The shape two bodies share, as the answer of inspect.interference shows it. The command (interference.cpp) calls this for every pair that
// shares a volume; the function is here so a test can hand it any shape.
#pragma once

#include "generated/protocol.hpp"
#include "kernel/interrupt.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Shape.hxx>

#include <cstdint>
#include <string>
#include <vector>

namespace hc::inspect::overlap {

struct Shown {
    // Why the shape cannot be shown ("the kernel ..."); empty: it can, and the rest is filled.
    std::string failure;
    protocol::BoundingBox bbox;     // of the shape itself, not of its mesh, which sits inside a curved face by up to the deflection
    protocol::Vec3 origin;          // what positions are relative to (InspectMesh.origin)
    std::vector<float> positions;   // x y z per vertex, relative to origin
    std::vector<float> normals;     // unit normals, out of the material
    std::vector<std::uint32_t> indices;  // three per triangle, counter-clockwise seen from outside
};

// The box and the mesh of a shape at the display accuracy. The shape is left as it is. A face the mesher leaves without triangles is a
// failure when its area is a visible part of the whole (a hair-thin face beside large ones is not missed). Stops with
// EngineError(cancelled) "<what> was cancelled.".
Shown show(const TopoDS_Shape& shape, model::DisplayAccuracy accuracy, kernel::Interrupt& interrupt, const std::string& what);

} // namespace hc::inspect::overlap
