// The frame a section is carried along a path in, for every step that sweeps with BRepOffsetAPI_MakePipeShell (pipe, sweep, loft along
// a centre line).
//
// The kernel's corrected Frenet frame comes first: it has no flips at inflection points. On some free-form paths it breaks, though:
//   - A planar curve whose end runs exactly against its start (a U with parallel legs): the frame turns by half a turn between the
//     start point and the place right after it (GeomFill_CorrectedFrenet::CalcAngleAT skips the rotation between opposite tangents),
//     so no surface fits and the kernel gives up.
//   - A long space curve whose curvature nearly vanishes in places: the Frenet frame turns fast there, and what is left of those turns
//     after the correction comes out as a surface that does not keep the section (a thin pipe a third too narrow in places), or as no
//     surface at all.
// The same path is then swept once more with a frame that does not look at the curvature. Which of the two results counts is not decided
// here: the step's own checks refuse the first one and have to accept the second one.
#pragma once

#include <BRepOffsetAPI_MakePipeShell.hxx>
#include <TopoDS_Wire.hxx>

namespace hc::features {

enum class PathFrame {
    Corrected,  // the corrected Frenet frame
    Steady      // a planar path: its plane stays fixed in the frame; otherwise the frame is turned from place to place by the turn of
                // the tangent alone (GeomFill_DiscreteTrihedron)
};

// Sets the frame of a sweep that is not built yet. path is the wire the sweep was made with.
void setPathFrame(BRepOffsetAPI_MakePipeShell& shell, const TopoDS_Wire& path, PathFrame frame);

} // namespace hc::features
