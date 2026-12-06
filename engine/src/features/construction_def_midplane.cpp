// Construction plane "midplane" (PlaneMidDefinition): the plane midway between two planes.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneMidDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.plane1, GeomWant::Plane, scan, at + ".plane1", step);
    checkGeomRef(d.plane2, GeomWant::Plane, scan, at + ".plane2", step);
}

void addDefinitionNeeds(const protocol::PlaneMidDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.plane1, ctx, out);
    addGeomNeeds(d.plane2, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneMidDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, d.plane1, GeomWant::Plane, ctx, site, "definition.plane1");
    addGeom(*out, d.plane2, GeomWant::Plane, ctx, site, "definition.plane2");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneMidDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    return stepOutcome(midPlane(*g.refs[0].plane, *g.refs[1].plane), site.what, site.step);
}

} // namespace hc::features::construction
