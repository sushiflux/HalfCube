// Construction point "twoCurves" (PointTwoCurvesDefinition): a point where two curves cross, chosen by which.
// Checked (its references and values, so a document with it loads or is refused like any other) but not built yet: the step fails
// with unsupported_feature. Block 6 package 6c fills resolveDefinition and buildDefinition here (datum::curveIntersections) and adds its
// tests; nothing outside this file has to change for it.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PointTwoCurvesDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.curve1, GeomWant::Curve, scan, at + ".curve1", step);
    checkGeomRef(d.curve2, GeomWant::Curve, scan, at + ".curve2", step);
}

void addDefinitionNeeds(const protocol::PointTwoCurvesDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.curve1, ctx, out);
    addGeomNeeds(d.curve2, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointTwoCurvesDefinition&, const StepContext&, const DefinitionSite&) { return nothingResolved(); }

StepOutcome buildDefinition(const protocol::PointTwoCurvesDefinition&, const DefinitionResolved&, const StepContext&, const DefinitionSite& site) {
    return notBuiltYet(site, "points where two curves cross");
}

} // namespace hc::features::construction
