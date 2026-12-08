// The kernel side of the thicken step, without a document: faces of a body grown into a solid of a thickness,
// outward along their normals, inward, or half to each side. The body itself is not changed; the result is a tool body that the
// step makes a new body or joins, cuts or intersects (features/body_operation.hpp).
//
// How it is made, and why:
//   - The selected faces are put into a shell (they share the edges of the body, so they are already connected), the shell is
//     copied (the body's geometry is never touched) and offset with BRepOffset_MakeOffset in thickening mode. The join type is
//     intersection: where two selected faces meet at an angle the offset faces are mitered into a sharp edge. Measured 2026-12-03
//     on a plate with an edge, a hollow cylinder, a sphere cap and a face with a hole: the volume agrees with the formula to 1e-9
//     (the arc join rounds the corners, BRepOffsetAPI_MakeThickSolid's simple algorithm gives wrong volumes at an edge).
//   - That offset needs the border of the faces to cross every such edge squarely. Where it does not (the top and a side of a box whose
//     neighbouring vertical edge is rounded, of a slot), the solid is put together from pieces: features/thicken_pieces.hpp.
//   - It also needs the offset faces to keep their outline: an edge that shrinks to nothing, or a border that runs into a hole, is found
//     beforehand and refused (features/thicken_net.hpp).
//   - Faces that do not touch along an edge are separate groups, each thickened on its own; the tool body holds one solid per group. Solids
//     that grow into each other (top and bottom of a plate, each by more than half of it) are refused; solids that only touch are not.
//   - Both sides: the shell is first shifted by half the thickness against its normals (an offset shape), then thickened by the whole
//     thickness. Measured exact (a plate, an L, a sphere cap).
//   - The kernel answers a thickness larger than the radius of curvature on the side it grows to (an inward offset of a small
//     cylinder) with a plausible solid of the wrong volume, not with an error. That case is found beforehand by sampling the curvature
//     of every face and refused as thicken_failed with the radius.
//   - A positive offset comes back as a solid whose shell points inward (negative volume); it is turned the right way round
//     (BRepLib::OrientClosedSolid).
//   - The volume the result must have is worked out from the faces and the edges between them (volumeBetween in features/thicken_net.hpp),
//     exactly for planes, cylinders, cones, spheres and tori that meet smoothly, along straight edges or along circles around their axis.
//     For other sets it is the mean of the base and offset areas x thickness, which misses a share of thickness^3 at a corner where three or
//     more selected faces meet and along a curved edge between two of them; the tolerance of the expectation allows for both.
//
// Names (the step id in front of every one, f5:...; <face> and <edge> are the persistent names of the selected face and of its edge on
// the body, so a reference to the result follows the body's names):
//   f5:base:<face>    the face the thickening grows from (against the normal for both sides, otherwise the selected face itself)
//   f5:offset:<face>  the face it grows to
//   f5:wall:<edge>    the wall along a free edge of the selected faces (an edge only one selected face has)
//   f5:end:<edge>     the step at an end of an edge between two selected faces, where it lies in the plane of no wall
//   the rest (edges, vertices, a wall the kernel gave no edge for) is named after its neighbours: f5:edge:<a>|<b>, f5:vertex:...
// A face the kernel cut into pieces gives each piece its name with #1, #2 ... by position (naming/carry.hpp).
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "kernel/shape_check.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Face.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features::thicken {

struct Params {
    std::string step;     // the id of the step: the prefix of every name
    std::string bodyId;   // the body the faces belong to (refs of problems)
    double thickness = 0.0;  // mm, greater than 0; with side "both" the total thickness
    std::string side;     // outside, inside or both
    CancelCheck cancelled;
};

struct Outcome {
    std::optional<model::BodyShape> tool;  // missing when the step failed
    // What the tool must be: the volume worked out from the faces, or estimated from the areas of its base and offset faces, and the
    // number of solids. Handed to checkTool by the caller.
    kernel::Expectation expect;
    std::optional<protocol::Problem> problem;
};

// The solid of the faces thickened. Preconditions (the step's check): the faces are faces of `body`, found by their names, each
// once; the thickness is finite and greater than 0. Asks `cancelled` after every kernel call and throws EngineError(cancelled) when it
// answers true. A result that is no solid, a kernel that refuses, and a thickness that does not fit the curvature are problems
// (thicken_failed); the checks of the solid itself (BRepCheck_Analyzer, the volume) are checkTool's. what: how messages name the step
// ("Thicken f5").
Outcome thickenFaces(const model::BodyShape& body, const std::vector<const model::Named*>& faces, const Params& p, const std::string& what);

// How strongly a face bends toward the side it is thickened to, 1/mm (0 for a flat face): the largest curvature among principal
// curvatures sampled inside the face whose centre lies on the side the offset moves to (positive = the offset shrinks there), and
// the largest curvature in absolute value on either side. growth: +1 outward (along the face's outward normal), -1 inward, 0 both.
struct Bend {
    double toward = 0.0;
    double any = 0.0;
};
Bend bendOf(const TopoDS_Face& face, int growth);

} // namespace hc::features::thicken
