// The sweep step of the timeline: closed sketch regions of one sketch moved along a path chain (sketch curves and
// body edges, in order) into a tool body, which becomes a new body or is joined to, cut from or intersected with existing ones
// (features/body_operation.hpp). The whole chain is one wire and is swept in one kernel call per profile loop; the kernel work and the
// names are in features/sweep_ops.hpp.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/sketch_input.hpp"
#include "features/sweep_ops.hpp"

#include <cmath>
#include <memory>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// The most a profile may turn about the path (degrees): ten turns; more would only cost samples of the auxiliary spine.
constexpr double kMaxTwistDegrees = 3600.0;

// What key() resolved and build() reuses: the chain as the steps before left it.
struct SweepResolved final : Resolved {
    ResolvedChain chain;
};

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

class SweepKind final : public FeatureKind {
public:
    const char* type() const override { return "sweep"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::SweepFeature>(feature);
        checkProfiles(f.profiles, scan, where + ".profiles", f.id);
        // One sketch: its regions lie on one plane, the plane the path starts from.
        for (std::size_t i = 1; i < f.profiles.size(); ++i)
            if (f.profiles[i].sketch != f.profiles[0].sketch)
                scan.bad(where + ".profiles[" + std::to_string(i) + "].sketch (" + f.id + ") is \"" + f.profiles[i].sketch + "\", but the first profile is of sketch \"" +
                         f.profiles[0].sketch + "\"; a sweep moves regions of one sketch.");
        checkGeomRefs(f.path, GeomWant::Curve, scan, where + ".path", f.id);
        checkBodyOperation(bodyOperationOf(f), scan, where, f.id);
        if (f.orientation != "frenet" && f.orientation != "fixed")
            scan.bad(where + ".orientation (" + f.id + ") is \"" + f.orientation + "\", expected frenet or fixed.");
        if (f.twist) {
            if (f.twist->unit != "deg") scan.bad(where + ".twist (" + f.id + ") is an angle and needs the unit deg, got " + f.twist->unit + ".");
            if (!std::isfinite(f.twist->value) || std::abs(f.twist->value) > kMaxTwistDegrees)
                scan.bad(where + ".twist.value (" + f.id + ") is " + exactNumber(f.twist->value) + " degrees; the twist of a sweep is at most " + exactNumber(kMaxTwistDegrees) +
                         " degrees in absolute value.");
        }
        if (f.scale && (!std::isfinite(f.scale->value) || !(f.scale->value > 0.0)))
            scan.bad(where + ".scale.value (" + f.id + ") is " + exactNumber(f.scale->value) + "; the scale of a sweep must be a number greater than 0.");
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SweepFeature>(feature);
        std::vector<std::string> out = profileNeeds(f.profiles);
        addGeomNeeds(f.path, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key holds every resolved input: the sketches (by their keys, hashed), the regions, the orientation, twist and scale, the
    // path as the curves it resolved to (or why it did not) and the operation with the states of its targets.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::SweepFeature>(feature);
        auto resolved = std::make_unique<SweepResolved>();
        resolved->chain = resolveChain(f.path, ctx, {"Sweep " + f.id, f.id, "path"});
        StepKey k;
        k.text = "sweep\n";
        for (const protocol::ProfileRef& p : f.profiles) {
            const std::optional<StepRecord> source = ctx.step(p.sketch);
            if (!source) throw EngineError(protocol::err::kInternal, "Sweep " + f.id + ": its sketch " + p.sketch + " was not built before it.");
            k.text += "profile " + shortHash(source->key) + " " + p.region + "\n";
        }
        k.text += f.orientation + "\n" + (f.twist ? exactNumber(f.twist->value) : std::string("-")) + "\n" + (f.scale ? exactNumber(f.scale->value) : std::string("-")) + "\n" +
                  resolved->chain.key + "\n" + f.id + "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::SweepFeature>(feature);
        const std::string what = "Sweep " + f.id;
        const auto* known = dynamic_cast<const SweepResolved*>(resolvedIn);
        const ResolvedChain chain = known ? known->chain : resolveChain(f.path, ctx, {what, f.id, "path"});
        if (chain.problem) return failed(*chain.problem);
        if (!chain.wire) throw EngineError(protocol::err::kInternal, what + ": the chain was resolved without a wire.");

        std::vector<SketchProfile> profiles;
        for (const protocol::ProfileRef& ref : f.profiles) {
            ProfileLookup found = findProfile(ref, ctx, what);
            if (found.problem) return failed(std::move(*found.problem));
            profiles.push_back(std::move(*found.profile));
        }

        SweepParams params;
        params.featureId = f.id;
        params.orientation = f.orientation;
        params.twist = f.twist ? f.twist->value : 0.0;
        params.scale = f.scale ? f.scale->value : 1.0;
        params.path = *chain.wire;
        params.closed = chain.closed;
        for (const ChainCurve& c : chain.curves) params.elements.push_back({c.name, c.edge});
        params.cancelled = ctx.cancelled();
        SweepOutcome swept = sweepProfiles(profiles, params, what);
        if (!swept.body) {
            if (!swept.problem) throw EngineError(protocol::err::kInternal, what + ": the sweep gave neither a body nor a problem.");
            return failed(std::move(*swept.problem), std::move(swept.check));
        }
        return applyBodyOperation(std::move(*swept.body), bodyOperationOf(f), ctx, {f.id, what, "the swept part"}, *swept.check);
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(sweep, hc::features::SweepKind)
