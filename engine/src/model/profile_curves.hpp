// Geometry of the general curves of sketch regions (ellipses, B-splines, conics, text outlines) for findRegions
// (profiles.cpp) and the region face (profile_face.cpp). OCCT stays behind this header, so profiles.hpp and everything
// that includes it stay free of kernel types.
//
// Parameters, the same as findRegions uses for its own curves, so a crossing found here cuts every curve at the parameter
// the region code expects:
// - line: 0 at the first point, 1 at the second;
// - circle: the angle from +u, counter-clockwise, periodic 2 pi;
// - arc: the angle from its start, counter-clockwise, 0 .. sweep;
// - ellipse: t from majorEnd, counter-clockwise, periodic 2 pi (LoopEllipse);
// - ellipse arc: the same t of the whole ellipse, only over the range of the arc (not periodic; its end can lie beyond 2 pi);
// - B-spline: its own knots (LoopBSpline); periodic when the spline is.
#pragma once

#include "model/profiles.hpp"

#include <array>
#include <cstddef>
#include <memory>
#include <vector>

namespace hc::model::curves {

// The distances findRegions cuts curves with, shared with every other reader of these curves (sketch.curveOps) so a cut lies
// where a region piece ends: curves closer than kTouch count as touching; hits closer together than kCluster are one hit.
inline constexpr double kTouch = 1e-6;
inline constexpr double kCluster = 10.0 * kTouch;

class PlaneCurve {
public:
    static PlaneCurve line(PlanePoint a, PlanePoint b);
    static PlaneCurve circle(PlanePoint center, double radius);
    static PlaneCurve arc(PlanePoint center, double radius, double startAngle, double sweep);
    static PlaneCurve ellipse(const LoopEllipse& e);
    // The part of an ellipse from t0 to t1, t being the angle of the whole ellipse from majorEnd (0 <= t0 < 2 pi and
    // t0 < t1 < t0 + 2 pi). Throws std::invalid_argument for any other range. first() and last() are t0 and t1; not periodic.
    static PlaneCurve ellipseArc(const LoopEllipse& e, double t0, double t1);
    static PlaneCurve bspline(const LoopBSpline& b);
    // The general curve of a loop curve (general != None), over the whole curve, not only the piece.
    static PlaneCurve of(const LoopCurve& c);

    bool periodic() const;
    double first() const;
    double last() const;
    double period() const;  // last - first for a periodic curve
    // t moved into [first, first + period) for a periodic curve; unchanged otherwise.
    double wrap(double t) const;

    PlanePoint value(double t) const;
    // Point, first and second derivative.
    void d2(double t, PlanePoint& p, PlanePoint& d1, PlanePoint& d2) const;
    // The direction the curve leaves t in (forward) or arrives at t from (forward = false gives the opposite of the arriving
    // direction, i.e. the direction leaving t backwards), unit length, and the signed curvature seen in that direction
    // (> 0 bending to the left). Falls back to higher derivatives where the first one vanishes (a Bezier control point on
    // its end point).
    void leave(double t, bool forward, PlanePoint& direction, double& bend) const;
    // Bounding box (conservative for B-splines: their control polygon).
    void box(double& x0, double& y0, double& x1, double& y1) const;

    struct Impl;
    std::shared_ptr<const Impl> impl;
};

// Where two curves meet: the parameter on each and the point (the midpoint of both curve points).
struct Hit {
    double ta = 0.0, tb = 0.0;
    PlanePoint p;
};

// Crossings and touching points of two different curves: OCCT's Geom2dAPI_InterCurveCurve for crossings (and the ends of
// pieces where they run on top of each other), Geom2dAPI_ExtremaCurveCurve for places closer than `touch` it misses
// (tangent curves). Hits closer together than `cluster` are one hit (the one where both curves are nearest). Sorted by ta.
// The second search is left out where bounds prove that it has nothing to add (curve_contacts.hpp).
std::vector<Hit> intersect(const PlaneCurve& a, const PlaneCurve& b, double touch, double cluster);
// The same with what is known about the pair. search: do the second search without looking for a proof.
struct Meeting {
    std::vector<Hit> hits;
    bool searched = false;  // the second search was done
    bool together = false;  // the curves may run on top of each other somewhere (never set with `search`)
};
Meeting meetingOf(const PlaneCurve& a, const PlaneCurve& b, double touch, double cluster, bool search = false);
// What intersect() has done on this thread, for the tests: the same on every machine.
struct IntersectWork {
    std::size_t pairs = 0;       // calls
    std::size_t searches = 0;    // of these, with the search for touching places
    std::size_t piecePairs = 0;  // pairs of pieces the proofs looked at
    bool searchAlways = false;   // only tests set it: search every pair, as a reference
};
IntersectWork& intersectWork();
// Where a curve crosses itself: ta < tb, the same place on two parameters; sorted by ta.
std::vector<Hit> selfIntersect(const PlaneCurve& a, double cluster);
// The same for a closed curve of cubic Bezier pieces (a periodic cubic B-spline with the knots 0, 1, ..., n, each of
// multiplicity 3, as TextOutline::spline is), found piece against piece with intersect(). OCCT's search of a curve against
// itself finds no crossing on outlines like the L of Geist at weight 100, whose foot runs into its stem by about 0.1 mm. The joints of neighbouring pieces are no crossings; a crossing where the curve passes
// one place three times or more is reported for every pair of passes. Throws std::invalid_argument for any other curve.
std::vector<Hit> selfIntersectPieces(const LoopBSpline& b, double touch, double cluster);
// The parameter of the point of the curve nearest to p and its distance; false when there is none (never for a bounded
// curve). Periodic curves answer within [first, first + period).
bool nearest(const PlaneCurve& c, PlanePoint p, double& t, double& distance);
// The same within the piece from t0 to t1 (t0 < t1; on a periodic curve t1 may lie beyond the period): its end points or a
// foot of p on it. The parameter it answers lies in [t0, t1].
bool nearest(const PlaneCurve& c, PlanePoint p, double t0, double t1, double& t, double& distance);
// The signed area between the curve from t0 to t1 (t0 < t1) and the chord back from its end to its start: positive when
// the curve runs counter-clockwise around it. Gauss-Legendre over every knot span (exact for the ellipse).
double chordArea(const PlaneCurve& c, double t0, double t1);
// Points of the curve from t0 to t1, both ends included, cut like OCCT's mesher cuts edges (GCPnts_TangentialDeflection):
// chord deviation at most `deflection` mm, turning at most `angle` rad between neighbouring segments.
std::vector<PlanePoint> polyline(const PlaneCurve& c, double t0, double t1, double deflection, double angle);

// ---- offset curves

// One non-rational B-spline over the parameter range of the curve it approximates, laid out like a SketchSpline: poles in
// curve order, strictly increasing distinct knots with their multiplicities, open and clamped (first and last multiplicity
// degree + 1), degree at most 5.
struct OffsetFit {
    int degree = 0;
    std::vector<PlanePoint> poles;
    std::vector<double> knots;
    std::vector<int> mults;
    double maxError = 0.0;       // mm: the largest |fit(u) - offset(u)| over a dense set of parameters, measured here
    double reportedError = 0.0;  // mm: what the kernel's approximation reports of itself (the last attempt)
    std::string failure;         // set when no fit within the tolerance was found: why
};

// The offset of the curve at the constant distance `distance` (to the left of the direction the curve runs, seen from the
// sketch normal: positive; the kernel's Geom2d_OffsetCurve counts the other way round), approximated within `tolerance` mm
// (Geom2dConvert_ApproxCurve, continuity C2, at most 200 segments, degree 2 to 5 (a degree 1 fit is raised to 2); tried again with half the tolerance up to three
// times when the measured error is above it, the kernel's own estimate being only an estimate). The curve must be C1 (a
// B-spline with a corner is refused, `failure` says so) and the offset must not reach the centre of curvature (the caller
// checks that first). Returns false with `failure` set, and maxError the last measured error, when there is no such fit.
bool fitOffset(const PlaneCurve& c, double distance, double tolerance, OffsetFit& out);

// The parameters of a B-spline where it has a corner: inner knots (all knots of a periodic one) of full multiplicity
// (= degree) where the directions arriving and leaving differ by more than `angle` rad. Sorted.
std::vector<double> corners(const LoopBSpline& b, double angle);

// ---- text outlines

// One closed outline of a text in sketch coordinates: its pieces as cubic Bezier curves (lines and quadratic pieces
// raised to degree 3 exactly; pieces without length dropped; a closing line added when the path does not end at its
// start), each starting where the one before ends, the last ending at the first start, so `spline` is exactly the same
// curve: a periodic cubic B-spline with the knots 0, 1, ..., n (one per piece) of multiplicity 3, parameter k at the start
// of piece k.
struct TextOutline {
    std::vector<std::array<PlanePoint, 4>> pieces;
    LoopBSpline spline;
};

// The outlines of a text placed at anchor, the baseline running towards direction (TextContour coordinates: x along the
// baseline, y to its left). Outlines with fewer than two pieces of length or with no area are left out (they bound
// nothing); `kept` receives the index in text.contours of every outline returned.
std::vector<TextOutline> textOutlines(const sketch::Text& text, PlanePoint anchor, PlanePoint direction, std::vector<std::size_t>* kept = nullptr);

// Nonzero winding number of the outlines around p, counted along the ray from p in direction `ray` (any length > 0): exact
// for the cubic pieces (roots of the polynomial), so p may lie as close to an outline as the numbers allow, as long as it
// does not lie on one. The ray direction only changes how it is counted, never the result.
int winding(const std::vector<TextOutline>& outlines, PlanePoint p, PlanePoint ray);

} // namespace hc::model::curves
