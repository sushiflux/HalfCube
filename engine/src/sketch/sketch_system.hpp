// Internal to the sketch solver: the planegcs system of one sketch, split over sketch_solver.cpp (points, lines, circles, arcs,
// the constraints of protocol 8 and the diagnosis), sketch_curves.cpp (ellipses, splines, conics, texts and the constraints on
// them) and sketch_relations.cpp (mirrors, patterns and offset dimensions). Includes planegcs; never included by code outside src/sketch.
//
// Order of the parameter block (the count in countParameters must match exactly):
//  1. the fixed references (6 constants), only when a constraint refers to them
//  2. points in list order (x, y)
//  3. circle radii
//  4. arcs: radius, start angle, end angle
//  5. ellipses: focus 1 x, y and the minor radius (hidden unknowns), then ellipse arcs: focus 1 x, y, minor radius, start
//     angle, end angle (hidden unknowns)
//  6. splines: a weight (constant 1) per pole, the knots (constants), and a constant 0 for a fit point spline with a natural end
//  7. conics: three weights and two knots (constants)
//  8. texts: the advance (constant)
//  9. per driving constraint in list order: its value, the locked angle of a tangency at a shared end point (and of the tangent row
//     of a curvature constraint; a polygon and the curvature row itself add nothing), the locked angle of a parallel or
//     perpendicular between two lines (lockedLineAngle; none when a line has no length), the constants of a
//     fixing, the hidden curve parameter of a point on a spline or conic, the hidden middle angle and a constant 1 of the middle
//     of an arc; an offset dimension has its value only (its rows share it)
// 10. patterns in list order: a weight 1 and, about the origin, its two coordinates for a circular pattern, then per equation
//     the offset of a rectangular pair (one per selected row) or the turn of a text (1, when selected)
// 11. drag targets (two constants each), the held fit points of a dragged spline among them
// A sketch with only points, lines, circles and arcs gets exactly the parameters, in exactly the order, it had before ellipses,
// splines, conics and texts were added; a sketch without ellipse arcs and offset dimensions exactly the ones it had before those.
// Fixed curves (projected) take the same entries as own curves of their kind, as constants, after the own curves of their list; the
// helper points of fixed ellipses and splines come after every other point. So a sketch without projected arcs, ellipses and
// splines keeps exactly its parameters, and in one with them the unknowns keep their order among themselves.
#pragma once

#include "sketch/curvature_constraint.hpp"
#include "sketch/sketch_curves.hpp"
#include "sketch/sketch_groups.hpp"
#include "sketch/sketch_relations.hpp"
#include "sketch/sketch_solver.hpp"

#include <GCS.h>

#include <algorithm>
#include <cstddef>
#include <map>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace hc::sketch::detail {

// Every solver parameter of one planegcs system, in one block whose size is fixed before the first parameter is
// added (see the header of sketch_solver.hpp for why). Adding past the counted size is a programming error: a
// reallocation would invalidate every pointer already handed to planegcs.
class ParameterBlock {
public:
    explicit ParameterBlock(std::size_t count) : limit_(count) { values_.reserve(count); }

    double* add(double v) {
        if (values_.size() == limit_)
            throw std::logic_error("sketch solver: more parameters than counted (" + std::to_string(limit_) + ")");
        values_.push_back(v);
        return &values_.back();
    }
    std::size_t size() const { return values_.size(); }
    std::size_t limit() const { return limit_; }
    // Every value, in block order (a snapshot to put back with assign).
    const std::vector<double>& values() const { return values_; }
    void clear() { values_.clear(); }  // keeps the memory, so the parameters added next get the same addresses again
    // Puts back a snapshot of values(): element by element, so no pointer handed to planegcs moves.
    void assign(const std::vector<double>& v) {
        if (v.size() != values_.size()) throw std::logic_error("sketch solver: a snapshot of another parameter block");
        std::copy(v.begin(), v.end(), values_.begin());
    }

private:
    std::size_t limit_;
    std::vector<double> values_;
};

// The points that driving coincident constraints join, followed through chains (union-find over point ids, fixed references and
// projected points included): three curves at one corner are usually joined by two coincident constraints to the same point, as the
// automatic constraints leave them, and two of the curves then share no constraint of their own. The one rule for "joined" in the
// engine: rule 3 of curveJoint and the joints of the copies of an offset dimension (planOffset, sketch_relations.cpp). The application
// judges "these curves share an end point" the same way.
class JoinedPoints {
public:
    explicit JoinedPoints(const Sketch& s);
    // The same id, or two ids in one group.
    bool same(const std::string& a, const std::string& b);

private:
    std::string find(const std::string& id);
    void join(const std::string& a, const std::string& b);

    std::map<std::string, std::string> parent_;
};

// Where the two curves of a tangent constraint end at one point: the end point of refs[0] and the end point of refs[1]
// (the same id, or two points joined by driving coincident constraints, directly or through a chain). Curves with ends: lines, arcs,
// ellipse arcs, open splines, conics.
struct TangentJoint {
    std::string first;
    std::string second;
};
std::optional<TangentJoint> tangentJoint(const Sketch& s, const Constraint& c);
// The same for any two curves a and b (a curvature constraint at a joint); nothing when one of them has no ends. Two curves
// can meet at both of their ends (a D-shape of an arc and a spline); the solver holds the constraint at one joint only, and the check
// of a solved sketch (sketch_check.cpp) measures it at the same one, through this function. The rule, in this order:
//  1. an end of a and an end of b that are the same point id (ends of a in order start, end; of b likewise);
//  2. an end of a and an end of b joined directly by a driving coincident constraint, the first such constraint in sketch order;
//  3. an end of a and an end of b in one group of points that driving coincident constraints join through chains (three curves at a
//     corner, each coincident with the same point; fixed references and projected points take part like any point), the first pair in
//     the order of rule 1.
// Rules 1 and 2 are the joints of sketches from before chains were followed (rule 3), which keep
// them. The application accepts a tangent or curvature constraint when such a joint exists (app/src/model/constraint-check.ts).
std::optional<TangentJoint> curveJoint(const Sketch& s, const std::string& a, const std::string& b);

// The angle (rad) from the direction of line refs[0] to that of line refs[1] that a parallel (0 or pi) or perpendicular (pi/2 or -pi/2)
// constraint between two lines locks, the one nearer to the current geometry; nothing for other constraints, for references that are
// no lines or fixed axes, and for a line shorter than kMinDirectionLength (no direction to measure). Such a constraint becomes an angle
// row like an angle dimension (addLineAngle), not planegcs' dot or cross product: those products also vanish when a line shrinks to
// nearly nothing, so the solver could "solve" a perpendicular against an angle dimension of 89.7 degrees by collapsing a line, and the
// diagnosis never saw the two as dependent. As an angle row it is the same equation as the angle dimension, and
// planegcs names the pair as conflicting or redundant.
inline constexpr double kMinDirectionLength = 1e-6;
std::optional<double> lockedLineAngle(const Sketch& s, const Constraint& c);

// True for the fixed references @origin, @axisU, @axisV.
bool isStandardReference(const std::string& id);

std::size_t countParameters(const Sketch& s, const RelationPlan& plan, std::size_t dragTargets);

// The constants a pattern adds (block entry 10).
std::size_t relationParameters(const Sketch& s, const RelationPlan& plan);

// A planegcs system that tells how many equations it holds.
class CountedSystem : public GCS::System {
public:
    std::size_t equations() { return _getNumberOfConstraints(); }
};

// The planegcs side of a sketch: one system, or one per connected group (kGroupsApartFrom). Lives only for one solve or diagnosis (or one
// drag step). dragged: the points to pull (never fixed ones: they are no unknowns), each with a temporary constraint to a constant target.
// zero: the place of the sketch that is (0, 0) for planegcs (solvedNearFigure, sketch_solver.cpp). Every coordinate in the block is
// measured from there, the fixed references too; the sketch itself, readBack and drag targets keep the coordinates of the sketch.
// planAt: the same sketch at the geometry the rows of its offset dimensions are planned at (planOffset reads from it which joints run on
// smoothly); left out, the sketch itself. A start that is only guessed (solveInSteps) has its joints a little off, and the rows of a
// corner put on a smooth joint have a double root there.
class PlanegcsModel {
public:
    PlanegcsModel(const Sketch& s, const RelationPlan& plan, const std::vector<DragTarget>& dragged = {}, Vec2 zero = {0.0, 0.0}, const Sketch* planAt = nullptr);
    PlanegcsModel(const PlanegcsModel&) = delete;
    PlanegcsModel& operator=(const PlanegcsModel&) = delete;

    bool hasUnknowns() const { return !unknowns_.empty(); }

    // GCS::System's functions of these names over all groups, with DogLeg. The first initSolution diagnoses.
    void initSolution();
    int solve();
    void applySolution();

    // Moves the targets of the drag constraints (same order as the dragged points given to the constructor).
    void setDragTarget(std::size_t i, double x, double y) {
        *dragTargets_[i].first = x - zero_.x;
        *dragTargets_[i].second = y - zero_.y;
    }
    std::size_t parameterCount() const { return params_.size(); }
    std::size_t unknownCount() const { return unknowns_.size(); }
    // The values of the whole parameter block, and putting them back (constants and drag targets included).
    std::vector<double> parameterValues() const { return params_.values(); }
    void setParameterValues(const std::vector<double>& v) { params_.assign(v); }

    void readBack(Sketch& out) const;
    // Constraint and pattern ids of planegcs tags in sketch order; tag 0 (internal equations of curves) has no id.
    std::vector<std::string> idsOfTags(const GCS::VEC_I& tags) const;
    void diagnosis(SolveResult& r) const;
    void freedom(SolveResult& r) const;
    // The first point on a spline or conic (PointOnSpline, in constraint order) whose hidden curve parameter lies outside the
    // curve's parameter range [first, last] at the current parameter values, or nothing.
    std::optional<BeyondEnd> beyondEnd() const;

    std::size_t solverConstraints = 0;

private:
    // A group of the sketch with its unknowns in block order. No system: no equation names its unknowns, they are free.
    struct Group {
        std::unique_ptr<CountedSystem> sys;
        GCS::VEC_pD unknowns;
    };

    // Fills the block and the systems: one system per connected group (apart), or one for the whole sketch. May be called again.
    void build(bool apart);
    // The group of an element, constraint or pattern: what unknown() and sys() add from here on belongs to it.
    void select(const std::string& id);
    GCS::System& sys();

    double* unknown(double v) {
        double* p = params_.add(v);
        unknowns_.push_back(p);
        groups_[current_].unknowns.push_back(p);
        return p;
    }
    double* constant(double v) { return params_.add(v); }

    std::string refName(const Constraint& c) const { return "Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") needs "; }
    GCS::Line& L(const Constraint& c, std::size_t i);
    GCS::Point& Pt(const Constraint& c, std::size_t i);
    // A circle or an arc (an arc counts as its whole circle).
    GCS::Circle& C(const Constraint& c, std::size_t i);
    GCS::Arc& A(const Constraint& c, std::size_t i);
    // An ellipse or an ellipse arc (an ellipse arc counts as its whole ellipse).
    GCS::Ellipse& E(const Constraint& c, std::size_t i);
    GCS::BSpline& B(const Constraint& c, std::size_t i);
    GCS::Curve& curve(const Constraint& c, std::size_t i);
    GCS::Point& centre(const Constraint& c, std::size_t i);
    // The points of the ellipse of an ellipse or ellipse arc reference.
    Ellipse ellipseRef(const Constraint& c, std::size_t i);
    double* radminOf(const std::string& id);
    [[noreturn]] void needRound(const Constraint& c, std::size_t i) const;

    void fixPoint(GCS::Point& p, int tag);
    // The angle row of two lines (refs[0], refs[1]): the direction of refs[1] is that of refs[0] turned by value (rad); against a
    // fixed axis the absolute direction of the other line (the 6-argument addConstraintP2PAngle, which keeps the tag).
    void addLineAngle(const Constraint& c, double value, int tag);
    void addConstraint(const Constraint& c, std::size_t index, int tag);

    // sketch_curves.cpp
    void addCurves();
    void addPeriodicStartKnotPoint(GCS::BSpline& b, GCS::Point& p);
    void fixCurve(const Constraint& c, int tag);
    void addTangent(const Constraint& c, int tag);
    // The tangent row at a joint: the angle between the curves there locked to 0 or pi, chosen from the current geometry.
    void addJointTangent(const Constraint& c, const TangentJoint& joint, int tag);
    // Curvature (curvature_constraint.hpp).
    void addCurvature(const Constraint& c, int tag);
    void addPolygon(const Constraint& c, int tag);
    // The end of curve `id` at its end point `at`, with pointers into the parameter block.
    CurveEnd curveEnd(const std::string& id, const std::string& at);
    [[noreturn]] void unsupportedTangent(const Constraint& c) const;
    void addCurveConstraint(const Constraint& c, int tag);

    // sketch_relations.cpp
    void addRelationEquation(const RelationEquation& e, int tag);
    void addMirror(std::size_t constraintIndex, int tag);
    void addPatterns();
    void addLinear(double* q, std::vector<std::pair<double*, double>> terms, double* one, int tag);
    double* radiusOf(const std::string& id);
    void addOffset(const Constraint& c, int tag);

    const Sketch& sketch_;
    const RelationPlan& plan_;
    const std::vector<DragTarget> dragged_;
    const Vec2 zero_;
    const Sketch& planAt_;
    ParameterBlock params_;
    std::vector<double*> unknowns_;
    std::vector<std::pair<double*, double*>> dragTargets_;
    // planegcs keeps references to some of these objects (a point on a B-spline refers to the spline), so they live in maps,
    // whose elements never move.
    std::map<std::string, GCS::Point> points_;
    std::map<std::string, GCS::Line> lines_;
    std::map<std::string, GCS::Circle> circles_;
    std::map<std::string, GCS::Arc> arcs_;
    std::map<std::string, GCS::Ellipse> ellipses_;
    std::map<std::string, GCS::ArcOfEllipse> ellipseArcs_;
    std::map<std::string, GCS::BSpline> splines_;  // splines and conics
    std::map<std::string, double*> naturalZero_;
    // The hidden curve parameter of every point on a spline or conic, with the range it must stay in.
    struct CurveParameter {
        BeyondEnd names;
        double* u = nullptr;
        double first = 0.0;
        double last = 0.0;
    };
    std::vector<CurveParameter> curveParameters_;
    // Curvature constraints between a line and an always curved curve (CurvatureForm::LineAndCurved): no row reaches planegcs, the
    // diagnosis names them as conflicting.
    std::vector<std::string> impossibleCurvature_;
    // Equations of the plan per constraint index (mirrors).
    std::map<std::size_t, std::vector<std::size_t>> mirrorEquations_;
    ElementGroups elements_;
    std::map<std::string, std::size_t> groupOf_;  // the id that stands for a group (ElementGroups::find) -> index in groups_
    bool apart_ = false;
    bool diagnosed_ = false;
    std::size_t current_ = 0;
    // Declared last so the systems are destroyed first, while the parameter block still exists.
    std::vector<Group> groups_;
};

} // namespace hc::sketch::detail
