// Construction point "curvePlane" (PointCurvePlaneDefinition): a point where a curve crosses a plane, chosen by which.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6c fills resolveDefinition and buildDefinition here (datum::curvePlaneIntersections) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PointCurvePlaneDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.curve, GeomWant::Curve, scan, at + ".curve", step);
    checkGeomRef(d.plane, GeomWant::Plane, scan, at + ".plane", step);
}

void addDefinitionNeeds(const protocol::PointCurvePlaneDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.curve, ctx, out);
    addGeomNeeds(d.plane, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointCurvePlaneDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PointCurvePlaneDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "points where a curve crosses a plane");
}

} // namespace hc::features::construction
