// What a step reads from an earlier sketch: a closed region (ProfileRef) as a planar face whose edges and vertices carry
// the sketch's curve and point ids, and open curves as kernel edges and wires on the sketch plane. Shared by every kind
// that takes profiles or sketch curves (extrude, revolve, sweep, loft, rib, emboss, coil, pipe), so the region lookup and
// its problems are the same everywhere. The extrusion's messages are kept word for word (its recorded answers compare them).
#pragma once

#include "features/feature.hpp"
#include "features/sketch.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Wire.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// A closed region of a solved sketch and the plane it lies on.
struct SketchProfile {
    model::RegionInfo region;
    model::Frame frame;
};

struct ProfileLookup {
    std::optional<SketchProfile> profile;  // missing when the step cannot use the region
    std::optional<protocol::Problem> problem;
};

// The region a ProfileRef names, as the sketch step published it at this point of the rebuild (never guessed):
// upstream_failed when the sketch failed (also one that published no data, as a step listed in crashedSteps), profile_open when it has no closed region at all, profile_not_found when the key
// matches no region. A key of the rule before curves were split where they cross is still found on sketches of origin
// planes (SketchStepData::earlierRegions). what names the step at the start of every message ("Extrusion f3").
// Throws EngineError(internal) when the sketch was not built before the step (the rebuild's order guarantees it was).
ProfileLookup findProfile(const protocol::ProfileRef& ref, const StepContext& ctx, const std::string& what);

// The planar face of a region on the frame (model::checkedProfileFace): edges named by curve or piece id, vertices by point
// group or crossing, checked with BRepCheck_Analyzer (result_invalid naming the region otherwise).
model::CheckedProfileFace profileFace(const model::RegionInfo& region, const model::Frame& frame, const std::string& what, const CancelCheck& cancelled = {});

// One curve of a solved sketch as a kernel edge on the sketch plane, named by the curve id.
struct SketchEdge {
    std::string curve;
    TopoDS_Edge edge;
};

// The edge of a line, circle, arc, ellipse, ellipse arc, spline or conic of the sketch (construction curves included: the
// kind decides what it takes), in the direction the curve runs (a line from p1 to p2, circles, arcs and ellipses
// counter-clockwise seen from the sketch normal, a spline along its knots, a conic from start to end). Nothing for an id
// that is no such curve (a point, a text, a pattern, a projected curve) or for a curve the kernel cannot make an edge of
// (no length). Throws EngineError(cancelled) never; kernel exceptions are caught and give nothing.
std::optional<SketchEdge> sketchCurveEdge(const SketchStepData& sketch, const std::string& curve);

struct SketchWire {
    std::optional<TopoDS_Wire> wire;  // missing when the curves do not form one chain
    std::vector<SketchEdge> edges;    // the edges in the order given (as built, before the wire joined them)
    std::optional<protocol::Problem> problem;
};

// The curves as one connected wire, in the order given (each curve joined to the next at an end, within the kernel's
// tolerance): an open chain or a closed loop. reference_unsuitable naming the curves when one of them has no edge or they
// do not form one chain. sketchId and what name the sketch and the step in the message.
SketchWire sketchWire(const SketchStepData& sketch, const std::string& sketchId, const std::vector<std::string>& curves, const std::string& what);

} // namespace hc::features
