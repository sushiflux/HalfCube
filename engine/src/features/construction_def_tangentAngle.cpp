// Construction plane "tangentAngle" (PlaneTangentAngleDefinition): the plane that touches a cylinder or cone along the straight line at an angle from a reference plane.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6a fills resolveDefinition and buildDefinition here (BRepAdaptor_Surface (Cylinder, Cone)) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneTangentAngleDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.face.body, d.face.face, scan, at + ".face", step);
    checkGeomRef(d.plane, GeomWant::Plane, scan, at + ".plane", step);
    checkAngle(d.angle, scan, at + ".angle", step);
}

void addDefinitionNeeds(const protocol::PlaneTangentAngleDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.face.body, d.face.face, ctx, out);
    addGeomNeeds(d.plane, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneTangentAngleDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PlaneTangentAngleDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "tangent planes at an angle");
}

} // namespace hc::features::construction
