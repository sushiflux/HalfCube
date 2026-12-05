// The revolution step of the timeline: closed sketch regions of one sketch turned about an axis (a sketch line, an
// origin axis, a construction axis or a straight body edge) into a tool body, which becomes a new body or is joined to, cut from or
// intersected with existing ones (features/body_operation.hpp). The kernel work and the names are in features/revolve_ops.hpp.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/revolve_ops.hpp"
#include "features/sketch_input.hpp"

#include <cmath>
#include <memory>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// What key() resolved and build() reuses: the axis as the steps before left it.
struct RevolveResolved final : Resolved {
    ResolvedGeom axis;
};

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

class RevolveKind final : public FeatureKind {
public:
    const char* type() const override { return "revolve"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::RevolveFeature>(feature);
        checkProfiles(f.profiles, scan, where + ".profiles", f.id);
        // One sketch: its regions lie on one plane, which the axis must lie in as well.
        for (std::size_t i = 1; i < f.profiles.size(); ++i)
            if (f.profiles[i].sketch != f.profiles[0].sketch)
                scan.bad(where + ".profiles[" + std::to_string(i) + "].sketch (" + f.id + ") is \"" + f.profiles[i].sketch + "\", but the first profile is of sketch \"" +
                         f.profiles[0].sketch + "\"; a revolution turns regions of one sketch.");
        checkGeomRef(f.axis, GeomWant::Axis, scan, where + ".axis", f.id);
        checkBodyOperation(bodyOperationOf(f), scan, where, f.id);

        const auto angleOf = [&](const protocol::Quantity& q, const char* field) {
            const std::string at = where + "." + field + " (" + f.id + ")";
            if (q.unit != "deg") scan.bad(at + " is an angle and needs the unit deg, got " + q.unit + ".");
            if (!std::isfinite(q.value)) scan.bad(at + ".value is not a finite number.");
            if (std::abs(q.value) > 360.0) scan.bad(at + ".value is " + exactNumber(q.value) + " degrees; an angle of a revolution is at most 360 degrees in absolute value.");
            return q.value;
        };
        const double angle = angleOf(f.angle, "angle");
        if (f.extent == "twoSides") {
            if (!f.angle2) scan.bad(where + ".angle2 (" + f.id + ") is missing; a revolution to two sides needs the angle of the second side.");
            if (std::abs(angle) + std::abs(angleOf(*f.angle2, "angle2")) > 360.0)
                scan.bad(where + ".angle2 (" + f.id + "): the two angles together are more than 360 degrees.");
        } else if (f.angle2) {
            scan.bad(where + ".angle2 (" + f.id + ") is only allowed with the extent twoSides, not with " + f.extent + ".");
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::RevolveFeature>(feature);
        std::vector<std::string> out = profileNeeds(f.profiles);
        addGeomNeeds(f.axis, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key holds every resolved input: the sketches (by their keys, hashed), the regions, the extent and the angles, the axis as
    // the geometry it resolved to (or why it did not) and the operation with the states of its targets.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::RevolveFeature>(feature);
        auto resolved = std::make_unique<RevolveResolved>();
        resolved->axis = resolveGeom(f.axis, GeomWant::Axis, ctx, {"Revolution " + f.id, f.id, "axis"});
        StepKey k;
        k.text = "revolve\n";
        for (const protocol::ProfileRef& p : f.profiles) {
            const std::optional<StepRecord> source = ctx.step(p.sketch);
            if (!source) throw EngineError(protocol::err::kInternal, "Revolution " + f.id + ": its sketch " + p.sketch + " was not built before it.");
            k.text += "profile " + shortHash(source->key) + " " + p.region + "\n";
        }
        k.text += f.extent + "\n" + exactNumber(f.angle.value) + "\n" + (f.angle2 ? exactNumber(f.angle2->value) : std::string("-")) + "\n" + resolved->axis.key + "\n" + f.id +
                  "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::RevolveFeature>(feature);
        const std::string what = "Revolution " + f.id;
        const auto* known = dynamic_cast<const RevolveResolved*>(resolvedIn);
        const ResolvedGeom axis = known ? known->axis : resolveGeom(f.axis, GeomWant::Axis, ctx, {what, f.id, "axis"});
        if (axis.problem) return failed(*axis.problem);

        std::vector<SketchProfile> profiles;
        for (const protocol::ProfileRef& ref : f.profiles) {
            ProfileLookup found = findProfile(ref, ctx, what);
            if (found.problem) return failed(std::move(*found.problem));
            profiles.push_back(std::move(*found.profile));
        }

        RevolveParams params;
        params.featureId = f.id;
        params.extent = f.extent;
        params.angle = f.angle.value;
        params.angle2 = f.angle2 ? f.angle2->value : 0.0;
        params.axis = *axis.axis;
        params.cancelled = ctx.cancelled();
        RevolveOutcome revolved = revolveProfiles(profiles, params, what);
        if (!revolved.body) {
            if (!revolved.problem) throw EngineError(protocol::err::kInternal, what + ": the revolution gave neither a body nor a problem.");
            return failed(std::move(*revolved.problem), std::move(revolved.check));
        }

        StepOutcome out = applyBodyOperation(std::move(*revolved.body), bodyOperationOf(f), ctx, {f.id, what, "the revolved part"});
        // A new body has no combine check of its own: the check of the revolution is the step's.
        if (out.status.state == "ok" && !out.status.check) out.status.check = std::move(revolved.check);
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(revolve, hc::features::RevolveKind)
