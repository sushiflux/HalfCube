#include "features/combine_ops.hpp"

#include "core/errors.hpp"
#include "kernel/interrupt.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BRepAlgoAPI_BuilderAlgo.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBndLib.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Message_ProgressRange.hxx>
#include <NCollection_List.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>

#include <algorithm>
#include <cmath>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <vector>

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

// The solids of a tool to hand to the booleans as tools of their own, or nothing when the tool goes in as the one shape it is. The kernel
// never intersects the parts of one argument with each other (its pair iterator skips every pair from the same argument, and the boolean
// specification asks for arguments that do not interfere with themselves). A tool whose solids touch or overlap - two emboss regions that
// share a curve, the overlapping copies of a pattern taken as one tool by a mirror or a pattern of that step - then gives a result with
// crossing wires (BRepCheck_IntersectingWires). As separate tools the kernel intersects them like any two arguments, and the tools of a
// boolean count as their union. A tool whose solids lie clear of each other stays one argument, so its result, the order of its parts and
// its names stay exactly what they were. `checkpoint` is called after every distance and may throw to stop (a cancel).
std::vector<TopoDS_Shape> solidsThatMeet(const TopoDS_Shape& tool, const std::function<void()>& checkpoint) {
    std::vector<TopoDS_Shape> solids;
    for (TopExp_Explorer e(tool, TopAbs_SOLID); e.More(); e.Next()) solids.push_back(e.Current());
    if (solids.size() < 2) return {};
    // The boxes from the geometry, not from a mesh (a mesh's box can stay inside a curved face), widened by the tolerances: a pair whose
    // boxes stay apart cannot touch, only the others are measured.
    std::vector<Bnd_Box> boxes(solids.size());
    std::vector<double> tolerances(solids.size());
    for (std::size_t i = 0; i < solids.size(); ++i) {
        tolerances[i] = vertexTolerance(solids[i]);
        BRepBndLib::Add(solids[i], boxes[i], false);
        boxes[i].Enlarge(std::max(Precision::Confusion(), tolerances[i]));
    }
    // Boxes that follow the geometry, made once for the solids whose first boxes meet. The first boxes of a free-form solid take in the
    // control points of its surfaces: those of eight letters engraved in a lofted side all met each other, and the 28 distances between
    // them took 17 s of the 27 s of the step. These come from a search on the surface, not from a bound, so they get a margin of a
    // hundredth of their size; a pair they do not separate is still measured.
    std::vector<std::optional<Bnd_Box>> closeBoxes(solids.size());
    const auto closeBox = [&](std::size_t i) -> const Bnd_Box& {
        if (!closeBoxes[i]) {
            Bnd_Box box;
            BRepBndLib::AddOptimal(solids[i], box, false, false);
            if (box.IsVoid()) box = boxes[i];
            else box.Enlarge(std::max(Precision::Confusion(), tolerances[i]) + 0.01 * std::sqrt(box.SquareExtent()));
            closeBoxes[i] = box;
            if (checkpoint) checkpoint();
        }
        return *closeBoxes[i];
    };
    for (std::size_t i = 0; i < solids.size(); ++i)
        for (std::size_t j = i + 1; j < solids.size(); ++j) {
            if (boxes[i].IsOut(boxes[j]) || closeBox(i).IsOut(closeBox(j))) continue;
            const bool apart = isApart(solids[i], solids[j], tolerances[i], tolerances[j]);
            if (checkpoint) checkpoint();
            if (!apart) return solids;
        }
    return {};
}

// The volume of the union of solids that touch or overlap (their plain sum counts the overlap twice): from a fuse of them, independent of
// the operation it checks. Nothing when the kernel cannot fuse them.
std::optional<double> unionVolume(const std::vector<TopoDS_Shape>& solids, const Message_ProgressRange& range, bool parallel) {
    NCollection_List<TopoDS_Shape> first, rest;
    first.Append(solids.front());
    for (std::size_t i = 1; i < solids.size(); ++i) rest.Append(solids[i]);
    const auto fused = runBoolean(CombineOp::Join, first, rest, range, parallel);
    if (!fused->IsDone() || fused->HasErrors()) return std::nullopt;
    return volumeOf(fused->Shape());
}

// The volume of the union of solids that touch or overlap, built another way than their fuse: the general fuse splits them into the pieces
// they make together (a piece that lies inside several of them is one piece), and the pieces are summed. The check of uniteMeetingSolids,
// independent of the fuse it checks like the second boolean of combine(). Nothing when the kernel cannot split them.
std::optional<double> splitVolume(const std::vector<TopoDS_Shape>& solids, const Message_ProgressRange& range, bool parallel) {
    NCollection_List<TopoDS_Shape> all;
    for (const TopoDS_Shape& s : solids) all.Append(s);
    BRepAlgoAPI_BuilderAlgo split;
    split.SetArguments(all);
    split.SetNonDestructive(true);
    split.SetRunParallel(parallel);
    split.Build(range);
    if (!split.IsDone() || split.HasErrors()) return std::nullopt;
    // Each piece once, however many of the solids it lies in.
    ShapeMap pieces;
    TopExp::MapShapes(split.Shape(), TopAbs_SOLID, pieces);
    double volume = 0.0;
    for (int i = 1; i <= pieces.Extent(); ++i) volume += volumeOf(pieces(i));
    return volume;
}

// True for a shape with a B-spline face of many spans, like the skin of a long pipe. The kernel takes such a face as a whole for every edge it
// meets, which costs tens of milliseconds for one edge.
bool hasLongFace(const TopoDS_Shape& shape) {
    constexpr int kManyKnots = 16;
    for (TopExp_Explorer it(shape, TopAbs_FACE); it.More(); it.Next()) {
        const auto surface = occ::down_cast<Geom_BSplineSurface>(BRep_Tool::Surface(TopoDS::Face(it.Current())));
        if (!surface.IsNull() && std::max(surface->NbUKnots(), surface->NbVKnots()) >= kManyKnots) return true;
    }
    return false;
}

// Whether a boolean runs on several threads: from kParallelBooleanFaces faces on, and with a long free-form face already from the first one.
bool worthThreads(std::size_t faces, const TopoDS_Shape& a, const TopoDS_Shape& b) { return faces >= kParallelBooleanFaces || hasLongFace(a) || hasLongFace(b); }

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
        const std::vector<TopoDS_Shape> meeting = solidsThatMeet(tool.shape, stopHere);
        if (meeting.empty()) {
            tools.Append(tool.shape);
        } else {
            for (const TopoDS_Shape& s : meeting) tools.Append(s);
        }
        const bool parallel = worthThreads(target.faces.size() + tool.faces.size(), target.shape, tool.shape);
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
        if (meeting.empty()) {
            out.toolVolume = volumeOf(tool.shape);
        } else {
            const std::optional<double> united = unionVolume(meeting, interrupt.range(), parallel);
            stopHere();
            if (!united) {
                out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel did not fuse the touching solids of " + p.toolWhat + " to measure their volume for the check.");
                return out;
            }
            out.toolVolume = *united;
        }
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
        // volume for join and cut, the fused volume for intersect). It computes its own intersection on purpose: run on the one of
        // the first boolean it saves about a tenth of the time, but the body then came out with another display mesh.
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

        // Every check again on the merged result: the merge may only join faces and edges, never change the solid. Where it joined nothing,
        // the shape is still the one that was checked above.
        const kernel::ShapeFacts merged = body.shape.IsEqual(result) ? facts : kernel::inspectShape(body.shape);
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

UniteOutcome uniteMeetingSolids(const BodyShape& tool, const CombineParams& p) {
    UniteOutcome out;
    const std::string& f = p.step;
    const std::string& label = p.label;
    kernel::Interrupt interrupt(p.cancelled);
    const auto stopHere = [&] { interrupt.throwIfStopped(label); };
    try {
        stopHere();
        const std::vector<TopoDS_Shape> meeting = solidsThatMeet(tool.shape, stopHere);
        if (meeting.empty()) return out;
        // Every solid an argument of its own: the kernel intersects the arguments of a boolean with each other, never the parts of one.
        NCollection_List<TopoDS_Shape> first, rest;
        first.Append(meeting.front());
        for (std::size_t i = 1; i < meeting.size(); ++i) rest.Append(meeting[i]);
        const bool parallel = worthThreads(tool.faces.size(), tool.shape, tool.shape);
        const auto main = runBoolean(CombineOp::Join, first, rest, interrupt.range(), parallel);
        stopHere();
        if (!main->IsDone() || main->HasErrors()) {
            out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel did not fuse the touching solids of " + p.toolWhat + " (" + kernelErrors(*main) + ").");
            return out;
        }
        const TopoDS_Shape result = singleSolid(main->Shape());
        const kernel::ShapeFacts facts = kernel::inspectShape(result);
        stopHere();
        protocol::StepCheck check;
        check.valid = facts.valid;
        check.volume = facts.volume;
        check.faces = facts.faceCount;
        check.solids = facts.solidCount;
        out.check = check;
        if (!facts.valid) {
            out.problem = problem(protocol::problem::kResultInvalid, label + ": the result is not a valid solid (" + facts.faults + ").");
            return out;
        }
        const auto given = static_cast<int>(meeting.size());
        if (facts.solidCount < 1 || facts.solidCount > given) {
            out.problem = problem(protocol::problem::kResultImplausible, label + ": fusing " + std::to_string(given) + " solids of " + p.toolWhat +
                                                                             " that touch or overlap gave " + std::to_string(facts.solidCount) + " solids; at most " +
                                                                             std::to_string(given) + " were expected.");
            out.problem->values = std::map<std::string, double>{{"volume", facts.volume}, {"solids", static_cast<double>(facts.solidCount)}};
            return out;
        }
        double sum = 0.0, largest = 0.0;
        for (const TopoDS_Shape& s : meeting) {
            const double v = volumeOf(s);
            sum += v;
            largest = std::max(largest, v);
        }
        stopHere();
        // As many solids as went in: they meet only along edges or at points (solids that overlap or share a face become one), so they
        // hold nothing twice and the tool stays exactly as it is. Their volume is then their sum; anything else is a fuse gone wrong.
        if (facts.solidCount == given) {
            if (std::abs(facts.volume - sum) > 1e-6 * sum) {
                out.problem = problem(protocol::problem::kResultImplausible, label + ": fusing " + std::to_string(given) + " solids of " + p.toolWhat +
                                                                                 " that only touch gave the volume " + exactText(facts.volume) + " mm^3 instead of their sum " +
                                                                                 exactText(sum) + " mm^3.");
                out.problem->values = std::map<std::string, double>{{"volume", facts.volume}, {"expectedVolume", sum}};
                return out;
            }
            return UniteOutcome{};
        }
        // The volume: never more than the solids' sum nor less than the largest of them, and that of an independent construction of the
        // union (splitVolume), compared like every result (checkResult, relative 1e-6).
        if (facts.volume > sum * (1.0 + 1e-6) || facts.volume < largest * (1.0 - 1e-6)) {
            out.problem = problem(protocol::problem::kResultImplausible, label + ": the fused solids of " + p.toolWhat + " have the volume " + exactText(facts.volume) +
                                                                             " mm^3, outside what they can enclose together (" + exactText(largest) + " to " +
                                                                             exactText(sum) + " mm^3).");
            out.problem->values = std::map<std::string, double>{{"volume", facts.volume}, {"largest", largest}, {"sum", sum}};
            return out;
        }
        const std::optional<double> split = splitVolume(meeting, interrupt.range(), parallel);
        stopHere();
        if (!split) {
            out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel did not split the touching solids of " + p.toolWhat + " to measure their union for the check.");
            return out;
        }
        kernel::Expectation expect;
        expect.volume = *split;
        expect.solidCount = facts.solidCount;
        out.problem = checkResult(facts, expect, label, check);
        out.check = check;
        if (out.problem) return out;

        // Names through the fuse's history, as combine() carries them: the parts of a solid earlier in the tool are listed first and with
        // the lower rank, so where parts of two solids become one the earlier solid's name wins by rule, not by the order of a list. Then
        // the merge of faces on one surface and edges on one curve (pieces of one face only: the tool has no parts of this step's own).
        std::vector<ShapeMap> partsOf(meeting.size());
        for (std::size_t i = 0; i < meeting.size(); ++i) {
            TopExp::MapShapes(meeting[i], TopAbs_FACE, partsOf[i]);
            TopExp::MapShapes(meeting[i], TopAbs_EDGE, partsOf[i]);
            TopExp::MapShapes(meeting[i], TopAbs_VERTEX, partsOf[i]);
        }
        const auto rankOf = [&](const Named& n) {
            for (std::size_t i = 0; i < partsOf.size(); ++i)
                if (partsOf[i].Contains(n.shape)) return static_cast<int>(i);
            return given;
        };
        BodyShape inputs;
        inputs.faces = tool.faces;
        inputs.edges = tool.edges;
        inputs.vertices = tool.vertices;
        for (std::vector<Named>* list : {&inputs.faces, &inputs.edges, &inputs.vertices}) {
            for (Named& n : *list) n.rank = rankOf(n);
            std::stable_sort(list->begin(), list->end(), [](const Named& a, const Named& b) { return a.rank < b.rank; });
        }
        OpHistory history;
        history.step = f;
        history.entries = tool.history.entries;
        BRepAlgoAPI_BooleanOperation& b = *main;
        const naming::ShapeHistory opHistory{[&](const TopoDS_Shape& s) { return b.IsDeleted(s); },
                                             [&](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return b.Modified(s); }};
        const BodyShape combined = naming::carryBody(result, inputs, opHistory, f, true, history);
        verifyNames(combined, label);
        stopHere();
        BodyShape body = naming::mergeSameDomain(combined, f, history);
        body.history = std::move(history);
        stopHere();

        // Every check again on the merged result: the merge may only join faces and edges, never change the solid. Where it joined nothing,
        // the shape is still the one that was checked above.
        const kernel::ShapeFacts merged = body.shape.IsEqual(result) ? facts : kernel::inspectShape(body.shape);
        stopHere();
        protocol::StepCheck mergedCheck;
        out.problem = checkResult(merged, expect, label + " after merging faces", mergedCheck);
        out.check = mergedCheck;
        if (out.problem) return out;
        if (merged.faceCount > facts.faceCount || body.edges.size() > combined.edges.size() || body.vertices.size() > combined.vertices.size()) {
            out.problem = problem(protocol::problem::kResultImplausible, label + ": merging faces gave " + std::to_string(merged.faceCount) + " faces from " +
                                                                             std::to_string(facts.faceCount) + "; a merge can only make fewer faces, edges and vertices.");
            out.problem->values = std::map<std::string, double>{{"volume", merged.volume},
                                                                 {"expectedVolume", *expect.volume},
                                                                 {"faces", static_cast<double>(merged.faceCount)},
                                                                 {"solids", static_cast<double>(merged.solidCount)}};
            return out;
        }
        verifyNames(body, label);
        out.body = std::move(body);
    } catch (const EngineError&) {
        throw;
    } catch (const naming::NamingLost& e) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, label + ": " + e.what() + ".");
    } catch (const Standard_Failure&) {
        stopHere();
        out.problem = problem(protocol::problem::kKernelFailed, label + ": the kernel failed (" + describeFailure() + ").");
    }
    return out;
}

} // namespace hc::features
