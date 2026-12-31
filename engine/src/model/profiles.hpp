// Closed regions of a solved sketch, found from its non-construction lines, circles and arcs (the projected edges of a
// face sketch included): the faces of the arrangement of these curves.
//
// - Points joined by a driving coincident constraint count as one point (the first in list order names the group).
// - Curves are split where they cross or touch: at a crossing of two curves, at an end point that lies on another
//   curve, and where two curves are tangent. Pieces that lie on top of each other (an own line along a projected edge,
//   two overlapping lines) count once; an own curve wins over a projected one, otherwise the smaller id.
// - The pieces form a graph over the points and crossings; loose ends and bridges (pieces that bound no area on either
//   side) are dropped. The smallest closed loops are traced over half-edges: at every vertex the next piece clockwise
//   from the one just walked (tangent pieces ordered by their curvature), so bounded faces come out counter-clockwise.
// - A circle that nothing crosses or touches is a loop of its own. A connected group of curves lying inside a loop of
//   another group becomes a hole of the smallest such loop; its own loops are regions as well (a frame with a circle in
//   it gives the frame with a hole and the disc).
//
// Names, all built from ids, never from positions, so they stay while only dimensions change:
// - a vertex is its point group; a crossing without a point there is "<a>*<b>" for the two curves (the smaller id
//   first), with "#1" / "#2" when the two curves meet twice (along the line from p1 to p2; for two circles first the
//   crossing left of the line from the centre of a to the centre of b). Where several meet, the smallest point group,
//   otherwise the smallest crossing name, names the vertex.
// - a curve that is not split keeps its id; a piece of a split curve is "<curve>[<from>~<to>]", from and to its end
//   vertices (lines in the direction p1 to p2, circles and arcs counter-clockwise).
// - Region key: the piece ids of the outer loop sorted (letter, then number) and joined by commas, then per hole "|"
//   and its sorted ids, holes sorted. A sketch whose curves neither cross nor touch has exactly the keys it always had.
//
// General curves (ellipses, ellipse arcs, splines, conics and the outlines of texts; profile_curves.hpp) take part by the same rules.
// An ellipse arc is a curve with two ends like an arc: it runs counter-clockwise from its start to its end on its ellipse, its
// parameter is the angle of the whole ellipse from majorEnd (its end can lie beyond 2 pi), crossings on it are numbered along it
// from its start, and its pieces are named like those of an arc.
// Only pairs with at least one general curve are cut by OCCT (Geom2dAPI_InterCurveCurve for crossings, also a curve
// crossing itself, Geom2dAPI_ExtremaCurveCurve for touching points); lines, circles and arcs among themselves keep the
// exact formulas above, so a sketch without general curves gives exactly the regions and names it gave before them.
// - Where two curves meet more than once, the crossings are #1, #2, ... in the parameter direction of the curve with the
//   smaller id (lines from p1, circles from +u, arcs from their start, an ellipse from majorEnd counter-clockwise, a
//   spline or conic along its knots, a closed spline from knot 0, a text outline from its first point); a curve crossing
//   itself gives "<a>*<a>", with #k the same way when it does so more than once. Crossings at an end point of an open
//   curve are that end point's cut.
// - Pieces "<curve>[<from>~<to>]" run in the parameter direction (ellipses counter-clockwise). A curve crossing itself can
//   have several pieces between the same two vertices (the two loops of a figure of eight): the second and later in
//   parameter order get "+2", "+3", ... appended, like vertices of the same name.
// - The outlines of a text are the curves "<text id>.<k>" (k the index of the outline in its contours). They are merged
//   by the nonzero rule: a piece of an outline is dropped when the areas on both of its sides lie inside the text (nonzero
//   winding number of all its outlines), so overlapping outlines of one letter make one region. Counters (the inside of
//   an "o") stay regions of their own and holes of the letter, like a circle inside a frame.
#pragma once

#include "core/errors.hpp"
#include "sketch/sketch.hpp"

#include <cstddef>
#include <map>
#include <string>
#include <utility>
#include <vector>

namespace hc::model {

struct PlanePoint {
    double x = 0.0, y = 0.0;
};

// General curves of a loop: ellipses (and pieces of them, also those of an ellipse arc) and B-splines. Lines, arcs and circles stay None and are described by the
// flags circle and arc of LoopCurve, exactly as before, so their regions and names do not change.
enum class GeneralCurve { None, Ellipse, BSpline };

// A full ellipse in sketch coordinates. Parameter t: center + major * cos(t) * axis + minor * sin(t) * perp(axis), where
// perp turns a quarter counter-clockwise; t = 0 at majorEnd, rising counter-clockwise.
struct LoopEllipse {
    PlanePoint center;
    PlanePoint axis;     // unit direction of the major axis (towards majorEnd)
    double major = 0.0;  // major radius, mm
    double minor = 0.0;  // minor radius, mm
};

// A B-spline in sketch coordinates in the terms of OCCT's Geom2d_BSplineCurve, without OCCT types (profile_face.cpp builds the
// curve from them): poles, one weight per pole (all 1 for a non-rational spline; a conic has 1, rho / (1 - rho), 1), the
// distinct knots with their multiplicities, the degree, periodic for a closed spline. A text outline is a periodic cubic
// B-spline whose knots 0, 1, ..., n all have the multiplicity 3: one Bezier piece per knot span, corners possible at every
// knot (profile_curves.hpp, textOutlines).
struct LoopBSpline {
    std::vector<PlanePoint> poles;
    std::vector<double> weights;
    std::vector<double> knots;
    std::vector<int> mults;
    int degree = 0;
    bool periodic = false;
};

// One curve of a loop in the order it is walked: a line or an arc piece from vertex `from` to `to`, or a whole circle,
// which is alone in its loop and walked counter-clockwise (outer loop) or clockwise (hole). Carries its geometry, so the
// region can be built without the sketch.
//
// A general curve (general != None) is a piece of an ellipse or a B-spline between the parameters t0 and t1 of that curve,
// walked from t0 to t1 or, when reversed, from t1 to t0; from / to and start / end are its end vertices and positions as
// for lines. On a periodic curve t1 may lie beyond the end of the period (a piece over the start of the curve). A closed
// general curve that nothing splits is alone in its loop like a circle: from and to empty, t1 - t0 the whole period, and
// reversed when it is a hole.
//
// corners: parameters in (t0, t1) where the curve has a corner (a text outline where two of its pieces do not continue
// smoothly; for a closed curve alone in its loop t0 itself may be one). The kernel gets one edge per smooth section: the
// edge of section k (1, 2, ... in the parameter direction) is "<id>/k" and the vertex between section k and k + 1 is
// "<id>/k~k+1" (for a closed curve alone in its loop the last one is "<id>/n~1"). Without corners the edge is "<id>".
struct LoopCurve {
    std::string id;           // the curve id, or the id of the piece (see above)
    std::string curve;        // the sketch curve (or projected edge) the piece lies on; the same as id when not split
    bool circle = false;      // a whole circle
    bool arc = false;         // an arc, or a piece of a circle or an arc
    bool clockwise = false;   // arcs: walked clockwise around the centre
    std::string from, to;     // vertices (lines, arcs and general curves)
    PlanePoint start, end;    // positions of from and to (lines, arcs and general curves)
    PlanePoint center;        // arcs and circles
    double radius = 0.0;      // arcs and circles
    double sweep = 0.0;       // arcs: the angle between its ends in radians, in (0, 2 pi]
    GeneralCurve general = GeneralCurve::None;
    LoopEllipse ellipse;      // general == Ellipse
    LoopBSpline bspline;      // general == BSpline
    double t0 = 0.0, t1 = 0.0;  // general curves: the parameter range of the piece, t0 < t1
    bool reversed = false;      // general curves: walked from t1 to t0
    std::vector<double> corners;  // general curves: see above, sorted

    // Number of kernel edges (side faces of an extrusion) the curve gives: 1, or one per smooth section.
    std::size_t sections() const;
};

struct Loop {
    std::vector<LoopCurve> curves;  // outer loops counter-clockwise, holes clockwise (seen from the normal)
    double area = 0.0;              // mm^2, always positive
};

struct RegionInfo {
    std::string key;
    Loop outer;
    std::vector<Loop> holes;
    double area = 0.0;  // outer minus holes, mm^2

    // The sketch curves of the loops in loop order (a split curve once per piece).
    std::vector<std::string> outerIds() const;
    std::vector<std::vector<std::string>> holeIds() const;
    // Number of kernel edges of all loops (= side faces of an extrusion): one per curve, one per smooth section of a curve
    // with corners (LoopCurve::sections).
    std::size_t curveCount() const;
};

struct ProfileResult {
    std::vector<RegionInfo> regions;  // sorted by key
};

// Point group of every point id: the first point in list order of its group of driving coincident points.
std::map<std::string, std::string> pointGroups(const sketch::Sketch& s);

// arcs: arcs that bound regions besides the sketch's own (the projected arcs of a face sketch, which the solver does not
// see); their centre and end points are points of the sketch. Throws EngineError "cancelled" soon after cancelled() turns true.
ProfileResult findRegions(const sketch::Sketch& solved, const std::vector<sketch::Arc>& arcs = {}, const CancelCheck& cancelled = {});

// What findRegions has done on this thread to put groups of curves into the loops around them, for the tests: the same on every machine.
struct NestingWork {
    std::size_t tests = 0;     // loops tested beyond their box
    std::size_t polygons = 0;  // fine polygons made for it
};
NestingWork& nestingWork();

// The regions by the rule before curves were split where they cross or touch: such curves (both of a crossing pair) were
// left out entirely, the regions found among the others. Only to find the region keys stored by documents of that time
// (an extrusion of a region around two curves that crossed each other); a sketch whose curves neither cross nor touch
// gives exactly findRegions.
ProfileResult findRegionsWithoutCrossings(const sketch::Sketch& solved, const CancelCheck& cancelled = {});

// "l6" < "l10": two ids of a prefix and a number (up to 15 digits) by prefix, then number; any other pair (a piece "l2[a~b]",
// a text outline "t3.0", a projected id) as plain strings. This is the order every region key and crossing name of the
// documents written so far was made with, so it stays exactly as it is. It is no strict weak ordering over mixed ids
// ("l9" < "l10" < "l2[a~b]" < "l9"): it only ever decides between two ids, never sorts (sortKeyIds sorts).
bool naturalLess(const std::string& a, const std::string& b);

// Sorts the ids of a region key: the ids of a prefix and a number by naturalLess, every other id as a plain string, the two
// sorted lists merged by naturalLess. Wherever naturalLess orders the ids of one key without a cycle, this is exactly its
// order (the keys of the documents written so far stay the same); where it has a cycle, the result is still well defined and
// does not depend on the order the ids came in. A true natural order of mixed ids would put "l2[a~b]" before "l10", where
// naturalLess and every key stored so far have it after.
void sortKeyIds(std::vector<std::string>& ids);

// The sketch element a region curve belongs to: the text of a text outline ("t3" for "t3.0"), otherwise the curve itself
// (projected ids, which start with @, always unchanged). For element states and highlighting.
std::string elementOf(const std::string& curve);

} // namespace hc::model
