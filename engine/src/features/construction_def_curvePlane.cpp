// Construction point "curvePlane" (PointCurvePlaneDefinition): a point where a curve crosses a plane, chosen by `which`.
//
// The curve counts as in twoCurves, as the whole curve its edge is a piece of; the crossings are ordered along it in its own direction, on a closed
// curve from the one where it passes to the back of the plane, and `which` picks one (datum_geometry.hpp). A curve that lies in the plane and a
// line parallel to it have no single crossing; the kernel answers both with no point at all, so datum::curvePlaneIntersections tells them apart
// first and each has its own message.
#include "features/construction_defs.hpp"

#include "features/construction_point_text.hpp"
#include "features/datum_geometry.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <TopoDS_Edge.hxx>

#include <cstdint>
#include <map>
#include <string>

namespace hc::features::construction {

void checkDefinition(const protocol::PointCurvePlaneDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.curve, GeomWant::Curve, scan, at + ".curve", step);
    checkGeomRef(d.plane, GeomWant::Plane, scan, at + ".plane", step);
}

void addDefinitionNeeds(const protocol::PointCurvePlaneDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.curve, ctx, out);
    addGeomNeeds(d.plane, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointCurvePlaneDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addCurve(*out, d.curve, ctx, site, "definition.curve");
    addGeom(*out, d.plane, GeomWant::Plane, ctx, site, "definition.plane");
    return out;
}

StepOutcome buildDefinition(const protocol::PointCurvePlaneDefinition& d, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const TopoDS_Edge& curve = *g.curves[0].edge;
    const gp_Pln& plane = *g.refs[0].plane;
    const datum::PlaneCrossings x = datum::curvePlaneIntersections(curve, plane);

    if (x.failed) return failedStep(makeProblem(protocol::problem::kKernelFailed, site.what + ": the kernel could not work out where its curve crosses its plane.", {site.step}));
    if (x.inPlane) return stepOutcome(Degenerate{"its curve lies in its plane, so every point of the curve is a crossing and none is the one", {}, DegenerateReason::CurveInPlane}, site.what, site.step);
    if (x.parallel) {
        const BRepAdaptor_Curve a(curve);
        const double apart = plane.Distance(a.Value(a.FirstParameter()));
        return stepOutcome(Degenerate{"its line is parallel to its plane (" + roundedNumber(apart) + " mm away), so it never crosses it", {{"distance", apart}}, DegenerateReason::LineParallelToPlane}, site.what,
                           site.step);
    }
    if (x.points.empty()) {
        std::map<std::string, double> values{{"count", 0.0}};
        std::string why = "its curve does not cross its plane";
        DegenerateReason reason = DegenerateReason::CurveMissesPlaneUnmeasured;
        if (x.distance) {
            values["distance"] = *x.distance;
            reason = DegenerateReason::CurveMissesPlane;
            why += ": it comes as close as " + roundedNumber(*x.distance) + " mm";
        }
        return stepOutcome(Degenerate{why, values, reason}, site.what, site.step);
    }

    const std::int64_t which = d.which.value_or(0);
    const auto count = static_cast<std::int64_t>(x.points.size());
    if (which >= count)
        return stepOutcome(Degenerate{"it asks for crossing " + std::to_string(static_cast<std::uint64_t>(which) + 1) + ", but its curve crosses its plane in only " +
                                          std::to_string(count) + (count == 1 ? " place" : " places"),
                                      {{"count", static_cast<double>(count)}, {"crossing", static_cast<double>(which) + 1.0}}, DegenerateReason::CrossingNumberTooLarge},
                           site.what, site.step);
    ConstructionStepData made = pointDatum(x.points[static_cast<std::size_t>(which)]);
    made.crossings = count;
    return stepOutcome(made, site.what, site.step);
}

} // namespace hc::features::construction
