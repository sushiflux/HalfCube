// Construction axis "twoPlanes" (AxisTwoPlanesDefinition): the line where two planes cross, directed along the normal of the first
// x the normal of the second (crossingLine). Parallel planes and one plane twice have no such line: datum_degenerate, with the
// distance between them. Nearly parallel planes cross far outside the model: stepOutcome answers extent_exceeded.
#include "features/construction_defs.hpp"

#include <cmath>

namespace hc::features::construction {

void checkDefinition(const protocol::AxisTwoPlanesDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.plane1, GeomWant::Plane, scan, at + ".plane1", step);
    checkGeomRef(d.plane2, GeomWant::Plane, scan, at + ".plane2", step);
}

void addDefinitionNeeds(const protocol::AxisTwoPlanesDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.plane1, ctx, out);
    addGeomNeeds(d.plane2, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::AxisTwoPlanesDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, d.plane1, GeomWant::Plane, ctx, site, "definition.plane1");
    addGeom(*out, d.plane2, GeomWant::Plane, ctx, site, "definition.plane2");
    return out;
}

StepOutcome buildDefinition(const protocol::AxisTwoPlanesDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const gp_Pln& first = *g.refs[0].plane;
    const gp_Pln& second = *g.refs[1].plane;
    const std::optional<gp_Ax1> line = crossingLine(first, second);
    if (!line) {
        const double distance = std::abs(gp_Vec(first.Location(), second.Location()).Dot(gp_Vec(first.Axis().Direction())));
        const std::string apart = distance <= kLinearTolMm ? "the two planes lie in one place" : "the two planes are parallel, " + exactNumber(distance) + " mm apart";
        return stepOutcome(Degenerate{"its " + apart + ", so they have no line where they cross", {{"distance", distance}},
                                      distance <= kLinearTolMm ? DegenerateReason::PlanesIdentical : DegenerateReason::PlanesParallel},
                           site.what, site.step);
    }
    return stepOutcome(axisDatum(*line), site.what, site.step);
}

} // namespace hc::features::construction
