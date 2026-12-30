// The borders inside the outer one of a flat face: whether one is an opening at all, and which form it has.
#pragma once

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <vector>

namespace hc::drawing {

// Two lengths or places closer than this (mm) are the same.
inline constexpr double kSamePlace = 1e-6;

// Where the body goes on behind an edge of a flat face, seen along the outward normal of that face.
enum class Beyond {
    Down,  // into the body: the wall of a hole
    Up,    // out of the face: the wall of something that stands on it
    Level  // in the plane of the face: nothing but a line drawn on it
};

// edge: with the direction it has on the flat face. next: the other face at the edge, with the orientation it has in the solid.
Beyond beyond(const TopoDS_Edge& edge, const gp_Pnt& onFace, const gp_Dir& outward, const TopoDS_Face& next);

struct BorderForm {
    const char* form = "other";    // circle, rectangle, slot, other (protocol DrawingOpening.form)
    std::optional<double> radius;  // of the circle, the round corners or the ends of the slot
};

// The form of a closed border in a plane across `axis` (0 to 2), from where its edges really lie: four lines and four arcs that make no rectangle are "other".
BorderForm formOf(const std::vector<TopoDS_Edge>& border, int axis);

} // namespace hc::drawing
