// Block 3 spike, part 1: the four findings of the roadmap (2.2) measured through the engine's own solver (engine/src/sketch, read only).
//   A  an ellipse whose centre and both axis ends are fixed one by one: normal solve and drag steps
//   B  a full circle of two arcs (shared ends, shared centre): degrees of freedom, free and fully determined
//   C  partly redundant constraints: what planegcs says, which status the engine gives
//   D  naming the existing constraints a redundant one repeats: a search by leaving constraints out (diagnosis only), its cost
// Nothing here is product code.
#include "sketch/sketch_solver.hpp"
#include "sketch/sketch_system.hpp"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <functional>
#include <set>
#include <string>
#include <vector>

using namespace hc::sketch;
using T = ConstraintType;
using Clock = std::chrono::steady_clock;

namespace {

std::string list(const std::vector<std::string>& v) {
    std::string s = "[";
    for (std::size_t i = 0; i < v.size(); ++i) s += (i ? "," : "") + v[i];
    return s + "]";
}

void report(const char* what, const SolveResult& r) {
    std::printf("  %-58s status=%-11s dof=%3d conflicting=%s redundant=%s partial=%s", what, nameOf(r.status), r.dof, list(r.conflicting).c_str(),
                list(r.redundant).c_str(), list(r.partiallyRedundant).c_str());
    if (r.drag) std::printf(" drag.steps=%d complete=%d", r.drag->steps, r.drag->complete ? 1 : 0);
    std::printf(" %.2f ms\n", r.timeMs);
}

Constraint con(std::string id, T t, std::vector<std::string> refs, double value = 0.0) {
    Constraint c;
    c.id = std::move(id);
    c.type = t;
    c.refs = std::move(refs);
    c.value = value;
    return c;
}

Sketch ellipseSketch() {
    Sketch s;
    s.points = {{"pc", 1.0, 2.0}, {"pm", 21.0, 2.0}, {"pn", 1.0, 12.0}};
    s.ellipses = {{"e", "pc", "pm", "pn", false}};
    return s;
}

void partA() {
    std::printf("A  ellipse 20/10, centre and both axis ends fixed one by one\n");
    Sketch base = ellipseSketch();
    report("free ellipse", solve(base));
    Sketch three = base;
    three.constraints = {con("fc", T::Fix, {"pc"}), con("fm", T::Fix, {"pm"}), con("fn", T::Fix, {"pn"})};
    report("fix pc, fix pm, fix pn", solve(three));
    for (const char* p : {"pc", "pm", "pn"}) {
        SolveOptions o;
        o.drag = {{p, three.point(p)->x + 3.0, three.point(p)->y + 2.0}};
        report((std::string("  drag ") + p + " by (3, 2)").c_str(), solve(three, o));
    }
    // The same with the minor end not exactly a quarter turn from the major end (as a stored document may hold it after rounding).
    Sketch rounded = three;
    rounded.points[2].x = 1.0 + 1e-7;
    report("fix all three, minor end 1e-7 mm off the quarter turn", solve(rounded));
    {
        SolveOptions o;
        o.drag = {{"pm", 24.0, 4.0}};
        report("  drag pm, minor end 1e-7 off", solve(rounded, o));
    }
    Sketch whole = base;
    whole.constraints = {con("fe", T::Fix, {"e"})};
    report("fix the ellipse as a whole", solve(whole));
    {
        SolveOptions o;
        o.drag = {{"pm", 24.0, 4.0}};
        report("  drag pm", solve(whole, o));
    }
    Sketch two = base;
    two.constraints = {con("fc", T::Fix, {"pc"}), con("fm", T::Fix, {"pm"}), con("rn", T::MinorRadius, {"e"}, 10.0)};
    report("fix pc, fix pm, minor radius 10", solve(two));
}

Sketch twoArcs() {
    Sketch s;
    s.points = {{"pc", 0.0, 0.0}, {"pa", 10.0, 0.0}, {"pb", -10.0, 0.0}};
    Arc a1;
    a1.id = "r1";
    a1.center = "pc";
    a1.start = "pa";
    a1.end = "pb";
    a1.radius = 10.0;
    Arc a2 = a1;
    a2.id = "r2";
    a2.start = "pb";
    a2.end = "pa";
    s.arcs = {a1, a2};
    return s;
}

void partB() {
    std::printf("\nB  full circle of two arcs (shared ends, shared centre); geometric freedom: centre 2, radius 1, two end angles 2 = 5\n");
    Sketch s = twoArcs();
    report("no constraint (expected dof 5)", solve(s));
    Sketch c = s;
    c.constraints = {con("fc", T::Fix, {"pc"})};
    report("fix centre (expected 3)", solve(c));
    c.constraints.push_back(con("rr", T::Radius, {"r1"}, 10.0));
    report("fix centre, radius 10 (expected 2)", solve(c));
    c.constraints.push_back(con("fa", T::Fix, {"pa"}));
    report("+ fix pa (expected 1)", solve(c));
    Sketch full = c;
    // pb on the u axis: a point on the axis line fixes its angle (two solutions, the start picks one).
    full.constraints.push_back(con("ob", T::PointOnLine, {"pb", "@axisU"}));
    report("+ pb on the u axis (expected 0)", solve(full));
    Sketch fixedAll = s;
    fixedAll.constraints = {con("fc", T::Fix, {"pc"}), con("fa", T::Fix, {"pa"}), con("fb", T::Fix, {"pb"})};
    report("fix pc, pa, pb (expected 0)", solve(fixedAll));
    // One arc alone with the same constraints, for comparison.
    Sketch one = s;
    one.arcs.pop_back();
    one.constraints = {con("fc", T::Fix, {"pc"}), con("fa", T::Fix, {"pa"}), con("fb", T::Fix, {"pb"})};
    report("one arc only, fix pc, pa, pb (expected 0)", solve(one));
    // Two arcs that share only the centre and one end (an open chain): nothing repeats.
    Sketch open = s;
    open.points.push_back({"pd", 0.0, -10.0});
    open.arcs[1].end = "pd";
    open.constraints = {con("fc", T::Fix, {"pc"}), con("fa", T::Fix, {"pa"}), con("fb", T::Fix, {"pb"}), con("fd", T::Fix, {"pd"})};
    report("arcs pa->pb, pb->pd, all fixed (expected 0)", solve(open));
    // Fully determined without any fix of an end: centre fixed, radius, both ends on the u axis.
    Sketch axis = s;
    axis.constraints = {con("fc", T::Fix, {"pc"}), con("rr", T::Radius, {"r1"}, 10.0), con("oa", T::PointOnLine, {"pa", "@axisU"}),
                        con("ob", T::PointOnLine, {"pb", "@axisU"})};
    report("fix centre, radius 10, pa and pb on the u axis (expected 0)", solve(axis));
    Sketch axis2 = axis;
    axis2.constraints[1] = con("rr", T::Radius, {"r2"}, 10.0);
    report("same with the radius on the second arc (expected 0)", solve(axis2));
    Sketch half = s;
    half.constraints = {con("fc", T::Fix, {"pc"}), con("rr", T::Radius, {"r1"}, 10.0), con("oa", T::PointOnLine, {"pa", "@axisU"})};
    report("fix centre, radius, pa on the u axis (expected 1)", solve(half));
}

// The drag of a sketch that holds a partly redundant constraint: a dragged point that cannot move (its target is out of reach) and one that
// can. planegcs tests a redundancy by solving the system without the redundant rows, temporary drag constraints included (GCS.cpp:5558),
// while its Jacobian leaves them out (GCS.cpp:4715).
void partA2() {
    std::printf("\nA2 drag with a partly redundant constraint elsewhere in the sketch\n");
    Sketch s;
    s.points = {{"pa", 0.0, 0.0}, {"pd", 30.0, 0.0}, {"q1", 0.0, 20.0}, {"q2", 10.0, 25.0}};
    Text text;
    text.id = "t1";
    text.anchor = "pa";
    text.direction = "pd";
    text.advance = 30.0;
    s.texts = {text};
    s.lines = {{"l1", "q1", "q2"}};
    s.constraints = {con("fa", T::Fix, {"pa"}), con("fd", T::Fix, {"pd"})};
    report("text, anchor and direction fixed; a free line", solve(s));
    SolveOptions free;
    free.drag = {{"q2", 15.0, 30.0}};
    report("  drag the free line end (reachable)", solve(s, free));
    SolveOptions held;
    held.drag = {{"pa", 3.0, 3.0}};
    report("  drag the fixed anchor (out of reach)", solve(s, held));
    Sketch plain = s;
    plain.constraints = {con("fa", T::Fix, {"pa"})};
    report("  only the anchor fixed: drag the anchor (out of reach)", solve(plain, held));
}

void partC() {
    std::printf("\nC  partly redundant\n");
    Sketch s;
    s.points = {{"p1", 0.0, 0.0}, {"p2", 10.0, 0.0}};
    s.lines = {{"l1", "p1", "p2"}};
    s.constraints = {con("f1", T::Fix, {"p1"}), con("f2", T::Fix, {"p2"}), con("h", T::Horizontal, {"l1"})};
    report("line with fixed ends + horizontal", solve(s));
    Sketch d = s;
    d.constraints = {con("f1", T::Fix, {"p1"}), con("h", T::Horizontal, {"l1"}), con("f2", T::Fix, {"p2"})};
    report("same, the fix of p2 added last", solve(d));
    Sketch t;
    t.points = {{"pa", 0.0, 0.0}, {"pd", 30.0, 0.0}};
    Text text;
    text.id = "t1";
    text.anchor = "pa";
    text.direction = "pd";
    text.advance = 30.0;
    t.texts = {text};
    t.constraints = {con("fa", T::Fix, {"pa"}), con("fd", T::Fix, {"pd"})};
    report("text with fixed anchor and fixed direction point", solve(t));
    Sketch e = ellipseSketch();
    e.constraints = {con("fc", T::Fix, {"pc"}), con("fm", T::Fix, {"pm"}), con("fn", T::Fix, {"pn"})};
    report("ellipse with three fixed points (as A)", solve(e));
}

// ------------------------------------------------------------------------------------------------ D

// Diagnosis only (no solve): does the sketch report any dependency (redundant, partly redundant, conflicting)?
int diagnoses = 0;
bool dependent(const Sketch& s) {
    ++diagnoses;
    const RelationPlan plan = planRelations(s);
    detail::PlanegcsModel m(s, plan);
    if (!m.hasUnknowns()) return false;
    m.sys.initSolution(GCS::DogLeg);
    SolveResult r;
    m.diagnosis(r);
    return !r.redundant.empty() || !r.partiallyRedundant.empty() || !r.conflicting.empty();
}

Sketch withConstraints(const Sketch& s, const std::vector<std::size_t>& keep, const Constraint& added) {
    Sketch out = s;
    out.constraints.clear();
    for (std::size_t i : keep) out.constraints.push_back(s.constraints[i]);
    out.constraints.push_back(added);
    return out;
}

// The constraints the new one repeats: a smallest set S of the existing ones with S + new still dependent. Deletion with halving:
// try to leave out a whole block; when the dependency stays, the block is not needed. Only the elements connected to the new one take part
// (here: all, the sketches below are one shape).
std::vector<std::string> explain(const Sketch& s, const Constraint& added) {
    std::vector<std::size_t> keep;
    for (std::size_t i = 0; i < s.constraints.size(); ++i) keep.push_back(i);
    std::function<void(std::size_t, std::size_t)> reduce = [&](std::size_t from, std::size_t to) {
        // keep[from, to) is the block under test; everything outside it stays.
        if (from >= to) return;
        std::vector<std::size_t> without;
        for (std::size_t k = 0; k < keep.size(); ++k)
            if (k < from || k >= to) without.push_back(keep[k]);
        if (dependent(withConstraints(s, without, added))) {
            keep = without;  // the whole block can go
            return;
        }
        if (to - from == 1) return;  // this one is needed
        const std::size_t mid = from + (to - from) / 2;
        // Second half first: indexes of the first half stay valid when the second half shrinks.
        const std::size_t before = keep.size();
        reduce(mid, to);
        const std::size_t removed = before - keep.size();
        reduce(from, mid);
        (void)removed;
    };
    reduce(0, keep.size());
    std::vector<std::string> ids;
    for (std::size_t i : keep) ids.push_back(s.constraints[i].id);
    return ids;
}

// A closed rectangle of four lines with horizontal/vertical, fixed corner, width and height (fully determined) plus `extra` free stair
// links hanging off a corner, each fully determined by horizontal/vertical and a length.
Sketch staircase(int links) {
    Sketch s;
    s.points = {{"q0", 0, 0}, {"q1", 20, 0}, {"q2", 20, 10}, {"q3", 0, 10}};
    s.lines = {{"m0", "q0", "q1"}, {"m1", "q1", "q2"}, {"m2", "q2", "q3"}, {"m3", "q3", "q0"}};
    s.constraints = {con("fix", T::Fix, {"q0"}), con("h0", T::Horizontal, {"m0"}), con("v1", T::Vertical, {"m1"}), con("h2", T::Horizontal, {"m2"}),
                     con("v3", T::Vertical, {"m3"}), con("w", T::Distance, {"m0"}, 20.0), con("hgt", T::Distance, {"m1"}, 10.0)};
    std::string prev = "q2";
    double x = 20, y = 10;
    for (int i = 0; i < links; ++i) {
        const bool horiz = i % 2 == 0;
        (horiz ? x : y) += 3.0;
        const std::string p = "s" + std::to_string(i), l = "k" + std::to_string(i);
        s.points.push_back({p, x, y});
        s.lines.push_back({l, prev, p});
        s.constraints.push_back(con("d" + std::to_string(i), horiz ? T::Horizontal : T::Vertical, {l}));
        s.constraints.push_back(con("n" + std::to_string(i), T::Distance, {l}, 3.0));
        prev = p;
    }
    return s;
}

void partD() {
    std::printf("\nD  naming the existing constraints a new, redundant one repeats (search by leaving constraints out, diagnosis only)\n");
    struct Case {
        const char* name;
        Sketch sketch;
        Constraint added;
    };
    std::vector<Case> cases;
    {
        Sketch s;
        s.points = {{"p1", 0, 0}, {"p2", 10, 0}};
        s.lines = {{"l1", "p1", "p2"}};
        s.constraints = {con("f1", T::Fix, {"p1"}), con("f2", T::Fix, {"p2"})};
        cases.push_back({"horizontal on a line with fixed ends", s, con("new", T::Horizontal, {"l1"})});
    }
    cases.push_back({"rectangle: 4th side length = width", staircase(0), con("new", T::Distance, {"m2"}, 20.0)});
    cases.push_back({"rectangle: parallel on two horizontals", staircase(0), con("new", T::Parallel, {"m0", "m2"})});
    for (int links : {10, 50, 200, 500}) {
        Sketch s = staircase(links);
        const std::string last = "k" + std::to_string(links - 1);
        // The last link: horizontal or vertical already; the other of distanceX/distanceY of its ends repeats it.
        const bool horiz = (links - 1) % 2 == 0;
        const std::string a = links == 1 ? "q2" : "s" + std::to_string(links - 2), b = "s" + std::to_string(links - 1);
        cases.push_back({nullptr, s, con("new", horiz ? T::DistanceY : T::DistanceX, {a, b}, 0.0)});
        cases.back().name = links == 10 ? "rect + 10 stair links, new dy=0 on the last link" : links == 50 ? "rect + 50 links, same" : links == 200 ? "rect + 200 links, same" : "rect + 500 links, same";
    }
    {
        // A dependency that runs through the whole shape: the u distance of the last stair point from the origin corner.
        Sketch s = staircase(50);
        double x = 20;
        for (int i = 0; i < 50; ++i)
            if (i % 2 == 0) x += 3.0;
        cases.push_back({"rect + 50 links, new dx(q0, last) (long chain)", s, con("new", T::DistanceX, {"q0", "s49"}, x)});
    }
    for (const Case& c : cases) {
        Sketch full = c.sketch;
        full.constraints.push_back(c.added);
        const SolveResult r = solve(full);
        diagnoses = 0;
        const auto t0 = Clock::now();
        const std::vector<std::string> ids = explain(c.sketch, c.added);
        const double ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
        std::printf("  %-52s constraints=%4zu planegcs: status=%s redundant=%s | found %s with %d diagnoses, %.1f ms\n", c.name, full.constraints.size(),
                    nameOf(r.status), list(r.redundant).c_str(), ids.size() > 12 ? (std::to_string(ids.size()) + " constraints").c_str() : list(ids).c_str(),
                    diagnoses, ms);
    }
}

} // namespace

int main() {
    try {
        partA();
        partA2();
        partB();
        partC();
        partD();
    } catch (const std::exception& e) {
        std::printf("EXCEPTION: %s\n", e.what());
        return 1;
    }
    return 0;
}
