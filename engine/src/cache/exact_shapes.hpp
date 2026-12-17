// Shapes as bytes and back, to the last bit: what is built on a shape that was read is the same as what is built on the one that was written.
//
// The kernel's binary format keeps the sharing of parts, the triangles and nearly every number, but its reader normalises directions and takes
// places apart and puts them together again, which changes their last digits. Those numbers are written once more as they are in memory and
// put back after reading. The layout of the kernel's own types goes into these bytes, so only the engine build that wrote them may read them
// (cache/step_memory.hpp checks that).
#pragma once

#include "cache/bytes.hpp"

#include <TopoDS_Shape.hxx>

#include <cstdint>
#include <span>
#include <vector>

namespace hc::cache {

// The shapes with everything in them, their triangles and normals too; parts they share are written once and shared again when they are read.
// Throws Standard_Failure when the kernel cannot write them. No shape may be null.
void writeShapes(const std::vector<TopoDS_Shape>& shapes, Writer& out);

// The shapes writeShapes wrote, in the same order. Throws Damaged, Standard_Failure or another std::exception when the bytes hold something
// else; damaged bytes can also make the kernel read outside its memory, so the caller runs this under exchange::runGuarded.
std::vector<TopoDS_Shape> readShapes(Reader& in);

} // namespace hc::cache
