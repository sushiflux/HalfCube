// The emboss step: closed regions of one sketch (also the letters of a text) raised from faces of one body
// (emboss) or sunk into them (engrave). The kernel work and the names are in features/emboss_ops.hpp: the faces thickened by the depth,
// cut to the regions projected along the direction, exact B-rep booleans only (never a mesh or a voxel form). Here are the checks of the
// document, the key, and the join or cut with the body.
#include "features/body_operation.hpp"
#include "features/combine_ops.hpp"
#include "features/emboss_ops.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/sketch_input.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "model/shape_tools.hpp"
#include "naming/resolve.hpp"

#include <memory>
#include <set>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// What key() resolved and build() reuses: the direction as the steps before left it.
struct EmbossResolved final : Resolved {
    std::optional<ResolvedGeom> direction;
};

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

class EmbossKind final : public FeatureKind {
public:
    const char* type() const override { return "emboss"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::EmbossFeature>(feature);
        checkProfiles(f.profiles, scan, where + ".profiles", f.id);
        // One sketch: the regions are projected from one plane.
        for (std::size_t i = 1; i < f.profiles.size(); ++i)
            if (f.profiles[i].sketch != f.profiles[0].sketch)
                scan.bad(where + ".profiles[" + std::to_string(i) + "].sketch (" + f.id + ") is \"" + f.profiles[i].sketch + "\", but the first profile is of sketch \"" +
                         f.profiles[0].sketch + "\"; an emboss takes regions of one sketch.");
        if (f.faces.empty()) scan.bad(where + ".faces (" + f.id + ") is empty; an emboss needs at least one face.");
        std::set<std::string> named;
        for (std::size_t i = 0; i < f.faces.size(); ++i) {
            const std::string at = where + ".faces[" + std::to_string(i) + "]";
            checkBodyPart(f.faces[i].body, f.faces[i].face, scan, at, f.id);
            // One body: the faces are thickened together and the result is joined to or cut from that body.
            if (f.faces[i].body != f.faces[0].body)
                scan.bad(at + ".body (" + f.id + ") is \"" + f.faces[i].body + "\", but the first face is of body \"" + f.faces[0].body + "\"; an emboss works on faces of one body.");
            if (!named.insert(f.faces[i].face).second) scan.bad(at + ".face (" + f.id + ") names the face \"" + f.faces[i].face + "\" a second time.");
        }
        const double depth = model::lengthValue(f.depth, where + ".depth (" + f.id + ")");
        model::checkModelExtent(depth, where + ".depth.value (" + f.id + ")");
        if (!(depth > 0.0)) scan.bad(where + ".depth.value (" + f.id + ") is " + exactNumber(depth) + " mm; an emboss needs a depth greater than 0.");
        if (f.direction) checkGeomRef(*f.direction, GeomWant::Axis, scan, where + ".direction", f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::EmbossFeature>(feature);
        std::vector<std::string> out = profileNeeds(f.profiles);
        for (const auto& face : f.faces) addPartNeeds(face.body, face.face, ctx, out);
        if (f.direction) addGeomNeeds(*f.direction, ctx, out);
        return out;
    }

    // The key holds every resolved input: the sketches (by their keys, hashed) and regions, the faces by name with the state of their body,
    // the depth and the mode, and the direction as the geometry it resolved to (or why it did not).
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::EmbossFeature>(feature);
        auto resolved = std::make_unique<EmbossResolved>();
        if (f.direction) resolved->direction = resolveGeom(*f.direction, GeomWant::Axis, ctx, {"Emboss " + f.id, f.id, "direction"});
        StepKey k;
        k.text = "emboss\n" + f.id + "\n";
        for (const protocol::ProfileRef& p : f.profiles) {
            const std::optional<StepRecord> source = ctx.step(p.sketch);
            if (!source) throw EngineError(protocol::err::kInternal, "Emboss " + f.id + ": its sketch " + p.sketch + " was not built before it.");
            k.text += "profile " + shortHash(source->key) + " " + p.region + "\n";
        }
        const std::string& body = f.faces.front().body;
        k.text += "body " + body + " " + ctx.stateKey(body) + "\n";
        for (const protocol::BodyFaceRef& face : f.faces) k.text += "face " + face.face + "\n";
        k.text += exactNumber(f.depth.value) + "\n" + f.mode + "\n" + (resolved->direction ? resolved->direction->key : std::string("normal"));
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::EmbossFeature>(feature);
        const std::string what = "Emboss " + f.id;
        const bool engrave = f.mode == "engrave";

        std::optional<gp_Dir> direction;
        if (f.direction) {
            const auto* known = dynamic_cast<const EmbossResolved*>(resolvedIn);
            const ResolvedGeom axis = known && known->direction ? *known->direction : resolveGeom(*f.direction, GeomWant::Axis, ctx, {what, f.id, "direction"});
            if (axis.problem) return failed(*axis.problem);
            direction = axis.axis->Direction();
        }

        std::vector<SketchProfile> profiles;
        for (const protocol::ProfileRef& ref : f.profiles) {
            ProfileLookup found = findProfile(ref, ctx, what);
            if (found.problem) return failed(std::move(*found.problem));
            profiles.push_back(std::move(*found.profile));
        }

        const std::string& bodyId = f.faces.front().body;
        std::vector<std::string> names;
        for (const protocol::BodyFaceRef& face : f.faces) names.push_back(face.face);
        const FoundParts found = findBodyParts(bodyId, names, naming::RefKind::Face, naming::RefUse::Single, ctx, {what, f.id, "faces"});
        if (found.problem) return failed(*found.problem);
        std::vector<emboss::TargetFace> faces;
        for (const model::Named* part : found.parts) faces.push_back({part->name, model::detail::faceInSolid(*found.body, *part)});

        emboss::EmbossParams params;
        params.step = f.id;
        params.what = what;
        params.bodyId = bodyId;
        params.depth = f.depth.value;
        params.engrave = engrave;
        params.direction = direction;
        params.cancelled = ctx.cancelled();
        emboss::EmbossOutcome made = emboss::buildEmbossTool(*found.body, faces, profiles, params);
        if (!made.tool) {
            if (!made.problem) throw EngineError(protocol::err::kInternal, what + ": the emboss gave neither a tool nor a problem.");
            return failed(std::move(*made.problem), std::move(made.check));
        }
        if (const auto reach = model::extentBeyondLimit(made.tool->shape)) return failed(extentProblem(what, f.id, *reach));

        CombineParams p;
        p.step = f.id;
        p.targetId = bodyId;
        p.label = what + (engrave ? " (cut from body " : " (join to body ") + bodyId + ")";
        p.toolWhat = engrave ? "the engraved part" : "the raised part";
        p.cancelled = ctx.cancelled();
        CombineOutcome combined = combine(*found.body, *made.tool, engrave ? CombineOp::Cut : CombineOp::Join, p);
        if (!combined.body) {
            return failed(combined.problem ? *combined.problem : makeProblem(protocol::problem::kKernelFailed, what + ": the " + (engrave ? "cut" : "join") + " failed."),
                          combined.check);
        }
        if (const auto reach = model::extentBeyondLimit(combined.body->shape)) return failed(extentProblem(what, f.id, *reach));

        StepOutcome out;
        out.status.state = "ok";
        out.status.check = combined.check;
        out.bodies.emplace_back(bodyId, std::move(*combined.body));
        // The raised or engraved part, for patterns and mirrors of the step (source "steps").
        publishTools(out, engrave ? "cut" : "join", {std::move(*made.tool)});
        // A region is trimmed to the chosen faces; the step builds and says so, so the user can choose more faces.
        if (made.trimmed) {
            std::vector<std::string> refs{bodyId};
            for (const std::string& name : names) refs.push_back(name);
            addWarning(out, makeProblem(protocol::problem::kEmbossTrimmed,
                                        what + ": a region reaches beyond the border of the chosen faces (" + joined(names) + " of body " + bodyId +
                                            ") and was cut off there. Choose more faces to emboss it whole.",
                                        refs));
        }
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(emboss, hc::features::EmbossKind)
