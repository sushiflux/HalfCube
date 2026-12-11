#include "features/combine_ops.hpp"

#include "core/errors.hpp"
#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <Message_ProgressRange.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>

#include <algorithm>
#include <map>
#include <memory>

namespace hc::features {

using namespace hc::model;
using namespace hc::model::detail;

namespace {

// Builds a boolean of `arguments` and `tools`. Non-destructive: the boolean must not touch the tolerances of its inputs,
// which are cached results of earlier steps (the body of an earlier step stays exactly as it was).
// The range lets a cancel stop the boolean between its intersection steps; the caller must ask the Interrupt before it reads
// the result. parallel: the kernel intersects the pairs of faces on several threads (kParallelBooleanFaces).
std::unique_ptr<BRepAlgoAPI_BooleanOperation> runBoolean(CombineOp op, const NCollection_List<TopoDS_Shape>& arguments,
                                                         const NCollection_List<TopoDS_Shape>& tools, const Message_ProgressRange& range, bool parallel) {
    std::unique_ptr<BRepAlgoAPI_BooleanOperation> b;
    switch (op) {
    case CombineOp::Join: b = std::make_unique<BRepAlgoAPI_Fuse>(); break;
    case CombineOp::Cut: b = std::make_unique<BRepAlgoAPI_Cut>(); break;
    case CombineOp::Intersect: b = std::make_unique<BRepAlgoAPI_Common>(); break;
    }
    b->SetArguments(arguments);
    b->SetTools(tools);
    b->SetNonDestructive(true);
    b->SetRunParallel(parallel);
    b->Build(range);
    return b;
}

// What the kernel was asked to do, for "the kernel did not ...".
std::string verbOf(CombineOp op) {
    switch (op) {
    case CombineOp::Join: return "fuse";
    case CombineOp::Cut: return "cut away";
    case CombineOp::Intersect: return "intersect the body with";
    }
    return "combine";
}

} // namespace

const char* nameOf(CombineOp op) {
    switch (op) {
    case CombineOp::Join: return "join";
    case CombineOp::Cut: return "cut";
    case CombineOp::Intersect: return "intersect";
    }
    return "join";
}

CombineOutcome combine(const BodyShape& target, const BodyShape& tool, CombineOp op, const CombineParams& p) {
    CombineOutcome out;
    const std::string& f = p.step;
    const std::string& label = p.label;
    // After every kernel call, before its result is looked at: a call the cancel stopped (or that ended after it) is never
    // judged, so it can neither become a problem of the step nor a body.
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(label); };
    try {
        stopHere();
        NCollection_List<TopoDS_Shape> arguments, tools;
        arguments.Append(target.shape);
        tools.Append(tool.shape);
        const bool parallel = target.faces.size() + tool.faces.size() >= kParallelBooleanFaces;
        const auto main = runBoolean(op, arguments, tools, interrupt.range(), parallel);
        stopHere();
        if (!main->IsDone() || main->HasErrors()) {
            out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel did not " + verbOf(op) + " " + p.toolWhat + " (" + kernelErrors(*main) + ").");
            return out;
        }
        // The boolean answers with a compound; a body of one solid is the solid itself. Several solids (a cut through
        // the middle) stay a compound: one body of several pieces.
        const TopoDS_Shape result = singleSolid(main->Shape());

        const kernel::ShapeFacts facts = kernel::inspectShape(result);
        stopHere();
        protocol::StepCheck check;
        check.valid = facts.valid;
        check.volume = facts.volume;
        check.faces = facts.faceCount;
        check.solids = facts.solidCount;
        out.check = check;
        out.solids = facts.solidCount;
        // Intersect: nothing in common leaves no solid at all. Named before the validity check, which says nothing useful about
        // an empty result.
        if (op == CombineOp::Intersect && facts.solidCount == 0) {
            out.problem = problem(protocol::problem::kIntersectEmpty,
                                  label + ": " + p.toolWhat + " and the body have no volume in common, so nothing of the body would be left.", {p.targetId});
            return out;
        }
        if (!facts.valid) {
            out.problem = problem(protocol::problem::kResultInvalid, label + ": the result is not a valid solid (" + facts.faults + ").");
            return out;
        }
        // A joined tool leaves the target's solids as they were, or fewer where it bridges two of them; one more is a part that touches none.
        // A body an earlier cut left in pieces already has several solids, so "one" is the count of the target, not a constant.
        const int targetSolids = std::max(1, solidCount(target.shape));
        if (op == CombineOp::Join && (facts.solidCount > targetSolids || facts.solidCount < 1)) {
            out.problem = problem(protocol::problem::kJoinDisjoint,
                                  label + ": " + p.toolWhat + " does not touch the body, so the result has " + std::to_string(facts.solidCount) + " separate solids instead of " +
                                      (targetSolids == 1 ? std::string("one") : "at most " + std::to_string(targetSolids)) + ".",
                                  {p.targetId});
            out.problem->values = std::map<std::string, double>{{"solids", static_cast<double>(facts.solidCount)}};
            return out;
        }
        // The count cannot tell a free solid of the tool from a bridge when the target and the tool both have several solids: a solid of the
        // tool that bridges two solids of the target takes one off the count, a free one adds one back. Then each solid of the tool is
        // looked at itself (a target or a tool of one solid needs no more than the count).
        if (op == CombineOp::Join && targetSolids > 1 && solidCount(tool.shape) > 1 && hasDetachedSolid(target.shape, tool.shape, stopHere)) {
            out.problem = problem(protocol::problem::kJoinDisjoint,
                                  label + ": a part of " + p.toolWhat + " does not touch the body, so it would stay a separate solid in the body.", {p.targetId});
            out.problem->values = std::map<std::string, double>{{"solids", static_cast<double>(facts.solidCount)}};
            return out;
        }
        out.targetVolume = volumeOf(target.shape);
        out.toolVolume = volumeOf(tool.shape);
        stopHere();
        if (op == CombineOp::Join && !(facts.volume - out.targetVolume > 1e-6 * out.toolVolume)) {
            out.problem = problem(protocol::problem::kJoinAddsNothing,
                                  label + ": " + p.toolWhat + " lies inside the body; the join adds no material (volume " + exactText(facts.volume) +
                                      " mm^3, body before " + exactText(out.targetVolume) + " mm^3).",
                                  {p.targetId});
            out.problem->values = std::map<std::string, double>{{"volume", facts.volume}, {"targetVolume", out.targetVolume}};
            return out;
        }
        // Independent of the operation itself: inclusion-exclusion with a second boolean of the same inputs (the common
        // volume for join and cut, the fused volume for intersect).
        const CombineOp checkOp = op == CombineOp::Intersect ? CombineOp::Join : CombineOp::Intersect;
        const auto second = runBoolean(checkOp, arguments, tools, interrupt.range(), parallel);
        stopHere();
        if (!second->IsDone() || second->HasErrors()) {
            out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel did not compute the " +
                                                                        (op == CombineOp::Intersect ? "fused" : "common") + " volume for the check (" +
                                                                        kernelErrors(*second) + ").");
            return out;
        }
        const double secondVolume = volumeOf(second->Shape());
        stopHere();
        if (op != CombineOp::Intersect) out.common = second->Shape();
        kernel::Expectation expect;
        switch (op) {
        case CombineOp::Join:
            out.commonVolume = secondVolume;
            expect.volume = out.targetVolume + out.toolVolume - secondVolume;
            break;
        case CombineOp::Cut:
            out.commonVolume = secondVolume;
            expect.volume = out.targetVolume - secondVolume;
            out.unchanged = !(secondVolume > 1e-6 * out.toolVolume);
            break;
        case CombineOp::Intersect:
            out.commonVolume = facts.volume;
            expect.volume = out.targetVolume + out.toolVolume - secondVolume;
            break;
        }
        // Join: no more solids than the target had (checked above: exactly one for a target of one solid). Cut and intersect may leave
        // several pieces. None at all is implausible for every operation.
        expect.solidCount = std::max(1, facts.solidCount);
        out.problem = checkResult(facts, expect, label, check);
        out.check = check;
        if (out.problem) return out;

        // Names on the result (the target's first, so it wins where its parts and the tool's become one), then the merge
        // of faces on one surface and edges on one curve, each with its own history.
        OpHistory history;
        history.step = f;
        history.entries = tool.history.entries;
        BodyShape inputs;
        inputs.faces = target.faces;
        inputs.faces.insert(inputs.faces.end(), tool.faces.begin(), tool.faces.end());
        inputs.edges = target.edges;
        inputs.edges.insert(inputs.edges.end(), tool.edges.begin(), tool.edges.end());
        inputs.vertices = target.vertices;
        inputs.vertices.insert(inputs.vertices.end(), tool.vertices.begin(), tool.vertices.end());
        for (const auto& [list, count] : {std::pair{&inputs.faces, target.faces.size()}, std::pair{&inputs.edges, target.edges.size()}, std::pair{&inputs.vertices, target.vertices.size()}})
            for (std::size_t i = count; i < list->size(); ++i) (*list)[i].rank = 1;
        BRepAlgoAPI_BooleanOperation& b = *main;
        const naming::ShapeHistory opHistory{[&](const TopoDS_Shape& s) { return b.IsDeleted(s); },
                                             [&](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return b.Modified(s); }};
        const BodyShape combined = naming::carryBody(result, inputs, opHistory, f, true, history);
        verifyNames(combined, label);
        stopHere();
        // ShapeUpgrade_UnifySameDomain takes no range: not stoppable from inside, asked right after.
        BodyShape body = naming::mergeSameDomain(combined, f, history);
        body.history = std::move(history);
        stopHere();

        // Every check again on the merged result: the merge may only join faces and edges, never change the solid.
        const kernel::ShapeFacts merged = kernel::inspectShape(body.shape);
        stopHere();
        protocol::StepCheck mergedCheck;
        out.problem = checkResult(merged, expect, label + " after merging faces", mergedCheck);
        out.check = mergedCheck;
        if (out.problem) return out;
        if (merged.faceCount > facts.faceCount || body.edges.size() > combined.edges.size() || body.vertices.size() > combined.vertices.size()) {
            out.problem = problem(protocol::problem::kResultImplausible, label + ": merging faces gave " + std::to_string(merged.faceCount) +
                                                                             " faces from " + std::to_string(facts.faceCount) +
                                                                             "; a merge can only make fewer faces, edges and vertices.");
            out.problem->values = std::map<std::string, double>{{"volume", merged.volume},
                                                                 {"expectedVolume", *expect.volume},
                                                                 {"faces", static_cast<double>(merged.faceCount)},
                                                                 {"solids", static_cast<double>(merged.solidCount)}};
            return out;
        }
        verifyNames(body, label);
        out.solids = merged.solidCount;
        out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const naming::NamingLost& e) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, label + ": " + e.what() + ".");
    } catch (const Standard_Failure&) {
        // A kernel exception after a stop is a consequence of the stop (an unfinished result read further), not a failure.
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

} // namespace hc::features
