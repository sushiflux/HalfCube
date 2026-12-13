// The kernel side of the revolution step: closed sketch regions turned about an axis into a tool body, with
// persistent names and the checks every modelling operation passes. No document is needed, so the tests can drive it with plain
// regions and frames; features/revolve.cpp reads the step, resolves the axis and hands the result to applyBodyOperation.
//
// The axis: it lies in the plane of the profiles or runs parallel to it at a distance (a revolve about an axis beside the sketch plane makes
// a tube-like body whose wall is the profile, wound round the axis). An axis turned out of the plane is refused. For an axis at a
// distance the profile must stay on one side of the line in the profile plane straight above or below the axis (the same rule as for an
// axis in the plane), otherwise two sides of the profile would be swept into each other (revolve_axis_crosses).
//
// The angle: the profile plane is the zero of the angle and angles count by the right-hand rule around the axis direction.
//   angle      from the profile plane by `angle` (its sign is the direction); 360 degrees is a full revolution
//   full       360 degrees
//   symmetric  |angle| in total, half of it on each side of the profile plane
//   twoSides   |angle| in the direction of `angle`'s sign and |angle2| against it, from the profile plane
// A revolution of 360 degrees or more has no start and no end face.
//
// Names (<step> is the step id, <curve> a sketch curve or piece id, <point> a point group, as for extrusions):
//   <step>:side:<curve>      the face the curve sweeps; none for a curve that lies on the axis (it sweeps nothing)
//   <step>:start / :end      the cap faces of a partial revolution (several profiles: :start:<n> and :end:<n>, n the place in the list)
//   <step>:start:<curve> / :end:<curve>   the curve at the start and at the end (a curve on the axis is one edge, <step>:axis:<curve>)
//   <step>:seam:<curve>      full revolution: the curve at the seam, where the sweep ends where it began
//   <step>:lateral:<point>   the edge a corner point sweeps (a circle, or an arc of one); none for a point on the axis
//   <step>:start:<point> / :end:<point>   the corner at the start and at the end (<step>:axis:<point> on the axis, <step>:seam:<point> at the seam)
//   a circle's own corner is named like a point with "seam:<circle>" in its place (as for extrusions).
// Anything the kernel makes besides these (the degenerate edge at a pole of a sphere) is named after its neighbours
// (naming/carry.hpp nameTheRest).
#pragma once

#include "core/errors.hpp"
#include "features/sketch_input.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <gp_Ax1.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

struct RevolveParams {
    std::string featureId;
    std::string extent;       // angle, full, symmetric or twoSides
    double angle = 360.0;     // degrees; see the head of this file
    double angle2 = 0.0;      // degrees; twoSides only
    gp_Ax1 axis;              // the resolved axis
    CancelCheck cancelled;    // asked after every kernel call; EngineError(cancelled) when it answers true
};

struct RevolveOutcome {
    std::optional<model::BodyShape> body;  // missing when the step failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
};

// The angles as the sweep sees them: the profile is first turned by `from` degrees about the axis (`flipped`: the axis is reversed
// first, so the sweep goes the way the sign of the angle says) and then swept by `sweep` degrees about it. full: 360 degrees, no caps.
struct RevolveRange {
    bool flipped = false;
    double from = 0.0;
    double sweep = 0.0;
    bool full = false;
};
// The range of the parameters; sweep is 0 for an angle of 0 (the step refuses it), full for 360 degrees or more.
RevolveRange revolveRange(const RevolveParams& p);

// Revolves the profiles (regions of one sketch, all on `frame`) about the axis and checks the result: BRepCheck_Analyzer on every
// profile face and on the solid, the axis in the plane of the profiles or parallel to it and not through them (reference_unsuitable with
// the reason revolve_axis_tilted naming the regions, for an axis turned out of the plane), volume = sum of angle x area x distance of the
// centroid from the axis (the theorem of Pappus; for an axis beside the plane the distance from its line in the plane), faces = curves off the
// axis (+ 2 caps), and every face, edge and vertex carrying exactly one name. Profiles that touch are joined into one solid, the
// others stay separate solids of the one tool body. A zero angle is refused with revolve_zero_angle.
// what names the step in messages ("Revolution f5").
RevolveOutcome revolveProfiles(const std::vector<SketchProfile>& profiles, const RevolveParams& p, const std::string& what);

} // namespace hc::features
