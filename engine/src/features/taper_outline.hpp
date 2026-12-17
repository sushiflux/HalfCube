// The outline of a loop with free curves moved outwards or inwards, for the far end of a tapered extrusion. BRepOffsetAPI_MakeOffset gives
// nothing where a corner opens beside a free curve: to let the two moved curves meet there it would have to make the free curve longer, and
// it can only do that for lines and arcs. Here every curve goes on past its ends the way it leaves them (a line straight, an arc round its
// centre, a free curve straight along its tangent), and the new corner is where the two neighbours, each moved by the same distance, meet.
#pragma once

#include <TopoDS_Face.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Dir.hxx>

#include <optional>
#include <string>

namespace hc::features {

// The furthest (mm) a wall of the loft between a loop and its moved outline may lie from where the taper puts it.
inline constexpr double kTaperWallMm = 0.05;

struct MovedOutline {
    TopoDS_Wire end;   // moved by the whole distance, one edge per edge of the loop, in its order
    TopoDS_Wire half;  // moved by half of it
    // Set when the outline closes on the way: how far (mm, positive) it could be moved. A wall has shrunk to nothing there, a curve has reached
    // its centre of curvature, or the outline has run into itself.
    std::optional<double> closesAt;
    // Set when there is no such outline for another reason, or the loft to it would not be the tapered wall: in words for a message.
    std::string why;
    bool ok() const { return !end.IsNull() && !half.IsNull(); }
};

// region: the inside of the loop as a face on its plane, with that normal. grow: outwards in mm, inwards when negative. Edges that are no
// line and no arc count as free curves. A loop of one edge is not for this (it has no corner).
MovedOutline movedOutline(const TopoDS_Face& region, const gp_Dir& normal, double grow);

} // namespace hc::features
