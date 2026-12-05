// The coil step of the timeline: a helix or a flat spiral with a round or polygonal cross-section swept along
// it, standing on a plane the user chose with its axis along the plane normal. What happens with the solid, a new body or a join,
// cut or intersect with existing ones, is the step's BodyOperation (features/body_operation.hpp). The kernel side, the check that
// the turns do not run into each other and the names are in features/coil_ops.hpp, the helix itself in features/helix.hpp.
//
// The plane is an origin plane, a planar face of a body an earlier step makes (found by its persistent name, never guessed) or the
// plane of an earlier construction step, with the frame rule of a sketch on it (model/sketch_plane.hpp), as for the primitives:
// the plane is only where the coil stands, no sketch plane is derived from it (patent rule; Einschätzung, keine Rechtsberatung).
#include "features/body_operation.hpp"
#include "features/coil_ops.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/sketch.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"

#include <cmath>
#include <memory>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// The noun of a coil in the face_not_planar message of resolvePlane ("... a coil stands on a plane or a planar face.").
constexpr const char* kPlaneNoun = "a coil";

// The frame of the plane of a coil: as a sketch on it would have it, through the placement every kind on a PlaneRef shares
// (features/geom_ref.hpp resolvePlane), which also refuses a single reference to a role that exists only as a set (the flanks, root
// and ends of a modelled thread). what names the step in messages ("Coil f5"), id is its id.
std::unique_ptr<ResolvedPlane> resolvePlacement(const protocol::PlaneRef& plane, const StepContext& ctx, const std::string& what, const std::string& id) {
    return std::make_unique<ResolvedPlane>(resolvePlane(plane, ctx, GeomSite{what, id, "plane"}, kPlaneNoun));
}

// The values of the step the engine reads (the kind's two defining ones and the rest), the angle in degrees.
coil::Params paramsOf(const protocol::CoilFeature& f, const model::Frame& frame, const CancelCheck& cancelled) {
    coil::Params p;
    p.step = f.id;
    p.plane = frame;
    p.centerX = f.center.x;
    p.centerY = f.center.y;
    p.diameter = f.diameter.value;
    p.kind = *coil::kindOf(f.coilType);
    p.revolutions = f.revolutions.value;
    p.height = f.height.value;
    p.pitch = f.pitch.value;
    p.angleDeg = p.kind == coil::Kind::Spiral ? 0.0 : f.angle.value;
    p.section = *coil::sectionOf(f.section);
    p.sectionSize = f.sectionSize.value;
    p.cancelled = cancelled;
    return p;
}

class CoilKind final : public FeatureKind {
public:
    const char* type() const override { return "coil"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::CoilFeature>(feature);
        checkPlaneRef(f.plane, scan, where + ".plane", f.id);
        model::checkModelExtent(f.center.x, where + ".center.x (" + f.id + ")");
        model::checkModelExtent(f.center.y, where + ".center.y (" + f.id + ")");
        const auto kind = coil::kindOf(f.coilType);
        if (!kind) scan.bad(where + ".coilType (" + f.id + ") is \"" + f.coilType + "\"; it must be revolutionsHeight, revolutionsPitch, heightPitch or spiral.");
        if (!coil::sectionOf(f.section))
            scan.bad(where + ".section (" + f.id + ") is \"" + f.section + "\"; it must be circular, square, triangleOutside or triangleInside.");
        const double least = coil::kMinSizeMm;
        const auto length = [&](const protocol::Quantity& q, const char* field, bool mustBePositive) {
            const std::string at = where + "." + field + " (" + f.id + ")";
            const double v = model::lengthValue(q, at);
            model::checkModelExtent(v, at);
            if (mustBePositive ? !(v >= least) : !(std::abs(v) >= least))
                scan.bad(at + " is " + exactNumber(v) + " mm; it must be " + (mustBePositive ? "greater than 0" : "not 0") + " (at least " + exactNumber(least) +
                         " mm in absolute value).");
            return v;
        };
        length(f.diameter, "diameter", true);
        length(f.sectionSize, "sectionSize", true);
        const bool usesRevolutions = *kind != coil::Kind::HeightPitch;
        const bool usesHeight = *kind == coil::Kind::RevolutionsHeight || *kind == coil::Kind::HeightPitch;
        const bool usesPitch = *kind != coil::Kind::RevolutionsHeight;
        if (usesRevolutions) {
            const std::string at = where + ".revolutions (" + f.id + ")";
            const double v = f.revolutions.value;
            if (!(std::isfinite(v) && v > 0.0)) scan.bad(at + " is " + exactNumber(v) + "; a coil needs more than 0 revolutions.");
            if (v > coil::kMaxRevolutions)
                scan.bad(at + " is " + exactNumber(v) + "; a coil has at most " + exactNumber(coil::kMaxRevolutions) + " revolutions.");
        }
        if (usesHeight) length(f.height, "height", false);
        if (usesPitch) length(f.pitch, "pitch", true);
        if (*kind == coil::Kind::HeightPitch) {
            const double turns = std::abs(f.height.value) / f.pitch.value;
            if (turns > coil::kMaxRevolutions)
                scan.bad(where + ".height (" + f.id + ") makes " + exactNumber(turns) + " revolutions with the pitch of " + exactNumber(f.pitch.value) +
                         " mm; a coil has at most " + exactNumber(coil::kMaxRevolutions) + " revolutions.");
        }
        if (*kind != coil::Kind::Spiral) {
            const std::string at = where + ".angle (" + f.id + ")";
            if (f.angle.unit != "deg") scan.bad(at + " is an angle and needs the unit deg, got " + f.angle.unit + ".");
            if (!(std::isfinite(f.angle.value) && std::abs(f.angle.value) < 89.0))
                scan.bad(at + ".value is " + exactNumber(f.angle.value) + " degrees; the cone angle of a coil lies between -89 and 89 degrees.");
        }
        checkBodyOperation(bodyOperationOf(f), scan, where, f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::CoilFeature>(feature);
        std::vector<std::string> out;
        addPlaneNeeds(f.plane, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key: the placement as it resolved (exact numbers, or why it did not), the centre, the values the kind defines (the other
    // ones are not read and so not in it), the section and the operation with the states of its targets. The id is in it because
    // every name of the solid starts with it; the name of the step is not.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::CoilFeature>(feature);
        auto placement = resolvePlacement(f.plane, ctx, "Coil " + f.id, f.id);
        StepKey k;
        k.text = "coil\n" + f.id + "\n" + protocol::toJsonValue(f.plane).dump();
        k.text += "\n" + placement->key;
        const coil::Params p = paramsOf(f, placement->frame, {});
        const coil::Values v = coil::valuesOf(p);
        k.text += "\ncenter " + exactNumber(f.center.x) + " " + exactNumber(f.center.y) + "\ndiameter " + exactNumber(f.diameter.value) + "\nkind " + f.coilType +
                  "\nvalues " + exactNumber(v.turns) + " " + exactNumber(v.pitch) + " " + exactNumber(v.height) + "\nangle " + exactNumber(p.angleDeg) + "\nsection " +
                  f.section + " " + exactNumber(f.sectionSize.value);
        k.text += "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        k.resolved = std::move(placement);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<protocol::CoilFeature>(feature);
        const std::string what = "Coil " + f.id;
        std::unique_ptr<ResolvedPlane> own;
        const auto* placement = dynamic_cast<const ResolvedPlane*>(resolved);
        if (!placement) {
            own = resolvePlacement(f.plane, ctx, what, f.id);
            placement = own.get();
        }
        StepOutcome out;
        out.status.state = "error";
        if (placement->problem) {
            out.status.problem = placement->problem;
            return out;
        }
        coil::Outcome made = coil::buildCoil(paramsOf(f, placement->frame, ctx.cancelled()));
        if (!made.body) {
            out.status.problem = std::move(made.problem);
            out.status.check = std::move(made.check);
            return out;
        }
        BodyOperationParams params;
        params.step = f.id;
        params.what = what;
        params.toolWhat = "the coil";
        return applyBodyOperation(std::move(*made.body), bodyOperationOf(f), ctx, params, *made.check);
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(coil, hc::features::CoilKind)
