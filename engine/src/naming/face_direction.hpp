// The direction of the axis of a round face (a cylinder, a cone, a torus, a surface of revolution) that other steps turn around or count along:
// the sense of a circular pattern, of a rotation and of an angle, the X direction of a coordinate system, the end a thread starts at.
//
// An axis is a line; which of its two directions is meant has to come from somewhere. The kernel stores one with every surface, but it
// belongs to the way the surface was built, not to the name of the face: a circle extruded down has the other one than the same circle extruded
// up, a merge of two faces keeps the surface of either. A rule over the direction in space (the side of a fixed direction, the side a stored
// direction points to) has a place where it changes sides, and an axis that is tilted further and further gets there.
//
// So the direction is kept with the name, like that of an edge (naming/edge_direction.hpp): Named::against says that it runs against the axis
// the kernel stores, and turns, moves and is mirrored with the body.
//   - The wall an extrusion makes of a circle or an arc runs the way the curve goes round it (againstAxisBy: right-hand rule), so along the
//     normal of the sketch, whichever way it was extruded. A revolution runs the way the axis it was made around does.
//   - The round or the chamfer of an edge runs the way the edge does, the inner face of a shell, a face on the round
//     face of a tool (split body, replace face) and every other face made from a round face the way that one does (againstAxisBy,
//     againstAxisLike).
//   - A face that keeps its name through an operation keeps its direction (carriedAgainstAxis).
//   - Every other new face runs the way the kernel built it.
#pragma once

#include "model/geometry.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Ax1.hxx>

#include <optional>
#include <vector>

namespace hc::naming {

// The axis of a cylinder, a cone, a torus or a surface of revolution as the kernel stores it; nothing for any other face.
std::optional<gp_Ax1> surfaceAxis(const TopoDS_Face& face);

// The axis of a named face in the direction it keeps under its name; nothing for a face without one.
std::optional<gp_Ax1> directedAxis(const model::Named& face);

// Named::against of the face `after` that takes over the name of `before` and lies where that did (whole, a piece of it, merged with a
// neighbour, offset, drafted): the same side. False for a face without an axis.
bool carriedAgainstAxis(const model::Named& before, const TopoDS_Face& after);

// Named::against of a face made from an edge, from the direction the edge runs in (its orientation counts): a circle or an arc
// around the axis turns it by the right-hand rule, a straight edge along the axis gives it its own direction. Nothing when the edge does
// neither.
std::optional<bool> againstAxisBy(const TopoDS_Edge& directed, const TopoDS_Face& made);

// Named::against of a face made from a round face about the same axis (an offset of it, its inner side). Nothing when one of them has no axis
// or they do not lie on one line.
std::optional<bool> againstAxisLike(const model::Named& source, const TopoDS_Face& made);

// Sets the direction of every round face of `made` that shares its axis with one of `sources`: for steps that build a part of their own from
// faces of a body.
void directLike(std::vector<model::Named>& made, const std::vector<const model::Named*>& sources);

} // namespace hc::naming
