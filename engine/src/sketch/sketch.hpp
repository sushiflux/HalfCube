// Sketch data model of the engine: points, curves (lines, circles, arcs, ellipses, ellipse arcs, splines, conics), texts and patterns
// referenced by id, plus constraints. Curves and texts refer to points by id; two elements that use the same point id
// are joined there.
//
// Fixed references: every sketch has the origin point "@origin" (0, 0) and the axis lines "@axisU" and "@axisV"
// (from the origin along u and v). They are no elements of the lists, are never unknowns of the solver and can be
// referred to by constraints like any point or line.
//
// Fixed geometry: points and curves marked fixed (the projected edges of a body face and what the projections of a sketch
// bring in: lines, circles, arcs, ellipses, ellipse arcs and splines) are elements of the lists whose values are constants
// of the solver. Their ids start with @ like the fixed references; an @ id is only allowed for fixed geometry, and a fixed
// curve uses fixed points only. Constraints bind own geometry to them like to any element, with the ordinary symmetric
// constraints solved together in one system (no constraint kind of its own, no ordering of the solve by them); a
// constraint that refers only to fixed references and fixed geometry has nothing to solve and is refused. A fixed curve
// comes after the own curves of its list, a fixed point after the own points, so a sketch without fixed geometry keeps
// exactly the solver parameters it always had.
//
// The axis ends of a fixed ellipse and the inner poles of a fixed spline have no point of the projected geometry; the
// engine adds fixed points for them (curveHelperId), after every other point.
#pragma once

#include <cstddef>
#include <cstdint>
#include <map>
#include <string>
#include <string_view>
#include <vector>

namespace hc::sketch {

inline constexpr std::string_view kOrigin = "@origin";
inline constexpr std::string_view kAxisU = "@axisU";
inline constexpr std::string_view kAxisV = "@axisV";

// True for ids of the fixed references (they start with @).
inline bool isReserved(std::string_view id) { return !id.empty() && id.front() == '@'; }

// The fixed points the engine adds for a fixed ellipse or ellipse arc (the ends of its major and minor axis) and for a fixed
// spline (the poles between its ends): "@major:<curve>", "@minor:<curve>", "@pole:<curve>:<index>". They are no projected
// geometry of their own and never counted as such.
inline constexpr std::string_view kMajorEndPrefix = "@major:";
inline constexpr std::string_view kMinorEndPrefix = "@minor:";
inline constexpr std::string_view kPolePrefix = "@pole:";
inline bool isCurveHelperId(std::string_view id) { return id.starts_with(kMajorEndPrefix) || id.starts_with(kMinorEndPrefix) || id.starts_with(kPolePrefix); }

struct Point {
    std::string id;
    double x = 0.0;
    double y = 0.0;
    bool fixed = false;  // a fixed point is no unknown of the solver
};

struct Line {
    std::string id;
    std::string p1;
    std::string p2;
    bool construction = false;  // construction lines belong to no profile
    bool fixed = false;         // fixed geometry (see above)
    bool centerline = false;    // a centre line (role centerline): always construction, only drawn differently
};

struct Circle {
    std::string id;
    std::string center;
    double radius = 0.0;
    bool construction = false;
    bool fixed = false;  // fixed geometry: the radius is a constant (see above)
};

// Counter-clockwise from start to end around center. An own arc of the sketch stores no radius: it is read as
// |start - center|, and the solver keeps end on that circle. A fixed arc (projected) has fixed points and a constant radius;
// the solver adds no equations for it.
struct Arc {
    std::string id;
    std::string center;
    std::string start;
    std::string end;
    double radius = 0.0;
    bool construction = false;
    bool fixed = false;
};

// A full ellipse from three points of the sketch: center, majorEnd (end of the major axis) and minorEnd (end of the minor
// axis, a quarter turn counter-clockwise from majorEnd). Major radius |majorEnd - center| > minor radius |minorEnd - center|.
// The solver adds focus and minor radius as hidden unknowns (no stored values).
struct Ellipse {
    std::string id;
    std::string center;
    std::string majorEnd;
    std::string minorEnd;
    bool construction = false;
    bool fixed = false;  // fixed geometry: focus and minor radius are constants, no alignment equations
};

// A piece of an ellipse: center, majorEnd and minorEnd describe the whole ellipse exactly as for Ellipse; the piece
// runs counter-clockwise from start to end, two further points of the sketch on that ellipse. All five points differ. The
// parameter of a point on it is the angle t of the whole ellipse from majorEnd (point = center + cos t (majorEnd - center) +
// sin t (minorEnd - center)). The solver keeps start and end on the ellipse like the end of an Arc on its circle; a constraint
// that takes an ellipse takes an ellipse arc as its whole ellipse (pointOnCurve, concentric, equal, the radii).
struct EllipseArc {
    std::string id;
    std::string center;
    std::string majorEnd;
    std::string minorEnd;
    std::string start;
    std::string end;
    bool construction = false;
    bool fixed = false;  // fixed geometry: focus, minor radius and both angles are constants, no equations
};

// A fit point of a spline: the curve passes through point at the parameter knots[knot].
struct SplineFit {
    std::string point;
    std::size_t knot = 0;
};

// A non-rational B-spline (every weight 1) over points of the sketch as poles. Open: clamped (first and last multiplicity
// degree + 1), runs from the first to the last pole. Periodic: closed and smooth where it closes. Knots in mm of chord
// length (any strictly increasing values). fit is empty for a control point spline; a fit point spline (degree 3) has one
// fit point per knot and, when open, its first and last fit point are the first and last pole. freeStart / freeEnd: the
// natural end condition (second derivative zero) is left out there because something else holds the direction.
struct Spline {
    std::string id;
    int degree = 3;
    std::vector<std::string> poles;
    std::vector<double> knots;
    std::vector<int> mults;
    bool periodic = false;
    std::vector<SplineFit> fit;
    bool freeStart = false;
    bool freeEnd = false;
    bool construction = false;
    bool fixed = false;  // fixed geometry: fixed poles, no fit points (a projected spline that is not rational)

    bool isFit() const { return !fit.empty(); }
};

// A conic piece from start to end, tangent to start - apex and apex - end: a rational quadratic Bezier curve with the
// weights 1, rho / (1 - rho), 1; rho in (0, 1) is a constant, never an unknown.
struct Conic {
    std::string id;
    std::string start;
    std::string apex;
    std::string end;
    double rho = 0.5;
    bool construction = false;
};

// One piece of a text outline in the text frame (mm; x along the baseline from the anchor, y to its left).
enum class SegmentKind { Line, Quadratic, Cubic };

struct TextSegment {
    SegmentKind kind = SegmentKind::Line;
    // Control points as needed by the kind (quadratic: c1; cubic: c1, c2), then the end point of the piece.
    double c1x = 0.0, c1y = 0.0, c2x = 0.0, c2y = 0.0, x = 0.0, y = 0.0;
};

// One closed outline: from the start point along the segments and back to the start.
struct TextContour {
    double startX = 0.0, startY = 0.0;
    std::vector<TextSegment> segments;
};

// A line of text with fixed outlines. Only anchor and direction (points of the sketch) are unknowns; the solver keeps
// |direction - anchor| = advance, so the text moves and turns but never stretches. Never a reference of a constraint.
struct Text {
    std::string id;
    std::string anchor;
    std::string direction;
    double advance = 0.0;  // mm
    std::vector<TextContour> contours;
    bool construction = false;
};

enum class PatternKind { Rectangular, Circular };

// One copy of the sources of a pattern: copies[i] is the copy of sources[i] (empty when suppressed).
struct PatternInstance {
    std::vector<std::int64_t> index;  // rectangular [i, j], circular [i]
    std::vector<std::string> copies;
    bool suppressed = false;
};

// A rectangular or circular pattern: every point of a copy is tied linearly to the matching point of its source.
// Angles in rad, lengths in mm. rectangular: copy = source + i * spacing1 * (cos, sin)(direction1) + j * spacing2 * (cos,
// sin)(direction2). circular: copy = source turned about center by i * step, step = angle / count1 when angle is a full
// turn, otherwise angle / (count1 - 1).
struct Pattern {
    std::string id;
    PatternKind kind = PatternKind::Rectangular;
    std::vector<std::string> sources;
    std::int64_t count1 = 1;
    std::int64_t count2 = 1;
    double direction1 = 0.0;
    double spacing1 = 0.0;
    double direction2 = 0.0;
    double spacing2 = 0.0;
    std::string center;  // circular only
    double angle = 0.0;  // circular only
    std::vector<PatternInstance> instances;
};

enum class ConstraintType {
    Coincident,     // refs: point, point
    Horizontal,     // refs: line
    Vertical,       // refs: line
    Parallel,       // refs: line, line
    Perpendicular,  // refs: line, line
    Tangent,        // refs: curve, curve (a line first when there is one); see the kinds of protocol 9 below for what the solver maps
    PointOnLine,    // refs: point, line (infinite line through it)
    PointOnCircle,  // refs: point, circle
    EqualLength,    // refs: line, line
    EqualRadius,    // refs: circle, circle
    Fix,            // refs: point, line or circle; holds it at its current position (and radius)
    Distance,       // refs: point, point, or one line (its length); value in mm
    DistanceX,      // refs: point a, point b; b.x - a.x = value (mm)
    DistanceY,      // refs: point a, point b; b.y - a.y = value (mm)
    LineAngle,      // refs: line; value = angle of p1 -> p2 against +x in rad
    LineLineAngle,  // refs: line l1, line l2; counter-clockwise angle from l1 to l2 = value in rad
    Radius,         // refs: arc or circle; value in mm
    Diameter,       // refs: arc or circle; value in mm
    // Distances with what the user clicked: the perpendicular distance of a point (the centre of a
    // circle, when the centre was clicked) from a line, the shortest distance of the rim of a circle from a line, a point
    // or another circle. Values in mm, always positive; planegcs measures them with its own inside/outside rules.
    DistancePointLine,     // refs: point, line (infinite line)
    DistanceLineLine,      // refs: line, line: the start point of the first line from the second line (parallel lines: their distance)
    DistancePointCircle,   // refs: point, circle: |distance to the centre - radius|
    DistanceCircleLine,    // refs: circle, line: |distance of the centre from the line - radius|
    DistanceCircleCircle,  // refs: circle, circle: the gap between the rims (outside each other, or one inside the other)
    // Read from the document since protocol 9; the solver maps every one of them. Tangent takes line - circle, arc or
    // ellipse, circle or arc - circle or arc, and any two curves with ends (lines, arcs, open splines, conics) where they end at one
    // point; what it cannot map as the sketch stands (a spline that does not end at the other curve, two lines, an ellipse and a
    // circle) is SketchUnsupported, the problem sketch_unsupported of the sketch, never a broken document.
    Midpoint,         // refs: point, line: the point is the middle of the line
    MidpointArc,      // refs: point, arc: the point is the middle of the arc
    Concentric,       // refs: two of circle, arc, ellipse: same centre
    Collinear,        // refs: line, line: both on one straight line
    Symmetric,        // refs: point, point, line: mirror images about the line
    SymmetricPoint,   // refs: point, point, point: mirror images about the third point
    SymmetricCurves,  // refs: curve, curve, line: the second curve is the mirror image of the first (same kind)
    PointOnArc,       // refs: point, arc (its whole circle)
    PointOnEllipse,   // refs: point, ellipse
    PointOnSpline,    // refs: point, spline or conic, within its parameter range: a solution that would move the point beyond an
                      // end of the curve is refused as conflicting with this constraint (SolveResult::beyondEnd); a drag stops there
    EqualArc,         // refs: arc, arc or arc, circle (either order): same radius
    EqualEllipse,     // refs: ellipse, ellipse: same major and minor radius
    ArcLength,        // refs: arc; value in mm
    MajorRadius,      // refs: ellipse (or ellipse arc); value in mm
    MinorRadius,      // refs: ellipse (or ellipse arc); value in mm
    // refs: pairs of source and copy [s1, k1, s2, k2, ...], each pair line - line, or two of circle and arc (either
    // order); value in mm > 0, always driving. Each copy keeps the distance value from its source: a line parallel at that
    // perpendicular distance, a circle or arc concentric with a radius larger or smaller by the value (the side as the copy
    // lies when the system is built). An end point of a copy that no other copy of the constraint shares (the same point, or one
    // joined by driving coincident constraints, directly or through a chain: detail::JoinedPoints) is an open end of the chain: it also lies on the normal of its source at the
    // matching end (points match by role). document.cpp checks the pairs; the sources may be fixed geometry or the axes.
    Offset,
    // Read from the document since protocol 9 (document.cpp checks the references when it reads them).
    // Curvature: refs curve, curve, two curves with ends (line, arc, ellipse arc, open spline, conic) that end at one point (the
    // same point id or points joined by coincident constraints, directly or through a chain, as Tangent at an end; the rule is
    // curveJoint in sketch_system.hpp): the same tangent and the same curvature
    // vector there (G2; curvature_constraint.hpp). Two arcs: the shared end point and concentric (a
    // composition). No shared end point, a circle, an ellipse or a closed spline is SketchUnsupported, never a broken
    // document; a curve with itself and two lines are refused when the document is read.
    Curvature,
    // Polygon: refs circle k, line l1, ..., line ln (n >= 3), the lines own lines in chain order (li.p2 = l(i+1).p1, ln.p2 = l1.p1,
    // each corner once): every corner on k and all sides of equal length. The solver takes n point-on-circle and n - 1 equal-length
    // rows, all with the tag of the polygon, so a diagnosis names the polygon.
    Polygon,
};

const char* nameOf(ConstraintType t);

// driving = false makes a reference dimension: it is measured after solving and never given to the solver.
//
// LineLineAngle between rays: with `rays` set the angle is measured between a ray along each line, reversed (against the
// direction p1 -> p2) when reverse1 / reverse2 is set, counter-clockwise from the ray of refs[0] to the ray of refs[1]; value
// is that angle in rad, 0..pi. Without `rays` it is the counter-clockwise angle between the two line directions, any value.
struct Constraint {
    std::string id;
    ConstraintType type = ConstraintType::Coincident;
    std::vector<std::string> refs;
    double value = 0.0;
    bool driving = true;
    bool rays = false;
    bool reverse1 = false;
    bool reverse2 = false;
};

// True for the constraint types that carry a value (dimensions).
bool hasValue(ConstraintType t);

// The lists keep the order of the document: the solver creates its parameters in list order (see sketch_solver.hpp).
struct Sketch {
    std::vector<Point> points;
    std::vector<Line> lines;
    std::vector<Circle> circles;
    std::vector<Arc> arcs;
    std::vector<Ellipse> ellipses;
    std::vector<EllipseArc> ellipseArcs;  // after the ellipses, as in SketchCurveLists
    std::vector<Spline> splines;
    std::vector<Conic> conics;
    std::vector<Text> texts;
    std::vector<Pattern> patterns;
    std::vector<Constraint> constraints;

    const Point* point(const std::string& id) const;
    const Line* line(const std::string& id) const;
    const Circle* circle(const std::string& id) const;
    const Arc* arc(const std::string& id) const;
    const Ellipse* ellipse(const std::string& id) const;
    const EllipseArc* ellipseArc(const std::string& id) const;
    const Spline* spline(const std::string& id) const;
    const Conic* conic(const std::string& id) const;
    const Text* text(const std::string& id) const;
    const Pattern* pattern(const std::string& id) const;

    // Points and lines including the fixed references (@origin; @axisU and @axisV as lines from the origin).
    bool isPoint(const std::string& id) const;
    bool isLine(const std::string& id) const;
};

} // namespace hc::sketch
