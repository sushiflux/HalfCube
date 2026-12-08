// Construction plane "normalToCurve" (PlaneNormalToCurveDefinition): the plane perpendicular to a curve at the foot of the perpendicular
// from a point, its normal the curve's tangent there in the curve's own direction. A point beside an end of the curve has no
// perpendicular through it: the plane then stands at that end and the step warns (datum_point_beyond_curve) that the point does not
// lie in it.
#include "features/construction_defs.hpp"

#include "features/datum_geometry.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneNormalToCurveDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.curve, GeomWant::Curve, scan, at + ".curve", step);
    checkGeomRef(d.point, GeomWant::Point, scan, at + ".point", step);
}

void addDefinitionNeeds(const protocol::PlaneNormalToCurveDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.curve, ctx, out);
    addGeomNeeds(d.point, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneNormalToCurveDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addCurve(*out, d.curve, ctx, site, "definition.curve");
    addGeom(*out, d.point, GeomWant::Point, ctx, site, "definition.point");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneNormalToCurveDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const std::optional<datum::CurveFoot> foot = datum::footOnCurve(*g.curves[0].edge, *g.refs[0].point);
    if (!foot)
        return stepOutcome(Degenerate{"its point has no single nearest point on the curve: it lies at the centre of a circle or arc, where every point of the "
                                      "curve is equally near",
                                      {}, DegenerateReason::PointAtCurveCentre},
                           site.what, site.step);
    StepOutcome out = stepOutcome(planeDatum(foot->point, foot->tangent), site.what, site.step);
    if (!foot->perpendicular) {
        // Perpendicular to the curve at its end, which is not where the point is: the plane misses the point by the part of the offset along the curve.
        protocol::Problem warning = makeProblem(protocol::problem::kDatumPointBeyondCurve,
                                                site.what + ": its point lies beyond the end of the curve (" + exactNumber(foot->distance) +
                                                    " mm from it), where the curve has no perpendicular through the point; the plane stands at the end of the curve and does not pass through the point.",
                                                {site.step});
        warning.values = std::map<std::string, double>{{"distance", foot->distance}};
        addWarning(out, std::move(warning));
    }
    return out;
}

} // namespace hc::features::construction
