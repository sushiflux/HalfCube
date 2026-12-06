// Construction point "threePlanes" (PointThreePlanesDefinition): the point where three planes meet.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6c fills resolveDefinition and buildDefinition here (IntAna_Int3Pln with the determinant limit of the plan) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PointThreePlanesDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    if (d.planes.size() != 3) scan.bad(at + ".planes (" + step + ") has " + std::to_string(d.planes.size()) + " planes; a point where planes meet needs 3.");
    checkGeomRefs(d.planes, GeomWant::Plane, scan, at + ".planes", step, 0);
}

void addDefinitionNeeds(const protocol::PointThreePlanesDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.planes, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointThreePlanesDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PointThreePlanesDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "points where three planes meet");
}

} // namespace hc::features::construction
