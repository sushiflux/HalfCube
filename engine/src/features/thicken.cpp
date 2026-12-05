// The thicken step of the timeline: faces of a body grown into a solid of a thickness, outward along their
// normals, inward, or half to each side. The faces are only read; the solid is the step's tool body, which becomes a new body or is
// joined to, cut from or intersected with existing ones (features/body_operation.hpp). The kernel work and the names are in
// features/thicken_ops.hpp.
//
// The faces are found by their persistent names as a set (naming/resolve.hpp, RefUse::Set): a face the steps before cut into pieces
// is thickened as a whole again, all of its pieces together, and a face that is gone is reference_lost, never replaced by another.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/thicken_ops.hpp"
#include "model/document.hpp"

#include <string>
#include <vector>

namespace hc::features {

namespace {

// The thinnest wall the kernel builds reliably: the tolerance its offset algorithm works with is 0.1 micrometre.
constexpr double kMinThicknessMm = 1e-3;

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

class ThickenKind final : public FeatureKind {
public:
    const char* type() const override { return "thicken"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ThickenFeature>(feature);
        if (f.faces.empty()) scan.bad(where + ".faces (" + f.id + ") is empty; a thicken needs at least one face.");
        for (std::size_t i = 0; i < f.faces.size(); ++i) {
            const std::string at = where + ".faces[" + std::to_string(i) + "]";
            checkBodyPart(f.faces[i].body, f.faces[i].face, scan, at, f.id);
            if (f.faces[i].body != f.faces[0].body)
                scan.bad(at + ".body (" + f.id + ") is \"" + f.faces[i].body + "\", but the first face is of body \"" + f.faces[0].body + "\"; a thicken takes faces of one body.");
        }
        const double thickness = model::lengthValue(f.thickness, where + ".thickness (" + f.id + ")");
        model::checkModelExtent(thickness, where + ".thickness.value (" + f.id + ")");
        if (!(thickness >= kMinThicknessMm))
            scan.bad(where + ".thickness.value (" + f.id + ") is " + exactNumber(thickness) + " mm; a thicken needs a thickness of at least " + exactNumber(kMinThicknessMm) +
                     " mm.");
        checkBodyOperation(bodyOperationOf(f), scan, where, f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ThickenFeature>(feature);
        std::vector<std::string> out;
        for (const auto& face : f.faces) addPartNeeds(face.body, face.face, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key holds what the solid is built from: the faces as named, the state of their body, the thickness and the side, and the
    // operation with the states of its targets. The id is in it because every name of the solid starts with it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ThickenFeature>(feature);
        StepKey k;
        k.text = "thicken\n" + f.id + "\n" + f.side + "\n" + exactNumber(f.thickness.value) + "\n" + f.faces.front().body + " " + ctx.stateKey(f.faces.front().body);
        for (const auto& face : f.faces) k.text += "\nface " + face.face;
        k.text += "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved*) const override {
        const auto& f = as<protocol::ThickenFeature>(feature);
        const std::string what = "Thicken " + f.id;
        const std::string& bodyId = f.faces.front().body;

        std::vector<std::string> names;
        for (const auto& face : f.faces) names.push_back(face.face);
        const FoundParts found = findBodyParts(bodyId, names, naming::RefKind::Face, naming::RefUse::Set, ctx, {what, f.id, "faces"});
        if (found.problem) return failed(*found.problem);

        thicken::Params params;
        params.step = f.id;
        params.bodyId = bodyId;
        params.thickness = f.thickness.value;
        params.side = f.side;
        params.cancelled = ctx.cancelled();
        thicken::Outcome made = thicken::thickenFaces(*found.body, found.parts, params, what);
        if (!made.tool) {
            if (!made.problem) throw EngineError(protocol::err::kInternal, what + ": the thickening gave neither a body nor a problem.");
            return failed(std::move(*made.problem));
        }
        // Every name, then the validity and the volume of the solid: the kernel reports success for a solid it got wrong.
        const ToolCheck checked = checkTool(*made.tool, made.expect, what, ctx.cancelled());
        if (!checked.ok()) return failed(*checked.problem, checked.check);

        return applyBodyOperation(std::move(*made.tool), bodyOperationOf(f), ctx, {f.id, what, "the thickened faces"}, checked.check);
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(thicken, hc::features::ThickenKind)
