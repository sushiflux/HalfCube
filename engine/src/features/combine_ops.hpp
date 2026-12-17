// Combining two bodies with a boolean: join (fuse), cut (target minus tool) and intersect (what both enclose), with the
// persistent names carried through the boolean's own history (naming/carry.hpp) and the result checked afterwards with
// BRepCheck_Analyzer and an independent volume check. Shared by every step that combines a tool body with a target body
// (extrusions, later revolutions, sweeps, holes, the combine step itself).
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Shape.hxx>

#include <cstddef>
#include <optional>
#include <string>

namespace hc::features {

enum class CombineOp { Join, Cut, Intersect };

// From this many named faces of target and tool together, both booleans of a combine (the operation and its independent check) run the
// kernel's intersections on several threads (BRepAlgoAPI SetRunParallel). Below it they run on one thread as before. Every check stays as it
// is. Measured on 2026-12-03 (release build, the 66-turn M10 thread, 270 faces in the groove): the operation 1.6 s -> 0.4 s, the check
// 1.75 s -> 0.53 s, the whole combine 4.4 s -> 2.0 s; a plain extrusion has a few dozen faces and stays on one thread. A target or a tool
// with a long free-form face (the skin of a pipe along a curve) takes several threads whatever the number of faces.
inline constexpr std::size_t kParallelBooleanFaces = 200;

// "join", "cut", "intersect": the words the protocol uses for these operations.
const char* nameOf(CombineOp op);

struct CombineParams {
    std::string step;      // the step this is part of; the tool's own names start with "<step>:"
    std::string targetId;  // id of the target body; only goes into problem refs
    std::string label;     // names the operation at the start of every message, e.g. "Extrusion f5 (join to body b1)"
    std::string toolWhat = "the tool body";  // how messages name the tool, e.g. "the extruded part"
    // Polled inside both booleans (kernel/interrupt.hpp) and asked after every kernel call; when it answers true, combine
    // throws EngineError(cancelled) instead of returning an outcome. Empty: never cancelled.
    CancelCheck cancelled;
};

struct CombineOutcome {
    std::optional<model::BodyShape> body;  // missing when the operation failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
    // Facts for the caller, which decides about remarks the protocol has no problem code for yet (a cut that removes
    // nothing, a cut that leaves several pieces). Set as far as the operation got.
    int solids = 0;            // solids of the result
    double targetVolume = 0.0;
    double toolVolume = 0.0;
    double commonVolume = 0.0;  // join and cut: what target and tool share; intersect: the volume of the result
    TopoDS_Shape common;        // join and cut: the solids target and tool share
    bool unchanged = false;     // cut: the tool does not reach into the target, the body keeps its volume
};

// Combines `tool` with `target` (neither is changed: non-destructive boolean, so cached results of earlier steps stay
// exactly as they were). Names: the target's names first, then the tool's (see naming/carry.hpp): a face, edge or vertex
// left in place keeps its name, a piece of a cut-up one gets #1, #2 ... by position, where parts of target and tool
// become one the target's name wins, a removed part loses its name, intersection edges and vertices are named after
// their neighbours (<step>:edge:<face>|<face>, <step>:vertex:<edge>|...). Then faces on one surface and edges on one curve
// are merged where a face of the target meets a face of the tool, or pieces of one face meet again (mergeSameDomain).
//
// A tool of several solids may have solids that touch or overlap each other (emboss regions that share a curve, the overlapping copies
// of a pattern mirrored or patterned as one step): those solids go into the booleans as tools of their own, so the kernel intersects
// them with each other, and the tool counts as their union (its volume for the checks from a fuse of them). A tool whose solids lie
// clear of each other goes in as the one shape it is.
//
// Checks, each a named problem:
// - every op: the kernel built it (kernel_failed), the result is valid (result_invalid), its volume matches an
//   independent boolean (result_implausible, relative 1e-6): join = target + tool - common, cut = target - common,
//   intersect = target + tool - fused; again after merging, where the counts of faces, edges and vertices may only go down;
// - join: no more solids than the target had, so one for a target of one solid (join_disjoint: the tool touches none of them). Where target and
//   tool both have several solids every solid of the tool must touch the body too (join_disjoint): a solid that bridges two solids of the target
//   takes one off the count and would hide a free one. The join adds material (join_adds_nothing);
// - intersect: tool and target have volume in common (intersect_empty);
// - cut and intersect: at least one solid is left (result_implausible); several solids are accepted and stay one body
//   (solids says how many).
// A cancel (p.cancelled) is checked before any of these: a boolean it stopped is never reported as kernel_failed.
CombineOutcome combine(const model::BodyShape& target, const model::BodyShape& tool, CombineOp op, const CombineParams& p);

struct UniteOutcome {
    std::optional<model::BodyShape> body;  // the united body; missing when the solids lie clear of each other (nothing to do) or on a problem
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;  // of the united body, as far as it got
};

// The body a tool becomes as a new body when solids of it touch or overlap each other: the overlapping copies of a pattern mirrored or
// patterned as one step into new bodies, two emboss regions that share a curve copied that way. As they are, such solids would be one body
// that holds the overlap twice (its volume their sum, not their union), and every boolean on it later meets the kernel rule that the parts
// of one argument are never intersected with each other. So they are fused, each solid an argument of its own; solids that lie clear of all
// the others stay solids of the same body. Nothing (no body, no problem) when every solid lies clear of the others, or when they meet only
// along edges or at points (the fuse leaves as many solids as went in, their volume the sum): the tool stays exactly as it is, its solids,
// their order and their names.
//
// Names as combine() carries them (naming/carry.hpp): a part left in place keeps its name, a piece of a cut-up part gets #1, #2 ... by
// position, where parts of two solids become one the name of the solid earlier in the tool wins, a part inside another solid loses its
// name, the new intersection edges and vertices are named after their faces (<step>:edge:<face>|<face>); then pieces of one face are
// merged again (mergeSameDomain).
//
// Checks, each a named problem: the kernel built it (kernel_failed), the result is valid (result_invalid), it has no more solids than went
// in, with as many its volume is their sum, with fewer it lies between the largest solid's and their sum (result_implausible), and it
// matches the volume of the union measured another way, from the pieces of a general fuse of the same solids (result_implausible,
// relative 1e-6); all again after merging faces.
// A cancel (p.cancelled) throws EngineError(cancelled) like combine().
UniteOutcome uniteMeetingSolids(const model::BodyShape& tool, const CombineParams& p);

} // namespace hc::features
