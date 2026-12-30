// What the kernel's edges and faces are in the words of the drawing commands (protocol DrawingShape): exact numbers of lines, circles, planes and cylinders, and
// "other" for everything a dimension cannot be exact on.
#pragma once

#include "generated/protocol.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_XYZ.hxx>

namespace hc::drawing {

protocol::Vec3 vec(const gp_XYZ& v);

// A straight edge from the start of its curve to the end, a circle, an arc counter-clockwise about its axis, or other (also an edge without length).
protocol::DrawingShape shapeOf(const TopoDS_Edge& edge);

// A flat face with its normal out of the body, a cylinder, or other. The face has the orientation it has in its solid.
protocol::DrawingShape shapeOf(const TopoDS_Face& face);

} // namespace hc::drawing
