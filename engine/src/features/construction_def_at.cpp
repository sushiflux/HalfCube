// Construction point "at" (PointAtDefinition): the point a point reference gives (centres of circles, spheres and tori included).
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6c fills resolveDefinition and buildDefinition here (resolveGeom with GeomWant::Point) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PointAtDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.point, GeomWant::Point, scan, at + ".point", step);
}

void addDefinitionNeeds(const protocol::PointAtDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.point, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointAtDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PointAtDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "points at a point reference");
}

} // namespace hc::features::construction
