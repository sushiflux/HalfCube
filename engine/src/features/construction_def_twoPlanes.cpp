// Construction axis "twoPlanes" (AxisTwoPlanesDefinition): the line where two planes cross.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6b fills resolveDefinition and buildDefinition here (the line of intersection of construction_ops.cpp (midPlane), beyondExtent) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::AxisTwoPlanesDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.plane1, GeomWant::Plane, scan, at + ".plane1", step);
    checkGeomRef(d.plane2, GeomWant::Plane, scan, at + ".plane2", step);
}

void addDefinitionNeeds(const protocol::AxisTwoPlanesDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.plane1, ctx, out);
    addGeomNeeds(d.plane2, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::AxisTwoPlanesDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::AxisTwoPlanesDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "axes where two planes cross");
}

} // namespace hc::features::construction
