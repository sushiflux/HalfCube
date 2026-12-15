// Copies of bodies for the steps that replicate what is there (pattern and mirror): which
// objects are copied, the copies themselves with their names and checks, and how they are combined. A kind only says where
// its copies go (one gp_Trsf and one copy word per place); everything else is the same for every such kind and lives here:
//
//   1. gatherReplicaSources  the objects of the step as bodies: source "bodies" takes each body as the steps before left it,
//                            source "steps" the tool bodies an earlier step published (ToolBodyData, features/body_operation.hpp:
//                            what it made before joining or cutting), all of one step together as ONE body. Each source is
//                            measured once (volume, faces, solids) for the checks of its copies.
//   2. makeReplicas          one copy per place and source (naming::transformedCopy: own geometry, every name with "@<copy word>"),
//                            each checked with checkTool against its source: valid, the same faces and solids, the volume times
//                            the cube of the scale factor of the transformation (a move, a turn or a mirror keeps it).
//   3. applyReplicas         applyBodyOperations with the copies in that order (place by place, within a place source by source):
//                            newBody makes one body per copy (solids of a copy that touch or overlap fused into one), join
//                            fuses them into the target one after the other, cut and
//                            intersect take them all. A join that fails because a copy touches nothing can be reported by place.
//
// The copy word. Names of copies are <source name>@<copy word> (naming/copy.hpp). The word is "<step>.<place>": the id of the
// replicating step, a dot, and the place of the copy in the kind's own layout ("f9.3" is place 3 of the pattern f9, "f9.2.1"
// place (2, 1); a mirror uses "<step>.m"). The place, never a position in a list, so leaving a place out renames no other copy.
// The step id, because two steps may copy the same source into the same body (a hole patterned along x by one pattern and along
// y by another, both cut from one plate): with the place alone both would name their copy f3:side:l1@1, and a body never holds a
// name twice. A copy of a copy appends its own word (f3:x0@f9.1@f12.m), so every name stays unique.
#pragma once

#include "core/errors.hpp"
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <gp_Trsf.hxx>

#include <cstddef>
#include <functional>
#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// ------------------------------------------------------------------------------------------------ the objects

// One object to copy, as a body with every part named.
struct ReplicaSource {
    std::string object;     // the body id or the step id, as the step lists it in objects
    model::BodyShape shape;
    // Measured once (kernel::inspectShape): what every copy is checked against.
    double volume = 0.0;
    int faces = 0;
    int solids = 0;
    bool freeForm = false;  // the source has B-spline or Bezier geometry (its volume is measured adaptively, see kernel/shape_check.hpp)
};

struct ReplicaSources {
    std::vector<ReplicaSource> sources;  // in the order of objects
    std::optional<protocol::Problem> problem;
    bool found() const { return !problem; }
};

// The objects of a pattern or mirror at the step being built (source "bodies" or "steps", as the protocol field says):
//   - a body that does not exist at this point (its step failed or was not built): upstream_failed naming that step;
//   - a step that failed: upstream_failed naming it; a step that published no tool body (a sketch, a construction step, a hole,
//     a step that changes a body without a tool of its own): reference_unsuitable naming it;
//   - a step's tool bodies (ToolBodyData::tool and moreTools) become one source: one compound with all their names.
// what names the step in messages ("Pattern f9"). Throws EngineError(cancelled) on a cancel.
ReplicaSources gatherReplicaSources(const std::string& source, const std::vector<std::string>& objects, const StepContext& ctx, const std::string& what);

// How many solids a step makes from its sources at `places` places: places times the solids of every source together (a source
// without a solid counts as one). This, not places times objects, is what the copy limit guards: a source "steps" copies every tool
// body of that step at once (a pattern of a pattern copies all of its copies), so counting objects would let a chain of patterns
// and mirrors multiply past the limit.
double replicaSolids(const std::vector<ReplicaSource>& sources, std::size_t places);

// pattern_too_many when replicaSolids is above kMaxPatternCopies (features/pattern_ops.hpp), with the values copies (that count)
// and allowed (the limit), naming the step; nothing otherwise. The limit holds for every step that copies (pattern and mirror), so
// every step makes at most that many solids and a step that copies earlier steps cannot multiply past it. what names the step in
// the message ("Pattern f9"), made the noun of what it makes ("copies", "mirror images").
std::optional<protocol::Problem> replicaCountProblem(const std::vector<ReplicaSource>& sources, std::size_t places, const std::string& what, const std::string& step,
                                                     const std::string& made);

// The objects as they are at this point, for the step's cache key: each id with the state of its body (stateKey) or the key of
// its step (hashed); "-" for one that is missing. Equal text = equal sources.
std::string replicaSourcesKey(const std::string& source, const std::vector<std::string>& objects, const StepContext& ctx);

// ------------------------------------------------------------------------------------------------ the copies

// The copy word of a place (see the head of this file): "<step>.<place>". place must be non-empty and hold neither '@', '#'
// nor ':' (EngineError(internal) otherwise).
std::string copyWord(const std::string& step, const std::string& place);

// One place a copy of every source goes to.
struct ReplicaPlace {
    gp_Trsf trsf;                   // from the source to the copy (any rigid move, a mirror, or with a scale factor)
    std::string word;               // the copy word (copyWord)
    std::string label;              // the place for messages: "place 3", "place (2, 1)", "the mirror image"
    std::vector<std::string> refs;  // how a problem names the place in its refs (a pattern: index1 and index2 as text)
};

struct Replicas {
    // For each place in order, for each source in order: tools[k] is the copy of source k % n at place k / n (n sources).
    std::vector<model::BodyShape> tools;
    std::vector<protocol::StepCheck> checks;  // checkTool of each copy
    std::optional<protocol::Problem> problem; // the first copy that fails its check (result_invalid, result_implausible)
    std::optional<protocol::StepCheck> check; // that copy's check
    bool ok() const { return !problem; }
};

// The copies of every source at every place, each checked (checkTool) against its source. what names the step ("Pattern f9");
// a failing copy is named with the place's label and the source ("Pattern f9 (copy of b1 at place 3)"). Throws
// EngineError(internal) for no source or no place and when the kernel refuses a transformation, EngineError(cancelled) on a cancel
// (asked after every copy).
Replicas makeReplicas(const std::vector<ReplicaSource>& sources, const std::vector<ReplicaPlace>& places, const std::string& step, const std::string& what,
                      const CancelCheck& cancelled = {});

// ------------------------------------------------------------------------------------------------ combining them

// The first copy that touches neither the target nor any copy before it (the rule a join checks them by: one after the other,
// each on what the ones before left), by the index into tools; nothing when every copy touches. "Touches": the kernel's distance
// between the shapes is at most the larger of their tolerances. Throws EngineError(cancelled) on a cancel (asked after every copy).
std::optional<std::size_t> firstDetachedCopy(const model::BodyShape& target, const std::vector<model::BodyShape>& tools, const CancelCheck& cancelled = {});

// What a kind says when a join fails because a copy touches nothing (join_disjoint): the problem naming that place.
using DetachedProblem = std::function<protocol::Problem(const ReplicaPlace& place, const protocol::Problem& joinProblem)>;

// applyBodyOperations with the copies of makeReplicas (their checks included; with newBody the step's check is the last copy's).
// The bodies a newBody step creates (createdBodies) are the copies in the order of tools; a different count is
// EngineError(bad_document) as there. When a join fails with join_disjoint and detached is given, the copy that does not touch is
// looked for (firstDetachedCopy) and the step fails with detached(its place, the join's problem) instead; the join's check stays.
StepOutcome applyReplicas(Replicas replicas, std::size_t sourceCount, const std::vector<ReplicaPlace>& places, const BodyOperationFields& op, const StepContext& ctx,
                          const BodyOperationParams& p, const DetachedProblem& detached = {});

// The same diagnosis with the source as well: the index into the sources (the order of the objects) of the copy that touches nothing.
using DetachedSourceProblem = std::function<protocol::Problem(const ReplicaPlace& place, std::size_t source, const protocol::Problem& joinProblem)>;

// applyReplicas as above, the problem of a copy that touches nothing made with its place and its source.
StepOutcome applyReplicas(Replicas replicas, std::size_t sourceCount, const std::vector<ReplicaPlace>& places, const BodyOperationFields& op, const StepContext& ctx,
                          const BodyOperationParams& p, const DetachedSourceProblem& detached);

} // namespace hc::features
