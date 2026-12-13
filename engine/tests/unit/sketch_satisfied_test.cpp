// A solved sketch meets every constraint it was accepted with. planegcs maps a parallel or perpendicular between two lines to the dot or
// cross product of their directions; that product also vanishes when a line shrinks to nearly nothing, so a perpendicular against an
// angle dimension of 89.7 degrees could be "solved" by collapsing a line, and the sketch was answered as solved. The engine writes both as
// angle rows (lockedLineAngle) and measures every solution again before it counts (unsatisfiedBy).
#include "core/engine.hpp"
#include "features/sketch.hpp"
#include "generated/protocol.hpp"
#include "sketch/sketch_check.hpp"
#include "sketch/sketch_curves.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <numbers>
#include <optional>
#include <sstream>
#include <string>
#include <vector>

using namespace hc::sketch;
using T = ConstraintType;

namespace {

using Ids = std::vector<std::string>;

Constraint con(std::string id, T t, std::vector<std::string> refs, double value = 0.0) {
    Constraint c;
    c.id = std::move(id);
    c.type = t;
    c.refs = std::move(refs);
    c.value = value;
    return c;
}

double deg(double d) { return d * std::numbers::pi / 180.0; }

// Two lines of 10 mm from a corner at the origin, the second at `angleDeg` from the first, with an angle dimension of that value
// between them. separate: each line has its own corner point (c1, c2 at the same place); otherwise both start at c1.
Sketch corner(double angleDeg, bool separate) {
    Sketch s;
    const double a = deg(angleDeg);
    s.points = {{"c1", 0, 0}, {"pa", 10, 0}, {"pb", 10 * std::cos(a), 10 * std::sin(a)}};
    if (separate) s.points.push_back({"c2", 0, 0});
    s.lines = {{"la", "c1", "pa"}, {"lb", separate ? "c2" : "c1", "pb"}};
    s.constraints = {con("ang", T::LineLineAngle, {"la", "lb"}, a)};
    return s;
}

enum class Way { Add, Explain, Propose };

// The sketch with `added` appended: as constraints the user adds (with explain naming the last one), or as proposals.
SolveResult withAdded(Sketch s, const std::vector<Constraint>& added, Way way) {
    SolveOptions o;
    for (const Constraint& c : added) {
        s.constraints.push_back(c);
        if (way == Way::Propose) o.proposals.push_back(c.id);
    }
    if (way == Way::Explain) o.explain = added.back().id;
    return solve(s, o);
}

bool has(const Sketch& s, const std::string& id) {
    return std::any_of(s.constraints.begin(), s.constraints.end(), [&](const Constraint& c) { return c.id == id; });
}

bool names(const std::vector<std::string>& list, const std::string& id) { return std::find(list.begin(), list.end(), id) != list.end(); }

Spline bezier(std::string id, std::vector<std::string> poles) {
    Spline sp;
    sp.id = std::move(id);
    sp.degree = static_cast<int>(poles.size()) - 1;
    sp.poles = std::move(poles);
    sp.knots = {0.0, 1.0};
    sp.mults = {sp.degree + 1, sp.degree + 1};
    return sp;
}

// Angle in degrees from line la to line lb (each from its own corner point).
double lineAngle(const Sketch& g) {
    const Point* c1 = g.point("c1");
    const Point* c2 = g.point("c2") ? g.point("c2") : c1;
    const Point* pa = g.point("pa");
    const Point* pb = g.point("pb");
    const double ux = pa->x - c1->x, uy = pa->y - c1->y, vx = pb->x - c2->x, vy = pb->y - c2->y;
    return std::atan2(ux * vy - uy * vx, ux * vx + uy * vy) * 180.0 / std::numbers::pi;
}

double length(const Sketch& g, const std::string& line) {
    const Line* l = g.line(line);
    return std::hypot(g.point(l->p2)->x - g.point(l->p1)->x, g.point(l->p2)->y - g.point(l->p1)->y);
}

// The contradiction of `added.back()` with the angle dimension, on all three ways: adding it is refused as conflicting with both named
// (geometry as sent), explain names the angle dimension, and as a proposal it is dropped while the rest is kept and solved.
void checkContradiction(const Sketch& s, const std::vector<Constraint>& added, double angleDeg) {
    const std::string& last = added.back().id;
    const SolveResult r = withAdded(s, added, Way::Add);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"ang", last});
    CHECK_FALSE(r.unsatisfied.has_value());  // planegcs names the pair itself; measuring the solution is the second line of defence
    CHECK(lineAngle(r.geometry) == doctest::Approx(angleDeg).epsilon(1e-9));
    CHECK(length(r.geometry, "la") == doctest::Approx(10.0));
    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(r);
    REQUIRE(problem.has_value());
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchConflicting));

    const SolveResult e = withAdded(s, added, Way::Explain);
    CHECK(e.status == SolveStatus::Conflicting);
    REQUIRE(e.explained.has_value());
    CHECK(*e.explained == Ids{"ang"});

    const SolveResult p = withAdded(s, added, Way::Propose);
    CHECK(p.status == SolveStatus::Solved);
    CHECK(p.dropped == Ids{last});
    CHECK_FALSE(has(p.geometry, last));
    for (std::size_t i = 0; i + 1 < added.size(); ++i) CHECK(has(p.geometry, added[i].id));
    CHECK(lineAngle(p.geometry) == doctest::Approx(angleDeg).epsilon(1e-9));
    CHECK(length(p.geometry, "la") == doctest::Approx(10.0));
    CHECK_FALSE(unsatisfiedBy(p.geometry).has_value());
}

} // namespace

TEST_CASE("satisfied: a perpendicular against an angle dimension of 89.7 degrees at a corner of two points is conflicting, not solved") {
    // Two points at one place, an angle dimension of 89.7 degrees, then coincident and perpendicular. Before, planegcs shrank line la to
    // about 1e-7 mm (the product of the directions vanished), dropped nothing and answered solved at 89.7 degrees.
    checkContradiction(corner(89.7, true), {con("co", T::Coincident, {"c1", "c2"}), con("pp", T::Perpendicular, {"la", "lb"})}, 89.7);
}

TEST_CASE("satisfied: the neighbours of the finding are conflicting too, with separate corner points and with one shared point") {
    for (const bool separate : {true, false}) {
        CAPTURE(separate);
        const auto plus = [separate](const Constraint& c) {
            std::vector<Constraint> v;
            if (separate) v.push_back(con("co", T::Coincident, {"c1", "c2"}));
            v.push_back(c);
            return v;
        };
        for (const double angle : {89.7, 90.3, -89.7}) {
            CAPTURE(angle);
            checkContradiction(corner(angle, separate), plus(con("pp", T::Perpendicular, {"la", "lb"})), angle);
        }
        for (const double angle : {0.3, -0.3, 179.7}) {
            CAPTURE(angle);
            checkContradiction(corner(angle, separate), plus(con("par", T::Parallel, {"la", "lb"})), angle);
        }
    }
}

TEST_CASE("satisfied: lines apart and lines against a fixed axis contradict an angle dimension the same way") {
    // Without any corner: the directions contradict each other all the same.
    Sketch apart = corner(89.7, true);
    apart.points[3] = {"c2", 30, 5};
    apart.points[2] = {"pb", 30 + 10 * std::cos(deg(89.7)), 5 + 10 * std::sin(deg(89.7))};
    SolveResult r = withAdded(apart, {con("pp", T::Perpendicular, {"la", "lb"})}, Way::Add);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"ang", "pp"});

    Sketch s;
    s.points = {{"p1", 0, 0}, {"p2", 10 * std::cos(deg(0.3)), 10 * std::sin(deg(0.3))}};
    s.lines = {{"l", "p1", "p2"}};
    s.constraints = {con("ang", T::LineLineAngle, {"@axisU", "l"}, deg(0.3))};
    r = withAdded(s, {con("par", T::Parallel, {"l", "@axisU"})}, Way::Add);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"ang", "par"});
    r = withAdded(s, {con("pp", T::Perpendicular, {"@axisV", "l"})}, Way::Propose);
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.dropped == Ids{"pp"});
}

TEST_CASE("satisfied: a tangent between a line and an arc or circle against an angle dimension 0.3 degrees off is conflicting") {
    // The arc about the fixed centre c runs counter-clockwise from the fixed point j (10, 0) to (0, 10): its tangent at j is vertical. The
    // line from j (or from j2, coincident with j) is dimensioned at 89.7 degrees against the u axis.
    const double a = deg(89.7);
    for (const bool separate : {false, true}) {
        CAPTURE(separate);
        Sketch s;
        s.points = {{"c", 0, 0}, {"j", 10, 0}, {"e", 0, 10}, {"q", 10 + 10 * std::cos(a), 10 * std::sin(a)}};
        if (separate) s.points.push_back({"j2", 10, 0});
        s.arcs = {{"arc", "c", "j", "e", 10.0}};
        s.lines = {{"lt", separate ? "j2" : "j", "q"}};
        s.constraints = {con("fc", T::Fix, {"c"}), con("fj", T::Fix, {"j"}), con("ang", T::LineLineAngle, {"@axisU", "lt"}, a)};
        if (separate) s.constraints.push_back(con("co", T::Coincident, {"j", "j2"}));
        const SolveResult r = withAdded(s, {con("tg", T::Tangent, {"lt", "arc"})}, Way::Add);
        CHECK(r.status == SolveStatus::Conflicting);
        CHECK(names(r.conflicting, "tg"));
        CHECK(names(r.conflicting, "ang"));
        const SolveResult p = withAdded(s, {con("tg", T::Tangent, {"lt", "arc"})}, Way::Propose);
        CHECK(p.status == SolveStatus::Solved);
        CHECK(p.dropped == Ids{"tg"});
    }
    // No joint: a line through the fixed point (-20, 10) at 0.3 degrees misses the fixed circle of radius 10 by about 0.1 mm.
    Sketch s;
    s.points = {{"c", 0, 0}, {"p", -20, 10}, {"q", -20 + 40 * std::cos(deg(0.3)), 10 + 40 * std::sin(deg(0.3))}};
    s.circles = {{"k", "c", 10.0}};
    s.lines = {{"lt", "p", "q"}};
    s.constraints = {con("fk", T::Fix, {"k"}), con("fp", T::Fix, {"p"}), con("ang", T::LineLineAngle, {"@axisU", "lt"}, deg(0.3))};
    const SolveResult r = withAdded(s, {con("tg", T::Tangent, {"lt", "k"})}, Way::Add);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(names(r.conflicting, "tg"));
    const SolveResult p = withAdded(s, {con("tg", T::Tangent, {"lt", "k"})}, Way::Propose);
    CHECK(p.status == SolveStatus::Solved);
    CHECK(p.dropped == Ids{"tg"});
}

TEST_CASE("satisfied: a parallel or perpendicular that agrees with the geometry still solves, keeping the side each line is on") {
    // Drawn at -88 degrees the perpendicular locks -90, so lb stays below la; drawn at 178 degrees the parallel locks 180 (antiparallel).
    for (const double drawn : {-88.0, 92.0}) {
        CAPTURE(drawn);
        Sketch s = corner(drawn, false);
        s.constraints = {con("f", T::Fix, {"la"}), con("pp", T::Perpendicular, {"la", "lb"})};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(lineAngle(r.geometry) == doctest::Approx(drawn < 0 ? -90.0 : 90.0).epsilon(1e-9));
        CHECK(r.dof == 1);
    }
    for (const double drawn : {178.0, -3.0}) {
        CAPTURE(drawn);
        Sketch s = corner(drawn, false);
        s.constraints = {con("f", T::Fix, {"la"}), con("par", T::Parallel, {"la", "lb"})};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK(std::abs(lineAngle(r.geometry)) == doctest::Approx(drawn > 90 ? 180.0 : 0.0).epsilon(1e-9));
    }
    // An angle dimension of exactly 90 degrees and a perpendicular repeat each other: redundant, not conflicting.
    const SolveResult same = withAdded(corner(90.0, false), {con("pp", T::Perpendicular, {"la", "lb"})}, Way::Add);
    CHECK(same.status == SolveStatus::Redundant);
    CHECK(same.conflicting.empty());
    // Perpendicular to the u axis turns a line drawn at 80 degrees upright.
    Sketch up;
    up.points = {{"p1", 0, 0}, {"p2", 10 * std::cos(deg(80)), 10 * std::sin(deg(80))}};
    up.lines = {{"l", "p1", "p2"}};
    up.constraints = {con("pp", T::Perpendicular, {"l", "@axisU"})};
    const SolveResult r = solve(up);
    REQUIRE(r.status == SolveStatus::Solved);
    CHECK(std::abs(r.geometry.point("p2")->x - r.geometry.point("p1")->x) < 1e-9);
    CHECK(r.geometry.point("p2")->y > r.geometry.point("p1")->y);
}

TEST_CASE("satisfied: horizontal and vertical against an angle dimension of 89.7 degrees are named as conflicting when explained") {
    // la is horizontal already, lb stands at 89.7 degrees: a vertical on lb cannot hold together with the horizontal on la and the angle
    // dimension. planegcs sees no dependency at this geometry (the rows are 0.3 degrees apart) and its solve fails; with explain the
    // engine finds the contradiction by solving and names it.
    Sketch s = corner(89.7, false);
    s.constraints.push_back(con("h", T::Horizontal, {"la"}));
    REQUIRE(solve(s).status == SolveStatus::Solved);
    const SolveResult e = withAdded(s, {con("v", T::Vertical, {"lb"})}, Way::Explain);
    CHECK(e.status == SolveStatus::Conflicting);
    CHECK(e.conflicting == Ids{"ang", "h", "v"});
    REQUIRE(e.explained.has_value());
    CHECK(*e.explained == Ids{"ang", "h"});
    CHECK(lineAngle(e.geometry) == doctest::Approx(89.7).epsilon(1e-9));
    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(e);
    REQUIRE(problem.has_value());
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchConflicting));
    REQUIRE(problem->refs.has_value());
    CHECK(*problem->refs == Ids{"ang", "h", "v"});
    // Without explain (a rebuild) nothing is searched: not solved, as before.
    const SolveResult a = withAdded(s, {con("v", T::Vertical, {"lb"})}, Way::Add);
    CHECK(a.status != SolveStatus::Solved);
    CHECK(lineAngle(a.geometry) == doctest::Approx(89.7).epsilon(1e-9));
    // As a proposal it is dropped.
    const SolveResult p = withAdded(s, {con("v", T::Vertical, {"lb"})}, Way::Propose);
    CHECK(p.status == SolveStatus::Solved);
    CHECK(p.dropped == Ids{"v"});

    // The other way round: lb vertical already, la at 0.3 degrees, a horizontal on la.
    Sketch t;
    t.points = {{"c1", 0, 0}, {"pa", 10 * std::cos(deg(0.3)), 10 * std::sin(deg(0.3))}, {"pb", 0, 10}};
    t.lines = {{"la", "c1", "pa"}, {"lb", "c1", "pb"}};
    t.constraints = {con("ang", T::LineLineAngle, {"la", "lb"}, deg(89.7)), con("v", T::Vertical, {"lb"})};
    REQUIRE(solve(t).status == SolveStatus::Solved);
    const SolveResult f = withAdded(t, {con("h", T::Horizontal, {"la"})}, Way::Explain);
    CHECK(f.status == SolveStatus::Conflicting);
    CHECK(f.conflicting == Ids{"ang", "v", "h"});
    REQUIRE(f.explained.has_value());
    CHECK(*f.explained == Ids{"ang", "v"});
}

TEST_CASE("satisfied: a point on a spline that comes back close to itself is measured on its own branch") {
    // A cubic Bezier hairpin: out along y = 0 to about x = 70 and back about 0.05 mm above. The check projects a point onto the curve by
    // samples and a refinement; a point between two samples lies nearer to a sample of the other branch than to one of its own.
    Sketch s;
    s.points = {{"p0", 0, 0}, {"p1", 120, 0}, {"p2", 80, 0.06}, {"p3", 0, 0.06}};
    s.splines = {bezier("sp", {"p0", "p1", "p2", "p3"})};
    const SplineShape shape = splineShape(s, s.splines[0]);
    int misses = 0;
    double worst = 0.0;
    for (int i = 1; i < 2000; ++i) {
        const Vec2 p = shape.value(i / 2000.0);
        const double d = distanceToCurve(shape, p);
        worst = std::max(worst, d);
        if (d > 1e-9) ++misses;
    }
    MESSAGE("hairpin: " << misses << " of 1999 points on the curve measured off it, worst " << worst << " mm");
    CHECK(misses == 0);

    // Through solve(): a point on the fixed hairpin, at places along both branches, is solved and never refused.
    for (const double u : {0.05, 0.13, 0.21, 0.29, 0.37, 0.61, 0.73, 0.81, 0.89, 0.97}) {
        CAPTURE(u);
        Sketch t = s;
        const Vec2 p = shape.value(u);
        t.points.push_back({"q", p.x, p.y});
        t.constraints = {con("fs", T::Fix, {"sp"}), con("on", T::PointOnSpline, {"q", "sp"})};
        const SolveResult r = solve(t);
        CHECK(r.status == SolveStatus::Solved);
        CHECK_FALSE(r.unsatisfied.has_value());
    }
}

TEST_CASE("satisfied: a solution is measured again; what it does not meet is named and never answered as solved") {
    // unsatisfiedBy on given geometry: everything met; an angle 0.3 degrees off; a perpendicular on a line without length (no direction).
    Sketch s = corner(90.0, false);
    s.constraints.push_back(con("pp", T::Perpendicular, {"la", "lb"}));
    CHECK_FALSE(unsatisfiedBy(s).has_value());
    s.constraints[0].value = deg(89.7);
    std::optional<Unsatisfied> u = unsatisfiedBy(s);
    REQUIRE(u.has_value());
    CHECK(u->constraints == Ids{"ang"});
    CHECK(u->worst == "ang");
    CHECK(u->residual == doctest::Approx(deg(0.3)).epsilon(1e-9));
    s.points[1] = {"pa", 0, 0};
    s.constraints = {con("pp", T::Perpendicular, {"la", "lb"})};
    u = unsatisfiedBy(s);
    REQUIRE(u.has_value());
    CHECK(u->constraints == Ids{"pp"});
    CHECK(u->residual == 1.0);
    // Only an internal equation of a curve (an arc end off its circle): nothing to name.
    Sketch arc;
    arc.points = {{"m", 0, 0}, {"a0", 10, 0}, {"a1", 0, 10.5}};
    arc.arcs = {{"arc", "m", "a0", "a1", 10.0}};
    u = unsatisfiedBy(arc);
    REQUIRE(u.has_value());
    CHECK(u->constraints.empty());
    CHECK(u->worst == "arc arc");

    // solve(): a perpendicular on a line without length is never solved (it keeps planegcs' product, which has no scale there; planegcs or
    // the measuring refuses it), geometry as sent.
    Sketch z = corner(89.7, false);
    z.points[1] = {"pa", 0, 0};
    z.constraints = {con("pp", T::Perpendicular, {"la", "lb"})};
    const SolveResult r = solve(z);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"pp"});
    CHECK(r.geometry.point("pb")->x == z.point("pb")->x);

    // The problem the app gets for a solution that does not meet constraints: sketch_conflicting naming them; only an internal equation:
    // sketch_unsolvable.
    SolveResult fake;
    fake.status = SolveStatus::Conflicting;
    fake.conflicting = {"pp"};
    fake.unsatisfied = Unsatisfied{{"pp"}, "pp", 0.005};
    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(fake);
    REQUIRE(problem.has_value());
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchConflicting));
    REQUIRE(problem->refs.has_value());
    CHECK(*problem->refs == Ids{"pp"});
    fake.unsatisfied = Unsatisfied{{}, "arc arc", 0.5};
    fake.status = SolveStatus::Failed;
    CHECK(hc::features::solveProblem(fake)->code == std::string(hc::protocol::problem::kSketchUnsolvable));
}

namespace {

// A line of about 10 mm, slightly tilted, from a to b.
Sketch tiltedLine() {
    Sketch s;
    s.points = {{"a", 0, 0}, {"b", 10, 1}};
    s.lines = {{"l", "a", "b"}};
    return s;
}

std::optional<std::string> problemCode(const SolveResult& r) {
    const std::optional<hc::protocol::Problem> p = hc::features::solveProblem(r);
    return p ? std::optional<std::string>(p->code) : std::nullopt;
}

} // namespace

TEST_CASE("collapse: horizontal and vertical on one line shrink it to nothing; that is refused, explained as a conflict, dropped as a proposal") {
    for (const bool hFirst : {true, false}) {
        CAPTURE(hFirst);
        Sketch s = tiltedLine();
        const Constraint first = hFirst ? con("h", T::Horizontal, {"l"}) : con("v", T::Vertical, {"l"});
        const Constraint second = hFirst ? con("v", T::Vertical, {"l"}) : con("h", T::Horizontal, {"l"});
        s.constraints = {first};
        REQUIRE(solve(s).status == SolveStatus::Solved);

        // Added without explain (an edit without explain): never solved; the search for what collapses the line names both as conflicting,
        // nothing is explained, the geometry stays as sent.
        const SolveResult a = withAdded(s, {second}, Way::Add);
        CHECK(a.status == SolveStatus::Conflicting);
        CHECK(a.conflicting == Ids{first.id, second.id});
        CHECK_FALSE(a.collapsed.has_value());
        CHECK_FALSE(a.explained.has_value());
        CHECK(length(a.geometry, "l") == doctest::Approx(std::hypot(10.0, 1.0)));
        CHECK(problemCode(a) == std::string(hc::protocol::problem::kSketchConflicting));
        // Without the search (as the trials of the explain search solve): failed, the line named.
        SolveOptions bare;
        bare.nameCollapse = false;
        Sketch withBoth = s;
        withBoth.constraints.push_back(second);
        const SolveResult b = solve(withBoth, bare);
        CHECK(b.status == SolveStatus::Failed);
        REQUIRE(b.collapsed.has_value());
        CHECK(b.collapsed->curve == "l");
        CHECK(problemCode(b) == std::string(hc::protocol::problem::kSketchUnsolvable));

        // With explain: conflicting, both named, the other one explained.
        const SolveResult e = withAdded(s, {second}, Way::Explain);
        CHECK(e.status == SolveStatus::Conflicting);
        CHECK(e.conflicting == Ids{first.id, second.id});
        REQUIRE(e.explained.has_value());
        CHECK(*e.explained == Ids{first.id});
        CHECK_FALSE(e.collapsed.has_value());
        CHECK(problemCode(e) == std::string(hc::protocol::problem::kSketchConflicting));
        CHECK(length(e.geometry, "l") == doctest::Approx(std::hypot(10.0, 1.0)));

        // As a proposal it is dropped; the first one stays and holds.
        const SolveResult p = withAdded(s, {second}, Way::Propose);
        CHECK(p.status == SolveStatus::Solved);
        CHECK(p.dropped == Ids{second.id});
        // The first one turns the line along its axis (turnedStart) and keeps its length.
        CHECK(std::abs(length(p.geometry, "l") - std::hypot(10.0, 1.0)) <= 1e-6);
    }
    // Both at once in a document that already holds them, solved as a rebuild solves it (no diagnosis, no explain): never solved, both
    // named; the problem of the sketch step is sketch_conflicting with both as its references.
    Sketch both = tiltedLine();
    both.constraints = {con("h", T::Horizontal, {"l"}), con("v", T::Vertical, {"l"})};
    SolveOptions rebuild;
    rebuild.diagnose = false;
    const SolveResult r = solve(both, rebuild);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"h", "v"});
    CHECK_FALSE(r.collapsed.has_value());
    const std::optional<hc::protocol::Problem> problem = hc::features::solveProblem(r);
    REQUIRE(problem.has_value());
    CHECK(problem->code == std::string(hc::protocol::problem::kSketchConflicting));
    REQUIRE(problem->refs.has_value());
    CHECK(*problem->refs == Ids{"h", "v"});
}

TEST_CASE("collapse without explain: only the constraints that collapse the curve are named, not the rest of its group") {
    // A rectangle of four lines with a fixed corner, horizontal and vertical sides and both lengths (fully determined), plus a free line
    // hanging off a corner; then a horizontal and a vertical on that line. The rest of the group stays out of the answer, a line of
    // another group too.
    Sketch s;
    s.points = {{"q0", 0, 0}, {"q1", 20, 0}, {"q2", 20, 10}, {"q3", 0, 10}, {"t", 26, 14}, {"o1", 50, 50}, {"o2", 60, 52}};
    s.lines = {{"m0", "q0", "q1"}, {"m1", "q1", "q2"}, {"m2", "q2", "q3"}, {"m3", "q3", "q0"}, {"k", "q2", "t"}, {"o", "o1", "o2"}};
    s.constraints = {con("fix", T::Fix, {"q0"}),           con("h0", T::Horizontal, {"m0"}), con("v1", T::Vertical, {"m1"}),
                     con("h2", T::Horizontal, {"m2"}),     con("v3", T::Vertical, {"m3"}),   con("w", T::Distance, {"m0"}, 20.0),
                     con("hgt", T::Distance, {"m1"}, 10.0), con("ho", T::Horizontal, {"o"}), con("kh", T::Horizontal, {"k"}),
                     con("kv", T::Vertical, {"k"})};
    for (const bool diagnose : {true, false}) {
        CAPTURE(diagnose);
        SolveOptions o;
        o.diagnose = diagnose;
        const SolveResult r = solve(s, o);
        CHECK(r.status == SolveStatus::Conflicting);
        CHECK(r.conflicting == Ids{"kh", "kv"});
        CHECK_FALSE(r.collapsed.has_value());
        CHECK(r.geometry.point("t")->x == 26.0);
    }
}

TEST_CASE("collapse without explain: a single constraint against the shape of a curve, or a line shrunk only by its start, names nothing") {
    // A coincidence of both ends of one line: one constraint, so it contradicts the line itself, not another constraint; the line is named.
    Sketch line = tiltedLine();
    line.constraints = {con("cc", T::Coincident, {"a", "b"})};
    SolveResult r = solve(line);
    CHECK(r.status == SolveStatus::Failed);
    REQUIRE(r.collapsed.has_value());
    CHECK(r.collapsed->curve == "l");
    CHECK(r.conflicting.empty());

    // A vertical on a line that lies exactly horizontal without any horizontal constraint: from the input the vertical alone moves only the
    // x coordinates and would shrink the line; the solve from the turned start (turnedStart) stands it upright, so it is solved and
    // nothing is named.
    Sketch flat;
    flat.points = {{"a", 0, 0}, {"b", 10, 0}};
    flat.lines = {{"l", "a", "b"}};
    flat.constraints = {con("v", T::Vertical, {"l"})};
    r = solve(flat);
    CHECK(r.status == SolveStatus::Solved);
    CHECK_FALSE(r.collapsed.has_value());
    CHECK(r.conflicting.empty());
    CHECK(length(r.geometry, "l") == doctest::Approx(10.0));
}

namespace {

// The tilted line after the first constraint was solved: exactly horizontal (or vertical), as the application keeps it.
Sketch solvedLine(const Constraint& first) {
    Sketch s = tiltedLine();
    s.constraints = {first};
    const SolveResult r = solve(s);
    REQUIRE(r.status == SolveStatus::Solved);
    return r.geometry;
}

} // namespace

TEST_CASE("collapse: the second of horizontal and vertical on a line the first one already solved is explained as a conflict with the first") {
    // The line the application sends is the solution of the first constraint, so it lies exactly along an axis. The second constraint
    // alone, solved from there, shrinks the line to nothing as well (its row moves only the coordinates across the line), so the search
    // must not take that start as proof that the second one fails on its own.
    for (const bool hFirst : {true, false}) {
        CAPTURE(hFirst);
        const Constraint first = hFirst ? con("h", T::Horizontal, {"l"}) : con("v", T::Vertical, {"l"});
        const Constraint second = hFirst ? con("v", T::Vertical, {"l"}) : con("h", T::Horizontal, {"l"});
        const Sketch s = solvedLine(first);
        const double drawn = length(s, "l");
        REQUIRE(drawn > 0.9);

        // Without explain the search for what collapses the line names both (the second alone, from a turned start, solves).
        const SolveResult a = withAdded(s, {second}, Way::Add);
        CHECK(a.status == SolveStatus::Conflicting);
        CHECK(a.conflicting == Ids{first.id, second.id});
        CHECK_FALSE(a.collapsed.has_value());
        CHECK_FALSE(a.explained.has_value());

        const SolveResult e = withAdded(s, {second}, Way::Explain);
        CHECK(e.status == SolveStatus::Conflicting);
        CHECK(e.conflicting == Ids{first.id, second.id});
        REQUIRE(e.explained.has_value());
        CHECK(*e.explained == Ids{first.id});
        CHECK_FALSE(e.collapsed.has_value());
        CHECK(problemCode(e) == std::string(hc::protocol::problem::kSketchConflicting));
        CHECK(length(e.geometry, "l") == doctest::Approx(drawn));

        // Without the first constraint the second one alone turns the line that lies exactly across it along its axis and keeps its
        // length (turnedStart); nothing is explained.
        Sketch free = s;
        free.constraints.clear();
        const SolveResult alone = withAdded(free, {second}, Way::Explain);
        CHECK(alone.status == SolveStatus::Solved);
        CHECK_FALSE(alone.collapsed.has_value());
        CHECK_FALSE(alone.explained.has_value());
        CHECK(std::abs(length(alone.geometry, "l") - drawn) <= 1e-6);
    }
}

namespace {

class CaptureOutput : public hc::Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>*) override { replies.push_back(hc::Json::parse(header)); }
    std::vector<hc::Json> replies;
};

// An engine driven through its message interface, as the application drives it.
class Client {
public:
    Client() : engine_(out_, hc::EngineOptions{}) {
        call(hc::Json{{"type", "hello"}, {"protocol", hc::protocol::kVersion}, {"protocolId", hc::protocol::kProtocolId}, {"client", "unit test"}});
    }
    hc::Json call(hc::Json msg) {
        msg["id"] = ++id_;
        engine_.receive(msg.dump(), {});
        while (engine_.runNext(false)) {
        }
        REQUIRE_FALSE(out_.replies.empty());
        return out_.replies.back();
    }

private:
    CaptureOutput out_;
    hc::Engine engine_;
    std::int64_t id_ = 0;
};

hc::Json protocolConstraint(const std::string& id, const std::string& kind) { return hc::Json{{"id", id}, {"kind", kind}, {"refs", {"l1"}}}; }

} // namespace

TEST_CASE("collapse through sketch.solve: Horizontal, then Vertical with explain, as the sketch editor sends them, answer conflicting and name the first") {
    // The sketch editor's way (sketch-editor.ts, addConstraint): the free line drawn from (-250, -40) to (-160, -10) gets the first
    // constraint and is solved; the solved points are kept; the second constraint is added and the sketch is solved with explain naming
    // it, diagnose and profiles on. Every combination of diagnose and profiles answers the same.
    const hc::Json plane{{"kind", "originPlane"}, {"plane", "xy"}};
    for (const bool hFirst : {true, false}) {
        CAPTURE(hFirst);
        const std::string firstKind = hFirst ? "horizontal" : "vertical";
        const std::string secondKind = hFirst ? "vertical" : "horizontal";
        Client client;
        hc::Json sketch{{"points", hc::Json::array({{{"id", "p1"}, {"x", -250.0}, {"y", -40.0}}, {{"id", "p2"}, {"x", -160.0}, {"y", -10.0}}})},
                        {"lines", hc::Json::array({{{"id", "l1"}, {"p1", "p1"}, {"p2", "p2"}, {"construction", false}}})},
                        {"circles", hc::Json::array()},
                        {"constraints", hc::Json::array({protocolConstraint("k1", firstKind)})}};
        const hc::Json held = client.call(hc::Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", plane}, {"diagnose", true}, {"profiles", true}, {"explain", "k1"}});
        REQUIRE(held["type"] == "sketchSolveResult");
        REQUIRE(held["status"] == "solved");
        for (const hc::Json& p : held["points"])
            for (hc::Json& q : sketch["points"])
                if (q["id"] == p["id"]) {
                    q["x"] = p["x"];
                    q["y"] = p["y"];
                }
        sketch["constraints"].push_back(protocolConstraint("k2", secondKind));

        for (const bool diagnose : {true, false})
            for (const bool profiles : {true, false}) {
                CAPTURE(diagnose);
                CAPTURE(profiles);
                const hc::Json r = client.call(
                    hc::Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", plane}, {"diagnose", diagnose}, {"profiles", profiles}, {"explain", "k2"}});
                REQUIRE(r["type"] == "sketchSolveResult");
                CHECK(r["status"] == "conflicting");
                CHECK(r["conflicting"] == hc::Json::array({"k1", "k2"}));
                REQUIRE(r.contains("explained"));
                CHECK(r["explained"] == hc::Json::array({"k1"}));
                REQUIRE(r.contains("problem"));
                CHECK(r["problem"]["code"] == hc::protocol::problem::kSketchConflicting);
                // Not solved: the points come back as sent.
                CHECK(r["points"] == held["points"]);
            }
        // Without explain (an edit that names nothing): conflicting with both, no explained, the problem names both.
        const hc::Json r = client.call(hc::Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", plane}, {"diagnose", true}, {"profiles", true}});
        REQUIRE(r["type"] == "sketchSolveResult");
        CHECK(r["status"] == "conflicting");
        CHECK(r["conflicting"] == hc::Json::array({"k1", "k2"}));
        CHECK_FALSE(r.contains("explained"));
        REQUIRE(r.contains("problem"));
        CHECK(r["problem"]["code"] == hc::protocol::problem::kSketchConflicting);
        CHECK(r["problem"]["refs"] == hc::Json::array({"k1", "k2"}));
        CHECK(r["points"] == held["points"]);
    }
}

TEST_CASE("explain through sketch.solve: a redundancy only the solved geometry shows comes with status solved and explained") {
    // Two lines from a shared corner drawn at about 3 and 93 degrees, a horizontal on the first and a vertical on the second (not solved
    // yet), then a perpendicular between them with explain: solved, the perpendicular redundant at the solution, explained names the two.
    const hc::Json plane{{"kind", "originPlane"}, {"plane", "xy"}};
    Client client;
    const auto geometric = [](const std::string& id, const std::string& kind, hc::Json refs) { return hc::Json{{"id", id}, {"kind", kind}, {"refs", std::move(refs)}}; };
    const hc::Json sketch{{"points", hc::Json::array({{{"id", "q0"}, {"x", 0.0}, {"y", 0.0}}, {{"id", "q1"}, {"x", 20.0}, {"y", 1.0}}, {{"id", "q2"}, {"x", 19.5}, {"y", 11.0}}})},
                          {"lines", hc::Json::array({{{"id", "m0"}, {"p1", "q0"}, {"p2", "q1"}, {"construction", false}},
                                                     {{"id", "m1"}, {"p1", "q1"}, {"p2", "q2"}, {"construction", false}}})},
                          {"circles", hc::Json::array()},
                          {"constraints", hc::Json::array({geometric("h0", "horizontal", {"m0"}), geometric("v1", "vertical", {"m1"}),
                                                           geometric("pp", "perpendicular", {"m0", "m1"})})}};
    const hc::Json r = client.call(hc::Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", plane}, {"diagnose", true}, {"profiles", false}, {"explain", "pp"}});
    REQUIRE(r["type"] == "sketchSolveResult");
    CHECK(r["status"] == "solved");
    REQUIRE(r.contains("explained"));
    CHECK(r["explained"] == hc::Json::array({"h0", "v1"}));
}

TEST_CASE("collapse: a coincidence of both ends of one line, a point of a circle onto its centre, the ends of an arc onto each other") {
    // The document reader takes a coincident constraint between the two end points of one line (they are different points); only the
    // solution shows that the line is gone. Alone it contradicts nothing of the user's, so explain names nothing and the line is named.
    Sketch line = tiltedLine();
    for (const Way way : {Way::Add, Way::Explain}) {
        const SolveResult r = withAdded(line, {con("cc", T::Coincident, {"a", "b"})}, way);
        CHECK(r.status == SolveStatus::Failed);
        REQUIRE(r.collapsed.has_value());
        CHECK(r.collapsed->curve == "l");
        CHECK(problemCode(r) == std::string(hc::protocol::problem::kSketchUnsolvable));
    }
    const SolveResult pl = withAdded(line, {con("cc", T::Coincident, {"a", "b"})}, Way::Propose);
    CHECK(pl.status == SolveStatus::Solved);
    CHECK(pl.dropped == Ids{"cc"});

    // A circle with a point on it; that point made coincident with the centre takes the radius to 0.
    Sketch circle;
    circle.points = {{"m", 0, 0}, {"q", 5, 0}};
    circle.circles = {{"c", "m", 5.0}};
    circle.constraints = {con("on", T::PointOnCircle, {"q", "c"})};
    REQUIRE(solve(circle).status == SolveStatus::Solved);
    const SolveResult ca = withAdded(circle, {con("cq", T::Coincident, {"q", "m"})}, Way::Add);
    CHECK(ca.status == SolveStatus::Failed);
    // planegcs finds no solution here (the row of a point on a circle has no direction at the centre), or one with the radius at 0.
    CHECK_FALSE(ca.unsatisfied.has_value());
    CHECK(ca.geometry.circle("c")->radius == 5.0);
    const SolveResult ce = withAdded(circle, {con("cq", T::Coincident, {"q", "m"})}, Way::Explain);
    CHECK(ce.status == SolveStatus::Conflicting);
    CHECK(ce.conflicting == Ids{"on", "cq"});
    REQUIRE(ce.explained.has_value());
    CHECK(*ce.explained == Ids{"on"});
    CHECK(problemCode(ce) == std::string(hc::protocol::problem::kSketchConflicting));
    const SolveResult cp = withAdded(circle, {con("cq", T::Coincident, {"q", "m"})}, Way::Propose);
    CHECK(cp.status == SolveStatus::Solved);
    CHECK(cp.dropped == Ids{"cq"});
    // With a radius dimension as well, the point on the centre is never solved either.
    circle.constraints.push_back(con("r", T::Radius, {"c"}, 5.0));
    REQUIRE(solve(circle).status == SolveStatus::Solved);
    const SolveResult cr = withAdded(circle, {con("cq", T::Coincident, {"q", "m"})}, Way::Explain);
    CHECK(cr.status != SolveStatus::Solved);
    CHECK(cr.geometry.circle("c")->radius == 5.0);

    // An arc whose two ends are made coincident has no opening left.
    Sketch arc;
    arc.points = {{"m", 0, 0}, {"s", 5, 0}, {"e", 0, 5}};
    arc.arcs = {{"k", "m", "s", "e", 5.0}};
    const SolveResult ka = withAdded(arc, {con("se", T::Coincident, {"s", "e"})}, Way::Add);
    CHECK(ka.status != SolveStatus::Solved);
    CHECK(ka.geometry.point("e")->y == 5.0);
}

TEST_CASE("collapse: a drag that would shrink a line to nothing is refused as a whole; one that keeps a little of it is not") {
    Sketch s;
    s.points = {{"a", 0, 0}, {"b", 10, 0}, {"c", 10, 10}};
    s.lines = {{"l", "a", "b"}, {"m", "b", "c"}};
    s.constraints = {con("fa", T::Fix, {"a"}), con("h", T::Horizontal, {"l"}), con("v", T::Vertical, {"m"})};
    REQUIRE(solve(s).status == SolveStatus::Solved);
    SolveOptions onto;
    onto.drag = {{"b", 0, 0}};
    const SolveResult r = solve(s, onto);
    CHECK(r.status == SolveStatus::Failed);
    REQUIRE(r.collapsed.has_value());
    CHECK(r.collapsed->curve == "l");
    REQUIRE(r.drag.has_value());
    CHECK_FALSE(r.drag->complete);
    CHECK(r.drag->steps == 0);
    CHECK(r.geometry.point("b")->x == 10.0);

    SolveOptions near;
    near.drag = {{"b", 0.5, 0}};
    const SolveResult n = solve(s, near);
    CHECK(n.status == SolveStatus::Solved);
    CHECK_FALSE(n.collapsed.has_value());
    REQUIRE(n.drag.has_value());
    CHECK(n.drag->complete);
    CHECK(n.geometry.point("b")->x == doctest::Approx(0.5).epsilon(1e-9));
}

TEST_CASE("collapse: what stays legitimate - a corner of H and V, a very short dimensioned line or circle, a line without length as sent") {
    // Horizontal and vertical on two lines of one corner.
    Sketch corner2;
    corner2.points = {{"a", 0, 0}, {"b", 10, 1}, {"c", 9, 11}};
    corner2.lines = {{"l", "a", "b"}, {"m", "b", "c"}};
    const SolveResult hv = withAdded(corner2, {con("h", T::Horizontal, {"l"}), con("v", T::Vertical, {"m"})}, Way::Explain);
    CHECK(hv.status == SolveStatus::Solved);
    CHECK_FALSE(hv.collapsed.has_value());

    // A line dimensioned to 1 micrometre and a circle of radius 1 micrometre: above the tolerance, kept.
    Sketch tiny = tiltedLine();
    tiny.points.push_back({"m", 20, 0});
    tiny.circles = {{"c", "m", 1.0}};
    tiny.constraints = {con("d", T::Distance, {"l"}, 1e-3), con("r", T::Radius, {"c"}, 1e-3)};
    const SolveResult t = solve(tiny);
    CHECK(t.status == SolveStatus::Solved);
    CHECK_FALSE(t.collapsed.has_value());
    CHECK(length(t.geometry, "l") == doctest::Approx(1e-3).epsilon(1e-6));

    // A line that has no length in the input already (two points at one place) is not collapsed by solving.
    Sketch zero;
    zero.points = {{"a", 3, 4}, {"b", 3, 4}};
    zero.lines = {{"l", "a", "b"}};
    zero.constraints = {con("h", T::Horizontal, {"l"})};
    const SolveResult z = solve(zero);
    CHECK(z.status == SolveStatus::Solved);
    CHECK_FALSE(z.collapsed.has_value());

    // collapsedCurve on its own: compares the solution with the input.
    Sketch before = tiltedLine(), after = tiltedLine();
    after.points[1] = {"b", 0, 1e-7};
    CHECK(collapsedCurve(before, after).has_value());
    after.points[1] = {"b", 0, 2e-6};
    CHECK_FALSE(collapsedCurve(before, after).has_value());
}

TEST_CASE("collapse: splines, conics and texts are judged like the other curves") {
    // collapsedCurve on given geometry. A control point spline whose three poles all met in one point.
    Sketch in;
    in.points = {{"p0", 0, 0}, {"p1", 10, 5}, {"p2", 20, 0}};
    in.splines = {bezier("sp", {"p0", "p1", "p2"})};
    Sketch out = in;
    for (Point& p : out.points) p.x = p.y = 3.0;
    std::optional<Collapsed> k = collapsedCurve(in, out);
    REQUIRE(k.has_value());
    CHECK(k->curve == "sp");
    CHECK(k->how == "the spline sp to a point (all its points meet)");
    // Only its two ends met: an open spline that became a loop, not nothing.
    out = in;
    out.points[2] = {"p2", 0, 0};
    CHECK_FALSE(collapsedCurve(in, out).has_value());
    // Drawn as a point already: left alone.
    CHECK_FALSE(collapsedCurve(out, out).has_value());

    // A fit point spline: its poles and fit points, all in one point.
    Sketch fit;
    fit.points = {{"P0", 0, 0}, {"P1", 4, 6}, {"P2", 10, 7}, {"P3", 16, 6}, {"P4", 20, 0}, {"f1", 10, 5}};
    Spline sp;
    sp.id = "n";
    sp.degree = 3;
    sp.poles = {"P0", "P1", "P2", "P3", "P4"};
    sp.knots = {0, 10, 20};
    sp.mults = {4, 1, 4};
    sp.fit = {{"P0", 0}, {"f1", 1}, {"P4", 2}};
    fit.splines = {sp};
    Sketch fitOut = fit;
    for (Point& p : fitOut.points) p.x = p.y = -4.0;
    k = collapsedCurve(fit, fitOut);
    REQUIRE(k.has_value());
    CHECK(k->curve == "n");
    // One fit point still apart: not collapsed.
    for (Point& p : fitOut.points)
        if (p.id == "f1") p.x = 6.0;
    CHECK_FALSE(collapsedCurve(fit, fitOut).has_value());

    // A conic whose ends met (no chord left), with its apex still apart.
    Sketch conic;
    conic.points = {{"s", 0, 0}, {"a", 10, 10}, {"e", 20, 0}};
    conic.conics = {{"co", "s", "a", "e", 0.5}};
    Sketch conicOut = conic;
    conicOut.points[2] = {"e", 0, 0};
    k = collapsedCurve(conic, conicOut);
    REQUIRE(k.has_value());
    CHECK(k->curve == "co");
    CHECK(k->how == "the conic co to nothing (its ends meet)");

    // A text whose anchor and direction point met.
    Sketch text;
    text.points = {{"ta", 0, 0}, {"td", 30, 0}};
    Text t;
    t.id = "tx";
    t.anchor = "ta";
    t.direction = "td";
    t.advance = 30.0;
    text.texts = {t};
    Sketch textOut = text;
    textOut.points[1] = {"td", 0, 0};
    k = collapsedCurve(text, textOut);
    REQUIRE(k.has_value());
    CHECK(k->curve == "tx");
    CHECK(k->how == "the text tx to a point (its anchor and direction point meet)");
}

TEST_CASE("collapse: a spline pulled into one point and a conic whose ends are joined are refused through solve()") {
    // A quadratic Bezier spline; its first and middle pole joined, then its middle and last pole: all three in one point. Each coincidence
    // alone leaves a curve; both together are named as conflicting (without the search: failed, the spline named).
    Sketch s;
    s.points = {{"p0", 0, 0}, {"p1", 10, 8}, {"p2", 20, 0}};
    s.splines = {bezier("sp", {"p0", "p1", "p2"})};
    s.constraints = {con("c01", T::Coincident, {"p0", "p1"}), con("c12", T::Coincident, {"p1", "p2"})};
    SolveOptions bare;
    bare.nameCollapse = false;
    SolveResult r = solve(s, bare);
    CHECK(r.status == SolveStatus::Failed);
    REQUIRE(r.collapsed.has_value());
    CHECK(r.collapsed->curve == "sp");
    CHECK(problemCode(r) == std::string(hc::protocol::problem::kSketchUnsolvable));
    CHECK(r.geometry.point("p1")->y == 8.0);
    r = solve(s);
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"c01", "c12"});
    CHECK(problemCode(r) == std::string(hc::protocol::problem::kSketchConflicting));
    for (const Way way : {Way::Add, Way::Explain}) {
        Sketch one = s;
        one.constraints = {s.constraints[0]};
        const SolveResult w = withAdded(one, {s.constraints[1]}, way);
        CHECK(w.status == SolveStatus::Conflicting);
        CHECK(w.conflicting == Ids{"c01", "c12"});
        if (way == Way::Explain) {
            REQUIRE(w.explained.has_value());
            CHECK(*w.explained == Ids{"c01"});
        }
    }
    Sketch one = s;
    one.constraints = {s.constraints[0]};
    CHECK(solve(one).status == SolveStatus::Solved);

    // A conic whose start and end are joined: one constraint against the shape of the conic, so it is failed with the conic named.
    Sketch c;
    c.points = {{"s", 0, 0}, {"a", 10, 10}, {"e", 20, 0}};
    c.conics = {{"co", "s", "a", "e", 0.5}};
    c.constraints = {con("se", T::Coincident, {"s", "e"})};
    r = solve(c);
    CHECK(r.status == SolveStatus::Failed);
    REQUIRE(r.collapsed.has_value());
    CHECK(r.collapsed->curve == "co");
    CHECK(r.geometry.point("e")->x == 20.0);
}

namespace {

// Direction of a line in degrees against +u.
double direction(const Sketch& g, const std::string& line) {
    const Line* l = g.line(line);
    return std::atan2(g.point(l->p2)->y - g.point(l->p1)->y, g.point(l->p2)->x - g.point(l->p1)->x) * 180.0 / std::numbers::pi;
}

} // namespace

TEST_CASE("perpendicular: a line lying exactly or nearly horizontal turns upright and keeps its length") {
    // A perpendicular is an angle row (lockedLineAngle), never planegcs' product of the directions: the line turns instead of its x
    // coordinates being pulled together until it has no length left.
    for (const bool axisFirst : {false, true}) {
        CAPTURE(axisFirst);
        Sketch s;
        s.points = {{"p1", 0, 0}, {"p2", 10, 0}};
        s.lines = {{"l", "p1", "p2"}};
        s.constraints = {axisFirst ? con("pp", T::Perpendicular, {"@axisU", "l"}) : con("pp", T::Perpendicular, {"l", "@axisU"})};
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        CHECK_FALSE(r.collapsed.has_value());
        MESSAGE("exactly horizontal, axis " << (axisFirst ? "first" : "second") << ": length " << length(r.geometry, "l") << ", direction "
                                            << direction(r.geometry, "l"));
        CHECK(length(r.geometry, "l") == doctest::Approx(10.0).epsilon(1e-7));
        CHECK(std::abs(length(r.geometry, "l") - 10.0) <= 1e-6);
        CHECK(std::abs(r.geometry.point("p2")->x - r.geometry.point("p1")->x) < 1e-9);
        // The locked angle: from the axis to the line +90 degrees (axis first), from the line to the axis +90 degrees (line first).
        CHECK(direction(r.geometry, "l") == doctest::Approx(axisFirst ? 90.0 : -90.0).epsilon(1e-9));
        CHECK_FALSE(unsatisfiedBy(r.geometry).has_value());
    }

    // 0.3 degrees off horizontal, perpendicular to another line: a fixed horizontal one, and a free one that lies exactly horizontal.
    for (const bool otherFixed : {true, false}) {
        CAPTURE(otherFixed);
        Sketch s;
        s.points = {{"a1", 0, 0}, {"a2", 10 * std::cos(deg(0.3)), 10 * std::sin(deg(0.3))}, {"b1", 0, -5}, {"b2", 10, -5}};
        s.lines = {{"la", "a1", "a2"}, {"lb", "b1", "b2"}};
        s.constraints = {con("pp", T::Perpendicular, {"la", "lb"})};
        if (otherFixed) s.constraints.push_back(con("fb", T::Fix, {"lb"}));
        const SolveResult r = solve(s);
        REQUIRE(r.status == SolveStatus::Solved);
        MESSAGE("0.3 degrees off, other line " << (otherFixed ? "fixed" : "free") << ": length la " << length(r.geometry, "la") << ", lb "
                                               << length(r.geometry, "lb") << ", angle " << direction(r.geometry, "lb") - direction(r.geometry, "la"));
        CHECK(std::abs(length(r.geometry, "la") - 10.0) <= 1e-6);
        CHECK(std::abs(length(r.geometry, "lb") - 10.0) <= 1e-6);
        // la was drawn 0.3 degrees above lb's direction, so the locked angle from la to lb is -90 degrees.
        double turn = direction(r.geometry, "lb") - direction(r.geometry, "la");
        while (turn > 180.0) turn -= 360.0;
        while (turn <= -180.0) turn += 360.0;
        CHECK(turn == doctest::Approx(-90.0).epsilon(1e-9));
        if (otherFixed) {
            CHECK(direction(r.geometry, "lb") == 0.0);
            CHECK(std::abs(r.geometry.point("a2")->x - r.geometry.point("a1")->x) < 1e-9);
        }
        CHECK_FALSE(unsatisfiedBy(r.geometry).has_value());
    }
}

namespace {

// One free line from (x1, y1) to (x2, y2) under a single horizontal or vertical.
Sketch lineWith(double x1, double y1, double x2, double y2, T axis) {
    Sketch s;
    s.points = {{"p1", x1, y1}, {"p2", x2, y2}};
    s.lines = {{"l", "p1", "p2"}};
    s.constraints = {con("k", axis, {"l"})};
    return s;
}

// The angle (degrees) a line makes with the axis of a horizontal (0 = along u) or vertical (0 = along v), wrapped into [0, 180).
double offAxis(const Sketch& g, const std::string& line, T axis) {
    double d = direction(g, line) - (axis == T::Vertical ? 90.0 : 0.0);
    while (d < 0.0) d += 180.0;
    while (d >= 180.0) d -= 180.0;
    return std::min(d, 180.0 - d);
}

} // namespace

TEST_CASE("horizontal and vertical: a line lying exactly or nearly across the axis turns along it and keeps its length") {
    // planegcs' rows move only one coordinate of each end (a vertical: x), so from the input a vertical on a line lying horizontal pulls its
    // ends onto one point and the line was refused as collapsed. The solve from the turned start (turnedStart) turns it instead.
    struct Case {
        const char* name;
        T axis;
        double angleDeg;  // direction of the drawn line against +u
        double expected;  // direction of the solved line against +u
    };
    const double r = 10.0;
    const Case cases[] = {
        {"vertical on exactly horizontal", T::Vertical, 0.0, 90.0},       // exactly across: the second end goes to +v
        {"vertical on exactly horizontal, drawn backwards", T::Vertical, 180.0, 90.0},  // the second end goes to +v here too
        {"vertical 0.3 degrees above horizontal", T::Vertical, 0.3, 90.0},
        {"vertical 0.3 degrees below horizontal", T::Vertical, -0.3, -90.0},
        {"vertical 5.7 degrees off horizontal", T::Vertical, 5.7, 90.0},
        {"vertical 0.3 degrees off vertical", T::Vertical, 89.7, 90.0},
        {"horizontal on exactly vertical", T::Horizontal, 90.0, 0.0},     // exactly across: the second end goes to +u
        {"horizontal on exactly vertical, drawn downwards", T::Horizontal, -90.0, 0.0},
        {"horizontal 0.3 degrees right of vertical", T::Horizontal, 89.7, 0.0},
        {"horizontal 0.3 degrees left of vertical", T::Horizontal, 90.3, 180.0},
        {"horizontal 0.3 degrees off horizontal", T::Horizontal, 179.7, 180.0},
    };
    for (const Case& c : cases) {
        const std::string name = c.name;
        CAPTURE(name);
        const double a = deg(c.angleDeg);
        // Drawn about (3, 4), so a turn about the middle shows in both coordinates.
        const Sketch s = lineWith(3.0 - 0.5 * r * std::cos(a), 4.0 - 0.5 * r * std::sin(a), 3.0 + 0.5 * r * std::cos(a), 4.0 + 0.5 * r * std::sin(a), c.axis);
        const SolveResult res = solve(s);
        std::ostringstream report;
        report << std::setprecision(12) << name << ": status " << nameOf(res.status) << (res.collapsed ? " (collapsed)" : "") << ", length " << length(res.geometry, "l")
               << ", direction " << direction(res.geometry, "l");
        MESSAGE(report.str());
        CHECK(res.status == SolveStatus::Solved);
        CHECK_FALSE(res.collapsed.has_value());
        CHECK(res.conflicting.empty());
        CHECK(std::abs(length(res.geometry, "l") - r) <= 1e-6);
        CHECK(offAxis(res.geometry, "l", c.axis) < 1e-7);
        double d = direction(res.geometry, "l") - c.expected;
        while (d > 180.0) d -= 360.0;
        while (d <= -180.0) d += 360.0;
        CHECK(std::abs(d) < 1e-6);
        // A free line turns about its middle.
        const Point* p1 = res.geometry.point("p1");
        const Point* p2 = res.geometry.point("p2");
        CHECK(0.5 * (p1->x + p2->x) == doctest::Approx(3.0).epsilon(1e-9));
        CHECK(0.5 * (p1->y + p2->y) == doctest::Approx(4.0).epsilon(1e-9));
        CHECK_FALSE(unsatisfiedBy(res.geometry).has_value());
        // The same with explain naming the constraint (as the sketch editor adds it): solved, nothing explained.
        SolveOptions o;
        o.explain = "k";
        const SolveResult e = solve(s, o);
        CHECK(e.status == SolveStatus::Solved);
        CHECK_FALSE(e.explained.has_value());
        CHECK(std::abs(length(e.geometry, "l") - r) <= 1e-6);
    }
}

TEST_CASE("horizontal and vertical: the turn keeps the end a chain goes on from, or the held end, in place") {
    // A chain a - b - c: m lies horizontal under a horizontal, k goes on from b nearly horizontal and gets a vertical. b stays, c swings up.
    for (const bool shared : {true, false}) {
        CAPTURE(shared);
        Sketch s;
        s.points = {{"a", 0, 0}, {"b", 10, 0}, {"c", 20, 0.05}};
        if (!shared) s.points.push_back({"b2", 10, 0});
        s.lines = {{"m", "a", "b"}, {"k", shared ? "b" : "b2", "c"}};
        s.constraints = {con("h", T::Horizontal, {"m"}), con("v", T::Vertical, {"k"})};
        if (!shared) s.constraints.push_back(con("cc", T::Coincident, {"b", "b2"}));
        const double drawn = length(s, "k");
        const SolveResult res = solve(s);
        std::ostringstream report;
        report << std::setprecision(12) << (shared ? "chain, shared point" : "chain, coincident") << ": status " << nameOf(res.status) << ", length k "
               << length(res.geometry, "k") << ", c at (" << res.geometry.point("c")->x << ", " << res.geometry.point("c")->y << ")";
        MESSAGE(report.str());
        REQUIRE(res.status == SolveStatus::Solved);
        CHECK(std::abs(length(res.geometry, "k") - drawn) <= 1e-6);
        CHECK(std::abs(length(res.geometry, "m") - 10.0) <= 1e-6);
        CHECK(res.geometry.point("b")->x == doctest::Approx(10.0).epsilon(1e-12));
        CHECK(std::abs(res.geometry.point("b")->y) < 1e-9);
        CHECK(res.geometry.point("c")->x == doctest::Approx(10.0).epsilon(1e-9));
        CHECK(res.geometry.point("c")->y == doctest::Approx(drawn).epsilon(1e-9));
        CHECK_FALSE(unsatisfiedBy(res.geometry).has_value());
    }

    // A line whose first end a fix holds: that end stays, the line stands up from it (exactly across: the free end goes to +v).
    Sketch held = lineWith(5, 5, 15, 5, T::Vertical);
    held.constraints.push_back(con("fx", T::Fix, {"p1"}));
    const SolveResult h = solve(held);
    REQUIRE(h.status == SolveStatus::Solved);
    CHECK(h.geometry.point("p1")->x == 5.0);
    CHECK(h.geometry.point("p1")->y == 5.0);
    CHECK(h.geometry.point("p2")->x == doctest::Approx(5.0).epsilon(1e-9));
    CHECK(h.geometry.point("p2")->y == doctest::Approx(15.0).epsilon(1e-9));
    // Held at its second end: the first end goes to +v.
    Sketch heldEnd = lineWith(5, 5, 15, 5, T::Vertical);
    heldEnd.constraints.push_back(con("fx", T::Fix, {"p2"}));
    const SolveResult he = solve(heldEnd);
    REQUIRE(he.status == SolveStatus::Solved);
    CHECK(he.geometry.point("p2")->x == 15.0);
    CHECK(he.geometry.point("p1")->x == doctest::Approx(15.0).epsilon(1e-9));
    CHECK(he.geometry.point("p1")->y == doctest::Approx(15.0).epsilon(1e-9));
    // Both ends held: the line cannot turn; nothing is solved as if it could.
    Sketch both = lineWith(5, 5, 15, 5, T::Vertical);
    both.constraints.push_back(con("f1", T::Fix, {"p1"}));
    both.constraints.push_back(con("f2", T::Fix, {"p2"}));
    CHECK(solve(both).status != SolveStatus::Solved);
}

TEST_CASE("horizontal and vertical: a line already along its axis is solved as it is; horizontal and vertical together stay a conflict") {
    // As a saved sketch comes back for a rebuild: within kTurnStartRadians nothing is turned, the solution is the input.
    for (const T axis : {T::Horizontal, T::Vertical}) {
        CAPTURE(axis == T::Vertical);
        const Sketch s = axis == T::Horizontal ? lineWith(-7.25, 3.5, 12.5, 3.5, axis) : lineWith(2.0, -4.0, 2.0, 9.75, axis);
        for (const bool diagnose : {true, false}) {
            SolveOptions o;
            o.diagnose = diagnose;
            const SolveResult res = solve(s, o);
            REQUIRE(res.status == SolveStatus::Solved);
            for (const Point& p : s.points) {
                CHECK(res.geometry.point(p.id)->x == p.x);
                CHECK(res.geometry.point(p.id)->y == p.y);
            }
        }
    }

    // Horizontal and vertical on one line lying exactly along either axis, and 0.3 degrees off: conflicting, both named, with and without
    // diagnosis and explain; the geometry stays as sent.
    for (const double angleDeg : {0.0, 90.0, 0.3, 89.7}) {
        CAPTURE(angleDeg);
        const double a = deg(angleDeg);
        Sketch s = lineWith(0, 0, 10 * std::cos(a), 10 * std::sin(a), T::Horizontal);
        s.constraints = {con("h", T::Horizontal, {"l"}), con("v", T::Vertical, {"l"})};
        for (const bool diagnose : {true, false}) {
            CAPTURE(diagnose);
            SolveOptions o;
            o.diagnose = diagnose;
            const SolveResult res = solve(s, o);
            CHECK(res.status == SolveStatus::Conflicting);
            CHECK(res.conflicting == Ids{"h", "v"});
            CHECK_FALSE(res.collapsed.has_value());
            CHECK(res.geometry.point("p2")->x == s.point("p2")->x);
            CHECK(res.geometry.point("p2")->y == s.point("p2")->y);
        }
        SolveOptions o;
        o.explain = "v";
        const SolveResult e = solve(s, o);
        CHECK(e.status == SolveStatus::Conflicting);
        CHECK(e.conflicting == Ids{"h", "v"});
        REQUIRE(e.explained.has_value());
        CHECK(*e.explained == Ids{"h"});
    }
}
