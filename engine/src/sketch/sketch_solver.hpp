// Sketch solver: maps a Sketch onto planegcs (FreeCAD's 2D constraint solver) and solves it with DogLeg.
//
// Rules this wrapper keeps:
// - All solver parameters live in one contiguous block in a fixed order (sketch_system.hpp lists it: points x, y in sketch
//   order; circle radii; arc radius, start and end angle; the hidden parameters and constants of ellipses, splines, conics
//   and texts; then per driving constraint its constants in constraint order; then the constants of patterns). planegcs
//   orders the unknowns of a subsystem by memory address, so scattered parameters make the result of an under-determined
//   sketch depend on the heap layout; with one block the result is reproducible.
// - Mirrors (SymmetricCurves) and patterns are equations between each source and its copy, solved together with all other
//   constraints; copies have no constraints of their own and are never switched off or re-inserted while dragging
//   (sketch_relations.hpp). Their rows are selected so planegcs sees no redundancy among them.
// - Reference dimensions (driving = false) are never given to planegcs: it solves them in a second subsystem that
//   can still move free geometry. They are measured from the solved geometry instead.
// - A diameter is reported as twice the radius (as FreeCAD does). planegcs models a diameter as "radius = 0.5 x
//   value" and its equality reduction ignores the 0.5 when both sides are unknown; driving diameter values are
//   therefore always constants here, never unknowns.
// - Line angles use the 6-argument addConstraintP2PAngle; the 5-argument overload drops the tag, so a conflict on
//   the angle could not be named.
// - The fixed references (@origin, @axisU, @axisV) are constants at the start of the block, created only when a
//   constraint refers to them. Fix is two coordinate constraints per point (plus the radius of a circle) with the
//   constraint's tag, so a conflict can name the fixing.
// - Every constraint is an equation of the same rank, solved together with all others; none has a direction.
// - Fixed geometry (projected points, lines, circles, arcs, ellipses, ellipse arcs and splines; sketch.hpp) is constants of the
//   block and nothing else: no constraint kind of its own, no equations of its own, no separate or ordered solve. A constraint
//   between own geometry and a fixed curve is the same planegcs equation as between two own curves.
// - Dragging (SolveOptions::drag) follows FreeCAD's Sketch::initMove: every dragged point gets a temporary coincident
//   constraint to a constant target point, tagged GCS::DefaultTemporaryConstraint (-1). planegcs keeps these out of the
//   diagnosis and solves them in a second subsystem with SQP, after the real constraints (tag >= 0), which therefore
//   always hold; a point that cannot reach its target ends as near as they allow. The target parameters are the last
//   ones of the parameter block, so the order of all others does not depend on the drag.
// - Cancelling (SolveOptions::cancelled) is checked between the phases of planegcs: building the system, the diagnosis in
//   initSolution, the solve, the second diagnosis, every drag step, and between two large iterations of a solve. The
//   decompositions of the diagnosis run to their end; the desktop supervisor restarts an engine that does not stop in time.
// - The work of one solve is limited (solver_work.hpp): beyond it the answer is Failed with tooMuchWork, or the last good step
//   of a drag.
#pragma once

#include "core/errors.hpp"
#include "sketch/sketch.hpp"

#include <cstddef>
#include <map>
#include <optional>
#include <set>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace hc::sketch {

enum class SolveStatus {
    Solved,       // planegcs reached a solution with zero error (GCS::Success)
    Failed,       // no solution found; geometry unchanged
    Conflicting,  // contradicting constraints; not solved, geometry unchanged
    Redundant,    // constraints that repeat others; not solved, geometry unchanged
};

const char* nameOf(SolveStatus s);

// State of a point, line or circle after the diagnosis.
enum class EntityState {
    Under,  // can still move
    Full,   // fully determined
    Over,   // a conflicting constraint refers to it
};

const char* nameOf(EntityState s);

// A point and where the pointer wants it (sketch coordinates, mm).
struct DragTarget {
    std::string point;
    double x = 0.0;
    double y = 0.0;
};

struct SolveOptions {
    // Diagnose the solved geometry again for the degrees of freedom and the element states. With drag the states come
    // from the diagnosis planegcs makes anyway, at the geometry of the request (no second system).
    bool diagnose = true;
    // With diagnose: also collect which points, radii and hidden curve parameters can still move (SolveResult::freePoints, freeRadii,
    // freeCurves, diagnosed). false keeps the lists and the degrees of freedom of the diagnosis only: the trials of sketch_explain.cpp
    // judge a sketch by its lists. planegcs finds the dependent parameters inside every diagnosis anyway, so this saves only
    // collecting them (measured in sketch_explain_test.cpp).
    bool freedom = true;
    // Drag step: the points to pull and their targets. Empty: a normal solve.
    std::vector<DragTarget> drag;
    // A drag whose targets are further away than this (mm) from the points is cut into steps of at most this length:
    // the solver test saw a first jump of 20 mm fail, short steps pass.
    // Every step costs one SQP run (about 3.5 ms for a chain of 40 links), so the number of steps is capped
    // (maxDragSteps): a longer way gets longer steps and the answer reports how near the points came.
    double maxDragStepMm = 10.0;
    int maxDragSteps = 40;
    // Polled between the solver phases (see the header comment); when it returns true, solve() throws EngineError with the
    // code "cancelled" and returns no result. Empty: never cancelled.
    CancelCheck cancelled;
    // The id of a constraint or dimension of the sketch that is new (sketch_explain.hpp). When the sketch
    // is redundant or conflicting, solve() also searches the smallest set of the other constraints and dimensions that repeat or
    // contradict each other together with it (SolveResult::explained), within kExplainBudgetMs. A diagnosis only: status, lists and
    // geometry stay as without it, except for a solve that failed without naming anything, which a set found turns into a conflict (see
    // SolveResult::explained). Empty: no search. The caller checks that the id belongs to the sketch.
    std::string explain;
    // Ids of geometric constraints of the sketch that are only proposals (sketch_explain.hpp), in the order
    // of priority, each once. solve() keeps a proposal only when it adds no conflict, redundancy or partial redundancy, solves with
    // the rest and lists the others in SolveResult::dropped (SolveResult::proposalsCut when its time or work ran out). Never
    // together with drag; the caller checks both.
    std::vector<std::string> proposals;
    // A solve without drag whose solution collapsed an own curve (SolveResult::collapsed) and that the search of `explain` did not turn
    // into a conflict: search the smallest set of driving constraints and dimensions that collapses it (explainCollapse, within
    // kExplainBudgetMs). A set of two or more turns the answer into status Conflicting with the set in conflicting, so a rebuild names
    // the constraints that contradict each other (horizontal and vertical on one line) instead of only the curve. The trials of
    // sketch_explain.cpp switch it off: they are judged by their status only and must not search again.
    bool nameCollapse = true;
    // A solve without drag that finds no solution, or one that turns a part of the figure over, of a sketch that holds in everything but
    // changed dimensions: lead the dimensions to their values in steps (sketch_steps.hpp) and take that solution when there is one. A
    // solution that fails a check (an offset copy turned over, a constraint not met, a point beyond the end of its curve) counts as none
    // found; it is answered as a conflict only when the way ends at one too, otherwise as Failed. The solve of a figure far from the origin
    // is also tried once more with its coordinates measured from its middle.
    // The trials of sketch_explain.cpp switch it off: they ask whether constraints contradict each other, not how far a figure moved.
    bool inSteps = true;
};

// What a drag step did with each dragged point.
struct DragPointOutcome {
    std::string point;
    double error = 0.0;  // mm between the solved position and the target
    bool moved = false;  // the point left the position it had in the request
};

struct DragOutcome {
    std::vector<DragPointOutcome> points;
    int steps = 0;          // solver runs that succeeded (each of at most maxDragStepMm; the bisection at the end of a curve counts too)
    bool complete = true;   // false: a step found no solution, or a point on a spline or conic reached an end of its curve;
                            // the geometry is the last good step
};

// A solved sketch that reaches beyond the model extent (protocol::kMaxModelExtentMm) although every input is within it.
struct ExtentOverrun {
    std::string element;  // the first point or circle in list order that reaches beyond
    double reach = 0.0;   // its largest absolute coordinate (mm); a circle counts with its rim
};

// A point on a spline or conic that the solution would move beyond an end of the curve (SolveResult::beyondEnd).
struct BeyondEnd {
    std::string constraint;  // the PointOnSpline constraint
    std::string point;
    std::string curve;
};

// A copy of an offset dimension that the solution would turn over (SolveResult::offsetTurned): the value does not fit the room the copy
// has, which the unsigned equations of the solver cannot see by themselves.
enum class OffsetTurn {
    Radius,     // a circle or arc copy whose radius would reach 0 or below (an inside offset at least the radius of its source)
    Side,       // a copy that would cross over to the other side of its source (a line beyond its source, a circle or arc
                // from inside to outside or the other way round)
    Direction,  // a line copy that would run against the direction it had (an inside offset wider than the shape: the copy folds over)
};

struct OffsetTurned {
    std::string constraint;  // the offset dimension
    std::string copy;        // the copy curve that would turn
    OffsetTurn turn = OffsetTurn::Radius;
};

const char* nameOf(OffsetTurn t);

// The largest residual (mm, rad, or the sine of an angle for parallel and perpendicular; sketch_check.hpp) a driving constraint may keep
// in a solution. planegcs stops at 1e-10 for the rows it solves; this only catches a solution that does not meet a constraint at all.
inline constexpr double kSatisfiedTolerance = 1e-6;

// Constraints that a solution planegcs reported as found does not meet (SolveResult::unsatisfied): planegcs judges its own equations,
// which a degenerate solution can meet without meeting the constraint (a perpendicular's product vanishes when a line shrinks to
// nearly nothing). Every solution is measured again with plain formulas (checkConstraints) before it counts as solved.
struct Unsatisfied {
    std::vector<std::string> constraints;  // constraint and pattern ids beyond kSatisfiedTolerance, in sketch order; empty when only an
                                           // internal equation of a curve is not met
    std::string worst;                     // the constraint, pattern or internal equation ("arc <id>", ...) with the largest residual
    double residual = 0.0;                 // its residual
};

// The driving constraints, mirrors, patterns and internal equations of curves that the geometry `solved` does not meet within
// kSatisfiedTolerance, measured with plain formulas (checkConstraints; a parallel or perpendicular on a line without length is never
// met), or nothing. solve() refuses such a solution (SolveResult::unsatisfied).
std::optional<Unsatisfied> unsatisfiedBy(const Sketch& solved);

// The first copy of an offset dimension of `input` that `solved` (its solution) turns over against `input`, or nothing: a circle or arc
// copy whose radius is not above 1e-9 mm, a copy whose side of its source changed (lines: the side of the copy's start point; circles
// and arcs: outside or inside), a line copy whose direction turned against that of its source. solve() refuses such a solution
// (SolveResult::offsetTurned).
std::optional<OffsetTurned> turnedOffset(const Sketch& input, const Sketch& solved);

// An own curve that a solution shrank to nothing although it had a size in the input: a line whose end points met, a circle or arc
// whose radius, an ellipse or ellipse arc whose minor radius fell to kSatisfiedTolerance or below, an arc or ellipse arc whose ends met
// (no opening left), a spline whose poles (and fit points) all met in one point, a conic whose ends met (no chord left), a text whose
// anchor and direction point met (no frame left; its constant advance normally keeps them apart). planegcs meets horizontal and
// vertical on one line, a coincidence of both ends of one line or a point on a circle at its own centre by shrinking the curve: every
// equation holds, the measuring of unsatisfiedBy too, and nothing of what was drawn is left. Such constraints contradict each other as
// much as any conflict; the solution is refused.
struct Collapsed {
    std::string curve;  // its id
    std::string how;    // what happened to it, for the message ("the line l1 to a length of 0 mm")
};

// The first own curve of `solved` (the solution of `input`) that collapsed (Collapsed), or nothing. A curve that had no size in the
// input already is left alone (each measure on its own: a spline drawn with all poles in one point, a conic drawn with its ends on one
// point).
std::optional<Collapsed> collapsedCurve(const Sketch& input, const Sketch& solved);

// What of the sketch the solver cannot map as it stands (SketchUnsupported): the words and the ids named, constraint or pattern
// first.
struct Unsupported {
    std::string message;
    std::vector<std::string> refs;
};

struct SolveResult {
    SolveStatus status = SolveStatus::Failed;
    int dof = 0;  // remaining degrees of freedom (diagnosed at the solved geometry when solved)
    std::vector<std::string> conflicting;
    std::vector<std::string> redundant;
    std::vector<std::string> partiallyRedundant;
    Sketch geometry;                          // solved geometry; the input geometry when not solved
    std::map<std::string, double> reference;  // reference dimensions by constraint id, measured after solving (mm, rad)
    bool diagnosed = false;                   // freePoints, freeRadii and freeCurves are valid
    std::set<std::string> freePoints;         // points with a coordinate that can still move
    std::set<std::string> freeRadii;          // circles whose radius can still change
    std::set<std::string> freeCurves;         // arcs and ellipses with a hidden parameter (radius, angle, focus) that can still change
    // Mirrors and patterns that planegcs still named as redundant among themselves although the row selection should leave no
    // such redundancy: consistent by construction, tolerated, never a reason for the status Redundant. Normally empty.
    std::vector<std::string> relationRedundant;
    std::size_t parameterCount = 0;           // size of the contiguous parameter block
    std::size_t unknownCount = 0;             // the parameters planegcs solves for (the rest are constants)
    std::size_t solverConstraintCount = 0;    // driving constraints given to planegcs (without arc rules)
    std::optional<DragOutcome> drag;          // set when the options had drag targets
    // Set when the solution reached beyond the model extent: status is then Failed and geometry the input.
    std::optional<ExtentOverrun> extent;
    // Set when the solution turned an ellipse into a circle (major radius = minor radius) or into nothing: status is then Failed
    // and geometry the input. The id of the first such ellipse.
    std::optional<std::string> degenerate;
    // Set when the solution would put a point that lies on a spline or conic (PointOnSpline) beyond an end of the curve's
    // parameter range: status is then Conflicting with that constraint in conflicting, and geometry the input. A drag stops where
    // the point reaches the end instead (status Solved, drag.complete false); only a drag that cannot move at all because of it
    // ends Conflicting with this set.
    std::optional<BeyondEnd> beyondEnd;
    // Set when the solution would turn a copy of an offset dimension over (OffsetTurned): status is then Conflicting with that dimension
    // in conflicting, and geometry the input; a drag is refused the same way (drag.complete false, no step).
    std::optional<OffsetTurned> offsetTurned;
    // Set when the solution planegcs reported does not meet every driving constraint within kSatisfiedTolerance (Unsatisfied): status
    // is then Conflicting with those constraints in conflicting (Failed when only an internal equation of a curve is not met), and
    // geometry the input; a drag is refused the same way (drag.complete false, no step).
    std::optional<Unsatisfied> unsatisfied;
    // Set when the solution gave a circle or arc of the sketch's own (not fixed) a radius of 0 or below that no offset dimension
    // explains: status is then Failed and geometry the input. The id of the first such curve.
    std::optional<std::string> nonPositiveRadius;
    // Set when the solution collapsed an own curve that had a size in the input (Collapsed, collapsedCurve): status is then Failed and
    // geometry the input; a drag is refused as a whole (drag.complete false, no step). A solve without drag searches the constraints
    // that collapse it (SolveOptions::nameCollapse); a set of two or more turns the answer into status Conflicting and clears this.
    std::optional<Collapsed> collapsed;
    // Set when the sketch as it stands holds something the solver cannot map (SketchUnsupported): status is then Failed,
    // geometry the input, nothing diagnosed.
    std::optional<Unsupported> unsupported;
    // Set when the solve used up its work before it had an answer (solver_work.hpp): status is then Failed, geometry the input, nothing
    // diagnosed. An answer found before that stays: a solution (states and degrees of freedom are then those of the given geometry), a
    // named refusal, or the last step of a drag (status Solved, drag.complete false).
    bool tooMuchWork = false;
    // With SolveOptions::explain and status Redundant or Conflicting: the smallest set found of the other constraints and
    // dimensions that repeat or contradict each other together with the explained one, without it, in sketch order. Unset when the
    // search ran out of its time or work or found nothing (and always without explain). A solve without drag that failed although planegcs named
    // nothing (status Failed, no check failed) is searched by solving too; a set found turns the answer into status Conflicting with the
    // set and the explained constraint in conflicting (sketch_solver.cpp, explainIfAsked). A solved sketch whose second diagnosis (at the
    // solved geometry) names a redundancy is searched there as well, as a redundant one: the status stays Solved, explained holds the
    // constraints the explained one repeats at the solution (a perpendicular next to a horizontal and a vertical on a drawn sketch).
    std::optional<std::vector<std::string>> explained;
    // With SolveOptions::proposals: the proposals left out, in the order of the options. The geometry and the diagnosis are
    // those of the sketch without them.
    std::vector<std::string> dropped;
    // The proposal check ran out of its time or work; the proposals not checked are in dropped.
    bool proposalsCut = false;
    double timeMs = 0.0;
};

// Thrown for a sketch that cannot be mapped (unknown or duplicate ids, wrong element kinds, bad values).
class SketchError : public std::runtime_error {
public:
    using std::runtime_error::runtime_error;
};

// A sketch whose content the solver cannot map as it stands, although it is well formed: a tangency the solver has no equation
// for (a spline or conic that does not end at an end point of the other curve, two lines, an ellipse and a circle), a mirror or
// pattern that pairs one copy with two different sources, a copy that is not built like its source. It depends on what the
// sketch holds (deleting a coincidence can bring it about), so it is no format error: solve() never lets it escape but returns
// a result with status Failed and SolveResult::unsupported, and the sketch step of a rebuild reports it as its problem
// sketch_unsupported. planRelations() throws it directly. refs: the constraint or pattern first, then the elements it names.
class SketchUnsupported : public SketchError {
public:
    SketchUnsupported(const std::string& message, std::vector<std::string> refs) : SketchError(message), refs_(std::move(refs)) {}
    const std::vector<std::string>& refs() const noexcept { return refs_; }

private:
    std::vector<std::string> refs_;
};

// A sketch beyond one of the model limits: a length or coordinate of its own geometry beyond protocol::kMaxModelExtentMm, or
// of its fixed geometry beyond protocol::kMaxProjectedReachMm ("modelExtent"), more constraints than
// protocol::kMaxSketchConstraints ("sketchConstraints"), more own points, lines, circles and arcs than
// protocol::kMaxSketchGeometry ("sketchGeometry"), more fixed points and curves than protocol::kMaxProjectedGeometry
// ("projectedGeometry"), a pattern with more places than protocol::kMaxPatternInstances ("patternInstances"), patterns that
// copy more values into the solver than protocol::kMaxPatternCopiedValues ("patternValues", with the pattern, the values a place
// of it copies and the most places it may have). limit() holds the LimitDetail values.
class SketchLimitError : public SketchError {
public:
    SketchLimitError(const std::string& message, std::string which, double actual, double allowed)
        : SketchError(message), limit_{std::move(which), actual, allowed} {}
    SketchLimitError(const std::string& message, LimitInfo limit) : SketchError(message), limit_(std::move(limit)) {}
    const std::string& which() const noexcept { return limit_.what; }
    double actual() const noexcept { return limit_.actual; }
    double allowed() const noexcept { return limit_.allowed; }
    const LimitInfo& limit() const noexcept { return limit_; }

private:
    LimitInfo limit_;
};

// Throws SketchLimitError "patternValues" when the patterns of the sketch copy more values into the solver than
// protocol::kMaxPatternCopiedValues (sketch_relations.hpp, patternValuesOverrun). solve() checks it first thing; the document
// reader calls it too, so model.sync refuses such a sketch before the rebuild.
void checkPatternValues(const Sketch& s);

// The largest connected group of unknowns of a sketch as the solver sees it (no copies detached here): planegcs splits a system into
// groups that share no equation and solves each group with dense decompositions of the whole group, so the time of one solve (and
// of one drag step) grows steeply with the size of its largest group, not with the size of the sketch (developer manual, chapter 45).
// Counted from the sketch before anything is built: every own point brings 2 unknowns, an own circle 1 (its radius), an own arc 3,
// an own ellipse 3, an own ellipse arc 5 (their hidden parameters), a point on a spline or conic and the middle of an arc 1 each;
// they are joined by the equations planegcs gets: the internal equations of arcs, ellipses, ellipse arcs, fit point splines and texts,
// every driving constraint and dimension (over every unknown of what it names), and every pattern place that is not suppressed.
// Fixed geometry and the fixed references are constants: they bring and join nothing. A line has no equation of its own.
// planegcs substitutes one value for another where an equality ties them (coincident points, the ends of a horizontal or vertical
// line, concentric centres, equal radii; System::initSolution, reductionmaps) and factorises only what is left, while its diagnosis
// works on every unknown. The size that bounds the time is therefore the values left after merging plus a quarter of all unknowns
// (rounded up), the weight fitted to the measurement of chapter 45.5: both families measured there take the same time at the same size.
struct SolverGroup {
    std::size_t size = 0;      // merged + unknowns / 4, rounded up: what protocol::kMaxSolverGroupSize bounds
    std::size_t unknowns = 0;  // every unknown of the group
    std::size_t merged = 0;    // the values left after the solver merges equalities
    std::string element;       // the first point or curve of the group in sketch order (for the message)
};
SolverGroup largestSolverGroup(const Sketch& s);

// Throws SketchLimitError "solverGroup" when the largest connected group of the sketch, without the pattern places whose copies are
// placed after the solve (detachCopies, sketch_relations.hpp), is larger than protocol::kMaxSolverGroupSize. solve()
// checks the sketch it hands to the solver; the document reader calls it too, so model.sync refuses such a sketch before the rebuild.
void checkSolverGroups(const Sketch& s);

// Throws SketchError (SketchLimitError) for a sketch that cannot be mapped, EngineError "cancelled" when options.cancelled
// asked to stop.
SolveResult solve(const Sketch& sketch, const SolveOptions& options = {});

// State of every point, line, circle, arc, ellipse, spline, conic and text: over when a conflicting constraint (or pattern)
// refers to it, otherwise full when nothing of it can move (a line: both end points; a circle: centre and radius; a curve: its
// points and hidden parameters), otherwise under.
// Requires a diagnosed result.
std::map<std::string, EntityState> entityStates(const Sketch& sketch, const SolveResult& result);

// Versions of the solver's header libraries, for hello.
std::string eigenVersion();
std::string boostVersion();

} // namespace hc::sketch
