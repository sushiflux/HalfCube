// Mirrors (the constraint SymmetricCurves) and patterns as equations between a source and its copy, and
// the rows of offset dimensions (at the end of this file).
//
// The copies are ordinary elements of the sketch without constraints of their own; every copy follows its source through the
// equations planned here, by the role of the element:
// - point, line, centre line: every point paired with its image;
// - circle: centre paired, same radius;
// - arc: both ends paired (a mirror swaps them: the copy's start is the image of the source's end), the centre paired, same
//   radius (more than the arc needs: the row selection below keeps five);
// - ellipse: centre and majorEnd paired, same minor radius; minorEnd follows;
// - ellipse arc: as the ellipse, then both ends paired like those of an arc (a mirror swaps them); the row selection
//   keeps seven (start and end lie on the ellipse already);
// - control point spline and conic: every pole (every point) paired, index by index; fit point spline: every fit point and,
//   at a free end, the pole next to it, index by index (the copy has the knots of its source, a mirror keeps chord lengths);
// - text (patterns only): the anchor paired, the direction turned by the angle of the copy.
// A pair of points is planned once per relation group (one mirror axis, one pattern), however many curves share the point.
// A point that is its own image lies on the mirror axis, or is the centre of a circular pattern.
//
// Row selection: the equations above fix a copy more often than it has degrees of freedom
// wherever copies share points (a mirrored slot together with its centre line pairs both arc ends and both centres). planegcs
// cannot handle that redundancy itself: it tells redundant from conflicting by solving without the redundant rows, and where
// the rest leaves a double root (the centre of a half circle found from its two ends and its radius) it calls the relation
// conflicting. So the plan keeps, per relation group (one mirror axis, one pattern instance), only rows that are linearly
// independent of the copy curves' own equations and of the rows kept before them: in plan order, the larger of the two rows of
// a point pair first, at the current geometry (rank test of the gradients over the copy's coordinates). The kept equations fix
// every copy exactly once; the solver never sees a redundancy among them. The same selection is made for every solve and every
// drag request; nothing is switched off while dragging. A constraint of the user that repeats a relation is still redundant.
//
// Pure planning without planegcs: the solver maps the equations onto planegcs, the freedom analysis and the residual check onto
// plain formulas.
#pragma once

#include "sketch/sketch.hpp"

#include <cstddef>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::sketch {

enum class RelationKind {
    MirrorPair,   // a, b: points symmetric about the line axis (2 equations)
    OnAxis,       // a: a point that is its own mirror image lies on the line axis (1)
    PatternPair,  // a, b: b is the image of a under the pattern's motion (2)
    AtCentre,     // a: a point that is its own image under a turn lies on the centre (2)
    EqualRadius,  // a, b: circles or arcs of the same radius (1)
    EqualMinor,   // a, b: ellipses or ellipse arcs of the same minor radius (1)
    TextTurn,     // a, b: texts; the direction of b is the direction of a turned by angle (1)
};

const char* nameOf(RelationKind k);

struct RelationEquation {
    RelationKind kind = RelationKind::MirrorPair;
    bool pattern = false;   // owner is a pattern index, otherwise a constraint index (a SymmetricCurves constraint)
    std::size_t owner = 0;  // index into Sketch::patterns or Sketch::constraints
    std::string a;          // source element (the image of nothing)
    std::string b;          // copy element
    std::string axis;       // MirrorPair, OnAxis: the mirror line (may be @axisU or @axisV)
    // PatternPair, AtCentre, TextTurn: the motion of the copy. Rectangular: b = a + (dx, dy). Circular: b = a turned by angle
    // about center (a point id, or @origin).
    bool circular = false;
    double dx = 0.0;
    double dy = 0.0;
    double angle = 0.0;
    std::string center;
    // The relation group (one mirror axis, or one instance of one pattern), an index in plan order.
    std::size_t group = 0;
    // The rows given to the solver (row selection above): bit 0 the first, bit 1 the second row. MirrorPair: the copy along the
    // axis ((b - a) . axis = 0), then across it (midpoint on the axis). PatternPair: x, then y. One-row kinds: bit 0. OnAxis
    // and AtCentre (on source points) are always kept.
    unsigned rows = 3;
};

struct RelationPlan {
    std::vector<RelationEquation> equations;  // constraint relations in constraint order, then pattern relations in pattern order
};

// Throws SketchError for relations that cannot be mapped: a mirror of a text or of its own axis, copies that are not congruent
// to their sources (a spline with other knots, a conic with another rho, a text with another advance), a point that a
// translation maps onto itself, a periodic copy of an open spline.
RelationPlan planRelations(const Sketch& s);

// The points that determine a spline: every pole of a control point spline; every fit point (once) of a fit point spline and,
// at a free end, the pole next to it. As many coordinates as the spline has degrees of freedom.
std::vector<std::string> determiningSplinePoints(const Spline& sp);

// The motion of the copies of instance i of pattern p: rectangular offset, or circular turn (rad).
struct PatternMotion {
    double dx = 0.0;
    double dy = 0.0;
    double angle = 0.0;
};
PatternMotion patternMotion(const Pattern& p, const PatternInstance& instance);

// Id of the constraint or pattern that owns an equation.
const std::string& ownerId(const Sketch& s, const RelationEquation& e);

// The values one place of a pattern copies into the solver: its unknowns (protocol constants copiedValues*). Every point the
// sources use counts once (copiedValuesPoint each; a spline its poles and fit points, a text its anchor and direction point),
// then each source its own unknowns (a circle its radius, an arc its radius and two angles, an ellipse a focus and its minor
// radius, an ellipse arc a focus, its minor radius and two angles; lines, splines, conics and texts none: their weights, knots
// and advance are constants). The copies are built like their sources (planRelations refuses others), so this is what every
// copy adds; a copy point that is its own image (on the axis or the centre) is counted although it adds nothing, so the count
// never falls short.
std::size_t copiedValuesPerPlace(const Sketch& s, const Pattern& p);

// The values all patterns of a sketch copy into the solver: per pattern copiedValuesPerPlace times its places that are not
// suppressed (the place of the sources copies nothing).
std::size_t copiedValues(const Sketch& s);

// A sketch whose patterns copy more than protocol::kMaxPatternCopiedValues values: the pattern (index) at which the running total
// in list order passes the limit, the total, the values one place of that pattern copies, and the most places it may have
// (its place of the sources and no suppressed places included) with the other patterns as they are, never more than
// protocol::kMaxPatternInstances; 1 when not even one copy fits.
struct PatternValuesOverrun {
    std::size_t pattern = 0;
    std::size_t total = 0;
    std::size_t perPlace = 0;
    std::size_t maxPlaces = 1;
};
std::optional<PatternValuesOverrun> patternValuesOverrun(const Sketch& s);

// ------------------------------------------------------------------------------------------------ offset dimensions
//
// An offset dimension (ConstraintType::Offset) keeps every copy at the value from its source,
// written row by row as ordinary equations (with normals at smooth joints); every row carries the tag
// of the dimension, so a conflict or a redundancy names it. Every row is an equation like any other, solved together with all
// others: dragging a copy can move its source as well as the other way round, nothing is solved in an order of direction.
// - line - line: the copy parallel to the source, and its first point (p1) at the value from the source line;
// - circle or arc - circle or arc: the centres on one another (left out when both are one point; the same pair of centres once
//   per dimension), and the copy radius = the source radius + the value, or - the value when the copy lies inside its source as
//   the system is built (as a tangency locks 0 or pi);
// - an open end of the chain (an end point of a copy that no other copy of the dimension shares, as the same point or one joined
//   by a driving coincident constraint) lies on the normal of the source at the matching end (points match by role: p1 - p1,
//   start - start): a line end on the perpendicular through the source end, an arc end on the line through the source centre and
//   the source end. Sources without ends there (an axis, a circle) give no such row.
// - smooth joints: where the sources of two pairs meet at their ends without a kink (collinear lines, a line and a tangent arc,
//   tangent arcs, arcs about one centre; judged at the current geometry), the copies form one run. Only one copy of a run keeps
//   its value row (the first in reference order), and every smooth joint gets the normal row of the later copy's source at its
//   matching end instead. The normal on top of every value row would be one row too many (conflicts);
//   value rows without normals leave a double root at each tangent joint, which the rank check reads as a free degree of
//   freedom (or a conflict) once the joint is exactly tangent, as the app creates copies. A closed loop of smooth joints has one
//   row too many: its first line keeps the value row and loses its parallel row; a loop of arcs only loses the normal of its
//   closing joint (one double root left there).
enum class OffsetRowKind {
    Parallel,          // source line, copy line (1 equation)
    LineDistance,      // point: a point of the copy line at the value from the source line (1)
    Concentric,        // sourcePoint, point: the centres of source and copy (2)
    RadiusDifference,  // copy radius - source radius = value, or source radius - copy radius = value when inward (1)
    LineNormal,        // point: a copy end on the perpendicular of the source line through sourcePoint (1)
    ArcNormal,         // point: a copy end on the line through the centre of the source and sourcePoint (1)
};

const char* nameOf(OffsetRowKind k);

struct OffsetRow {
    OffsetRowKind kind = OffsetRowKind::Parallel;
    std::string source;       // the source curve (a line, circle or arc; may be fixed geometry or an axis)
    std::string copy;         // the copy curve
    std::string point;        // see OffsetRowKind
    std::string sourcePoint;  // see OffsetRowKind
    bool inward = false;      // RadiusDifference
};

// The rows of an offset dimension at the current geometry of s. Throws SketchError for references that are no pairs of line -
// line or of circle and arc, or a copy that is fixed geometry (the document reader refuses these with the path).
std::vector<OffsetRow> planOffset(const Sketch& s, const Constraint& c);

} // namespace hc::sketch

namespace hc::sketch {

// ------------------------------------------------------------------------------------------------ copies placed after the solve
//
// A place of a pattern whose copies nothing else holds adds nothing to the sketch but its copies: every copy follows its source through
// the pattern equations, which fix the copy exactly once (row selection above) and take no freedom from the source. So the solver does not
// need to see such a place. Handed to planegcs, every copy coordinate was an unknown tied to its source, all copies formed one connected
// group with the source, and planegcs solves a group with dense decompositions of the whole group: 300 copies of a rectangle took 25 s.
// Instead solve() solves the sketch without these places (reduced) and places their copies afterwards with the motion of the pattern
// (placeCopies): a copy point is its source point moved (rectangular) or turned about the centre (circular), a copy circle or arc has
// the radius of its source. The degrees of freedom are those of the whole sketch (each place adds as many unknowns as equations); a
// copy can move when its source can (or, turned about a centre point, the centre can).
//
// A place stays with the solver (as before) when anything besides its own copies holds a copy or one of the copy's points: a constraint
// or dimension of the user (driving or not) names it, another element uses one of its points, it is the source or centre of a pattern or
// the copy in two places, a copy point is fixed, a reserved reference, or a source point at the same time (a point a circular pattern turns
// onto itself), or the caller pins it (a dragged copy point whose source point cannot take the drag). A copy that is not built like its
// source stays too, so the solve names it as before (SketchUnsupported).

// The pairs of one place of a pattern, by role, in the order of the pattern's sources (each pair once).
struct CopyPairs {
    std::vector<std::pair<std::string, std::string>> points;  // source point, copy point
    std::vector<std::pair<std::string, std::string>> rounds;  // circles and arcs: source, copy (the copy has the source's radius)
    std::vector<std::pair<std::string, std::string>> curves;  // arcs, ellipses, ellipse arcs: source, copy (hidden parameters)
};

// The pairs of instance `instance` of pattern `pattern`, or nothing when a copy is not built like its source (another kind of element,
// other knots or poles, another rho or advance) or one copy point would follow two source points.
std::optional<CopyPairs> copyPairs(const Sketch& s, const Pattern& pattern, const PatternInstance& instance);

struct DetachedPlace {
    std::size_t pattern = 0;   // index into Sketch::patterns
    std::size_t instance = 0;  // index into Pattern::instances
    CopyPairs pairs;
};

struct DetachedCopies {
    // The sketch without the detached places: their instances suppressed (no copies), their copy elements and copy points removed;
    // everything else in its order, so the parameter block keeps the order of what is left.
    Sketch reduced;
    std::vector<DetachedPlace> places;  // in pattern order, then instance order
};

// The places of `s` that the solver does not need to see (see above), or nothing when there are none. pinned: points that keep
// their place with the solver.
std::optional<DetachedCopies> detachCopies(const Sketch& s, const std::set<std::string>& pinned = {});

// Writes the copies of every detached place into `g` (a sketch with the element lists of the full sketch and its sources solved): copy
// points from their source points, copy radii from their sources.
void placeCopies(const DetachedCopies& d, Sketch& g);

} // namespace hc::sketch
