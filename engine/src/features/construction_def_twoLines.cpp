// Construction plane "twoLines" (PlaneTwoLinesDefinition): the plane through two straight lines.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6a fills resolveDefinition and buildDefinition here (vector arithmetic with the tolerances of construction_ops.hpp) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneTwoLinesDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.line1, GeomWant::Axis, scan, at + ".line1", step);
    checkGeomRef(d.line2, GeomWant::Axis, scan, at + ".line2", step);
}

void addDefinitionNeeds(const protocol::PlaneTwoLinesDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.line1, ctx, out);
    addGeomNeeds(d.line2, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneTwoLinesDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PlaneTwoLinesDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "planes through two lines");
}

} // namespace hc::features::construction
