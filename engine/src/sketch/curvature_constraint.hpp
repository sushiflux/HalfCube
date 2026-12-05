// Curvature continuity (G2) where two curves meet: an own planegcs row (decision E42: curvature to
// B-splines through our own constraint class). Internal to the sketch solver; includes planegcs, never included by code outside
// src/sketch.
//
// The row. The curvature vector at the end of a curve C is K = (C'' - (C''.t) t) / |C'|^2 with t = C' / |C'|; it does not depend on
// the direction the curve runs. The residual is r = (K_a - K_b) . n, n the normal of the shared tangent at the joint. The tangent
// itself is held by a second row, as a tangent constraint at a shared end point holds it (the locked angle 0 or pi), so a curvature
// constraint gives the solver two rows. Two arcs are not joined by this row but by the shared end point and concentric (E42): two arcs
// with the same curvature at a smooth joint lie on one circle, and "equal radius + tangent" would also let an S-curve through, whose
// curvature changes its sign at the joint.
//
// Rules this keeps:
// - No new unknowns: the row only reads parameters the curves already have, so the parameter block keeps its order and size.
// - The gradient is exact (forward-mode dual numbers, one pass per parameter of an end), never a finite difference.
// - rescale() keeps the factor 1 (curvature in 1/mm; planegcs' default).
// - It is one ordinary equation solved together with all others: no multigrid solver, no knots or points added by the row, no
//   control point moved by thresholds, no curve whose curvature is a polynomial of its arc length.
#pragma once

#include "sketch/sketch.hpp"

#include <GCS.h>

#include <array>
#include <cstddef>
#include <string>
#include <vector>

namespace hc::sketch::detail {

// The kinds of curve that have ends.
enum class CurveEndKind { Line, Arc, EllipseArc, Spline, Conic };

// One end of a curve as the row sees it: pointers to its parameters (into the solver's parameter block, or into a plain store for a
// measurement) and the constants of the curve near that end.
// params, by kind:
//   Line         the end at the joint x, y, then the other end x, y
//   Arc          centre x, y, radius, the end point at the joint x, y
//   EllipseArc   centre x, y, focus 1 x, y, minor radius, the angle of the end at the joint (as planegcs' ArcOfEllipse)
//   Spline,      the three poles nearest the joint, from the joint inwards, x, y each; a conic is the rational quadratic spline the
//   Conic        solver builds for it (weights 1, rho / (1 - rho), 1)
// Splines and conics also carry the weights of those three poles, the degree and the spans d1, d2, d3 of the knot vector seen from
// the joint (endSpans), so the derivatives at the clamped end come from the three poles through homogeneous derivatives (NURBS book,
// eq. 3.9 and 3.10, on the weighted poles) and the quotient rule.
struct CurveEnd {
    CurveEndKind kind = CurveEndKind::Line;
    std::vector<double*> params;
    std::array<double, 3> weights{1.0, 1.0, 1.0};
    std::array<double, 3> spans{1.0, 1.0, 1.0};
    int degree = 0;
};

// The spans d1 = U[p+1] - U[1], d2 = U[p+1] - U[2], d3 = U[p+2] - U[2] of a clamped knot vector U (every knot repeated by its
// multiplicity) of degree p >= 2, seen from its start; from its end they are the same spans of the reversed vector.
std::array<double, 3> endSpans(const std::vector<double>& flatKnots, int degree, bool atStart);

// The curvature row of one joint (see the header). The tangent row is added apart, like a tangency at a shared end point.
class ConstraintCurvatureJoint final : public GCS::Constraint {
public:
    ConstraintCurvatureJoint(CurveEnd a, CurveEnd b);

    GCS::ConstraintType getTypeId() override;
    // Error and derivative through pvec, which planegcs redirects when it reduces equal parameters.
    void errorgrad(double* err, double* grad, double* param) override;

private:
    CurveEnd a_;
    CurveEnd b_;
};

// How the solver maps a curvature constraint as the sketch stands.
enum class CurvatureForm {
    NoJoint,        // the curves do not end at one point, or one has no ends (circle, ellipse, closed spline): sketch_unsupported
    ArcArc,         // two arcs: the shared end point and concentric (E42)
    LineAndCurved,  // a line and an arc, ellipse arc or conic: their curvature is never equal, the constraint is conflicting
    Row,            // the tangent row and ConstraintCurvatureJoint
};

struct CurvatureJoint {
    CurvatureForm form = CurvatureForm::NoJoint;
    std::string first;   // the end point of refs[0] at the joint
    std::string second;  // the end point of refs[1] at the joint (the same id, or one joined by coincident constraints, curveJoint)
};

// The form of curvature constraint c in sketch s. Throws SketchError for references that are no curves of the sketch, a curve with
// itself and two lines (the document refuses those when it reads them).
CurvatureJoint curvatureJoint(const Sketch& s, const Constraint& c);

// The residual of curvature constraint c in solved geometry s, for checkConstraints: the larger of the sine of the angle between the
// two tangents and the length of the difference of the curvature vectors (1/mm) at the joint; two arcs: the distance of their centres
// (mm). Throws SketchUnsupported when the curves have no shared end point (as the solver), SketchError for references that are no
// curves.
double curvatureResidual(const Sketch& s, const Constraint& c);

// The curvature vector (x, y, in 1/mm) of a curve end at the joint, from the current values of its parameters; for tests and
// measurements.
std::array<double, 2> curvatureVector(const CurveEnd& e);

} // namespace hc::sketch::detail
