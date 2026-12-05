// The kernel side of the draft step, without a document: faces of one body tilted against a pull direction about the
// line where each face meets the neutral plane. The body keeps its id and is changed in place over the seam of features/modify_body.hpp; this
// file is the kernel callback of that seam.
//
// How it is made, and why (the numbers are those of a 60 x 40 x 30 box with the pull along +Z):
//   - One side: BRepOffsetAPI_DraftAngle::Add(face, pull, angle, neutral plane) for every chosen face, Build. Exact (relative deviation
//     <= 4e-16 against the volume by Simpson's rule), 0.2 to 1.7 ms. A positive angle tilts the faces inward seen along the pull direction.
//   - Faces that join a chosen face smoothly (the edge between them carries tangent continuity, as a fillet makes it) are tilted along by
//     the kernel, chosen or not. The step says so; nothing is added or removed from the choice.
//   - The kernel tilts planes, cylinders and cones only. A face of another kind is refused before the kernel is asked
//     (draft_unsupported); one the kernel refuses all the same, or a smooth neighbour it cannot tilt, is refused by name after the
//     failed Add: the status of every Add is read, because the next call after a refused Add throws Standard_NoSuchObject.
//   - Two sides: the chosen faces (and the faces tilted along with them) are split where they cross the neutral plane, with the edges of
//     the section as the tool of BRepAlgoAPI_Splitter. A plane as the tool would cut the solid into two; edges that lie on
//     the faces cut only the faces and the solid stays one. The pieces on the side the pull direction points to are then tilted by
//     angle with the pull direction, the pieces on the other side by angle2 with the opposite direction (the usual mould halves: both
//     positive makes the part narrower away from the parting plane). Both tilts go into one builder.
//   - The names: BRepOffsetAPI_DraftAngle is a BRepBuilderAPI_ModifyShape and answers Modified() with nothing for a tilted face, so its
//     history is naming::ModifiedShapeHistory (ModifiedShape()), never Modified() alone: the four sides of a box would otherwise be named
//     <step>:face#1..4. With two sides the history of the split and the history of the draft are composed into one, so a face
//     cut in two keeps its name as <name>#1 and <name>#2 (by position) and the faces the plane did not cut keep theirs.
//
// What is checked and what is left to the seam's check: before the kernel call the kind of every chosen face. After it the seam checks
// BRepCheck_Analyzer, one solid per solid, the number of faces (unchanged, or as many as the split made) and a volume that stays within
// the most a tilt of this angle can add or take away (a guard against gross errors; the exact volumes are in the tests).
#pragma once

#include "features/modify_body.hpp"

#include <gp_Dir.hxx>
#include <gp_Pln.hxx>

#include <optional>
#include <string>

namespace hc::features::draft {

struct Params {
    std::string step;     // the id of the step
    std::string what;     // the step for messages: "Draft f5"
    gp_Dir pull;          // the pull direction, the flip already applied
    gp_Pln neutral;       // the neutral plane
    double angle = 0.0;   // deg: positive tilts the faces inward seen along the pull direction (the side the pull direction points to when two-sided)
    std::optional<double> angle2;  // deg: two-sided, the same for the other side seen along the opposite direction
};

// The kernel callback: ModifyInput::parts[0] are the chosen faces (every piece of a face the steps before cut). Gives the changed body
// with its history, or draft_unsupported / draft_failed naming what refused (the refs of the problem are the faces, never the body). The
// angles must be finite and below 90 degrees in absolute value, the first one not 0 (the step's check, repeated here); the second one of a
// two-sided draft may be 0 (that side then stays as it is). The angle is the absolute angle between the face and the pull direction: a
// second draft of 2 degrees on a face that already has 3 degrees gives 2 degrees, not 5.
KernelStep draftFaces(const ModifyInput& in, const Params& p);

} // namespace hc::features::draft
