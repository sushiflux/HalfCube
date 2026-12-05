// The kernel side of the shell step, without a document: a body hollowed out to walls of one thickness, open at
// the chosen faces, changed in place (features/modify_body.hpp hands the body in and carries the names). The document side is
// features/shell.cpp.
//
// Not with BRepOffsetAPI_MakeThickSolid::MakeThickSolidByJoin: measured on 2026-12-04 it returns the body unchanged
// or the inner offset solid without any error for a closed hollow body, a rounded box with its top open, a wall thicker than a rounding,
// a wall thicker than half the body and all faces open, and its history reaches only 5 of 11 faces. Instead the shell is the difference
// of two offset solids, every step exact where the offsets are exact:
//
//   outer solid   the body (inside), its offset by +t (outside) or +t/2 (both)
//   inner solid   the body's offset by -t (inside) or -t/2 (both), a copy of the body (outside)
//   shell         outer minus inner. Without an opening pushed through (below) the inner solid lies inside the outer one and the shell is
//                 one solid of the two shells, no boolean (the boolean answers such a void with nothing for a rounded box);
//                 otherwise one boolean cuts the inner solid and the prisms of the openings out of the outer solid.
//
// How an opening is made depends on the open face's neighbours:
//   - "extend" (the usual case): the open face is offset by 0 in the outer solid and pushed out by t in the inner solid
//     (BRepOffset_MakeOffset::SetOffsetOnFace; outside: the inner solid is the body, whose face lies in the plane of the outer one), so
//     the cavity passes through the opening. The walls end on the surface of the open face in every mode, the inner walls next to it run
//     on along their own surfaces (tilted walls stay tilted), and two open faces side by side leave no bar at their common edge.
//   - "prism": an open face that continues smoothly into a face that stays (the flat top of a box whose top edges are rounded) cannot
//     be offset by another amount than that neighbour (the offset of a tangent pair with two values is valid but meaningless).
//     Such a face is offset like the walls, and the lid between its inner and its outer image is cut away as
//     the prism of the inner image along its normal (a thickened inner image for a curved face):
//     the wall ends across its thickness at the edges of the open face. Its other sharp neighbours must stand at a right angle to it,
//     because the prism's sides are perpendicular to the face; otherwise shell_failed names both faces.
// Faces cut that way leave a strip of the prism's side in the plane of an inner wall; those strips are merged into the wall
// (ShapeUpgrade_UnifySameDomain only across those edges).
//
// Checks before the kernel (the kernel answers both with a plausible but wrong solid, or worse):
//   - a face curved more tightly than the wall is thick on the side the wall grows to: shell_too_thick with the smallest radius
//     (the rule of the thicken step, features/thicken_ops.hpp bendOf);
//   - a body thinner between two faces than the walls from both of them (rays into the body from points of every face; faces that share an
//     edge meet in a mitre and are not compared), walls outside closer to another part of the body than both grow, and an opening pushed
//     through to another part of the body closer than the thickness: shell_failed;
//   - a body of several solids or one that is hollow already, every face open, a prism opening at an angle that is not a right one:
//     shell_failed.
// Checks after it: one solid (several: shell_splits), and the plausibility of the volume (kernel::Expectation): the walls' volume is the
// mean of the areas of their outer and inner faces times the thickness, exact for flat faces with mitred edges except at corners of three
// walls (a share of t^3 each), at openings whose walls are not at a right angle to the open face, and on curved faces (the bounds of the
// thicken step). An offset or boolean that fails silently (the body back unchanged, the cavity missing) is far outside that.
//
// Names (the step id in front, f7:...):
//   the outside of the walls keeps the names of the body's faces, edges and vertices in every mode (with outside and both through the
//     offset's own images), so references to the outside of a body survive switching the side;
//   f7:inner:<face>  the face of the cavity that follows <face> (also the part of it that reaches up to an opening);
//   f7:rim:<edge>    the side of an opening cut as a prism, standing on the edge <edge> of the open face;
//   an open face that the walls cut into a ring (the top of the walls of a box whose top is open) keeps its name;
//   everything else (edges and vertices of the cavity) is named after its neighbours: f7:edge:<a>|<b>, f7:vertex:...
#pragma once

#include "core/errors.hpp"
#include "features/modify_body.hpp"
#include "model/geometry.hpp"

#include <string>
#include <vector>

namespace hc::features::shell {

// The thinnest wall the kernel builds reliably (its offset algorithm works with a tolerance of 1e-6 mm): the twin of MIN_SHELL_MM in
// app/src/document/kinds/shell.ts. A thinner wall is a bad document.
constexpr double kMinThicknessMm = 1e-3;

struct Params {
    std::string step;        // the id of the step: the prefix of every name
    std::string bodyId;      // the body (refs of problems)
    double thickness = 0.0;  // mm, at least kMinThicknessMm; with side "both" the total thickness
    std::string side;        // inside, outside or both
    CancelCheck cancelled;
};

// The kernel call of the shell step (a ModifyKernel of features/modify_body.hpp): the body hollowed out with the open faces removed, the
// history of its parts, the role names of the cavity and the rims, and the expectation of the result; or a problem (shell_failed,
// shell_too_thick, shell_splits). `open` are faces of `body` found by their names (each once; empty: a closed hollow body). Asks
// `cancelled` after every kernel call and throws EngineError(cancelled) when it answers true. what: how messages name the step
// ("Shell f7").
KernelStep shellBody(const model::BodyShape& body, const std::vector<const model::Named*>& open, const Params& p, const std::string& what);

} // namespace hc::features::shell
