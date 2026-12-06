// Construction plane "threePoints" (PlaneThreePointsDefinition): the plane through three points.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneThreePointsDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    if (d.points.size() != 3) scan.bad(at + ".points (" + step + ") has " + std::to_string(d.points.size()) + " points; a plane through points needs 3.");
    checkGeomRefs(d.points, GeomWant::Point, scan, at + ".points", step, 3);
}

void addDefinitionNeeds(const protocol::PlaneThreePointsDefinition& d, const StepContext& ctx, std::vector<std::string>& out) { addGeomNeeds(d.points, ctx, out); }

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneThreePointsDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    if (d.points.size() != 3)
        throw EngineError(protocol::err::kInternal, site.what + ": a plane through points has " + std::to_string(d.points.size()) + " points.");
    auto out = std::make_unique<GeomsResolved>();
    for (std::size_t i = 0; i < 3; ++i) addGeom(*out, d.points[i], GeomWant::Point, ctx, site, "definition.points[" + std::to_string(i) + "]");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneThreePointsDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    return stepOutcome(threePointPlane(*g.refs[0].point, *g.refs[1].point, *g.refs[2].point), site.what, site.step);
}

} // namespace hc::features::construction
