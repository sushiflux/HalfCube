// The shared geometry of the construction definitions, without a document: the foot of the perpendicular on a face and on a curve,
// a position along a chain of curves, where two curves cross and where a curve crosses a plane. The definition files (features/construction_def_<name>.cpp) resolve their references (features/geom_ref.hpp) and
// hand the faces, edges and planes here; the unit tests (datum_geometry_test.cpp) call these functions directly.
//
// Every function answers what the kernel found and leaves the wording to the caller: no answer (std::nullopt, an empty list, a
// flag) is a datum_degenerate of the calling definition, with the measured values it names.
#pragma once

#include "generated/protocol.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Ax1.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <vector>

namespace hc::features::datum {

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
// perpendicular to the face: |(p - foot) x n| <= kLinearTolMm * max(1, |p - foot|). For a point beyond a free-form face the kernel
// answers a point on the boundary of the face and reports it as found; this check refuses it.
// std::nullopt: no foot (a point on the axis of a cylinder or cone, at the centre of a sphere, beyond the boundary of a free-form
// face) or no normal at the foot (the apex of a cone).
std::optional<FaceFoot> footOnFace(const TopoDS_Face& face, const gp_Pnt& p);

// The point of a curve nearest to a point, within the edge's own range, and the curve's tangent there in the direction the edge
// runs (its orientation counts; a body edge from features/geom_ref.hpp is already turned the way it runs, naming/edge_direction.hpp).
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
// direction it arrives in; the start of the chain belongs to its first curve). Lengths to 1e-9 mm (kernel/curve_length.hpp).
ChainPosition onChain(const std::vector<TopoDS_Edge>& edges, const protocol::PathPosition& position, bool flip);

// Crossings of a curve with another one or with a plane. A step keeps the number of the crossing it was made with, so the numbers must not
// depend on where the edge ends: cutting a notch into the rim of a cylinder far away from the crossing gives the edge another beginning.
//   - Every curve counts as the whole curve its edge is a piece of, with the crossings that lie on the rest of it: a line without end, an arc as
//     its circle, a piece of an ellipse or a spline as all of it (a spline ends where it ends and is never continued).
//   - A stretch of the first curve all of which lies no farther than kLinearTolMm from the other thing is one crossing (features/curve_contacts.hpp):
//     curves that touch, overlap by less or miss each other by less cross once, in the middle of the stretch.
//   - They are ordered along the (first) curve in the direction its edge runs. A closed curve has no place of its own where counting could
//     begin, so the first crossing follows from how the two lie to each other: with a plane the one where the curve passes from its front (the side of
//     its normal) to its back, with an open curve the one that comes first along that curve. With a closed curve in another plane it is the one where
//     the first curve passes to the back of that plane (its front is the side from which the second curve runs anticlockwise), with a closed curve in
//     the same plane the one where the first curve goes into it. With more than one such place (a wavy closed curve) it is the first one in the
//     curve's own parameter.

// Where two curves cross.
struct CurveCrossings {
    // The crossings (the two curves no farther apart than kLinearTolMm), each once, in the order above. Empty when the curves do not meet in
    // single points.
    std::vector<gp_Pnt> points;
    bool parallel = false;   // two parallel lines (also one line twice, see identical)
    bool identical = false;  // one curve lies along the other, so every point of it would be a crossing
    bool failed = false;     // the kernel gave no answer; nothing is known about the two curves
    double distance = 0;     // when points is empty and the kernel answered: how close the curves come (mm); 0 otherwise
};
CurveCrossings curveIntersections(const TopoDS_Edge& first, const TopoDS_Edge& second);

// Where a curve crosses a plane.
struct PlaneCrossings {
    std::vector<gp_Pnt> points;  // the crossings, each once, in the order above
    // All of the curve lies in the plane, no farther from it than kLinearTolMm: no single point. The kernel answers this case with no
    // point at all, the same as a parallel line, so it is checked before it is asked.
    bool inPlane = false;
    // A line parallel to the plane (within kAngularTolRad) that does not lie in it.
    bool parallel = false;
    bool failed = false;  // the kernel gave no answer; nothing is known about the curve and the plane
    // When the curve misses the plane (no points, none of the flags): how close it comes (mm); nothing when the kernel cannot tell.
    std::optional<double> distance;
};
PlaneCrossings curvePlaneIntersections(const TopoDS_Edge& curve, const gp_Pln& plane);

} // namespace hc::features::datum
