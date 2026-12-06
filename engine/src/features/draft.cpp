// The draft step of the timeline: faces of one body tilted by an angle against a pull direction about the line where
// each face meets the neutral plane (mould drafts), on one side of that plane or on both. The body keeps its id and is changed in place;
// its faces keep their names (a tilted face is the same face), and the faces the kernel tilts along with a chosen one (the smooth
// neighbours of the faces, e.g. the fillets between them) are tilted too, chosen or not. The kernel side and its reasons are in
// features/draft_ops.hpp; the seam every step that changes a body shares is features/modify_body.hpp.
//
// The pull direction is a plane (its normal; origin planes, construction planes and planar body faces) or an axis or straight edge (its
// direction), read as the steps before left it. flip reverses it. The neutral plane is anything a GeomRef can be as a plane.
//
// The angle is greater than -90 and less than 90 degrees and not 0 (a draft of 0 tilts nothing); the second angle of a two-sided draft
// may be 0 (the other side then stays as it is). The app's rules (document/kinds/draft.ts) say the same.
#include "features/draft_ops.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"

#include <cmath>
#include <memory>
#include <string>
#include <type_traits>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

// What key() resolved and build() reuses: the pull direction and the neutral plane as the steps before left them.
struct DraftResolved final : Resolved {
    ResolvedGeom pull;
    ResolvedGeom neutral;
};

// The type of an earlier step by its id ("" when there is none).
std::string stepTypeOf(const protocol::HalfCubeDocument& doc, const std::string& id) {
    for (const protocol::Feature& f : doc.timeline)
        if (idOf(f) == id) return typeOf(f);
    return {};
}

// A plane gives its normal, everything else an axis: the same split as checkDirectionRef.
GeomWant pullWant(const protocol::GeomRef& ref, const protocol::HalfCubeDocument& doc) {
    return std::visit(
        [&](const auto& r) {
            using R = std::decay_t<decltype(r)>;
            if constexpr (std::is_same_v<R, protocol::OriginPlaneRef> || std::is_same_v<R, protocol::BodyFaceGeomRef>) return GeomWant::Plane;
            else if constexpr (std::is_same_v<R, protocol::ConstructionGeomRef>) return stepTypeOf(doc, r.step) == "constructionPlane" ? GeomWant::Plane : GeomWant::Axis;
            else if constexpr (std::is_same_v<R, protocol::CoordinateSystemGeomRef>) return coordinateSystemPartWant(r.part) == GeomWant::Plane ? GeomWant::Plane : GeomWant::Axis;
            else return GeomWant::Axis;
        },
        ref);
}

class DraftKind final : public FeatureKind {
public:
    const char* type() const override { return "draft"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::DraftFeature>(feature);
        checkPartsOfOneBody(partRefs(f.faces), scan, where + ".faces", f.id, 1);
        checkDirectionRef(f.pull, scan, where + ".pull", f.id);
        checkGeomRef(f.neutral, GeomWant::Plane, scan, where + ".neutral", f.id);
        const double angle = checkAngle(f.angle, scan, where + ".angle", f.id);
        if (!(std::abs(angle) < 90.0) || angle == 0.0)
            scan.bad(where + ".angle.value (" + f.id + ") is " + exactNumber(angle) + " degrees; a draft angle is greater than -90 and less than 90 and not 0.");
        if (f.twoSided) {
            const double angle2 = checkAngle(f.twoSided->angle2, scan, where + ".twoSided.angle2", f.id);
            if (!(std::abs(angle2) < 90.0))
                scan.bad(where + ".twoSided.angle2.value (" + f.id + ") is " + exactNumber(angle2) + " degrees; a draft angle is greater than -90 and less than 90.");
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::DraftFeature>(feature);
        std::vector<std::string> out;
        addPartsNeeds(partRefs(f.faces), ctx, out);
        addGeomNeeds(f.pull, ctx, out);
        addGeomNeeds(f.neutral, ctx, out);
        return out;
    }

    // The key holds every resolved input: the body as it is now, the faces as named, the pull direction and the neutral plane as the geometry
    // they resolved to (or why not), the angles exactly, the flip, and the step id (every name of a changed body stays, but the id is part of
    // what the step is).
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::DraftFeature>(feature);
        auto resolved = std::make_unique<DraftResolved>();
        resolveInputs(f, ctx, *resolved);
        StepKey k;
        k.text = "draft\n" + f.id + "\nangle " + exactNumber(f.angle.value);
        if (f.twoSided) k.text += " angle2 " + exactNumber(f.twoSided->angle2.value);
        k.text += std::string("\nflip ") + (f.flip.value_or(false) ? "1" : "0") + "\npull " + resolved->pull.key + "\nneutral " + resolved->neutral.key;
        k.text += "\nbody " + f.faces.front().body + " " + ctx.stateKey(f.faces.front().body);
        for (const auto& face : f.faces) k.text += "\nface " + face.face;
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::DraftFeature>(feature);
        const std::string what = "Draft " + f.id;

        DraftResolved own;
        const auto* given = dynamic_cast<const DraftResolved*>(resolvedIn);
        if (!given) resolveInputs(f, ctx, own);
        const DraftResolved& inputs = given ? *given : own;
        if (inputs.pull.problem) return failedOutcome(*inputs.pull.problem);
        if (inputs.neutral.problem) return failedOutcome(*inputs.neutral.problem);

        draft::Params params;
        params.step = f.id;
        params.what = what;
        params.pull = pullDirection(inputs.pull);
        if (f.flip.value_or(false)) params.pull.Reverse();
        params.neutral = *inputs.neutral.plane;
        params.angle = f.angle.value;
        if (f.twoSided) params.angle2 = f.twoSided->angle2.value;

        ModifyParams p;
        p.step = f.id;
        p.what = what;
        p.bodyId = f.faces.front().body;
        PartList faces;
        faces.field = "faces";
        faces.kind = naming::RefKind::Face;
        for (const auto& face : f.faces) faces.names.push_back(face.face);
        p.lists.push_back(std::move(faces));
        // A tilted face is the same face: nothing a name must be found for beyond what the history gives (the faces the draft leaves, the
        // pieces a two-sided draft cut a face into), so a part no history reaches is named after its neighbours.
        return modifyBody(p, ctx, [&](const ModifyInput& in) { return draft::draftFaces(in, params); });
    }

private:
    static void resolveInputs(const protocol::DraftFeature& f, const StepContext& ctx, DraftResolved& out) {
        const std::string what = "Draft " + f.id;
        out.pull = resolveGeom(f.pull, pullWant(f.pull, ctx.document()), ctx, {what, f.id, "pull"});
        out.neutral = resolveGeom(f.neutral, GeomWant::Plane, ctx, {what, f.id, "neutral"});
    }

    // The direction of a resolved pull: a plane's normal (the outward normal of a body face), an axis's direction.
    static gp_Dir pullDirection(const ResolvedGeom& pull) { return pull.plane ? pull.plane->Axis().Direction() : pull.axis->Direction(); }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(draft, hc::features::DraftKind)
