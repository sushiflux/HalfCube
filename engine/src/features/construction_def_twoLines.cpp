// Construction plane "twoLines" (PlaneTwoLinesDefinition): the plane through two straight lines. Crossing lines span it (normal
// line1 x line2), parallel lines lie in it (normal line1 x the offset between them); its point is the point of line1. Skew lines and
// two lines on one line fail with datum_degenerate.
#include "features/construction_defs.hpp"

#include <cmath>

namespace hc::features::construction {

namespace {

Outcome twoLinePlane(const gp_Ax1& first, const gp_Ax1& second) {
    const gp_Vec d1(first.Direction());
    const gp_Vec d2(second.Direction());
    const gp_Vec offset(first.Location(), second.Location());
    const gp_Vec cross = d1.Crossed(d2);
    if (cross.Magnitude() > kAngularTolRad) {
        // Not parallel: the lines meet exactly when the offset between their points has no part along the common perpendicular.
        const gp_Dir normal(cross);
        const double gap = std::abs(offset.Dot(gp_Vec(normal)));
        if (gap > kLinearTolMm)
            return Degenerate{"its two lines are skew, " + exactNumber(gap) + " mm apart at their closest, so no plane contains both", {{"distance", gap}}, DegenerateReason::LinesSkew};
        return planeDatum(first.Location(), normal);
    }
    // Parallel: the part of the offset across the lines gives the plane's second direction.
    const gp_Vec across = offset - d1 * offset.Dot(d1);
    const double distance = across.Magnitude();
    if (distance <= kLinearTolMm)
        return Degenerate{"its two lines lie on one line (" + exactNumber(distance) + " mm apart), so they leave the plane's turn open", {{"distance", distance}}, DegenerateReason::LinesIdentical};
    return planeDatum(first.Location(), gp_Dir(d1.Crossed(across)));
}

} // namespace

void checkDefinition(const protocol::PlaneTwoLinesDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.line1, GeomWant::Axis, scan, at + ".line1", step);
    checkGeomRef(d.line2, GeomWant::Axis, scan, at + ".line2", step);
}

void addDefinitionNeeds(const protocol::PlaneTwoLinesDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.line1, ctx, out);
    addGeomNeeds(d.line2, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneTwoLinesDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, d.line1, GeomWant::Axis, ctx, site, "definition.line1");
    addGeom(*out, d.line2, GeomWant::Axis, ctx, site, "definition.line2");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneTwoLinesDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    return stepOutcome(twoLinePlane(*g.refs[0].axis, *g.refs[1].axis), site.what, site.step);
}

} // namespace hc::features::construction
