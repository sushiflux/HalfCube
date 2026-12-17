// The kernel side of the sweep step: closed sketch regions moved along a path chain into a tool body, with
// persistent names and the checks every modelling operation passes. No document is needed, so the tests can drive it with plain
// regions, frames and a wire; features/sweep.cpp reads the step, resolves the chain and hands the result to applyBodyOperation.
//
// One kernel call over the whole chain: every profile loop is swept with ONE BRepOffsetAPI_MakePipeShell over the whole path wire
// (never per path element, never repaired piece by piece). A chain the kernel cannot follow is reported, not mended.
//
// What the kernel is told:
//   orientation frenet   the profile turns with the path: the corrected Frenet frame (no flips at inflection points), the corners of
//                        a chain with corners are mitred (BRepBuilderAPI_RightCorner; the default mode self-intersects there). Where
//                        that frame breaks on a free-form path, the sweep is built once more with a steadier one
//                        (features/path_frame.hpp) and has to pass the same checks
//   orientation fixed    the profile keeps its direction in space (a fixed trihedron of the profile's own frame)
//   scale                a linear law over the arc length of the chain: 1 at its start, `scale` at its end (about the path point)
//   twist                a rotation about the path tangent, linear over the arc length, positive by the right-hand rule along the
//                        path, realised by an auxiliary spine that winds around the path (the sections keep their angle to it).
//                        Only for orientation frenet along an open chain without corners; other chains are unsupported_feature.
// The profile keeps the place it has relative to the path (no translation to the path, no re-alignment to its tangent): a profile
// that does not touch the path sweeps beside it. The path point nearest to the profile is where the profile and the path meet.
//
// A profile with holes: the outer loop is swept to a solid and each hole loop to a solid that is cut from it (combine), so the
// walls of the holes carry the names of their own curves.
//
// Names (<step> is the step id, <curve> a sketch curve or piece id, <point> a point group, <elem> a path element, as the chain
// gives them: a sketch curve's id or a body edge's name with "#" written "~"):
//   <step>:side:<curve>:<elem>     the face the curve sweeps along the path element (one per curve and element)
//   <step>:start / :end            the caps of an open chain (several profiles: :start:<n> and :end:<n>, n the place in the list)
//   <step>:start:<curve> / :end:<curve>   the curve at the start and at the end cap
//   <step>:lateral:<point>:<elem>  the edge a corner point sweeps along the element (a circle's own corner: "seam:<circle>" in place of the point)
//   <step>:start:<point> / :end:<point>   the corner at the start and at the end cap
// A closed chain has no caps and none of the start and end names. Anything the kernel makes besides these (the rings where two path
// elements meet and the corners on them) is named after its neighbours (naming/carry.hpp nameTheRest).
#pragma once

#include "core/errors.hpp"
#include "features/sketch_input.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Wire.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// One element of the path chain: the id or name the names carry and its edge, turned so that it runs along the chain.
struct SweepPathElement {
    std::string name;
    TopoDS_Edge edge;
};

struct SweepParams {
    std::string featureId;
    std::string orientation = "frenet";  // frenet or fixed
    double twist = 0.0;                  // degrees about the path from its start to its end; frenet, open smooth chains only
    double scale = 1.0;                  // size at the end of the path relative to its start; greater than 0, open chains only
    TopoDS_Wire path;                    // the chain as ONE wire from the start of elements.front() to the end of elements.back()
    std::vector<SweepPathElement> elements;
    bool closed = false;
    CancelCheck cancelled;  // asked after every kernel call; EngineError(cancelled) when it answers true
};

struct SweepOutcome {
    std::optional<model::BodyShape> body;  // missing when the step failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
};

// The name of a path element inside the names of a swept part: a "#" would read as a piece number of the whole name
// (naming/resolve.hpp isPieceOf), so it is written "~".
std::string pathElementToken(const std::string& name);

// Sweeps the profiles (regions of one sketch, all on one frame) along the path and checks the result (checkTool): valid, one solid
// per group of profiles that touch, and the volume. The volume is known exactly (relative 1e-4) for a profile that stands
// perpendicular on an end of a planar path (any twist and scale), and for a fixed orientation (the profile's normal times the
// displacement of the path, with the scale law); otherwise it must not exceed an upper bound worked out from the path length, the
// bends, the twist and the scale. A kernel result that is invalid, or short of the volume, on a path that bends or turns tighter
// than the profile is wide or that crosses itself is sweep_self_intersects, naming the path elements.
// what names the step in messages ("Sweep f5").
SweepOutcome sweepProfiles(const std::vector<SketchProfile>& profiles, const SweepParams& p, const std::string& what);

} // namespace hc::features
