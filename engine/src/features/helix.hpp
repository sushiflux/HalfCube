// The helix helper, shared by the coil and the modelled thread: a helix or a flat
// spiral as the spine of a sweep, and the sweep of a profile along it into a solid.
//
//   Spec       a helix by its frame, start radius, pitch, turns, cone angle and handedness; or a flat spiral (an Archimedean
//              spiral in the plane of the frame: the radius grows by `pitch` per turn, nothing advances along the axis).
//   makeSpine  the spine as one wire: the helix through HelixBRep_BuilderHelix (TKHelix: B-spline pieces approximating the exact
//              helix to 1e-6 mm), the spiral as one interpolated B-spline.
//   sweepAlongHelix
//              the profile wire (closed, in a plane that contains the axis, standing at the start point of the spine) swept
//              along the spine with BRepOffsetAPI_MakePipeShell::SetMode(gp_Dir(axis)): a FIXED binormal along the axis, so the
//              profile keeps its place relative to the axis and turns with the spine like a screw thread (an auxiliary spine
//              or Frenet mode would not), then MakeSolid.
//
// The volume of what a sweep of an axial profile makes is known: V = A * integral of r_c(theta) dtheta over the turned angle (Pappus-Guldin
// for the rotation, the advance along the axis adds nothing), where A is the area of the profile and r_c(theta) the distance of its
// centroid to the axis, which grows by `radialPerAngle` per radian along the spine. That is exact while the radius of the spine is constant;
// where it changes (a cone, a flat spiral) the frame of the sweep turns the profile slightly out of its axial plane and sweptVolume() adds
// that small term (see helix.cpp). Every user of the helper checks its result against it.
//
// Handedness: a right-handed helix turns counter-clockwise seen against the direction of its advance (the usual screw); it is the same
// helix whichever way it is run through, so the sign of an advance (frame.Direction()) never changes it. leftHanded mirrors it.
#pragma once

#include "core/errors.hpp"

#include <TopoDS_Shape.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax3.hxx>

#include <string>
#include <vector>

namespace hc::features::helix {

struct Spec {
    // location: the centre of the circle the start point lies on (on the axis); main direction: the axis, the way the helix
    // advances; X direction: from the axis to the start point. The frame must be direct (X x Y = Z); handedness is `leftHanded`.
    gp_Ax3 frame;
    double radius = 0.0;  // mm, > 0: the distance of the start point to the axis
    double pitch = 0.0;   // mm, > 0: helix: advance along the axis per turn; flat spiral: growth of the radius per turn
    double turns = 0.0;   // > 0, may be fractional
    double taper = 0.0;   // rad, |taper| < pi/2, helix only: the radius changes by tan(taper) per mm of advance (positive widens)
    bool leftHanded = false;
    bool flat = false;    // an Archimedean spiral in the plane of the frame instead of a helix; taper is ignored
};

// What follows from a spec without the kernel.
struct Geometry {
    double angle = 0.0;       // rad, the angle turned in total (2 pi * turns)
    double advance = 0.0;     // mm along the axis (0 for a flat spiral)
    double endRadius = 0.0;   // mm, the distance of the end point to the axis
    double radialPerAngle = 0.0;  // mm per radian: how fast the radius changes along the spine
    double length = 0.0;      // mm, the length of the spine (numerical, relative 1e-9)
};
Geometry geometryOf(const Spec& spec);

// What the spine moves by in one turn, in the half plane through the axis: the radius grows by `radial`, the advance is `axial`.
// A profile in that half plane meets its own copy one turn later at exactly this shift.
struct TurnShift {
    double radial = 0.0;
    double axial = 0.0;
};
TurnShift turnShiftOf(const Spec& spec);

// Why a spec makes no helix, or an empty text: a radius, pitch or turns that is not finite and above 0, a taper at or beyond a right
// angle, a cone that narrows to the axis before it ends.
std::string specProblem(const Spec& spec);

// The volume of a profile of area `area` whose centroid is `centroidRadius` from the axis at the start, swept along the spine of
// the spec (see the top of this file). Meaningful while the swept turns do not overlap.
double sweptVolume(const Spec& spec, double area, double centroidRadius);

struct Spine {
    TopoDS_Wire wire;       // null when `failure` is set
    double tolerance = 0.0; // mm, how far the B-spline pieces may be from the exact curve
    std::string failure;    // why no spine was built (complete sentence without a step name), or empty
};
// Builds the spine. A spec that specProblem refuses fails with that text. Asks `cancelled` before and after the kernel call and
// throws EngineError(cancelled) "<what> was cancelled." when it answers true.
Spine makeSpine(const Spec& spec, const CancelCheck& cancelled, const std::string& what);

struct Sweep {
    TopoDS_Shape solid;      // the closed solid (null when `failure` is set)
    TopoDS_Shape startFace;  // its cap at the start of the spine
    TopoDS_Shape endFace;    // its cap at the end
    // The faces each edge of the profile made, one list per edge in TopExp_Explorer order of the profile wire (a sweep along a
    // spine of several pieces makes several faces from one edge).
    std::vector<std::vector<TopoDS_Shape>> sides;
    double spineTolerance = 0.0;
    std::string failure;     // why the kernel gave no solid (complete sentence), or empty
};
// Sweeps a closed profile wire along the spine of the spec into a solid. The profile lies in a plane through the axis and contains
// or touches the start point of the spine (the sweep keeps its place relative to the spine's start). The solid is oriented outward
// (positive volume). Cancel as makeSpine: asked before and after each kernel call. None of them stops from inside (the sweep is
// handed a range, but OCCT 8.0.2's MakePipeShell ignores it), so a cancel during the sweep waits until the sweep is done.
Sweep sweepAlongHelix(const TopoDS_Wire& profile, const Spec& spec, const CancelCheck& cancelled, const std::string& what);

} // namespace hc::features::helix
