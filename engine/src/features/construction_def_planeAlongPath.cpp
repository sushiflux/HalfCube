// Construction plane "alongPath" (PlaneAlongPathDefinition): the plane perpendicular to a chain of curves at a position along its
// length (a share of it or a distance from its start), its normal the chain's tangent there in the chain's direction. The chain's
// direction is the one of the order its curves are given in, a single body edge runs along its own curve, flip turns it round.
#include "features/construction_defs.hpp"

#include "features/datum_geometry.hpp"

#include <type_traits>
#include <variant>

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneAlongPathDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRefs(d.path, GeomWant::Curve, scan, at + ".path", step, 1);
    checkPathPosition(d.position, scan, at + ".position", step);
}

void addDefinitionNeeds(const protocol::PlaneAlongPathDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.path, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneAlongPathDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addChain(*out, d.path, ctx, site, "definition.path");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneAlongPathDefinition& d, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const datum::ChainPosition at = datum::onChain(edgesOf(g.chains[0]), d.position, d.flip.value_or(false));
    if (at.at) return stepOutcome(planeDatum(at.at->Location(), at.at->Direction()), site.what, site.step);

    // No point: the position is off the chain (the kernel is not asked then), the chain has no length, or the kernel found no point.
    Degenerate bad{"", {}};
    if (at.length <= kLinearTolMm) {
        bad.why = "its path has no length (" + exactNumber(at.length) + " mm), so no position lies on it";
        bad.values = {{"length", at.length}};
        bad.reason = DegenerateReason::PathNoLength;
    } else {
        std::visit(
            [&](const auto& p) {
                using P = std::decay_t<decltype(p)>;
                if constexpr (std::is_same_v<P, protocol::PathFractionPosition>) {
                    const double t = p.fraction.value;
                    bad.values = {{"fraction", t}};
                    bad.reason = (t >= 0.0 && t <= 1.0) ? DegenerateReason::PositionNotFound : DegenerateReason::FractionOffPath;
                    bad.why = (t >= 0.0 && t <= 1.0) ? "the kernel found no point at position " + exactNumber(t) + " of its path"
                                                     : "its position " + exactNumber(t) + " is not on the path, which runs from 0 to 1 of its length";
                } else {
                    const double s = p.distance.value;
                    bad.values = {{"distance", s}, {"length", at.length}};
                    bad.reason = (s >= 0.0 && s <= at.length + kLinearTolMm) ? DegenerateReason::PositionNotFound : DegenerateReason::DistanceOffPath;
                    bad.why = (s >= 0.0 && s <= at.length + kLinearTolMm)
                                  ? "the kernel found no point at " + exactNumber(s) + " mm along its path"
                                  : "its position " + exactNumber(s) + " mm is not on the path, which is " + exactNumber(at.length) + " mm long";
                }
            },
            d.position);
    }
    return stepOutcome(bad, site.what, site.step);
}

} // namespace hc::features::construction
