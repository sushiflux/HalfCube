// Construction point "threePlanes" (PointThreePlanesDefinition): the point where three planes meet.
//
// The point is solved from the three plane equations n_i . x = n_i . p_i with the determinant of the unit normals (Cramer's rule, the
// same exact arithmetic as the other datum formulas of construction_ops.cpp). The determinant is the volume of the parallelepiped the
// normals span: it is 1 for three planes at right angles and 0 when they have no single common point. Below sin(kAngularTolRad) the
// planes count as degenerate (the limit of the other planar definitions: two planes closer than that to parallel are parallel), so a
// point a million models away is never reported as a crossing. Which of the two ways the planes can fail to meet is told apart for the
// message: two parallel (or equal) planes, or three planes that all run parallel to one line.
#include "features/construction_defs.hpp"

#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <cmath>

namespace hc::features::construction {

void checkDefinition(const protocol::PointThreePlanesDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    if (d.planes.size() != 3) scan.bad(at + ".planes (" + step + ") has " + std::to_string(d.planes.size()) + " planes; a point where planes meet needs 3.");
    checkGeomRefs(d.planes, GeomWant::Plane, scan, at + ".planes", step, 0);
}

void addDefinitionNeeds(const protocol::PointThreePlanesDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.planes, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointThreePlanesDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    if (d.planes.size() != 3)
        throw EngineError(protocol::err::kInternal, site.what + ": a point where planes meet has " + std::to_string(d.planes.size()) + " planes.");
    auto out = std::make_unique<GeomsResolved>();
    for (std::size_t i = 0; i < 3; ++i) addGeom(*out, d.planes[i], GeomWant::Plane, ctx, site, "definition.planes[" + std::to_string(i) + "]");
    return out;
}

StepOutcome buildDefinition(const protocol::PointThreePlanesDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const gp_Pln& p1 = *g.refs[0].plane;
    const gp_Pln& p2 = *g.refs[1].plane;
    const gp_Pln& p3 = *g.refs[2].plane;
    const gp_Vec n1(p1.Axis().Direction()), n2(p2.Axis().Direction()), n3(p3.Axis().Direction());
    const double limit = std::sin(kAngularTolRad);
    const gp_Vec c23 = n2.Crossed(n3), c31 = n3.Crossed(n1), c12 = n1.Crossed(n2);
    const double det = n1.Dot(c23);
    if (std::abs(det) < limit) {
        // Planes that are parallel to each other (the planes of a pair turned less than the limit against each other) are named first;
        // otherwise all three are parallel to one line (a prism: no common point, or a whole line of them).
        const bool twoParallel = c12.Magnitude() < limit || c23.Magnitude() < limit || c31.Magnitude() < limit;
        return stepOutcome(Degenerate{twoParallel ? "two of its three planes are parallel (or lie in one place), so the three planes meet in no single point"
                                                  : "its three planes all run parallel to one line, so they meet in no single point",
                                      {{"determinant", std::abs(det)}}, twoParallel ? DegenerateReason::ThreePlanesTwoParallel : DegenerateReason::ThreePlanesParallelToLine},
                           site.what, site.step);
    }
    const double d1 = n1.Dot(gp_Vec(gp_Pnt(0, 0, 0), p1.Location()));
    const double d2 = n2.Dot(gp_Vec(gp_Pnt(0, 0, 0), p2.Location()));
    const double d3 = n3.Dot(gp_Vec(gp_Pnt(0, 0, 0), p3.Location()));
    const gp_Vec at = (c23 * d1 + c31 * d2 + c12 * d3) / det;
    return stepOutcome(pointDatum(gp_Pnt(at.XYZ())), site.what, site.step);
}

} // namespace hc::features::construction
