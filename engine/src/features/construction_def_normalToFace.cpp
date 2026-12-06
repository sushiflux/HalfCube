// Construction axis "normalToFace" (AxisNormalToFaceDefinition): the axis perpendicular to a face through the foot of the perpendicular from a point.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6b fills resolveDefinition and buildDefinition here (datum::footOnFace) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::AxisNormalToFaceDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.face.body, d.face.face, scan, at + ".face", step);
    checkGeomRef(d.point, GeomWant::Point, scan, at + ".point", step);
}

void addDefinitionNeeds(const protocol::AxisNormalToFaceDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.face.body, d.face.face, ctx, out);
    addGeomNeeds(d.point, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::AxisNormalToFaceDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::AxisNormalToFaceDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "axes perpendicular to a face");
}

} // namespace hc::features::construction
