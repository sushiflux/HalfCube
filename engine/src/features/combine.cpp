// The combine step of the timeline: bodies that already exist are joined to, cut from or intersected with a target
// body, one tool after the other in the order the step lists them. The target keeps its id and is changed in place; the tools end with
// the step (StepOutcome::ended, ModelResult.endedBodies) unless keepTools, and a kept tool is only read.
//
// The work is combine() of features/combine_ops.hpp, the one boolean every body step uses, with the names carried through its history
// and the result checked against an independent boolean. What this file adds is what only a step of its own has:
//   - the tools come from earlier steps, so their names are already persistent names of the document; they are carried as they are
//     (the target's first, so where parts of both become one the target's name wins), and nothing is renamed unless the two bodies
//     carry the same name (withoutClashes);
//   - the boolean's own merge joins only faces of the step's own parts, and a combine has none (every face is a face of an earlier step),
//     so the faces of the target and of a tool that lie on one surface and share an edge are merged here, in a second pass (mergeAcross);
//   - a tool that is no longer there because a step before ended it is told apart from one whose step failed.
//
// What each operation means with several tools: join fuses every tool into the running body (each must touch it and add material);
// cut removes every tool from it (a tool that reaches nothing is skipped, the step fails only when no tool reaches the target);
// intersect keeps what the target has in common with every tool (each tool narrows the body; an empty common part fails).
#include "features/body_operation.hpp"
#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "model/geometry.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"
#include "naming/copy.hpp"

#include <Standard_Failure.hxx>
#include <TopExp.hxx>

#include <algorithm>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::features {

namespace {

constexpr const char* kOperationWords = "join, cut or intersect";

// "join body b2 to body b1", "cut body b2 from body b1", "intersect body b1 with body b2": how a message names one tool's work.
std::string actionOf(CombineOp op, const std::string& tool, const std::string& target) {
    switch (op) {
    case CombineOp::Join: return "join tool body " + tool + " to body " + target;
    case CombineOp::Cut: return "cut tool body " + tool + " from body " + target;
    case CombineOp::Intersect: return "intersect body " + target + " with tool body " + tool;
    }
    return "combine tool body " + tool + " with body " + target;
}

// The problem for a body the step reads that does not exist at this point (missingBodyProblem): body_ended when a step before ended it,
// upstream_failed when its step failed or did not build.
protocol::Problem missingBody(const StepContext& ctx, const std::string& what, const std::string& body, const char* role) {
    return missingBodyProblem(ctx, body, what, std::string("needs the ") + role + " body");
}

// The tool with the names that the running target also carries changed to <name>@<tool id> (naming/copy.hpp), so no name is given twice.
// Bodies that two steps made carry names that start with their step, so this happens only for bodies one step made with the same names
// (no step does that today); the rename keeps the build from stopping on a name given twice. The tool is returned as it is when nothing clashes.
model::BodyShape withoutClashes(const model::BodyShape& tool, const model::BodyShape& target, const std::string& toolId) {
    std::set<std::string> taken;
    for (const auto* list : {&target.faces, &target.edges, &target.vertices})
        for (const model::Named& n : *list) taken.insert(n.name);
    const auto clashes = [&](const std::vector<model::Named>& list) {
        return std::any_of(list.begin(), list.end(), [&](const model::Named& n) { return taken.count(n.name) > 0; });
    };
    if (!clashes(tool.faces) && !clashes(tool.edges) && !clashes(tool.vertices)) return tool;
    model::BodyShape out = tool;
    for (auto* list : {&out.faces, &out.edges, &out.vertices})
        for (model::Named& n : *list)
            if (taken.count(n.name) > 0) {
                const std::string renamed = naming::copyName(n.name, toolId);
                out.history.entries.push_back({n.name, "modified", {renamed}});
                n.name = renamed;
            }
    return out;
}

// The part names a body carries: as they are, and as their base names (a piece f2:end#1 counts as f2:end).
struct CarriedNames {
    std::set<std::string> whole, base;
};
CarriedNames carriedNamesOf(const model::BodyShape& body) {
    CarriedNames out;
    for (const auto* list : {&body.faces, &body.edges, &body.vertices})
        for (const model::Named& n : *list) {
            out.whole.insert(n.name);
            out.base.insert(naming::baseName(n.name));
        }
    return out;
}

// A part the boolean cut into fragments that were merged again has the name it had before: f2:end#2 cut into f2:end#2#1 and f2:end#2#2 and merged
// back is f2:end#2 again, not f2:end#2#1. The merge pass gives the plain name back only when no other piece of the same base is left, and the
// base of f2:end#2#1 is f2:end, which the piece f2:end#1 still carries. A name the body did not have before stays as it is.
void restorePieceNames(std::vector<model::Named>& list, const std::set<std::string>& before, model::OpHistory& history) {
    std::set<std::string> now;
    for (const model::Named& n : list) now.insert(n.name);
    for (model::Named& n : list) {
        const auto at = n.name.rfind('#');
        if (at == std::string::npos) continue;
        const std::string whole = n.name.substr(0, at);
        if (before.count(whole) == 0 || now.count(whole) > 0) continue;
        const std::string prefix = whole + "#";
        const bool otherPiece = std::any_of(list.begin(), list.end(), [&](const model::Named& o) { return &o != &n && o.name.compare(0, prefix.size(), prefix) == 0; });
        if (otherPiece) continue;
        history.entries.push_back({n.name, "modified", {whole}});
        now.erase(n.name);
        now.insert(whole);
        n.name = whole;
    }
}

// Merges the faces and edges of the result that came from the body so far (targetNames) and from the tool where they lie on one surface or one
// curve. combine() merges only across the step's own parts; a combine step has none, so a join of two blocks whose tops are flush would
// keep two top faces with a seam between them. Here a face of the body and a face of the tool that share an edge are merged, and the
// pieces of one face the boolean cut apart (same base name) too; faces of the body that were apart before stay apart, and so do those of
// the tool. The names: the body's wins where parts of both become one (its names are listed first).
//
// Nothing when nothing could be merged. The merge only joins faces and edges, so it must not change the solid: the result is checked again
// (valid, same volume, same number of solids, never more faces) and the merge is dropped, not the step failed, when it does not hold, because
// the unmerged result is a correct body.
struct Merged {
    model::BodyShape body;
    protocol::StepCheck check;
};
std::optional<Merged> mergeAcross(const model::BodyShape& in, const CarriedNames& targetNames, const std::string& step, const std::string& what,
                                  const CancelCheck& cancelled, const protocol::StepCheck& before) {
    using namespace model::detail;
    const auto fromTarget = [&](const std::string& name) { return targetNames.base.count(naming::baseName(name)) > 0; };
    ShapeMap faces, edges;
    const std::vector<std::string> faceNames = namesByIndex(in.shape, in.faces, TopAbs_FACE, faces);
    TopExp::MapShapes(in.shape, TopAbs_EDGE, edges);
    AncestorMap edgeFaces;
    TopExp::MapShapesAndAncestors(in.shape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    std::vector<TopoDS_Shape> keep;
    bool any = false;
    for (int i = 1; i <= edges.Extent(); ++i) {
        std::set<int> around;
        const int k = edgeFaces.FindIndex(edges(i));
        if (k > 0)
            for (const TopoDS_Shape& f : edgeFaces(k)) around.insert(faces.FindIndex(f));
        std::vector<std::string> pair;
        for (const int j : around)
            if (j > 0) pair.push_back(faceNames[static_cast<std::size_t>(j - 1)]);
        const bool mayMerge = pair.size() == 2 && (fromTarget(pair[0]) != fromTarget(pair[1]) || naming::baseName(pair[0]) == naming::baseName(pair[1]));
        if (mayMerge) any = true;
        else keep.push_back(edges(i));
    }
    if (!any) return std::nullopt;

    // The target's names first: where parts become one, the first name listed wins (naming/carry.hpp).
    model::BodyShape ordered = in;
    for (auto* list : {&ordered.faces, &ordered.edges, &ordered.vertices})
        for (auto tool = std::stable_partition(list->begin(), list->end(), [&](const model::Named& n) { return fromTarget(n.name); }); tool != list->end(); ++tool) tool->rank = 1;
    try {
        model::OpHistory history = in.history;
        model::BodyShape merged = naming::unifyPass(ordered, false, true, keep, step, history);
        merged = naming::unifyPass(merged, true, false, {}, step, history);
        for (auto* list : {&merged.faces, &merged.edges, &merged.vertices}) restorePieceNames(*list, targetNames.whole, history);
        merged.history = std::move(history);
        if (cancelled && cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
        if (merged.faces.size() >= in.faces.size() && merged.edges.size() >= in.edges.size()) return std::nullopt;  // nothing was merged after all
        kernel::Expectation expect;
        expect.volume = before.volume;
        expect.solidCount = static_cast<int>(before.solids);
        const ToolCheck checked = checkTool(merged, expect, what + " after merging faces", cancelled);
        if (!checked.ok() || merged.faces.size() > in.faces.size() || merged.edges.size() > in.edges.size() || merged.vertices.size() > in.vertices.size())
            return std::nullopt;
        return Merged{std::move(merged), checked.check};
    } catch (const EngineError&) {
        throw;  // a cancel (and a bug of ours that must not be hidden)
    } catch (const naming::NamingLost&) {
        return std::nullopt;
    } catch (const Standard_Failure&) {
        if (cancelled && cancelled()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
        return std::nullopt;
    }
}

class CombineKind final : public FeatureKind {
public:
    const char* type() const override { return "combine"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::CombineFeature>(feature);
        if (!combineOpOf(f.operation))
            scan.bad(where + ".operation (" + f.id + ") is \"" + f.operation + "\"; a combine step does " + kOperationWords + ".");
        checkChangedBody(f.target, scan, where + ".target", f.id);
        checkBodyList(f.tools, scan, where + ".tools", f.id);
        for (std::size_t i = 0; i < f.tools.size(); ++i)
            if (f.tools[i] == f.target)
                scan.bad(where + ".tools[" + std::to_string(i) + "] (" + f.id + ") is the target body \"" + f.target + "\"; a body cannot be combined with itself.");
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::CombineFeature>(feature);
        std::vector<std::string> out{ctx.creatorOf(f.target)};
        addBodyNeeds(f.tools, ctx, out);
        return out;
    }

    // The key holds what the result is made from: the operation, the target and every tool with the state it has at this point (a tool that a step
    // before ended has none), and whether the tools stay. The id is in it because the names of what the step makes start with it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::CombineFeature>(feature);
        StepKey k;
        k.text = "combine\n" + f.id + "\n" + f.operation + "\nkeepTools " + (f.keepTools ? "1" : "0") + "\ntarget " + f.target + " " + ctx.stateKey(f.target);
        for (const std::string& tool : f.tools) k.text += "\ntool " + tool + " " + ctx.stateKey(tool);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::CombineFeature>(feature);
        const std::string what = "Combine " + f.id;
        const CombineOp op = *combineOpOf(f.operation);
        const auto stopIfCancelled = [&] {
            if (ctx.cancelled() && ctx.cancelled()()) throw EngineError(protocol::err::kCancelled, what + " was cancelled.");
        };
        stopIfCancelled();

        const auto target = ctx.body(f.target);
        if (!target) return failedOutcome(missingBody(ctx, what, f.target, "target"));
        std::vector<model::BodyShape> tools;
        tools.reserve(f.tools.size());
        for (std::size_t i = 0; i < f.tools.size(); ++i) {
            const auto state = ctx.body(f.tools[i]);
            if (!state) return failedOutcome(missingBody(ctx, what, f.tools[i], "tool"));
            tools.push_back(state->shape);
        }

        // One tool after the other on the body the tools before left.
        model::BodyShape running = target->shape;
        std::optional<protocol::StepCheck> lastCheck, missedCheck;
        std::vector<std::string> missed;
        bool changed = false;
        for (std::size_t i = 0; i < tools.size(); ++i) {
            stopIfCancelled();
            ctx.nextPiece();
            const std::string& toolId = f.tools[i];
            CombineParams cp;
            cp.step = f.id;
            cp.targetId = f.target;
            cp.label = what + " (" + actionOf(op, toolId, f.target) + ")";
            cp.toolWhat = "tool body " + toolId;
            cp.cancelled = ctx.cancelled();
            // What the body carries before this tool: the names that win where this tool's faces are merged into the body's (see mergeAcross).
            const CarriedNames carried = carriedNamesOf(running);
            CombineOutcome combined = combine(running, withoutClashes(tools[i], running, toolId), op, cp);
            if (combined.problem) return failedOutcome(std::move(*combined.problem), std::move(combined.check));
            if (!combined.body) throw EngineError(protocol::err::kInternal, cp.label + ": the combine gave neither a body nor a problem.");
            if (op == CombineOp::Cut && combined.unchanged) {
                // This tool reaches nothing of the body: the body stays as it is, the tool is consumed all the same.
                missed.push_back(toolId);
                missedCheck = std::move(combined.check);
                continue;
            }
            lastCheck = std::move(combined.check);
            running = std::move(*combined.body);
            changed = true;
            // Faces of the body and of this tool on one surface become one face (see mergeAcross); the next tool then meets the merged faces.
            if (auto merged = mergeAcross(running, carried, f.id, what, ctx.cancelled(), *lastCheck)) {
                running = std::move(merged->body);
                lastCheck = merged->check;  // the check of the step is that of the result as it stands now
            }
        }
        if (!changed) {
            // Only a cut gets here (join and intersect change the body or fail): no tool reaches the target.
            auto problem = makeProblem(protocol::problem::kCutMisses,
                                       what + ": " + (missed.size() == 1 ? "the tool body " + missed.front() + " reaches" : "none of the tool bodies " + joined(missed) + " reaches") +
                                           " into the body " + f.target + ", so the cut would remove nothing.",
                                       {f.target});
            return failedOutcome(std::move(problem), std::move(missedCheck));
        }

        if (const auto reach = model::extentBeyondLimit(running.shape)) return failedOutcome(extentProblem(what, f.target, *reach), lastCheck);

        StepOutcome out;
        out.status.state = "ok";
        out.status.check = std::move(lastCheck);
        out.bodies.emplace_back(f.target, std::move(running));
        if (!f.keepTools) out.ended = f.tools;
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(combine, hc::features::CombineKind)
