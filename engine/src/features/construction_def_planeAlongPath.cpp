// Construction plane "alongPath" (PlaneAlongPathDefinition): the plane perpendicular to a chain of curves at a position along it.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6a fills resolveDefinition and buildDefinition here (resolveChain and datum::onChain) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneAlongPathDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRefs(d.path, GeomWant::Curve, scan, at + ".path", step, 1);
    checkPathPosition(d.position, scan, at + ".position", step);
}

void addDefinitionNeeds(const protocol::PlaneAlongPathDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.path, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneAlongPathDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PlaneAlongPathDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "planes along a path");
}

} // namespace hc::features::construction
