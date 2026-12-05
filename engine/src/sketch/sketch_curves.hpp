// The curves of a sketch as plain numbers, independent of planegcs: an ellipse from its three points, a spline or conic as
// a (rational) B-spline that can be evaluated and projected onto. Used for start values of the solver's hidden unknowns
// (focus, minor radius, the curve parameter of a point on a spline), for the reference dimensions and for the residual
// checks of a solved sketch. Plain formulas (de Boor's algorithm in homogeneous coordinates), no state.
#pragma once

#include "sketch/sketch.hpp"

#include <array>
#include <vector>

namespace hc::sketch {

struct Vec2 {
    double x = 0.0;
    double y = 0.0;
};

// An ellipse as center, unit direction of the major axis and the two radii (a >= b in a valid ellipse).
struct EllipseShape {
    Vec2 center;
    Vec2 major;  // unit vector from the centre towards majorEnd
    double a = 0.0;
    double b = 0.0;
};

// From the three points of the ellipse in s. Throws SketchError when a point is missing.
EllipseShape ellipseShape(const Sketch& s, const Ellipse& e);
// The whole ellipse of an ellipse arc (its center, majorEnd and minorEnd).
EllipseShape ellipseShape(const Sketch& s, const EllipseArc& e);
// The ellipse an ellipse arc lies on, as an Ellipse with the arc's id and points.
Ellipse wholeEllipse(const EllipseArc& e);

// The parameter t of the point of the ellipse nearest in angle to p: p - center = cos t a major + sin t b minor (minor a quarter
// turn counter-clockwise from major), t in (-pi, pi].
double ellipseParameter(const EllipseShape& e, Vec2 p);
// The point of the ellipse at the parameter t and the direction of the ellipse there (counter-clockwise, length not 1).
Vec2 ellipsePoint(const EllipseShape& e, double t);
Vec2 ellipseTangent(const EllipseShape& e, double t);

// Focus 1 of the ellipse (on the side of majorEnd): what planegcs takes as its hidden unknown.
Vec2 ellipseFocus(const EllipseShape& e);

// Signed residual of a point on an ellipse in mm, accurate to first order near the curve: (|p - f1| + |p - f2|) / 2 - a.
double ellipseResidual(const EllipseShape& e, Vec2 p);

// A B-spline with weights (a conic is a rational quadratic one). Knots as distinct values with multiplicities, like the
// document; periodic splines are closed and evaluated with their poles wrapped around (as planegcs and OCCT do).
struct SplineShape {
    int degree = 3;
    std::vector<Vec2> poles;
    std::vector<double> weights;
    std::vector<double> knots;
    std::vector<int> mults;
    bool periodic = false;

    double first() const { return knots.front(); }
    double last() const { return knots.back(); }
    // Point at the parameter u (clamped into [first, last]).
    Vec2 value(double u) const;
};

// The weight of the apex of a conic: rho / (1 - rho).
double conicApexWeight(double rho);

// From the points of the curve in s. Throws SketchError when a point is missing.
SplineShape splineShape(const Sketch& s, const Spline& sp);
SplineShape conicShape(const Sketch& s, const Conic& c);

// The parameter of the point of the curve nearest to p (sampled, then refined), within [first, last].
double nearestParameter(const SplineShape& shape, Vec2 p);

// Distance of p from the curve: every sample step that may hold a minimum (the slope of the distance turns, or a local minimum of the
// samples) refined, the nearest of them (unlike nearestParameter, which refines the nearest sample only and can end on another branch
// where a curve comes back close to itself).
double distanceToCurve(const SplineShape& shape, Vec2 p);

// The factors of the natural end condition of an open cubic spline (second derivative zero) at its start (poles 0, 1, 2) or
// end (the last three poles): sum of factor * pole = 0. They add up to 0 and depend only on the knots.
std::array<double, 3> naturalEndFactors(const Spline& sp, bool atStart);

} // namespace hc::sketch
