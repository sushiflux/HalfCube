// The rib and web steps: a wall of a thickness along open sketch curves, grown from the curves until it
// meets the body, and joined to it. A rib takes its curves as one chain (one wall); a web makes one wall per curve, one after the
// other, each joined to the result of the one before. The kernel work is in rib_ops.hpp (no BRepFeat_MakeLinearForm: with an arc it
// ends the process); here are the checks of the document, the key, and the join.
#include "features/combine_ops.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/problem_reason.hpp"
#include "features/rib_ops.hpp"
#include "features/sketch.hpp"
#include "features/sketch_input.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"

#include <algorithm>
#include <string>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

// Rib and web have the same fields; they differ only in how the curves become walls.
template <class F, bool kWeb>
class WallKind final : public FeatureKind {
public:
    const char* type() const override { return kWeb ? "web" : "rib"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<F>(feature);
        checkGeomRefs(f.curves, GeomWant::Curve, scan, where + ".curves", f.id, 1, true);
        checkChangedBody(f.body, scan, where + ".body", f.id);
        // The thickness and the depth are lengths of the model: finite, within the model extent, and a wall needs both greater than 0.
        const double thickness = model::lengthValue(f.thickness, where + ".thickness (" + f.id + ")");
        model::checkModelExtent(thickness, where + ".thickness.value (" + f.id + ")");
        if (!(thickness > 0.0)) scan.bad(where + ".thickness.value (" + f.id + ") is " + std::to_string(thickness) + " mm; a wall needs a thickness greater than 0.");
        if (f.depth) {
            const double depth = model::lengthValue(*f.depth, where + ".depth (" + f.id + ")");
            model::checkModelExtent(depth, where + ".depth.value (" + f.id + ")");
            if (!(depth > 0.0)) scan.bad(where + ".depth.value (" + f.id + ") is " + std::to_string(depth) + " mm; a depth needs a length greater than 0.");
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<F>(feature);
        std::vector<std::string> out;
        addGeomNeeds(f.curves, ctx, out);
        out.push_back(ctx.creatorOf(f.body));
        return out;
    }

    // The key holds what the wall is built from: the curves with the key of their sketch or 3D curve step (hashed), the fields and the
    // state of the body it is joined to. The display accuracy is added by the rebuild.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<F>(feature);
        StepKey k;
        k.text = std::string(type()) + "\n" + f.id + "\n" + f.body + "\n" + f.side + "\n" + f.direction + "\n" + exactNumber(f.thickness.value) + "\n" +
                 (f.depth ? exactNumber(f.depth->value) : std::string("-")) + "\n" + ctx.stateKey(f.body);
        for (const protocol::GeomRef& ref : f.curves) {
            k.text += "\ncurve " + protocol::toJsonValue(ref).dump();
            if (const auto* e = std::get_if<protocol::BodyEdgeGeomRef>(&ref)) k.text += " " + ctx.stateKey(e->edge.body);
            if (const auto* c = std::get_if<protocol::SketchCurveGeomRef>(&ref)) {
                const auto sketch = ctx.step(c->sketch);
                k.text += " " + (sketch ? shortHash(sketch->key) : std::string("-"));
            }
            // A 3D curve is worked out from other steps (its sources can move without anything in this step's own fields changing), so the
            // key of its step stands for it, exactly as the key of the sketch does for a sketch curve.
            if (const auto* c3 = std::get_if<protocol::Curve3dGeomRef>(&ref)) {
                const auto curve = ctx.step(c3->step);
                k.text += " " + (curve ? shortHash(curve->key) : std::string("-"));
            }
        }
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<F>(feature);
        StepOutcome out;
        out.status.state = "error";
        const std::string label = kWeb ? "Web " : "Rib ";
        const std::string what = label + f.id;
        const auto fail = [&](protocol::Problem p) {
            out.status.problem = std::move(p);
            return std::move(out);
        };

        const auto target = ctx.body(f.body);
        if (!target) return fail(missingBodyProblem(ctx, f.body, what));

        // The curves: sketch curves and body edges, mixed, each resolved on its own (geom_ref.hpp; the field of curve i is curves[i]).
        // The curves of a rib may come in any order and direction (the chain is found from their ends), so resolveChain, which takes
        // them in the order given, is not used; the sketch curves and the body edges are still read the same way.
        const ResolvedCurves resolved = resolveCurves(f.curves, ctx, GeomSite{what, f.id, "curves"});
        if (resolved.problem) return fail(*resolved.problem);
        std::string sketchId;
        for (const ResolvedCurve& c : resolved.curves) {
            if (c.sketch.empty()) continue;
            if (!sketchId.empty() && c.sketch != sketchId)
                return fail(withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                                   what + ": the curves belong to the sketches " + sketchId + " and " + c.sketch + "; take all sketch curves from one sketch.",
                                                   {sketchId, c.sketch}),
                                       "curves_two_sketches"));
            sketchId = c.sketch;
        }
        std::optional<model::Frame> sketchFrame;
        if (!sketchId.empty()) {
            const SketchStepData* sketch = ctx.data<SketchStepData>(sketchId);
            if (!sketch) throw EngineError(protocol::err::kInternal, what + ": its sketch " + sketchId + " was not built before it.");
            sketchFrame = sketch->frame;
        }
        // Every curve id goes into the names of the wall's faces through one rule (rib::curveToken): a body edge ("f2:side:m1", a piece
        // "...#2", a copy "...@f9.1") and a projected sketch curve ("@edge:b2/f4:start:t2") carry the name grammar's ':', '@' and '#',
        // which would be read as name parts, a copy and a piece number of the wall's own names.
        std::vector<SketchEdge> edges;
        std::vector<bool> fromSketch;
        for (const ResolvedCurve& c : resolved.curves) {
            edges.push_back({rib::curveToken(c.name), *c.edge});
            fromSketch.push_back(!c.sketch.empty());
        }

        // One chain (and one plane) for a rib, one per curve for a web. A web curve that is a body edge off the plane of the sketch
        // stands in its own plane.
        struct Wall {
            rib::Chain chain;
            model::Frame frame;
        };
        std::vector<Wall> walls;
        if (kWeb) {
            for (std::size_t i = 0; i < edges.size(); ++i) {
                rib::FrameOutcome plane = rib::wallFrame({edges[i]}, sketchFrame, what);
                if (plane.problem && !fromSketch[i]) plane = rib::wallFrame({edges[i]}, std::nullopt, what);
                if (plane.problem) return fail(*plane.problem);
                walls.push_back({rib::makeChain({edges[i]}, sketchId, what), *plane.frame});
            }
        } else {
            const rib::FrameOutcome plane = rib::wallFrame(edges, sketchFrame, what);
            if (plane.problem) return fail(*plane.problem);
            walls.push_back({rib::makeChain(edges, sketchId, what), *plane.frame});
        }
        for (const Wall& w : walls)
            if (w.chain.problem) return fail(*w.chain.problem);

        model::BodyShape current = target->shape;
        std::optional<protocol::StepCheck> check;
        for (const Wall& wall : walls) {
            rib::RibParams params;
            params.step = f.id;
            params.what = kWeb ? "Web " + f.id + " (curve " + wall.chain.pieces.front().id + ")" : what;
            params.frame = wall.frame;
            params.thickness = f.thickness.value;
            params.side = f.side;
            params.inPlane = f.direction == "inPlane";
            if (f.depth) params.depth = f.depth->value;
            if (kWeb) params.suffix = wall.chain.pieces.front().id;
            params.cancelled = ctx.cancelled();
            rib::RibOutcome made = rib::buildRibTool(current, wall.chain, params);
            if (!made.tool) return fail(made.problem ? *made.problem : makeProblem(protocol::problem::kKernelFailed, what + ": the wall could not be built."));
            if (const auto reach = model::extentBeyondLimit(made.tool->shape)) return fail(extentProblem(what, f.id, *reach));

            CombineParams p;
            p.step = f.id;
            p.targetId = f.body;
            p.label = params.what + " (join to body " + f.body + ")";
            p.toolWhat = "the wall";
            p.cancelled = ctx.cancelled();
            CombineOutcome combined = combine(current, *made.tool, CombineOp::Join, p);
            check = combined.check;
            if (!combined.body) {
                out.status.check = check;
                return fail(combined.problem ? *combined.problem : makeProblem(protocol::problem::kKernelFailed, what + ": the join failed."));
            }
            current = std::move(*combined.body);
        }
        if (const auto reach = model::extentBeyondLimit(current.shape)) return fail(extentProblem(what, f.id, *reach));
        out.status.check = check;
        out.status.state = "ok";
        out.status.problem.reset();
        out.bodies.emplace_back(f.body, std::move(current));
        return out;
    }
};

using RibKind = WallKind<protocol::RibFeature, false>;
using WebKind = WallKind<protocol::WebFeature, true>;

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(rib, hc::features::RibKind)
HC_REGISTER_FEATURE(web, hc::features::WebKind)
