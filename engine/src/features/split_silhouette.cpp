// The split along the silhouette step of the timeline: faces of one body (or every face of a body) divided along
// their silhouette seen from a direction, the line on a face where its normal is perpendicular to the direction (n.d = 0), as for a
// parting line. The body keeps its solids (one, or the pieces an earlier cut left), its volume and its id; it is changed in place through the shared seam of
// features/modify_body.hpp. The silhouette lines and the split are in features/split_ops.hpp (split::silhouetteOf, BRepAlgoAPI_Splitter).
//
// Only the faces the user chose (or the faces of the body he chose) are looked at, and only a face on which the silhouette is a line is
// split: a plane never (its normal is the same everywhere), a face seen exactly edge-on everywhere (a cylinder along its axis) never. When
// no chosen face has a silhouette line the step fails with silhouette_none.
//
// Names: a cut face becomes the pieces <name>#1, #2 by position, its neighbours keep their names.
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

class SplitSilhouetteKind final : public FeatureKind {
public:
    const char* type() const override { return "splitSilhouette"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::SplitSilhouetteFeature>(feature);
        if (f.faces.has_value() == f.body.has_value())
            scan.bad(where + " (" + f.id + ") has " + (f.body ? "both faces and body" : "neither faces nor body") + "; a silhouette split has exactly one of them.");
        if (f.faces) checkPartsOfOneBody(partRefs(*f.faces), scan, where + ".faces", f.id, 1);
        if (f.body) checkChangedBody(*f.body, scan, where + ".body", f.id);
        checkDirectionRef(f.direction, scan, where + ".direction", f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SplitSilhouetteFeature>(feature);
        std::vector<std::string> out;
        if (f.faces) addPartsNeeds(partRefs(*f.faces), ctx, out);
        if (f.body) out.push_back(ctx.creatorOf(*f.body));
        addGeomNeeds(f.direction, ctx, out);
        return out;
    }

    // The key holds the faces as named (or the whole body) with the state of the body and the direction as it resolves. The id is in it
    // because the names of the new edges start with it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SplitSilhouetteFeature>(feature);
        const std::string& body = f.faces ? f.faces->front().body : *f.body;
        StepKey k;
        k.text = "splitSilhouette\n" + f.id + "\n" + body + " " + ctx.stateKey(body);
        if (f.faces)
            for (const auto& face : *f.faces) k.text += "\nface " + face.face;
        else
            k.text += "\nwhole body";
        k.text += "\ndirection " + split::directionOf(f.direction, ctx, {"Silhouette split " + f.id, f.id, "direction"}).key;
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::SplitSilhouetteFeature>(feature);
        ModifyParams p;
        p.step = f.id;
        p.what = "Silhouette split " + f.id;
        p.bodyId = f.faces ? f.faces->front().body : *f.body;
        std::vector<std::string> refs{p.bodyId};
        if (f.faces) {
            PartList faces{"faces", {}, naming::RefKind::Face};
            for (const auto& face : *f.faces) {
                faces.names.push_back(face.face);
                refs.push_back(face.face);
            }
            p.lists.push_back(std::move(faces));
        }

        return modifyBody(p, ctx, [&](const ModifyInput& in) {
            KernelStep k;
            kernel::Interrupt interrupt(ctx.cancelled());
            const split::DirectionLookup direction = split::directionOf(f.direction, ctx, {p.what, f.id, "direction"});
            if (direction.problem) {
                k.problem = direction.problem;
                return k;
            }
            const gp_Dir d = *direction.direction;

            // The faces looked at: the chosen ones, or every face of the body.
            std::vector<TopoDS_Face> targets;
            if (f.faces)
                for (const model::Named* part : in.parts[0]) targets.push_back(model::detail::faceInSolid(in.body, *part));
            else
                for (const model::Named& part : in.body.faces) targets.push_back(model::detail::faceInSolid(in.body, part));

            std::vector<TopoDS_Shape> edges;
            for (const TopoDS_Face& face : targets) {
                const split::Silhouette s = split::silhouetteOf(face, d, interrupt, p.what);
                if (s.kind == split::SilhouetteKind::Lines)
                    for (const TopoDS_Edge& e : s.edges) edges.push_back(e);
            }
            const auto none = [&](const std::string& why) {
                k.problem = makeProblem(protocol::problem::kSilhouetteNone, p.what + ": " + why, refs);
                return k;
            };
            const std::string which = f.faces ? "the chosen faces" : "body " + p.bodyId;
            if (edges.empty())
                return none("no face of " + which +
                            " has a silhouette line seen from the direction (a plane never has one, a face seen exactly edge-on everywhere has no single line).");

            split::Run run = split::splitShape(in.body.shape, edges, interrupt, p.what, f.id);
            if (run.problem) {
                k.problem = std::move(run.problem);
                return k;
            }
            if (split::hasDanglingEdge(run.shape) && !split::hasDanglingEdge(in.body.shape))
                return none("a silhouette line ends inside a face of " + which + " instead of reaching across it, so the face cannot be split along it.");
            bool cut = false;
            for (const TopoDS_Face& face : targets) cut = cut || split::imagesOf(*run.op, face, run.shape).size() >= 2;
            if (!cut) return none("the silhouette of " + which + " runs only along existing edges, so nothing would be split.");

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

HC_REGISTER_FEATURE(splitSilhouette, hc::features::SplitSilhouetteKind)
