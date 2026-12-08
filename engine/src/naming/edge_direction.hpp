// The direction of a body edge that other steps count along: the start of a path, the direction of an axis or a pattern, the number
// of a crossing, the start of a varying fillet radius.
//
// The kernel gives an edge two directions, and neither belongs to the name. The orientation is the one of the face that happens to
// come first when the edges of a body are collected. The direction of the curve is kept by an operation that only trims the edge,
// but an operation that makes a new curve for it chooses a new direction: a merge of two edges into one (ShapeUpgrade_UnifySameDomain)
// lets the curve run the way a face uses the edges, an offset and an intersection run the way their surfaces do. Pulling the top of a
// box up that way turned two of its four vertical edges round.
//
// So the direction is kept with the name (Named::against), and the geometry of the kernel is left as it is: an edge with its curve
// turned round would need new curves on both of its faces, new wires, faces and a new shell, with the tolerances and seams of all of them.
//   - A step that makes a body from a profile gives every edge the direction of its curve (against false).
//   - An edge that keeps its name through an operation keeps its direction (carriedAgainstCurve).
//   - An edge an operation makes from scratch runs the way its first face by name goes round it (directByFaces): its curve comes from
//     an intersection or an offset, whose direction depends on the order the kernel finds the faces in.
#pragma once

#include "model/geometry.hpp"

#include <TopoDS_Edge.hxx>

#include <vector>

namespace hc::naming {

// The edge oriented the way it runs under its name: FORWARD along its curve, REVERSED against it.
TopoDS_Edge directed(const model::Named& edge);

// Whether two curves that lie along each other run the same way, both taken in the direction of their curve: `after` is what an operation
// made of `before` (a piece of it, the two merged with a neighbour, moved a little by an offset or a draft). Compared by the tangents where
// the two come closest. True where there is nothing to compare (a degenerated edge).
bool sameSense(const TopoDS_Edge& before, const TopoDS_Edge& after);

// Named::against of the edge `after` that takes over the name of `before`, so it runs the same way.
bool carriedAgainstCurve(const model::Named& before, const TopoDS_Edge& after);

// Named::against of every edge of `body` that `pick` names, from the faces at it: the edge runs the way the face whose name sorts first
// goes round it (counter-clockwise seen from outside, the material on the left). An edge that lies twice on its only face (a seam)
// keeps the direction of its curve.
void directByFaces(model::BodyShape& body, const std::vector<bool>& pick);

} // namespace hc::naming
