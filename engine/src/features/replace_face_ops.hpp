// Replacing faces of a body by a target surface, in place: the kernel of the replace face step. The body ends at
// the target inside the outline of each chosen face: it grows up to the target where the target lies outside the body, and is cut back
// to it where the target lies inside. Built on the seam features/modify_body.hpp: the faces are found as a set, this file changes the
// body, the seam carries the names and checks the result.
//
// How it is made, and why (replace face is built from ordinary booleans only, without a cell graph
// of the body, to stay clear of the patent on that method, Einschätzung, keine Rechtsberatung):
//   - per chosen face S (planar, outward normal n) a column: S moved back by `far` against n and swept 2 * far along n, a prism through
//     the body and beyond it. The target surface, made large enough to cross the column, and the plane of S split it
//     (BRepAlgoAPI_Splitter);
//   - every line of the column ends at the crossing with the target nearest to S. The pieces at S's plane are read in pairs, the piece
//     ahead of a part of S and the piece behind it: the closed one of the two (the one that does not reach the column's end cap) is the
//     region between S and the target; ahead it joins the body, behind it leaves it; where both are closed (a cylinder around the
//     lines) the nearer crossing on a line through that part decides. Where both reach their end caps the target does not cross those
//     lines (it does not cover S seen along n, or it runs along n): replace_face_misses;
//   - result = (body - the pieces behind) + (the pieces ahead): two ordinary booleans on the body (BRepAlgoAPI_Cut, BRepAlgoAPI_Fuse).
//     The pieces lie between S and the target only, so material of the body beyond the target on the far side of S (an arm above a
//     slot whose floor is replaced) stays, and a body grows only up to the near side of a cylinder that stands in front of S. Exact for
//     planes above and below the face, tilted planes (also crossing the old face) and a cylinder surface (relative <= 5e-15,
//     5 to 36 ms);
//   - the neighbours of the face are continued along n, the walls of the column, not along their own surfaces: a neighbour that leans
//     (a drafted side) gets a step where its own face ends. A documented limit.
//
// Names (the seam's naming::carryBody, then naming::mergeSameDomain in the step): every face of the body the booleans leave keeps its
// name (a side face that grew keeps it); the chosen faces are replaced and lose theirs; the faces that lie on the target and no name of
// the body reaches are named <step>:target (#1, #2 by position when there are several); the walls of the column are named
// <step>:face#k by position and are merged into the body's side faces where they lie on the same surface.
#pragma once

#include "core/errors.hpp"
#include "features/modify_body.hpp"
#include "generated/protocol.hpp"

#include <TopoDS_Face.hxx>
#include <gp_Pln.hxx>

#include <optional>
#include <string>

namespace hc::features::face_replace {

// The target: a plane, or a face of a body whose surface is taken (a plane, cylinder, cone, sphere or torus as far as the surface
// reaches; a B-spline or Bezier surface as far as it is bounded; any other surface only as far as the face itself).
struct Target {
    std::optional<gp_Pln> plane;
    TopoDS_Face face;  // set when plane is not
    std::optional<model::Named> named{};  // the same face with its name: a round target gives its faces the direction of its axis
};

struct Params {
    std::string step;    // the id of the step: the prefix of <step>:target
    std::string what;    // how messages name the step: "Replace face f7"
    std::string bodyId;  // the body the faces belong to (the first ref of a problem)
    Target target;
    CancelCheck cancelled;
};

// The kernel callback: ModifyInput::parts[0] are the chosen faces (every piece of a face the steps before cut). Before any kernel call
// every face must be planar (replace_face_unsupported, refs the body and the other faces). Gives the changed body with the history of
// both booleans and the role <step>:target, or replace_face_misses (refs the body and the faces the target does not cover), or
// kernel_failed when nothing of the body would be left. The expectation is the number of solids of the result (a volume above 0 is
// checked for every result); the exact volumes are in the tests.
KernelStep replaceFaces(const ModifyInput& in, const Params& p);

// The whole step on the seam: modifyBodyShape with replaceFaces, then the merge of the column's walls into the side faces they continue
// (naming::mergeSameDomain) and the check again on the merged result. faceNames: the stored names of the faces to replace.
StepOutcome buildReplaceStep(const Params& p, const std::vector<std::string>& faceNames, const StepContext& ctx);

} // namespace hc::features::face_replace
