// The replace face step of the timeline: planar faces of one body replaced by a target surface. The body is
// extended up to the target or cut back to it along the normals of the faces; it keeps its id and is changed in place. The kernel side,
// its limits and the names it gives are in features/replace_face_ops.hpp; the seam every step that changes a body shares is
// features/modify_body.hpp.
//
// The faces are found by their persistent names as a set: a face the steps before cut into pieces is replaced with all its pieces, a face
// that is gone is reference_lost. The target is a face of a body (its own surface, planar or not; found as one face like every body face
// reference) or a plane (an origin plane, a construction plane), read as the steps before left it.
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "features/replace_face_ops.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>

#include <memory>
#include <string>
#include <type_traits>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

// What key() resolved and build() reuses: the target as the steps before left it, or why it was not found.
struct ReplaceResolved final : Resolved {
    face_replace::Target target;
    std::optional<protocol::Problem> problem;
    std::string key;
};

class ReplaceFaceKind final : public FeatureKind {
public:
    const char* type() const override { return "replaceFace"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ReplaceFaceFeature>(feature);
        checkPartsOfOneBody(partRefs(f.faces), scan, where + ".faces", f.id, 1);
        // A body face (any surface) or a plane; checked as a plane, which takes origin planes, construction planes and faces.
        checkGeomRef(f.target, GeomWant::Plane, scan, where + ".target", f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ReplaceFaceFeature>(feature);
        std::vector<std::string> out;
        addPartsNeeds(partRefs(f.faces), ctx, out);
        addGeomNeeds(f.target, ctx, out);
        return out;
    }

    // The key holds what the result is built from: the body as it is now, the faces as named, and the target as the geometry it resolved
    // to (a plane exactly; a body face by its body's state and name), or why not. The id is in it because the history names the step.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ReplaceFaceFeature>(feature);
        auto resolved = std::make_unique<ReplaceResolved>();
        resolveTarget(f, ctx, *resolved);
        StepKey k;
        k.text = "replaceFace\n" + f.id + "\ntarget " + resolved->key + "\nbody " + f.faces.front().body + " " + ctx.stateKey(f.faces.front().body);
        for (const auto& face : f.faces) k.text += "\nface " + face.face;
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::ReplaceFaceFeature>(feature);
        ReplaceResolved own;
        const auto* given = dynamic_cast<const ReplaceResolved*>(resolvedIn);
        if (!given) resolveTarget(f, ctx, own);
        const ReplaceResolved& inputs = given ? *given : own;
        if (inputs.problem) return failedOutcome(*inputs.problem);

        face_replace::Params params;
        params.step = f.id;
        params.what = whatOf(f);
        params.bodyId = f.faces.front().body;
        params.target = inputs.target;
        params.cancelled = ctx.cancelled();
        std::vector<std::string> names;
        for (const auto& face : f.faces) names.push_back(face.face);
        return face_replace::buildReplaceStep(params, names, ctx);
    }

private:
    static std::string whatOf(const protocol::ReplaceFaceFeature& f) { return "Replace face " + f.id; }

    // The target: a body face is found as one face (reference_lost, reference_ambiguous, upstream_failed like every body face
    // reference); a planar one is taken as its plane. Everything else is resolved as a plane.
    static void resolveTarget(const protocol::ReplaceFaceFeature& f, const StepContext& ctx, ReplaceResolved& out) {
        const GeomSite site{whatOf(f), f.id, "target"};
        const auto fail = [&](protocol::Problem problem) {
            out.key = "unresolved " + protocol::toJsonValue(problem).dump();
            out.problem = std::move(problem);
        };
        if (const auto* face = std::get_if<protocol::BodyFaceGeomRef>(&f.target)) {
            FoundParts found = findBodyPart(face->face.body, face->face.face, naming::RefKind::Face, naming::RefUse::Single, ctx, site);
            if (found.problem) return fail(std::move(*found.problem));
            const TopoDS_Face shape = model::detail::faceInSolid(*found.body, *found.parts.front());
            const BRepAdaptor_Surface surface(shape, false);
            if (surface.GetType() == GeomAbs_Plane) {
                out.target.plane = surface.Plane();
            } else {
                out.target.face = shape;
                out.target.named = *found.parts.front();
            }
            out.key = "bodyFace " + face->face.body + " " + ctx.stateKey(face->face.body) + " " + face->face.face;
            return;
        }
        ResolvedGeom plane = resolveGeom(f.target, GeomWant::Plane, ctx, site);
        out.key = plane.key;
        if (plane.problem) {
            out.problem = std::move(plane.problem);
            return;
        }
        out.target.plane = *plane.plane;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(replaceFace, hc::features::ReplaceFaceKind)
