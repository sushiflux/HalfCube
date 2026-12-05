// The loft step of the timeline: a body through sections in order (closed sketch regions, or a point as the
// first or the last section), free, along guide rails or along a centre line, which becomes a new body or is joined to, cut from or
// intersected with existing ones (features/body_operation.hpp). The kernel work, the matching of the sections and the names are in
// features/loft_ops.hpp, the rails in features/loft_rails.hpp.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/loft_ops.hpp"
#include "features/sketch_input.hpp"

#include <memory>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// What key() resolved and build() reuses: every reference as the steps before left it.
struct LoftResolved final : Resolved {
    std::vector<std::optional<ResolvedGeom>> points;  // per section
    std::vector<std::optional<ResolvedGeom>> starts;  // per section
    std::vector<ResolvedChain> rails;
    std::optional<ResolvedChain> centreLine;
};

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

std::string sectionField(std::size_t i, const char* part) { return "sections[" + std::to_string(i) + "]." + part; }

std::unique_ptr<LoftResolved> resolveAll(const protocol::LoftFeature& f, const StepContext& ctx, const std::string& what) {
    auto r = std::make_unique<LoftResolved>();
    for (std::size_t i = 0; i < f.sections.size(); ++i) {
        const protocol::LoftSection& s = f.sections[i];
        r->points.push_back(s.point ? std::optional<ResolvedGeom>(resolveGeom(*s.point, GeomWant::Point, ctx, {what, f.id, sectionField(i, "point")})) : std::nullopt);
        r->starts.push_back(s.start ? std::optional<ResolvedGeom>(resolveGeom(*s.start, GeomWant::Point, ctx, {what, f.id, sectionField(i, "start")})) : std::nullopt);
    }
    if (f.rails)
        for (std::size_t i = 0; i < f.rails->size(); ++i)
            r->rails.push_back(resolveChain((*f.rails)[i].curves, ctx, {what, f.id, "rails[" + std::to_string(i) + "].curves"}));
    if (f.centreLine) r->centreLine = resolveChain(*f.centreLine, ctx, {what, f.id, "centreLine"});
    return r;
}

class LoftKind final : public FeatureKind {
public:
    const char* type() const override { return "loft"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::LoftFeature>(feature);
        if (f.sections.size() < 2) scan.bad(where + ".sections (" + f.id + ") has " + std::to_string(f.sections.size()) + " sections; a loft needs at least 2.");
        bool anyProfile = false;
        for (std::size_t i = 0; i < f.sections.size(); ++i) {
            const protocol::LoftSection& s = f.sections[i];
            const std::string at = where + ".sections[" + std::to_string(i) + "]";
            if (s.profile.has_value() == s.point.has_value())
                scan.bad(at + " (" + f.id + ") " + (s.profile ? "has both profile and point" : "has neither profile nor point") + "; a section is exactly one of them.");
            if (s.profile) {
                checkProfiles({*s.profile}, scan, at + ".profile", f.id);
                anyProfile = true;
            }
            if (s.point) {
                checkGeomRef(*s.point, GeomWant::Point, scan, at + ".point", f.id);
                if (i != 0 && i + 1 != f.sections.size()) scan.bad(at + ".point (" + f.id + ") is a point section in the middle; only the first and the last section may be a point.");
                if (s.start) scan.bad(at + ".start (" + f.id + ") is a start point of a point section; only a profile has an outline to start on.");
            }
            if (s.start) checkGeomRef(*s.start, GeomWant::Point, scan, at + ".start", f.id);
        }
        if (!f.sections.empty() && !anyProfile) scan.bad(where + ".sections (" + f.id + ") has only points; a loft needs at least one profile.");
        if (f.closed && (f.sections.size() < 3 || (!f.sections.empty() && (f.sections.front().point || f.sections.back().point))))
            scan.bad(where + ".closed (" + f.id + ") is set, but a closed loft needs at least 3 sections and no point section.");
        if (f.guide != "none" && f.guide != "rails" && f.guide != "centreLine")
            scan.bad(where + ".guide (" + f.id + ") is \"" + f.guide + "\", expected none, rails or centreLine.");
        if ((f.guide == "rails") != f.rails.has_value()) scan.bad(where + ".rails (" + f.id + ") belongs to the guide \"rails\" and only to it.");
        if ((f.guide == "centreLine") != f.centreLine.has_value())
            scan.bad(where + ".centreLine (" + f.id + ") belongs to the guide \"centreLine\" and only to it.");
        if (f.rails) {
            if (f.rails->empty()) scan.bad(where + ".rails (" + f.id + ") is empty; the guide \"rails\" needs at least one rail.");
            for (std::size_t i = 0; i < f.rails->size(); ++i)
                checkGeomRefs((*f.rails)[i].curves, GeomWant::Curve, scan, where + ".rails[" + std::to_string(i) + "].curves", f.id);
        }
        if (f.centreLine) checkGeomRefs(*f.centreLine, GeomWant::Curve, scan, where + ".centreLine", f.id);
        checkBodyOperation(bodyOperationOf(f), scan, where, f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::LoftFeature>(feature);
        std::vector<std::string> out;
        for (const protocol::LoftSection& s : f.sections) {
            if (s.profile) out.push_back(s.profile->sketch);
            if (s.point) addGeomNeeds(*s.point, ctx, out);
            if (s.start) addGeomNeeds(*s.start, ctx, out);
        }
        if (f.rails)
            for (const auto& r : *f.rails) addGeomNeeds(r.curves, ctx, out);
        if (f.centreLine) addGeomNeeds(*f.centreLine, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key holds every resolved input: the sketches (by their keys, hashed) and regions, the points and start points as they
    // resolved, the switches, the rails and the centre line as the curves they resolved to (or why not) and the operation with the
    // states of its targets.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::LoftFeature>(feature);
        auto resolved = resolveAll(f, ctx, "Loft " + f.id);
        StepKey k;
        k.text = "loft\n";
        for (std::size_t i = 0; i < f.sections.size(); ++i) {
            const protocol::LoftSection& s = f.sections[i];
            if (s.profile) {
                const std::optional<StepRecord> source = ctx.step(s.profile->sketch);
                if (!source) throw EngineError(protocol::err::kInternal, "Loft " + f.id + ": its sketch " + s.profile->sketch + " was not built before it.");
                k.text += "profile " + shortHash(source->key) + " " + s.profile->region + "\n";
            }
            if (resolved->points[i]) k.text += "point " + resolved->points[i]->key + "\n";
            if (resolved->starts[i]) k.text += "start " + resolved->starts[i]->key + "\n";
        }
        k.text += std::string(f.ruled ? "ruled" : "smooth") + "\n" + (f.closed ? "closed" : "open") + "\n" + f.guide + "\n";
        for (const ResolvedChain& r : resolved->rails) k.text += "rail " + r.key + "\n";
        if (resolved->centreLine) k.text += "centre " + resolved->centreLine->key + "\n";
        k.text += f.id + "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::LoftFeature>(feature);
        const std::string what = "Loft " + f.id;
        std::unique_ptr<LoftResolved> own;
        const auto* known = dynamic_cast<const LoftResolved*>(resolvedIn);
        if (!known) {
            own = resolveAll(f, ctx, what);
            known = own.get();
        }

        std::vector<LoftSectionInput> sections;
        for (std::size_t i = 0; i < f.sections.size(); ++i) {
            const protocol::LoftSection& s = f.sections[i];
            LoftSectionInput in;
            in.startRef = f.id;
            if (s.profile) {
                ProfileLookup found = findProfile(*s.profile, ctx, what);
                if (found.problem) return failed(std::move(*found.problem));
                model::CheckedProfileFace face = profileFace(found.profile->region, found.profile->frame, what, ctx.cancelled());
                if (!face.face) return failed(std::move(*face.problem));
                in.face = std::move(*face.face);
                in.ref = s.profile->sketch;
            } else {
                const ResolvedGeom& point = *known->points[i];
                if (point.problem) return failed(*point.problem);
                in.point = *point.point;
                in.ref = f.id;
            }
            if (known->starts[i]) {
                const ResolvedGeom& start = *known->starts[i];
                if (start.problem) return failed(*start.problem);
                in.start = *start.point;
            }
            sections.push_back(std::move(in));
        }

        LoftParams params;
        params.featureId = f.id;
        params.ruled = f.ruled;
        params.closed = f.closed;
        params.guide = f.guide;
        for (const ResolvedChain& rail : known->rails) {
            if (rail.problem) return failed(*rail.problem);
            if (!rail.wire || rail.curves.empty()) throw EngineError(protocol::err::kInternal, what + ": a rail was resolved without a wire.");
            params.rails.push_back({rail.curves.front().name, *rail.wire});
        }
        if (known->centreLine) {
            const ResolvedChain& chain = *known->centreLine;
            if (chain.problem) return failed(*chain.problem);
            if (!chain.wire) throw EngineError(protocol::err::kInternal, what + ": the centre line was resolved without a wire.");
            params.centreLine = *chain.wire;
            for (const ChainCurve& c : chain.curves) params.centreElements.push_back({c.name, c.edge});
        }
        params.cancelled = ctx.cancelled();
        LoftOutcome lofted = loftSections(sections, params, what);
        if (!lofted.body) {
            if (!lofted.problem) throw EngineError(protocol::err::kInternal, what + ": the loft gave neither a body nor a problem.");
            return failed(std::move(*lofted.problem), std::move(lofted.check));
        }
        return applyBodyOperation(std::move(*lofted.body), bodyOperationOf(f), ctx, {f.id, what, "the lofted part"}, *lofted.check);
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(loft, hc::features::LoftKind)
