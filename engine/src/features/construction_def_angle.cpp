// Construction plane "angle" (PlaneAngleDefinition): the plane through an axis that lies in a reference plane, turned out of it by
// an angle around the axis.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneAngleDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.axis, GeomWant::Axis, scan, at + ".axis", step);
    checkGeomRef(d.plane, GeomWant::Plane, scan, at + ".plane", step);
    checkAngle(d.angle, scan, at + ".angle", step);
}

void addDefinitionNeeds(const protocol::PlaneAngleDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.axis, ctx, out);
    addGeomNeeds(d.plane, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneAngleDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, d.axis, GeomWant::Axis, ctx, site, "definition.axis");
    addGeom(*out, d.plane, GeomWant::Plane, ctx, site, "definition.plane");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneAngleDefinition& d, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    return stepOutcome(anglePlane(*g.refs[0].axis, *g.refs[1].plane, d.angle.value), site.what, site.step);
}

} // namespace hc::features::construction
