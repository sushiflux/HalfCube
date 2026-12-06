// Construction axis "twoPoints" (AxisTwoPointsDefinition): the axis from the first point to the second.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::AxisTwoPointsDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.point1, GeomWant::Point, scan, at + ".point1", step);
    checkGeomRef(d.point2, GeomWant::Point, scan, at + ".point2", step);
}

void addDefinitionNeeds(const protocol::AxisTwoPointsDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.point1, ctx, out);
    addGeomNeeds(d.point2, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::AxisTwoPointsDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, d.point1, GeomWant::Point, ctx, site, "definition.point1");
    addGeom(*out, d.point2, GeomWant::Point, ctx, site, "definition.point2");
    return out;
}

StepOutcome buildDefinition(const protocol::AxisTwoPointsDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    return stepOutcome(twoPointAxis(*g.refs[0].point, *g.refs[1].point), site.what, site.step);
}

} // namespace hc::features::construction
