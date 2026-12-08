// Thickening a connected set of faces (features/thicken_ops.hpp): the kernel's own offset of the whole set, and a construction from
// pieces for the sets the kernel's offset cannot take.
//
// Where two chosen faces meet at an angle, their offset faces are mitred, and the mitre has to end where the border of the set crosses
// the edge between them. The border stands on the two chosen faces as a wall each (the border edge swept along the face's normal). The
// kernel's offset (BRepOffset_MakeOffset, join type intersection) knows only a mitre that ends in both walls at one point: the two walls
// of a box lie in one plane there. Where they do not (the top and one side of a body whose neighbouring vertical edge is rounded, so the
// wall along the rounding runs on beside the mitre; a slot; an outline that turns by anything but a right angle), the right solid has a
// step there. The kernel then gives no solid, an invalid one, runs without end, or ends the process: an offset edge on a circle stays
// without any vertex (TrimEdge in BRepOffset_MakeOffset.cxx takes an edge it could not trim out of its maps only when it is a line), and
// the general fuse of the edges that follows reads a list that edge never got (BOPDS_DS::ChangePaveBlocks). So such an end is found
// beforehand (endsFit) and the kernel's offset is not asked. The same goes for walls in one plane with their faces on both sides of it (around
// the corner of a step): the kernel's solid has both walls lying against each other inside the material there.
//
// The pieces instead: the set is cut into parts along the edges where two faces meet at an angle, each part is thickened by the kernel's
// offset on its own, and the parts are fused. On the side where the parts stand apart at such an edge, the gap is filled with the mitre:
// its cross section (the edge's point, the two offset points, the mitre point) swept along the edge, from one end of the edge to the
// other, square to the edge at both ends. On the other side the parts overlap, and the fuse is the mitre itself. Where three flat faces
// meet at a corner with a gap, the corner is filled up to the three offset planes. This is exact for a straight edge between two flat
// faces and for a circular edge between faces turned around its axis (plane, cylinder, cone); every other edge is refused. The volume of
// the result is compared with the sum of its pieces less what they share, so parts that reach into each other somewhere else, or overlap
// only partly, are refused too.
#pragma once

#include "kernel/interrupt.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <TopoDS_Solid.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features::thicken {

// The faces of a thickened solid along one edge of the chosen faces.
struct AlongEdge {
    TopoDS_Edge edge;
    std::vector<TopoDS_Shape> faces;
};

// A connected set of faces grown into a solid, and which of its faces came from what. The lists may hold shapes that are no part of the
// solid (the caller looks them up in it).
struct ThickSet {
    std::string failure;  // why there is no solid, for a message; empty when there is one
    bool tooThick = false;  // with a failure: the offset folds over, so there is nothing to build from pieces either
    TopoDS_Solid solid;
    std::vector<std::vector<TopoDS_Shape>> base, offset;  // by index of the face in the set
    std::vector<AlongEdge> walls;  // along every free edge (an edge only one face of the set has)
    std::optional<double> volume;  // the volume it must have, worked out from the faces (features/thicken_net.hpp); nothing when unknown
    double slack = 0.0;            // how far the volume may be off beyond rounding, mm^3
    std::vector<AlongEdge> ends;   // the step at an end of an edge between two faces, where it lies in no wall
};

struct ThickParams {
    double thickness = 0.0;  // mm, greater than 0; with both the total thickness
    double growth = 1.0;     // 1 along the outward normals, -1 against them
    bool both = false;       // half to each side; growth is 1
    std::string what;        // the step, for the message of a cancel
};

// Whether every mitre between the faces ends in the walls at its end at one point, so the kernel's offset can take the set as a whole.
// The faces are oriented as in their body and share its edges.
bool endsFit(const std::vector<TopoDS_Face>& faces, const ThickParams& p);

// How far the curved edges turn along which faces of the set meet at an angle, all together, in radians (a quarter circle: pi / 2).
double turnOfMitres(const std::vector<TopoDS_Face>& faces, const ThickParams& p);

// The set thickened by the kernel's offset in one go. Only for a set whose ends fit. A set that folds over at this thickness is refused
// before the kernel is asked (foldsOver in features/thicken_net.hpp), a valid solid with another volume than the faces say (where that can
// be worked out) or one that reaches into itself afterwards. An invalid solid is the caller's to refuse.
ThickSet thickenWhole(const std::vector<TopoDS_Face>& faces, const ThickParams& p, kernel::Interrupt& interrupt);

// The set thickened in pieces (above). The solid is valid (BRepCheck_Analyzer) and has the volume of its pieces, or there is a failure.
ThickSet thickenPieces(const std::vector<TopoDS_Face>& faces, const ThickParams& p, kernel::Interrupt& interrupt);

// The set thickened: as a whole where its ends fit, otherwise, or when the kernel gives no solid for the whole (a mitre that reaches a hole
// of its face), in pieces. Both give the same solid where both work.
ThickSet thickenSet(const std::vector<TopoDS_Face>& faces, const ThickParams& p, kernel::Interrupt& interrupt);

} // namespace hc::features::thicken
