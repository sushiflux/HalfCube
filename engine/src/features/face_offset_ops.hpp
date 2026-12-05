// Moving faces of a body along their normals, in place: the kernel of the offset face step, which the
// press-pull command writes too (OffsetFaceFeature.tool only names the step). The neighbouring faces grow or shrink with the moved
// faces; nothing new is added. Built on the seam features/modify_body.hpp: the faces are found as a set, this file moves them,
// modifyBody carries the names and checks the result.
//
// How it is made, and why:
//   - BRepOffset_MakeOffset with an offset of 0 for the whole body and SetOffsetOnFace(face, distance) for the chosen faces, join
//     type intersection: the chosen faces move, every neighbour is extended or trimmed along its own surface (a leaning side keeps
//     leaning, a hole in the face follows). Exact for planes, leaning neighbours, faces with holes, hole walls and cylinders.
//   - The kernel has three hard limits, so the checks below run before it is ever called (checkReach):
//       * a face moved up to or through another part of the body (the opposite side, a pocket from the other side, the top of a
//         step it would pass, its own axis) ends the process inside the kernel (an access violation after the kernel reported
//         success) or gives an invalid shape. Refused as offset_face_through with the largest distance that is
//         checked as safe;
//       * a face that meets a neighbour smoothly (tangent: a fillet face, the face next to a fillet, two pieces of one surface)
//         while the neighbour stays, gives a valid but meaningless solid. Refused as offset_face_tangent
//         naming the neighbours; choosing them too moves the smooth group together, which works;
//       * a distance of 0 moves nothing: offset_face_failed.
//   - The raw result is checked with BRepCheck_Analyzer before anything else reads it, then made a solid and oriented outward.
//   - The names: every face of the result is the image of exactly one face of the body (the offset images, measured 100 %), so
//     every face keeps its name; edges and vertices keep theirs through the faces they lie between (an edge between the moved top
//     and a side is still the edge between them). Nothing is named after its place.
#pragma once

#include "core/errors.hpp"
#include "features/feature.hpp"
#include "features/modify_body.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <limits>
#include <optional>
#include <string>
#include <vector>

namespace hc::features::face_offset {

// The smallest distance (mm) a step moves faces by; a smaller one (0 included) moves nothing and is offset_face_failed.
inline constexpr double kMinDistanceMm = 1e-6;
// What a moved face keeps from the part of the body it would reach (mm): the largest distance reported as allowed is the
// distance at which it would touch, less this.
inline constexpr double kSafetyGapMm = 0.01;

struct Params {
    std::string step;      // the id of the step
    std::string what;      // how messages name the step: "Offset face f7"
    std::string bodyId;    // the body the faces belong to (refs of problems)
    double distance = 0.0; // mm; positive moves the faces out of the material (along their outward normals), negative into it
    CancelCheck cancelled;
};

// The answer of the checks that run before the kernel.
struct Reach {
    // offset_face_failed (distance 0), offset_face_tangent (refs: the names of the smooth neighbours that stay) or
    // offset_face_through (values: distance, allowed). None: the kernel may be called with this distance.
    std::optional<protocol::Problem> problem;
    // The largest distance (mm, positive) the faces may move in the direction of Params::distance as checked here: the nearest
    // part of the body they would reach, less kSafetyGapMm, and never below 0. Set when the problem is offset_face_through (then
    // it is below |distance|). Without a problem it is at least |distance| and may be infinity: the checks look only about as far
    // as the distance, so a part of the body further away is not counted (a top face moved out of a box: infinity).
    double allowed = std::numeric_limits<double>::infinity();
};

// The checks before the kernel, for faces of `body` (each once, found by their names) and the distance of `p`:
//   1. distance 0 -> offset_face_failed;
//   2. a neighbour that meets a chosen face smoothly and is not chosen -> offset_face_tangent;
//   3. how far the faces may move toward the side they move to -> offset_face_through when |distance| is more than allowed.
// The limit of 3 is the smallest of: the radius of curvature of a chosen face on that side (a cylinder shrinks to its axis);
// for a flat chosen face, how far each face that shares a corner with it reaches beyond its plane in that direction (the sides
// of a box under its top: the face would pass their far end); and the distance to every other face of the body that lies ahead
// of a chosen face (the bottom under the top, the ceiling of a pocket from below; divided by how fast the gap closes when that
// face is chosen too, so half the distance when the two move toward each other). A face lies ahead when the shortest way to it
// leaves the chosen face at most 60 degrees from the direction of the move, or, for a flat chosen face, when it reaches into the
// prism the face sweeps over the distance; a face beside the way (the floor next to the wall of a slot) does not count.
// Measured on boxes, pockets, steps, slots, bosses, holes and cylinders: the limit is never above the distance at which
// the kernel's result stops being right. Pure geometry, no kernel operation; asks `cancelled` between faces and throws
// EngineError(cancelled) when it answers true.
Reach checkReach(const model::BodyShape& body, const std::vector<const model::Named*>& faces, const Params& p);

// The kernel step for modifyBody: checkReach first (a problem ends it there), then the offset of the solids that hold the chosen
// faces (the other solids of the body stay as they are), the history that carries every name, and the expectation for the
// check: one solid per solid of the body, and the volume changed by the distance times the area of the moved faces, somewhere
// between their area before and after (exact for flat faces between upright neighbours). A kernel that refuses or gives an
// invalid shape is offset_face_failed. Throws EngineError(cancelled) when `cancelled` answers true after a kernel call.
KernelStep offsetFaces(const ModifyInput& in, const Params& p);

// The whole step on the seam: the faces of p.bodyId named `faceNames` found as a set (field "faces"), moved, the names carried,
// the result checked and published under the body's own id (modifyBody).
StepOutcome buildOffsetStep(const Params& p, const std::vector<std::string>& faceNames, const StepContext& ctx);

} // namespace hc::features::face_offset
