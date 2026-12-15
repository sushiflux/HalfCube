// What a body-building step does with the body it makes (protocol field group BodyOperation): a new body, or
// join, cut or intersect with existing bodies through combine (features/combine_ops.hpp). Shared by every such kind
// (revolve, sweep, loft, primitives, coil, pipe, pattern, mirror, thicken, and the extrusion once it takes cut and
// intersect), so the rules live in one place:
//
//   - newBody: the tool body becomes the body named by `body`; nothing else changes. Solids of the tool that touch or overlap each
//     other are fused into one first (uniteMeetingSolids, features/combine_ops.hpp), so a body never holds an overlap twice; a tool
//     whose solids lie clear of each other becomes the body exactly as it is. The fused body is also what ToolBodyData publishes.
//   - join: the tool is fused into `body` (combine Join: one solid, it must add material). One target only.
//   - cut: the tool is removed from `body` and every body of moreTargets. A target the tool does not reach stays as it is
//     and is not reported as changed; when the tool reaches none of them the step fails with cut_misses. A target cut into
//     several solids stays one body (F3).
//   - intersect: of `body` and every body of moreTargets only what they have in common with the tool is left; a target
//     with nothing in common fails the step with intersect_empty (nothing of it would be left, and an intersection never
//     removes a body).
//   - No target is ended: join, cut and intersect change bodies, only the combine step consumes them.
//   - Every target is combined with the same tool body; a failure of any target fails the whole step (a failed step
//     leaves every body as it was).
//
// The tool body is published as ToolBodyData, so patterns and mirrors can copy what a step made (source "steps") instead
// of the body it changed.
#pragma once

#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "kernel/shape_check.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// The tool body of a body step before it was combined with its targets, for patterns and mirrors (source "steps").
// Published by applyBodyOperation whenever the step succeeds, whatever its operation.
struct ToolBodyData : StepData {
    model::BodyShape tool;
    std::string operation;  // newBody, join, cut or intersect
    // A step with several tool bodies (applyBodyOperations): the tools after the first one, in order. Empty otherwise.
    std::vector<model::BodyShape> moreTools;
};

// The fields of the field group BodyOperation, as every kind that includes it has them.
struct BodyOperationFields {
    const std::string& operation;
    const std::string& body;
    const std::optional<std::vector<std::string>>& moreTargets;
};

// The fields of any protocol step type that includes BodyOperation.
template <class F>
BodyOperationFields bodyOperationOf(const F& f) {
    return {f.operation, f.body, f.moreTargets};
}

// The combine operation of a protocol word (join, cut, intersect); nothing for newBody.
std::optional<CombineOp> combineOpOf(const std::string& operation);

// The document checks of a body operation (checkDocument): newBody creates `body` (listed in a component as created by
// this step, created once; with `alsoListed` every other body the components list as created by this step is created too,
// for patterns and mirrors that make one body per copy); join, cut and intersect need targets that earlier steps create,
// each named once; moreTargets only with cut and intersect. where: the path of the step ("document.timeline[4]").
void checkBodyOperation(const BodyOperationFields& op, DocumentScan& scan, const std::string& where, const std::string& step, bool alsoListed = false);

// The steps the operation needs: the creators of its targets (none for newBody).
std::vector<std::string> bodyOperationNeeds(const BodyOperationFields& op, const StepContext& ctx);

// The part of a step key the operation adds: the operation, the bodies and, for targets, the keys of their states.
std::string bodyOperationKey(const BodyOperationFields& op, const StepContext& ctx);

struct BodyOperationParams {
    std::string step;      // id of the step
    std::string what;      // the step for messages: "Revolution f5"
    std::string toolWhat;  // how messages name the tool: "the revolved part"
};

// Applies the operation to a tool body the kind has built and checked (BRepCheck_Analyzer and its own plausibility check;
// applyBodyOperation does not check the tool again). Checks the model extent of the tool and of every result, combines
// with every target and returns the step's outcome: state ok with the changed bodies and ToolBodyData, or state error
// with the problem and no bodies. Throws EngineError(cancelled) when the cancel check answers true.
StepOutcome applyBodyOperation(model::BodyShape tool, const BodyOperationFields& op, const StepContext& ctx, const BodyOperationParams& p);

// ------------------------------------------------------------------------------------------------ the check of a tool body

// The check every kind runs on the tool body it built, before applyBodyOperation: every face, edge and vertex carries exactly
// one name (a violation is a bug of the kind: EngineError(internal)), then BRepCheck_Analyzer and the plausibility check
// against what the kind expects (kernel::inspectShape, kernel::checkPlausible). check holds the values for StepStatus.check;
// problem is result_invalid or result_implausible naming what ("Revolution f5") with the measured and expected values.
// Throws EngineError(cancelled) when the cancel check answers true after the kernel calls.
struct ToolCheck {
    protocol::StepCheck check;
    std::optional<protocol::Problem> problem;
    bool ok() const { return !problem; }
};
ToolCheck checkTool(const model::BodyShape& tool, const kernel::Expectation& expect, const std::string& what, const CancelCheck& cancelled = {});

// applyBodyOperation that also reports the tool's check: with newBody, StepStatus.check is toolCheck (the overload without it
// leaves the check of a new body empty); join, cut and intersect report the combine's check as before.
StepOutcome applyBodyOperation(model::BodyShape tool, const BodyOperationFields& op, const StepContext& ctx, const BodyOperationParams& p,
                               const protocol::StepCheck& toolCheck);

// The bodies a step creates with newBody, as the components list them: op.body first, then every other body the components
// list as created by the step, in the order of the component lists (the order the app writes the copies in). checkBodyOperation
// with alsoListed made sure each is created once.
std::vector<std::string> createdBodies(const BodyOperationFields& op, const StepContext& ctx, const std::string& step);

// Several tool bodies at once (the copies of a pattern or a mirror), each built and checked by the kind:
//   - newBody: one tool = one body, tools[i] becomes createdBodies(op, ctx, p.step)[i], its solids that touch or overlap fused
//     as with one tool. A different count is a document the app wrote wrong: EngineError(bad_document) naming both counts.
//     StepStatus.check is the last tool's check when given (that of its fused body when it was fused).
//   - join: the tools are fused into op.body one after the other, in the order given; each must touch the body as the tools
//     before left it (join_disjoint otherwise) and add material (join_adds_nothing).
//   - cut: every tool is removed from every target, one after the other. A tool that misses a target is skipped for it; a
//     target no tool reaches stays as it is; when no tool reaches any target the step fails with cut_misses.
//   Join and cut make tools that lie clear of each other in one boolean where the result is the same (features/combine_many.hpp).
//   - intersect: of every target only what lies inside at least one of the tools is left (the union of the tools, not their
//     common part). A target that no tool reaches fails the step with intersect_empty; a target that lies wholly inside the
//     tools stays as it is.
// With one tool this is exactly applyBodyOperation. toolChecks: one per tool or empty. ToolBodyData carries tools[0] as tool and
// the rest as moreTools. Throws EngineError(internal) for an empty list and EngineError(cancelled) on a cancel.
StepOutcome applyBodyOperations(std::vector<model::BodyShape> tools, const BodyOperationFields& op, const StepContext& ctx, const BodyOperationParams& p,
                                const std::vector<protocol::StepCheck>& toolChecks = {});

// ------------------------------------------------------------------------------------------------ tools a step combines itself

// The tool bodies of a step that combines them with its body itself, outside applyBodyOperation (a hole: its drilled parts,
// an emboss: the raised or engraved part), published like applyBodyOperation publishes its tool: as ToolBodyData, so patterns
// and mirrors of the step (source "steps") copy them and everything that reads ToolBodyData finds them. operation: what the
// tools did, join (raised, added) or cut (engraved, drilled), or newBody and intersect. tools in order, the first becomes
// ToolBodyData::tool, the rest moreTools. Sets out.data (only on a step that built: state ok or warning; a failed step
// publishes nothing). Throws EngineError(internal) for an empty list. A kind that publishes more derives its data from
// ToolBodyData (thread::ThreadToolData) instead.
void publishTools(StepOutcome& out, const std::string& operation, std::vector<model::BodyShape> tools);

} // namespace hc::features
