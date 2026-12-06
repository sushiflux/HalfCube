// Construction point "alongPath" (PointAlongPathDefinition): the point of a chain of curves at a position along it.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6c fills resolveDefinition and buildDefinition here (resolveChain and datum::onChain) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PointAlongPathDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRefs(d.path, GeomWant::Curve, scan, at + ".path", step, 1);
    checkPathPosition(d.position, scan, at + ".position", step);
}

void addDefinitionNeeds(const protocol::PointAlongPathDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.path, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointAlongPathDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PointAlongPathDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "points along a path");
}

} // namespace hc::features::construction
