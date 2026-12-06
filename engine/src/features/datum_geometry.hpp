// The shared geometry of the Block 6 construction definitions, without a document: the foot of the perpendicular on a face and
// on a curve, a position along a chain of curves, where two curves cross and where a curve crosses a plane, and the direction of
// a body edge. The definition files (features/construction_def_<name>.cpp) resolve their references (features/geom_ref.hpp) and
// hand the faces, edges and planes here; the unit tests (datum_geometry_test.cpp) call these functions directly.
//
// Every function answers what the kernel found and leaves the wording to the caller: no answer (std::nullopt, an empty list, a
// flag) is a datum_degenerate of the calling definition, with the measured values it names.
#pragma once

#include "generated/protocol.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Ax1.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <vector>

namespace hc::features::datum {

// A body edge in the direction of its own curve (the edge taken FORWARD). The orientation a named edge carries is the one of the
// first face that used it when the body's edges were collected (naming/carry.cpp), and a change elsewhere on the body (a join, a
// fillet of another edge, a hole) can turn it round; the curve's own direction stays. Every body edge that serves as a curve, an
// axis, a path or the start of a count (alongPath, which, normalToCurve) runs this way (Block 6 plan, decision F-B6-1).
TopoDS_Edge curveOwnDirection(const TopoDS_Shape& edge);

// The foot of the perpendicular from a point on a face, with the face's normal there (pointing out of the material: reversed
// with the face).
struct FaceFoot {
    gp_Pnt point;
    gp_Dir normal;
    double distance = 0;  // from the point to the foot (mm)
};
// Planes, cylinders, cones, spheres and tori are taken as their whole surface without the face's bounds (a point above the top of
// a cylinder has its foot on the cylinder's extension, the nearer of the two); other surfaces (B-splines, surfaces of revolution
// and extrusion, offsets) only within their own parameter range. The foot counts only when the line from it to the point is
// perpendicular to the face: |(p - foot) x n| <= kLinearTolMm * max(1, |p - foot|). The kernel gives a point on the boundary of a
// free-form face for a point beyond it (17.55 mm off in the plan's spike) and reports it as found; this check refuses it.
// std::nullopt: no foot (a point on the axis of a cylinder or cone, at the centre of a sphere, beyond the boundary of a free-form
// face) or no normal at the foot (the apex of a cone).
std::optional<FaceFoot> footOnFace(const TopoDS_Face& face, const gp_Pnt& p);

// The point of a curve nearest to a point, within the edge's own range, and the curve's tangent there in the direction the edge
// runs (its orientation counts; a body edge from features/geom_ref.hpp already runs along its own curve).
struct CurveFoot {
    gp_Pnt point;
    gp_Dir tangent;
    double distance = 0;  // from the point to the foot (mm)
    // The line from the foot to the point is perpendicular to the curve. False when the nearest point is an end of the edge and
    // the point lies beyond it: a plane perpendicular to the curve at the foot then does not pass through the point.
    bool perpendicular = true;
};
// std::nullopt: the edge has no 3D curve, every point of the curve is nearest (the centre of a circle) or the tangent at the foot
// is zero.
std::optional<CurveFoot> footOnCurve(const TopoDS_Edge& edge, const gp_Pnt& p);

// A position along a chain of curves (a path), measured along its length from its start in its direction.
struct ChainPosition {
    double length = 0;  // the chain's length (mm)
    // The point and the unit tangent there in the chain's direction; std::nullopt when the position is not on the chain (a
    // fraction outside 0..1, a distance below 0 or above the length; the kernel is not asked) or the chain has no length.
    std::optional<gp_Ax1> at;
};
// edges: the chain in its order, each turned to run along it (ResolvedChain::curves[i].edge). flip runs the chain the other way
// round (the start becomes its end). A point exactly where two curves meet takes the tangent of the curve before it (at a kink the
// direction it arrives in; the start of the chain belongs to its first curve). Lengths to 1e-9 mm (GCPnts_AbscissaPoint).
ChainPosition onChain(const std::vector<TopoDS_Edge>& edges, const protocol::PathPosition& position, bool flip);

// Where two curves cross. Lines and circles count as the whole curve (a line edge extended without end, an arc as its full
// circle; Block 6 plan F-B6-3), every other curve only within its edge.
struct CurveCrossings {
    // The crossings (the two curves no farther apart than kLinearTolMm), each once, ordered along the first curve in the direction
    // its edge runs. Empty when the curves do not meet.
    std::vector<gp_Pnt> points;
    bool parallel = false;  // the kernel found the two whole curves parallel (two parallel lines): no single point
    double distance = 0;    // when points is empty: how far apart the curves come (mm); 0 otherwise
};
CurveCrossings curveIntersections(const TopoDS_Edge& first, const TopoDS_Edge& second);

// Where a curve crosses a plane. Lines and circles count as the whole curve, every other curve only within its edge (as above).
struct PlaneCrossings {
    // The crossings, ordered along the curve in the direction its edge runs.
    std::vector<gp_Pnt> points;
    // The curve lies in the plane (its ends and three points between them no farther from it than kLinearTolMm): no single point.
    // The kernel answers this case with no point at all, the same as a parallel line, so it is checked before it is asked.
    bool inPlane = false;
    // A line parallel to the plane (within kAngularTolRad) that does not lie in it.
    bool parallel = false;
};
PlaneCrossings curvePlaneIntersections(const TopoDS_Edge& curve, const gp_Pln& plane);

} // namespace hc::features::datum
