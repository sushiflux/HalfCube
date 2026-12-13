// Naming the existing constraints a new one repeats or contradicts (SolveOptions::explain) and
// the check of proposed constraints (SolveOptions::proposals). The expected sets are
// written out in each case.
#include "sketch/sketch_explain.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <numbers>
#include <string>
#include <vector>

using namespace hc::sketch;
using T = ConstraintType;

namespace {

using Clock = std::chrono::steady_clock;

Constraint con(std::string id, T t, std::vector<std::string> refs, double value = 0.0) {
    Constraint c;
    c.id = std::move(id);
    c.type = t;
    c.refs = std::move(refs);
    c.value = value;
    return c;
}

using Ids = std::vector<std::string>;

SolveResult explained(Sketch s, const Constraint& added) {
    s.constraints.push_back(added);
    SolveOptions o;
    o.explain = added.id;
    return solve(s, o);
}

// A closed rectangle of four lines (horizontal / vertical, a fixed corner, width and height: fully determined) plus `links` stair links
// hanging off a corner, each fully determined by horizontal or vertical and a length (a staircase).
Sketch staircase(int links) {
    Sketch s;
    s.points = {{"q0", 0, 0}, {"q1", 20, 0}, {"q2", 20, 10}, {"q3", 0, 10}};
    s.lines = {{"m0", "q0", "q1"}, {"m1", "q1", "q2"}, {"m2", "q2", "q3"}, {"m3", "q3", "q0"}};
    s.constraints = {con("fix", T::Fix, {"q0"}),  con("h0", T::Horizontal, {"m0"}), con("v1", T::Vertical, {"m1"}), con("h2", T::Horizontal, {"m2"}),
                     con("v3", T::Vertical, {"m3"}), con("w", T::Distance, {"m0"}, 20.0), con("hgt", T::Distance, {"m1"}, 10.0)};
    std::string prev = "q2";
    double x = 20, y = 10;
    for (int i = 0; i < links; ++i) {
        const bool horizontal = i % 2 == 0;
        (horizontal ? x : y) += 3.0;
        const std::string p = "s" + std::to_string(i), l = "k" + std::to_string(i);
        s.points.push_back({p, x, y});
        s.lines.push_back({l, prev, p});
        s.constraints.push_back(con("d" + std::to_string(i), horizontal ? T::Horizontal : T::Vertical, {l}));
        s.constraints.push_back(con("n" + std::to_string(i), T::Distance, {l}, 3.0));
        prev = p;
    }
    return s;
}

// The last stair link is horizontal or vertical already; the distance of its ends across that direction (0) repeats it.
Constraint repeatLastLink(int links) {
    const bool horizontal = (links - 1) % 2 == 0;
    const std::string a = links == 1 ? "q2" : "s" + std::to_string(links - 2), b = "s" + std::to_string(links - 1);
    return con("new", horizontal ? T::DistanceY : T::DistanceX, {a, b}, 0.0);
}

} // namespace

TEST_CASE("explain: the four small cases name exactly the existing constraints") {
    {
        Sketch s;
        s.points = {{"p1", 0, 0}, {"p2", 10, 0}};
        s.lines = {{"l1", "p1", "p2"}};
        s.constraints = {con("f1", T::Fix, {"p1"}), con("f2", T::Fix, {"p2"})};
        const SolveResult r = explained(s, con("new", T::Horizontal, {"l1"}));
        CHECK(r.status == SolveStatus::Redundant);
        REQUIRE(r.explained);
        CHECK(*r.explained == Ids{"f1", "f2"});
    }
    {
        const SolveResult r = explained(staircase(0), con("new", T::Distance, {"m2"}, 20.0));
        CHECK(r.status == SolveStatus::Redundant);
        REQUIRE(r.explained);
        CHECK(*r.explained == Ids{"v1", "v3", "w"});
    }
    {
        const SolveResult r = explained(staircase(0), con("new", T::Parallel, {"m0", "m2"}));
        CHECK(r.status == SolveStatus::Redundant);
        REQUIRE(r.explained);
        CHECK(*r.explained == Ids{"h0", "h2"});
    }
    {
        const SolveResult r = explained(staircase(10), repeatLastLink(10));
        CHECK(r.status == SolveStatus::Redundant);
        REQUIRE(r.explained);
        CHECK(*r.explained == Ids{"d9"});
    }
}

TEST_CASE("explain: a contradiction names the smallest set; the status, lists and geometry stay as without explain") {
    // Rectangle with width and height, the diagonal dimensioned 25 mm instead of sqrt(500): only the path q0 -> q1 -> q2 with its two
    // lengths contradicts it.
    const Sketch s = staircase(0);
    const Constraint diagonal = con("new", T::Distance, {"q0", "q2"}, 25.0);
    const SolveResult r = explained(s, diagonal);
    CHECK(r.status == SolveStatus::Conflicting);
    REQUIRE(r.explained);
    CHECK(*r.explained == Ids{"h0", "v1", "w", "hgt"});
    Sketch plain = s;
    plain.constraints.push_back(diagonal);
    const SolveResult without = solve(plain);
    CHECK(without.status == r.status);
    CHECK(without.conflicting == r.conflicting);
    CHECK(without.dof == r.dof);
    CHECK_FALSE(without.explained);
    CHECK(r.geometry.point("q2")->x == 20.0);
}

// Catalogue case C03: a triangle with sides 3, 4 and 10 breaks the triangle inequality without any structural dependency (the three
// rows are independent at the drawn geometry), so planegcs names nothing and the solve just fails. Without explain the engine answers
// Failed with no names (nothing says which constraint to explain); with the constraint the user just added as explain, the search by
// solving names the other two.
TEST_CASE("explain: a triangle that breaks the triangle inequality is named by solving (catalogue C03)") {
    Sketch s;
    s.points = {{"P1", 0, 0}, {"P2", 3.2, 0.2}, {"P3", 0.5, 4.1}};
    s.lines = {{"L12", "P1", "P2"}, {"L23", "P2", "P3"}, {"L31", "P3", "P1"}};
    s.constraints = {con("fix", T::Fix, {"P1"}), con("c1", T::Distance, {"L12"}, 3.0), con("c2", T::Distance, {"L23"}, 4.0)};
    const SolveResult ok = solve(s);
    CHECK(ok.status == SolveStatus::Solved);
    const SolveResult r = explained(s, con("c3", T::Distance, {"L31"}, 10.0));
    CHECK(r.status == SolveStatus::Conflicting);
    CHECK(r.conflicting == Ids{"c1", "c2", "c3"});
    REQUIRE(r.explained);
    CHECK(*r.explained == Ids{"c1", "c2"});
    Sketch plain = s;
    plain.constraints.push_back(con("c3", T::Distance, {"L31"}, 10.0));
    const SolveResult without = solve(plain);
    CHECK(without.status == SolveStatus::Failed);
    CHECK(without.conflicting.empty());
    CHECK_FALSE(without.explained);
}

TEST_CASE("explain: only the connected group takes part; a partial redundancy the group had before stays out of the answer") {
    // Two separate lines, each with fixed ends; the second already carries a redundant horizontal. The new horizontal on the first is
    // explained by the fixings of the first only.
    Sketch s;
    s.points = {{"p1", 0, 0}, {"p2", 10, 0}, {"r1", 0, 5}, {"r2", 10, 5}};
    s.lines = {{"l1", "p1", "p2"}, {"l2", "r1", "r2"}};
    s.constraints = {con("g1", T::Fix, {"r1"}), con("g2", T::Fix, {"r2"}), con("gh", T::Horizontal, {"l2"}), con("f1", T::Fix, {"p1"}),
                     con("f2", T::Fix, {"p2"})};
    const SolveResult r = explained(s, con("new", T::Horizontal, {"l1"}));
    CHECK(r.status == SolveStatus::Redundant);
    REQUIRE(r.explained);
    CHECK(*r.explained == Ids{"f1", "f2"});

    // A text with fixed anchor and direction point is partly redundant by itself; a line from the anchor whose ends have
    // the horizontal distance 0 is vertical already, so a new vertical repeats that distance only. The fixings of the text (in the
    // same group through the anchor) and the direction point's partial redundancy stay out of the answer.
    Sketch t;
    t.points = {{"pa", 0, 0}, {"pd", 30, 0}, {"p3", 0, 20}};
    Text text;
    text.id = "t1";
    text.anchor = "pa";
    text.direction = "pd";
    text.advance = 30.0;
    t.texts = {text};
    t.lines = {{"l1", "pa", "p3"}};
    t.constraints = {con("fa", T::Fix, {"pa"}), con("fd", T::Fix, {"pd"}), con("dx", T::DistanceX, {"pa", "p3"}, 0.0)};
    const SolveResult u = explained(t, con("new", T::Vertical, {"l1"}));
    CHECK(u.status == SolveStatus::Redundant);
    CHECK(u.partiallyRedundant == Ids{"fd"});
    REQUIRE(u.explained);
    CHECK(*u.explained == Ids{"dx"});
}

TEST_CASE("explain: nothing when the sketch is solved or the explained one is a reference dimension") {
    const Sketch s = staircase(0);
    const SolveResult solved = explained(s, con("new", T::Distance, {"q0", "q2"}, std::sqrt(500.0)));
    // A diagonal of the right length on a fully determined rectangle is redundant, and named.
    CHECK(solved.status == SolveStatus::Redundant);
    CHECK(solved.explained.has_value());
    Sketch free = s;
    free.constraints.erase(free.constraints.begin() + 6);  // without the height: the diagonal is new information
    const SolveResult ok = explained(free, con("new", T::Distance, {"q0", "q2"}, 25.0));
    CHECK(ok.status == SolveStatus::Solved);
    CHECK_FALSE(ok.explained);
    Constraint reference = con("new", T::Distance, {"q0", "q2"}, 25.0);
    reference.driving = false;
    const SolveResult measured = explained(s, reference);
    CHECK(measured.status == SolveStatus::Solved);
    CHECK_FALSE(measured.explained);
}

TEST_CASE("explain: a redundancy only the solved geometry shows is explained there; the sketch stays solved") {
    // Two lines from a shared corner, drawn at about 3 and 93 degrees, with a horizontal on the first and a vertical on the second that are
    // not solved yet. A perpendicular between them has a row of its own at the drawn geometry (planegcs names nothing before solving);
    // at the solution, where the lines lie along the axes, it repeats the horizontal and the vertical. The second diagnosis names it,
    // the status stays solved, and explain names the two it repeats.
    Sketch s;
    s.points = {{"q0", 0, 0}, {"q1", 20, 1}, {"q2", 19.5, 11}};
    s.lines = {{"m0", "q0", "q1"}, {"m1", "q1", "q2"}};
    s.constraints = {con("h0", T::Horizontal, {"m0"}), con("v1", T::Vertical, {"m1"})};
    const Constraint perpendicular = con("new", T::Perpendicular, {"m0", "m1"});
    const SolveResult r = explained(s, perpendicular);
    CHECK(r.status == SolveStatus::Solved);
    const bool named = std::find(r.redundant.begin(), r.redundant.end(), "new") != r.redundant.end() ||
                       std::find(r.partiallyRedundant.begin(), r.partiallyRedundant.end(), "new") != r.partiallyRedundant.end();
    CHECK(named);
    REQUIRE(r.explained.has_value());
    CHECK(*r.explained == Ids{"h0", "v1"});
    CHECK(std::abs(r.geometry.point("q1")->y - r.geometry.point("q0")->y) < 1e-9);

    // Without explain: the same status, lists and solution, nothing explained.
    Sketch plain = s;
    plain.constraints.push_back(perpendicular);
    const SolveResult without = solve(plain);
    CHECK(without.status == r.status);
    CHECK(without.redundant == r.redundant);
    CHECK(without.partiallyRedundant == r.partiallyRedundant);
    CHECK(without.geometry.point("q2")->x == r.geometry.point("q2")->x);
    CHECK_FALSE(without.explained);

    // A solved sketch whose new constraint repeats nothing at the solution is not searched.
    Sketch free = s;
    free.constraints = {con("h0", T::Horizontal, {"m0"})};
    const SolveResult ok = explained(free, perpendicular);
    CHECK(ok.status == SolveStatus::Solved);
    CHECK(ok.redundant.empty());
    CHECK_FALSE(ok.explained);
}

TEST_CASE("explain: a staircase of 500 links runs out of its time and answers without explained (budget + one diagnosis)") {
    const Sketch s = staircase(500);
    Sketch plain = s;
    plain.constraints.push_back(repeatLastLink(500));
    auto t0 = Clock::now();
    const SolveResult without = solve(plain);
    const double plainMs = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    REQUIRE(without.status == SolveStatus::Redundant);
    t0 = Clock::now();
    const SolveResult r = explained(s, repeatLastLink(500));
    const double ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    MESSAGE("staircase 500: solve " << plainMs << " ms, with explain " << ms << " ms (budget " << kExplainBudgetMs << " ms)");
    CHECK(r.status == SolveStatus::Redundant);
    CHECK_FALSE(r.explained);
    // The solve itself, the budget and at most one diagnosis begun before the budget ran out (a diagnosis costs about one solve here).
    CHECK(ms <= plainMs + kExplainBudgetMs + 2.0 * plainMs + 250.0);
}

TEST_CASE("explain: 50 stair links name the one link within the budget") {
    const auto t0 = Clock::now();
    const SolveResult r = explained(staircase(50), repeatLastLink(50));
    const double ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    MESSAGE("staircase 50 (108 constraints): " << ms << " ms");
    REQUIRE(r.explained);
    CHECK(*r.explained == Ids{"d49"});
}

// ------------------------------------------------------------------------------------------------ proposals

namespace {

// A rectangle drawn by hand: corners a little off the right angles (well within 0.5 degrees).
Sketch drawnRectangle() {
    Sketch s;
    s.points = {{"q0", 0, 0}, {"q1", 20, 0.02}, {"q2", 20.03, 10}, {"q3", -0.01, 10.02}};
    s.lines = {{"m0", "q0", "q1"}, {"m1", "q1", "q2"}, {"m2", "q2", "q3"}, {"m3", "q3", "q0"}};
    return s;
}

SolveResult proposed(Sketch s, const std::vector<Constraint>& proposals) {
    SolveOptions o;
    for (const Constraint& c : proposals) {
        s.constraints.push_back(c);
        o.proposals.push_back(c.id);
    }
    return solve(s, o);
}

bool has(const Sketch& s, const std::string& id) {
    return std::any_of(s.constraints.begin(), s.constraints.end(), [&](const Constraint& c) { return c.id == id; });
}

} // namespace

TEST_CASE("proposals: a drawn rectangle keeps H, H, V, V and drops the corners and parallels they already give") {
    const std::vector<Constraint> proposals = {
        con("h0", T::Horizontal, {"m0"}),          con("h2", T::Horizontal, {"m2"}),          con("v1", T::Vertical, {"m1"}),
        con("v3", T::Vertical, {"m3"}),            con("c01", T::Perpendicular, {"m0", "m1"}), con("c12", T::Perpendicular, {"m1", "m2"}),
        con("c23", T::Perpendicular, {"m2", "m3"}), con("c30", T::Perpendicular, {"m3", "m0"}), con("p02", T::Parallel, {"m0", "m2"}),
        con("p13", T::Parallel, {"m1", "m3"})};
    const auto t0 = Clock::now();
    const SolveResult r = proposed(drawnRectangle(), proposals);
    const double ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    MESSAGE("drawn rectangle, 10 proposals: " << ms << " ms");
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.dropped == Ids{"c01", "c12", "c23", "c30", "p02", "p13"});
    CHECK_FALSE(r.proposalsCut);
    CHECK(r.dof == 4);
    CHECK(r.redundant.empty());
    CHECK(r.partiallyRedundant.empty());
    for (const char* id : {"h0", "h2", "v1", "v3"}) CHECK(has(r.geometry, id));
    for (const std::string& id : r.dropped) CHECK_FALSE(has(r.geometry, id));
    CHECK(r.geometry.point("q1")->y == doctest::Approx(r.geometry.point("q0")->y).epsilon(1e-12));
}

TEST_CASE("proposals: one that contradicts an angle dimension of 89.5 degrees is dropped; clean ones are all kept") {
    Sketch s = drawnRectangle();
    s.constraints = {con("ang", T::LineLineAngle, {"m0", "m1"}, 89.5 * std::numbers::pi / 180.0)};
    const SolveResult r = proposed(s, {con("c01", T::Perpendicular, {"m0", "m1"}), con("h0", T::Horizontal, {"m0"})});
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.dropped == Ids{"c01"});
    CHECK(has(r.geometry, "h0"));

    const SolveResult all = proposed(drawnRectangle(), {con("h0", T::Horizontal, {"m0"}), con("v1", T::Vertical, {"m1"})});
    CHECK(all.status == SolveStatus::Solved);
    CHECK(all.dropped.empty());
    CHECK(all.dof == 6);
}

TEST_CASE("proposals: a conflicting group is halved, not dropped as a whole") {
    // An angle dimension of 89.5 degrees from m0 to m1; proposed: m3 parallel to m1, then m3 perpendicular to m0. Together with the angle
    // they contradict each other (m3 would stand at 89.5 and at 90 degrees to m0); the parallel alone fits. planegcs names all three
    // rows as one conflicting group, which before dropped both proposals.
    Sketch s = drawnRectangle();
    s.constraints = {con("ang", T::LineLineAngle, {"m0", "m1"}, 89.5 * std::numbers::pi / 180.0)};
    const std::vector<Constraint> pair = {con("p13", T::Parallel, {"m1", "m3"}), con("c30", T::Perpendicular, {"m3", "m0"})};
    {
        // The precondition: planegcs names both proposals as conflicting when they are plain constraints.
        Sketch plain = s;
        plain.constraints.insert(plain.constraints.end(), pair.begin(), pair.end());
        const SolveResult all = solve(plain);
        CHECK(all.status == SolveStatus::Conflicting);
        CHECK(all.conflicting == Ids{"ang", "p13", "c30"});
    }
    const SolveResult r = proposed(s, pair);
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.dropped == Ids{"c30"});
    CHECK_FALSE(r.proposalsCut);
    CHECK(has(r.geometry, "p13"));
    // The other order of priority keeps the perpendicular.
    const SolveResult back = proposed(s, {pair[1], pair[0]});
    CHECK(back.status == SolveStatus::Solved);
    CHECK(back.dropped == Ids{"p13"});

    // Horizontal, vertical and perpendicular against the angle dimension (the example of the review): the horizontal alone fits and is
    // kept, the vertical (with it 90 degrees) and the perpendicular go; the vertical first keeps the vertical.
    const SolveResult h = proposed(s, {con("h0", T::Horizontal, {"m0"}), con("v1", T::Vertical, {"m1"}), con("c01", T::Perpendicular, {"m0", "m1"})});
    CHECK(h.status == SolveStatus::Solved);
    CHECK(h.dropped == Ids{"v1", "c01"});
    CHECK(has(h.geometry, "h0"));
    CHECK(h.geometry.point("q1")->y == doctest::Approx(h.geometry.point("q0")->y).epsilon(1e-12));
    const SolveResult v = proposed(s, {con("v1", T::Vertical, {"m1"}), con("h0", T::Horizontal, {"m0"}), con("c01", T::Perpendicular, {"m0", "m1"})});
    CHECK(v.status == SolveStatus::Solved);
    CHECK(v.dropped == Ids{"h0", "c01"});
    CHECK(has(v.geometry, "v1"));

    // A repetition is still dropped directly: a second horizontal on the same line next to an accepted one.
    const SolveResult d = proposed(drawnRectangle(), {con("h0", T::Horizontal, {"m0"}), con("h0b", T::Horizontal, {"m0"})});
    CHECK(d.status == SolveStatus::Solved);
    CHECK(d.dropped == Ids{"h0b"});
}

TEST_CASE("proposals: past the budget of 2 s the proposals not decided are dropped and proposalsCut is set") {
    // A staircase of 500 links (each trial solves about 1000 constraints) and eight proposals that each contradict a link (a vertical on
    // a horizontal link of 3 mm): no solve finds a solution with them, so they need the halving, one trial each and more.
    Sketch s = staircase(500);
    std::vector<Constraint> proposals;
    for (int i = 0; i < 8; ++i)
        proposals.push_back(con("x" + std::to_string(i), i % 2 == 0 ? T::Vertical : T::Horizontal, {"k" + std::to_string(i)}));
    // One trial with every proposal, as the check makes it, for the bound below.
    Sketch with = s;
    with.constraints.insert(with.constraints.end(), proposals.begin(), proposals.end());
    auto t0 = Clock::now();
    const SolveResult once = solve(with);
    const double trialMs = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    CHECK(once.status != SolveStatus::Solved);
    t0 = Clock::now();
    const SolveResult r = proposed(s, proposals);
    const double ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    MESSAGE("staircase 500 with 8 conflicting proposals: " << ms << " ms (budget " << kProposalsBudgetMs << " ms, one trial " << trialMs << " ms)");
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.proposalsCut);
    CHECK(r.dropped.size() == proposals.size());
    for (const Constraint& c : proposals) CHECK_FALSE(has(r.geometry, c.id));
    // The budget, at most one trial begun before it ran out, and the final solve of the sketch without the proposals.
    CHECK(ms <= kProposalsBudgetMs + 3.0 * trialMs + 250.0);
}

TEST_CASE("trials: a trial needs the lists at the solved geometry, not the free parameters (timing)") {
    // The per-trial cost on a large sketch: a full solve (diagnosis of the solved sketch and the free parameters), without the free
    // parameters (what the check of proposals needs) and without the second diagnosis (what a search by solving needs).
    const Sketch s = staircase(500);
    const auto timed = [&](bool diagnose, bool freedom) {
        SolveOptions o;
        o.diagnose = diagnose;
        o.freedom = freedom;
        double best = 1e300;
        SolveResult r;
        for (int i = 0; i < 2; ++i) {
            const auto t0 = Clock::now();
            r = solve(s, o);
            best = std::min(best, std::chrono::duration<double, std::milli>(Clock::now() - t0).count());
        }
        CHECK(r.status == SolveStatus::Solved);
        return std::make_pair(best, r);
    };
    const auto full = timed(true, true), lists = timed(true, false), status = timed(false, false);
    MESSAGE("staircase 500 per trial (best of 2): full " << full.first << " ms (every trial before), without free parameters " << lists.first
                                                         << " ms (a trial of the proposals now), without the second diagnosis " << status.first
                                                         << " ms (a trial of the search by solving now)");
    const SolveResult &rf = full.second, &rl = lists.second, &rs = status.second;
    CHECK(rf.diagnosed);
    CHECK_FALSE(rl.diagnosed);
    CHECK(rl.dof == rf.dof);
    CHECK(rl.redundant == rf.redundant);
    CHECK(rl.freePoints.empty());
    CHECK(rs.status == rf.status);
}

TEST_CASE("proposals: on a sketch that is redundant already every proposal is dropped and the status stays") {
    Sketch s = drawnRectangle();
    s.points[1] = {"q1", 20, 0};
    s.constraints = {con("f0", T::Fix, {"q0"}), con("f1", T::Fix, {"q1"}), con("h0", T::Horizontal, {"m0"})};
    const SolveResult r = proposed(s, {con("v1", T::Vertical, {"m1"}), con("v3", T::Vertical, {"m3"})});
    CHECK(r.status == SolveStatus::Redundant);
    CHECK(r.dropped == Ids{"v1", "v3"});
    CHECK_FALSE(has(r.geometry, "v1"));
}

TEST_CASE("proposals: one that only adds a partial redundancy is dropped") {
    // A text whose anchor is fixed: fixing its direction point too is partly redundant (the advance holds one coordinate already).
    Sketch t;
    t.points = {{"pa", 0, 0}, {"pd", 30, 0}};
    Text text;
    text.id = "t1";
    text.anchor = "pa";
    text.direction = "pd";
    text.advance = 30.0;
    t.texts = {text};
    t.constraints = {con("fa", T::Fix, {"pa"})};
    const SolveResult r = proposed(t, {con("fd", T::Fix, {"pd"})});
    CHECK(r.status == SolveStatus::Solved);
    CHECK(r.dropped == Ids{"fd"});
    CHECK(r.partiallyRedundant.empty());
}

