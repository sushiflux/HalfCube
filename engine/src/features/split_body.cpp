// The split body step of the timeline: a body cut into several bodies by tools (planes, faces, other bodies). The
// kernel work is in features/split_ops.hpp (BRepAlgoAPI_Splitter); this file runs it through the shared seam of features/modify_body.hpp
// (modifyBodyShape: the body as the steps before left it, the kernel call, the names carried through the splitter's history, the check
// of the whole result) and then divides the result into its bodies:
//
//   - the solids that lie on the same side of every tool stay ONE body (a U cut across both legs gives two bodies, not four);
//   - the bodies are ordered by their sides (split::piecesOf), the first one keeps the id of the body, the others are the bodies the
//     components list as created by this step, in the order of the components;
//   - the step needs exactly as many bodies as the split gives pieces: when an edit before the step changes their number, the step fails
//     with split_pieces_changed (values pieces and listed) and splits nothing, and the application lists as many bodies as there are
//     pieces. A split into one piece is split_misses.
//
// Names: every face of the body keeps its name in the piece it lies in, a face the tools cut gets pieces <name>#1, #2 (by position), the
// faces the tools make are named <step>:cut (the first tool), <step>:cut2, <step>:cut3 ... (several faces of one tool #1, #2 by
// position). A cut face two pieces share has the same name in both.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "features/split_ops.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <TopExp_Explorer.hxx>

#include <string>
#include <vector>

namespace hc::features {

namespace {

std::string roleOf(const std::string& step, std::size_t tool) { return step + ":cut" + (tool == 0 ? std::string() : std::to_string(tool + 1)); }

int solidsIn(const TopoDS_Shape& shape) {
    int n = 0;
    for (TopExp_Explorer e(shape, TopAbs_SOLID); e.More(); e.Next()) ++n;
    return n;
}

class SplitBodyKind final : public FeatureKind {
public:
    const char* type() const override { return "splitBody"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::SplitBodyFeature>(feature);
        checkChangedBody(f.body, scan, where + ".body", f.id);
        if (f.tools.empty()) scan.bad(where + ".tools (" + f.id + ") is empty; a split needs at least one tool.");
        for (std::size_t i = 0; i < f.tools.size(); ++i)
            checkSplitTool(f.tools[i], scan, where + ".tools[" + std::to_string(i) + "]", f.id, f.body, true, false);
        createListedBodies(scan, where, f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SplitBodyFeature>(feature);
        std::vector<std::string> out{ctx.creatorOf(f.body)};
        for (const auto& t : f.tools) addSplitToolNeeds(t, ctx, out);
        return out;
    }

    // The key holds what the split is made of: the body with its state, the tools as they resolve, whether face tools are extended, and the
    // bodies the components list for the step (the pieces after the first are published under them). The id is in it because the names of
    // the cut faces start with it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SplitBodyFeature>(feature);
        const std::string what = "Body split " + f.id;
        StepKey k;
        k.text = "splitBody\n" + f.id + "\n" + f.body + " " + ctx.stateKey(f.body) + "\nextend " + (f.extendTool ? "1" : "0");
        for (std::size_t i = 0; i < f.tools.size(); ++i)
            k.text += "\ntool " + split::toolKey(f.tools[i], ctx, {what, f.id, "tools[" + std::to_string(i) + "]"});
        k.text += "\nlisted";
        for (const std::string& b : split::listedBodies(ctx.document(), f.id)) k.text += " " + b;
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::SplitBodyFeature>(feature);
        const std::string what = "Body split " + f.id;
        const auto state = ctx.body(f.body);
        if (!state) return failedOutcome(missingBodyProblem(ctx, f.body, what));

        // The tools, each as kernel shapes that reach across the body.
        const Bnd_Box reach = split::reachOf(state->shape.shape);
        std::vector<split::BodyTool> tools;
        for (std::size_t i = 0; i < f.tools.size(); ++i) {
            split::BodyToolLookup found = split::bodyToolOf(f.tools[i], f.extendTool, roleOf(f.id, i), reach, ctx, {what, f.id, "tools[" + std::to_string(i) + "]"});
            if (found.problem) return failedOutcome(std::move(*found.problem));
            tools.push_back(std::move(*found.tool));
        }
        const std::vector<std::string> listed = split::listedBodies(ctx.document(), f.id);

        std::vector<split::Piece> pieces;
        ModifyParams p;
        p.step = f.id;
        p.what = what;
        p.bodyId = f.body;
        const ModifyKernel splitKernel = [&](const ModifyInput& in) {
            KernelStep k;
            kernel::Interrupt interrupt(ctx.cancelled());
            std::vector<TopoDS_Shape> shapes;
            for (const split::BodyTool& t : tools) shapes.push_back(t.shape);
            split::Run run = split::splitShape(in.body.shape, shapes, interrupt, what, f.id);
            if (run.problem) {
                k.problem = std::move(run.problem);
                return k;
            }
            pieces = split::piecesOf(run, tools);
            interrupt.throwIfStopped(what);
            if (pieces.size() < 2) {
                k.problem = makeProblem(protocol::problem::kSplitMisses,
                                        what + ": the tools do not cut body " + f.body + " into pieces (they miss it or only touch it), so nothing would be split.", {f.body});
                return k;
            }
            if (pieces.size() != listed.size() + 1) {
                k.problem = makeProblem(protocol::problem::kSplitPiecesChanged,
                                        what + ": the split gives " + std::to_string(pieces.size()) + " bodies, but the document lists " + std::to_string(listed.size() + 1) +
                                            " for the step (body " + f.body + " and the bodies it creates). Nothing is split; edit the step and confirm it to list as many bodies as there are pieces.",
                                        {f.id});
                k.problem->values = std::map<std::string, double>{{"pieces", static_cast<double>(pieces.size())}, {"listed", static_cast<double>(listed.size() + 1)}};
                return k;
            }
            // The faces each tool made, named by its role.
            for (const split::BodyTool& t : tools) {
                naming::RolePart role{t.role, "", {}};
                for (std::size_t i = 0; i < t.faces.size(); ++i)
                    for (const TopoDS_Shape& made : split::imagesOf(*run.op, t.faces[i], run.shape)) {
                        role.shapes.Append(made);
                        if (i < t.named.size()) role.on.emplace_back(made, t.named[i]);
                    }
                k.roles.push_back(std::move(role));
            }
            k.history = naming::historyOf(*run.op);
            k.keep = run.op;
            // A split moves no material: the pieces together have exactly the volume of the body.
            k.expect.volume = kernel::measureVolume(in.body.shape);
            k.expect.relativeTolerance = kernel::hasFreeForm(run.shape) ? 1e-6 : 1e-9;
            k.expect.solidCount = solidsIn(run.shape);
            k.shape = run.shape;
            return k;
        };
        ModifiedBody changed = modifyBodyShape(p, ctx, splitKernel);
        if (!changed.ok()) return failedOutcome(std::move(*changed.problem), std::move(changed.check));

        std::vector<model::BodyShape> bodies = split::divideNames(*changed.body, pieces);
        StepOutcome out;
        out.status.state = "ok";
        out.status.check = std::move(changed.check);
        out.bodies.emplace_back(f.body, std::move(bodies[0]));
        for (std::size_t i = 1; i < bodies.size(); ++i) out.bodies.emplace_back(listed[i - 1], std::move(bodies[i]));
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(splitBody, hc::features::SplitBodyKind)
