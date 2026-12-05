// The split face step of the timeline: faces of one body divided by a tool (a plane, a face of a body, or curves of
// a sketch projected onto them). The body keeps its solids (one, or the pieces an earlier cut left), its volume and its id; it is changed in place through the shared
// seam of features/modify_body.hpp. The kernel work is in features/split_ops.hpp: the tool leaves edges on each chosen face (its section
// with the plane or the tool face, the curves projected onto it), and BRepAlgoAPI_Splitter cuts the body's faces along those edges only,
// so no face the user did not choose is cut.
//
// A face tool is taken as it is, never extended over its edges (to cut along a whole surface the user chooses a plane): a line of the tool
// that ends inside a face would leave a dangling edge, so the step refuses it (split_misses) instead of making a face with a loose line.
//
// Names: a cut face becomes the pieces <name>#1, #2 by position (naming/carry.hpp), a neighbour whose edge only gets a new vertex keeps its
// name, the new edges are named after the faces they lie between.
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "features/split_ops.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <string>
#include <vector>

namespace hc::features {

namespace {

class SplitFaceKind final : public FeatureKind {
public:
    const char* type() const override { return "splitFace"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::SplitFaceFeature>(feature);
        checkPartsOfOneBody(partRefs(f.faces), scan, where + ".faces", f.id, 1);
        checkSplitTool(f.tool, scan, where + ".tool", f.id, {}, false, true);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SplitFaceFeature>(feature);
        std::vector<std::string> out;
        addPartsNeeds(partRefs(f.faces), ctx, out);
        addSplitToolNeeds(f.tool, ctx, out);
        return out;
    }

    // The key holds what the faces are cut by: the faces as named with the state of their body and the tool as it resolves. The id is in it
    // because the names of the new edges start with it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SplitFaceFeature>(feature);
        const std::string& body = f.faces.front().body;
        StepKey k;
        k.text = "splitFace\n" + f.id + "\n" + body + " " + ctx.stateKey(body);
        for (const auto& face : f.faces) k.text += "\nface " + face.face;
        k.text += "\ntool " + split::toolKey(f.tool, ctx, {"Face split " + f.id, f.id, "tool"});
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::SplitFaceFeature>(feature);
        ModifyParams p;
        p.step = f.id;
        p.what = "Face split " + f.id;
        p.bodyId = f.faces.front().body;
        PartList faces{"faces", {}, naming::RefKind::Face};
        for (const auto& face : f.faces) faces.names.push_back(face.face);
        p.lists.push_back(std::move(faces));
        std::vector<std::string> refs{p.bodyId};
        for (const auto& face : f.faces) refs.push_back(face.face);

        return modifyBody(p, ctx, [&](const ModifyInput& in) {
            KernelStep k;
            kernel::Interrupt interrupt(ctx.cancelled());
            const split::FaceTool tool = split::faceToolOf(f.tool, split::reachOf(in.body.shape), ctx, {p.what, f.id, "tool"});
            if (tool.problem) {
                k.problem = tool.problem;
                return k;
            }
            std::vector<TopoDS_Face> targets;
            std::vector<TopoDS_Shape> edges;
            for (const model::Named* part : in.parts[0]) {
                targets.push_back(model::detail::faceInSolid(in.body, *part));
                for (const TopoDS_Edge& e : split::toolEdges(targets.back(), tool, interrupt, p.what)) edges.push_back(e);
            }
            const auto misses = [&](const std::string& why) {
                k.problem = makeProblem(protocol::problem::kSplitMisses, p.what + ": " + why, refs);
                return k;
            };
            if (edges.empty()) return misses("the tool does not meet the chosen faces, so nothing would be split.");

            split::Run run = split::splitShape(in.body.shape, edges, interrupt, p.what, f.id);
            if (run.problem) {
                k.problem = std::move(run.problem);
                return k;
            }
            if (split::hasDanglingEdge(run.shape) && !split::hasDanglingEdge(in.body.shape))
                return misses("a line of the tool ends inside a chosen face instead of reaching across it; a face is only split where the tool runs from edge to edge (or round in a closed loop).");
            bool cut = false;
            for (const TopoDS_Face& face : targets) cut = cut || split::imagesOf(*run.op, face, run.shape).size() >= 2;
            if (!cut) return misses("the tool only touches the chosen faces at their edges, so nothing would be split.");

            k.shape = model::detail::singleSolid(run.shape);
            k.history = naming::historyOf(*run.op);
            k.keep = run.op;
            // Splitting faces moves no material: same volume, and as many solids as the body had (one, unless an earlier cut left it in
            // pieces; the splitter gets the whole body, every piece of it).
            k.expect.volume = kernel::measureVolume(in.body.shape);
            k.expect.relativeTolerance = kernel::hasFreeForm(run.shape) ? 1e-6 : 1e-9;
            k.expect.solidCount = model::detail::solidCount(in.body.shape);
            return k;
        });
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(splitFace, hc::features::SplitFaceKind)
