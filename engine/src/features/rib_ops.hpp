// The kernel work of a rib or a web wall, without a document: open curves of a sketch plane, a body, and
// the wall as a tool body ready to be joined. The step kind (rib.cpp) reads the sketch and combines the tool with the body.
//
// How a wall is built (never with BRepFeat_MakeLinearForm: with an arc it ends the process):
//   1. The curves are put in one chain; the chain is extended along its end tangents (inPlane) by a length that reaches
//      everywhere in the box of body and curves.
//   2. A slab of the thickness is made from the chain: inPlane, the region between the extended chain and a far line on one
//      side of it, pulled across the sketch plane by the thickness; normal, the chain thickened in the plane into a band,
//      pulled along the sketch normal.
//   3. The slab is split by the body (BRepAlgoAPI_Splitter); the piece that lies next to the middle of the chain and outside
//      the body is the wall. Which side of the chain (inPlane) or which way along the normal (normal) holds the wall is found
//      by trying both: the side whose piece is closed by the body (it reaches none of the artificial boundary faces of the slab)
//      and touches it. Both sides closed: the one with the smaller volume.
//   4. The faces of the piece that come from the slab get their roles; the faces that come from the body stay unnamed (a join
//      makes them inner faces, and combine names what is left after its neighbours).
#pragma once

#include "core/errors.hpp"
#include "features/sketch_input.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Edge.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features::rib {

// A curve id as it is written into the names of the wall's parts ("<step>:top:<token>") and the refs of its problems. One rule for
// every kind of curve id, so no character of the name grammar comes in with it: ':' (the separator of name parts) becomes '.', '@'
// (the mark of a copy, naming/copy.hpp) becomes '^', '#' (the mark of a piece, naming/resolve.hpp) becomes '~' (as pathElementToken
// of a sweep does). A sketch curve's own id holds none of them and stays as it is; a body edge ("f2:side:m1", a piece "...#2", a
// copy "...@f9.1") and a projected sketch curve ("@edge:b2/f4:start:t2") are rewritten.
std::string curveToken(const std::string& id);

// One curve of a chain, in the direction of the chain.
struct Piece {
    std::string id;
    TopoDS_Edge edge;       // as the sketch makes it (its own direction)
    bool reversed = false;  // the chain runs against the edge
    gp_Pnt from, to;        // chain direction
    gp_Vec dirFrom, dirTo;  // unit tangents at from and to, in chain direction
    double length = 0.0;
};

// Open curves joined at their ends. The direction is the one of the first curve; others join at either end.
struct Chain {
    std::vector<Piece> pieces;
    std::optional<protocol::Problem> problem;  // reference_unsuitable when the curves do not make one open chain
};

// The chain of the curves. what names the step at the start of messages ("Rib f5"), sketchId the sketch.
Chain makeChain(const std::vector<SketchEdge>& curves, const std::string& sketchId, const std::string& what);

// The plane a wall stands in. `given` (the frame of the sketch the curves come from) when there is one: every curve must lie in it,
// else reference_unsuitable. Without it (curves of body edges only) the plane is fitted through the curves: they must be planar and
// must not all lie on one straight line (a straight edge alone leaves the plane of the wall open). The normal of a fitted plane is
// the one whose largest component is positive; only the normal and the origin of the frame are used by the wall.
struct FrameOutcome {
    std::optional<model::Frame> frame;
    std::optional<protocol::Problem> problem;  // reference_unsuitable naming the curves
};
FrameOutcome wallFrame(const std::vector<SketchEdge>& curves, const std::optional<model::Frame>& given, const std::string& what);

struct RibParams {
    std::string step;  // id of the step: the names of the wall start with "<step>:"
    std::string what;  // "Rib f5", "Web f5 (curve c3)"
    model::Frame frame;
    double thickness = 0.0;  // mm, > 0: the total thickness
    std::string side;        // symmetric | one | other
    bool inPlane = true;
    std::optional<double> depth;  // mm, > 0
    // Appended to the role of every name (a web gives each wall the id of its curve, so the walls of one step never share a name).
    std::string suffix;
    CancelCheck cancelled;
};

struct RibOutcome {
    std::optional<model::BodyShape> tool;
    // rib_no_contact when no piece of the wall touches the body; reference_unsuitable, result_invalid or kernel_failed otherwise.
    std::optional<protocol::Problem> problem;
};

// Builds the wall of a chain as a tool body (valid, one solid, positive volume) for a join with `body`. Throws EngineError(cancelled)
// when the cancel check answers true; kernel exceptions are caught and become kernel_failed.
//
// Names (`<step>:` + role + suffix): the sides across the sketch plane face+ and face- (inPlane; normal: face+:<n> and face-:<n>, the
// n-th piece of the chain on the left and on the right), top:<curve> (the chain's own faces; normal: top, the face in the sketch
// plane), extend:start and extend:end (the extension of the chain's ends, inPlane), far (the end at the depth), side:start and
// side:end (the ends of a wall with a depth; normal: endcap:start and endcap:end).
RibOutcome buildRibTool(const model::BodyShape& body, const Chain& chain, const RibParams& p);

} // namespace hc::features::rib
