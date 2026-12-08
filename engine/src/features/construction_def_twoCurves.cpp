// Construction point "twoCurves" (PointTwoCurvesDefinition): a point where two curves cross, chosen by `which`.
//
// The crossings come from datum::curveIntersections: each curve counts as the whole curve its edge is a piece of (two edges that only meet when
// extended still cross), and the crossings are ordered along the first curve in its own direction, on a closed one from a beginning that follows
// from how the two lie to each other. So `which` keeps naming the same place when a step before cuts something off an edge. The middle of the
// shortest connection of two skew lines is never made into a point: the step refuses and names how far apart the lines are.
#include "features/construction_defs.hpp"

#include "features/construction_point_text.hpp"
#include "features/datum_geometry.hpp"

#include <BRepAdaptor_Curve.hxx>

#include <TopoDS_Edge.hxx>

#include <cstdint>

namespace hc::features::construction {

namespace {

bool isStraight(const TopoDS_Edge& edge) { return BRepAdaptor_Curve(edge).GetType() == GeomAbs_Line; }

} // namespace

void checkDefinition(const protocol::PointTwoCurvesDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.curve1, GeomWant::Curve, scan, at + ".curve1", step);
    checkGeomRef(d.curve2, GeomWant::Curve, scan, at + ".curve2", step);
}

void addDefinitionNeeds(const protocol::PointTwoCurvesDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.curve1, ctx, out);
    addGeomNeeds(d.curve2, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointTwoCurvesDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addCurve(*out, d.curve1, ctx, site, "definition.curve1");
    addCurve(*out, d.curve2, ctx, site, "definition.curve2");
    return out;
}

StepOutcome buildDefinition(const protocol::PointTwoCurvesDefinition& d, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const TopoDS_Edge& first = *g.curves[0].edge;
    const TopoDS_Edge& second = *g.curves[1].edge;
    const datum::CurveCrossings x = datum::curveIntersections(first, second);

    if (x.failed) return failedStep(makeProblem(protocol::problem::kKernelFailed, site.what + ": the kernel could not work out where its two curves cross.", {site.step}));
    if (x.identical)
        return stepOutcome(Degenerate{x.parallel ? "its two curves lie on one line, so every point of it is a crossing and none is the one"
                                                 : "its two curves lie on one another, so every point of them is a crossing and none is the one",
                                      {{"distance", x.distance}}, DegenerateReason::CurvesIdentical},
                           site.what, site.step);
    if (x.parallel)
        return stepOutcome(Degenerate{"its two lines are parallel (" + roundedNumber(x.distance) + " mm apart), so they never cross", {{"distance", x.distance}}, DegenerateReason::CurvesParallel}, site.what,
                           site.step);
    if (x.points.empty()) {
        const std::string close = roundedNumber(x.distance) + " mm";
        // Skew lines are told apart: they are the case where the middle of the shortest connection is no answer.
        const bool skew = isStraight(first) && isStraight(second);
        const std::string why = skew
                                    ? "its two lines are skew (" + close + " apart at the closest), so they never cross; no point is made from the middle of their shortest connection"
                                    : "its two curves do not meet: they come as close as " + close;
        return stepOutcome(Degenerate{why, {{"distance", x.distance}}, skew ? DegenerateReason::CurvesSkew : DegenerateReason::CurvesMiss}, site.what, site.step);
    }

    const std::int64_t which = d.which.value_or(0);
    const auto count = static_cast<std::int64_t>(x.points.size());
    if (which >= count)
        return stepOutcome(Degenerate{"it asks for crossing " + std::to_string(static_cast<std::uint64_t>(which) + 1) + ", but its two curves cross in only " +
                                          std::to_string(count) + (count == 1 ? " place" : " places"),
                                      {{"count", static_cast<double>(count)}, {"crossing", static_cast<double>(which) + 1.0}}, DegenerateReason::CrossingNumberTooLarge},
                           site.what, site.step);
    ConstructionStepData made = pointDatum(x.points[static_cast<std::size_t>(which)]);
    made.crossings = count;
    return stepOutcome(made, site.what, site.step);
}

} // namespace hc::features::construction
