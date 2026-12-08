// Construction point "alongPath" (PointAlongPathDefinition): the point of a chain of curves at a position along it. The chain
// is the one of a sweep path (resolveChain: connected, in order; a single body edge runs the way naming/edge_direction.hpp says), `flip`
// runs it the other way round, and the position is a share of its length or a distance, both measured along the curve from its start.
#include "features/construction_defs.hpp"

#include "features/construction_point_text.hpp"
#include "features/datum_geometry.hpp"
#include "model/document.hpp"

#include <type_traits>
#include <variant>

namespace hc::features::construction {

void checkDefinition(const protocol::PointAlongPathDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRefs(d.path, GeomWant::Curve, scan, at + ".path", step, 1);
    checkPathPosition(d.position, scan, at + ".position", step);
}

void addDefinitionNeeds(const protocol::PointAlongPathDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.path, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointAlongPathDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addChain(*out, d.path, ctx, site, "definition.path");
    return out;
}

StepOutcome buildDefinition(const protocol::PointAlongPathDefinition& d, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const datum::ChainPosition place = datum::onChain(edgesOf(g.chains[0]), d.position, d.flip.value_or(false));
    if (place.at) return stepOutcome(pointDatum(place.at->Location()), site.what, site.step);

    if (place.length <= kLinearTolMm)
        return stepOutcome(Degenerate{"its path has no length, so no position lies along it", {{"length", place.length}}, DegenerateReason::PathNoLength}, site.what, site.step);
    // Off the path: the value that asked for it is named with the length it has to stay within.
    const Outcome refused = std::visit(
        [&](const auto& pos) -> Outcome {
            using P = std::decay_t<decltype(pos)>;
            if constexpr (std::is_same_v<P, protocol::PathFractionPosition>) {
                const double share = pos.fraction.value;
                if (share >= 0.0 && share <= 1.0)
                    return Degenerate{"the point at its position (a share of " + roundedNumber(share) + " of the path) could not be found on the path",
                                      {{"fraction", share}, {"length", place.length}}, DegenerateReason::PositionNotFound};
                return Degenerate{"its position, a share of " + roundedNumber(share) + " of the path, lies off the path (a share goes from 0 to 1)",
                                  {{"fraction", share}, {"length", place.length}}, DegenerateReason::FractionOffPath};
            } else {
                const double distance = model::lengthValue(pos.distance, "position.distance");
                if (distance >= 0.0 && distance <= place.length + kLinearTolMm)
                    return Degenerate{"the point at its position (" + roundedNumber(distance) + " mm from the start) could not be found on the path",
                                      {{"distance", distance}, {"length", place.length}}, DegenerateReason::PositionNotFound};
                return Degenerate{"its position, " + roundedNumber(distance) + " mm from the start, lies off the path, which is " + roundedNumber(place.length) +
                                      " mm long",
                                  {{"distance", distance}, {"length", place.length}}, DegenerateReason::DistanceOffPath};
            }
        },
        d.position);
    return stepOutcome(refused, site.what, site.step);
}

} // namespace hc::features::construction
