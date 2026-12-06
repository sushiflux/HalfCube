// Construction plane "tangent" (PlaneTangentDefinition): the plane that touches a face at the foot of the perpendicular from a point.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6a fills resolveDefinition and buildDefinition here (datum::footOnFace) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneTangentDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.face.body, d.face.face, scan, at + ".face", step);
    checkGeomRef(d.point, GeomWant::Point, scan, at + ".point", step);
}

void addDefinitionNeeds(const protocol::PlaneTangentDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.face.body, d.face.face, ctx, out);
    addGeomNeeds(d.point, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneTangentDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PlaneTangentDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "tangent planes");
}

} // namespace hc::features::construction
