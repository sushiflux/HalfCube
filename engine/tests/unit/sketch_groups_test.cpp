// Large sketches: each connected group gets a system of its own (sketch_groups.hpp, kGroupsApartFrom). The answer must be that of one system
// for the whole sketch, and the time must grow with the number of groups, not with its third power.
#include "sketch/sketch_groups.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/solver_selftest.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cstring>
#include <limits>
#include <string>
#include <vector>

using namespace hc::sketch;

namespace {

// Sets the size from which groups are solved apart for one scope.
class ApartFrom {
public:
    explicit ApartFrom(std::size_t unknowns) : before_(detail::groupsApartFrom()) { detail::groupsApartFrom() = unknowns; }
    ~ApartFrom() { detail::groupsApartFrom() = before_; }
    ApartFrom(const ApartFrom&) = delete;
    ApartFrom& operator=(const ApartFrom&) = delete;

private:
    std::size_t before_;
};

SolveResult solved(const Sketch& s, std::size_t apartFrom, const SolveOptions& options = {}) {
    const ApartFrom scope(apartFrom);
    return solve(s, options);
}

// The self-test sketch `count` times side by side, every list with the copies' elements mixed (first all first points, then all second
// ones ...), so the parameters of one group do not lie next to each other.
Sketch field(int count) {
    const Sketch one = selftestSketch();
    Sketch out;
    const auto named = [](const std::string& id, int k) { return id + "_" + std::to_string(k); };
    for (const Point& p : one.points)
        for (int k = 0; k < count; ++k) {
            Point q = p;
            q.id = named(p.id, k);
            q.x += 0.37 * k;  // another start for each, the solution of the fixed corner is the same
            out.points.push_back(q);
        }
    for (const Line& l : one.lines)
        for (int k = 0; k < count; ++k) {
            Line m = l;
            m.id = named(l.id, k);
            m.p1 = named(l.p1, k);
            m.p2 = named(l.p2, k);
            out.lines.push_back(m);
        }
    for (const Arc& a : one.arcs)
        for (int k = 0; k < count; ++k) {
            Arc b = a;
            b.id = named(a.id, k);
            b.center = named(a.center, k);
            b.start = named(a.start, k);
            b.end = named(a.end, k);
            out.arcs.push_back(b);
        }
    for (const Constraint& c : one.constraints)
        for (int k = 0; k < count; ++k) {
            Constraint d = c;
            d.id = named(c.id, k);
            for (std::string& ref : d.refs)
                if (ref.empty() || ref.front() != '@') ref = named(ref, k);
            out.constraints.push_back(d);
        }
    return out;
}

void drop(Sketch& s, const std::string& id) {
    const auto at = std::find_if(s.constraints.begin(), s.constraints.end(), [&](const Constraint& c) { return c.id == id; });
    REQUIRE(at != s.constraints.end());
    s.constraints.erase(at);
}

bool sameBits(double a, double b) { return std::memcmp(&a, &b, sizeof a) == 0; }

void checkSame(const SolveResult& a, const SolveResult& b) {
    CHECK(a.status == b.status);
    CHECK(a.dof == b.dof);
    CHECK(a.conflicting == b.conflicting);
    CHECK(a.redundant == b.redundant);
    CHECK(a.partiallyRedundant == b.partiallyRedundant);
    CHECK(a.diagnosed == b.diagnosed);
    CHECK(a.freePoints == b.freePoints);
    CHECK(a.freeRadii == b.freeRadii);
    CHECK(a.freeCurves == b.freeCurves);
    CHECK(a.reference == b.reference);
    CHECK(a.unknownCount == b.unknownCount);
    CHECK(a.solverConstraintCount == b.solverConstraintCount);
    REQUIRE(a.geometry.points.size() == b.geometry.points.size());
    bool same = true;
    for (std::size_t i = 0; i < a.geometry.points.size(); ++i)
        same = same && sameBits(a.geometry.points[i].x, b.geometry.points[i].x) && sameBits(a.geometry.points[i].y, b.geometry.points[i].y);
    for (std::size_t i = 0; i < a.geometry.arcs.size(); ++i) same = same && sameBits(a.geometry.arcs[i].radius, b.geometry.arcs[i].radius);
    CHECK(same);
}

constexpr std::size_t kNever = std::numeric_limits<std::size_t>::max();

} // namespace

TEST_CASE("sketch groups: every element, constraint and pattern belongs to the group of what it refers to") {
    const Sketch s = field(3);
    ElementGroups g = connectedElements(s);
    CHECK(g.find("A_0") == g.find("widthAB_0"));
    CHECK(g.find("A_0") != g.find("A_1"));
    CHECK(g.find("A_1") != g.find("A_2"));
}

TEST_CASE("sketch groups: solved apart, a large sketch gives the same bits as one system") {
    Sketch s = field(14);
    SUBCASE("fully determined") {}
    SUBCASE("some groups can still move") {
        drop(s, "heightBC_3");
        drop(s, "widthAB_7");
        drop(s, "heightBC_7");
    }
    SUBCASE("points and lines no constraint names") {
        s.points.push_back({"loose1", 500.0, 1.0});
        s.points.insert(s.points.begin() + 4, {"loose2", 510.0, 2.0});
        s.lines.push_back({"looseLine", "loose1", "loose2"});
    }
    SUBCASE("one group conflicts") { s.constraints.push_back({"again", ConstraintType::Distance, {"A_5", "B_5"}, 50.0, true}); }
    SUBCASE("two groups repeat a constraint") {
        s.constraints.insert(s.constraints.begin() + 9, {"again", ConstraintType::Horizontal, {"AB_2"}, 0.0, true});
        s.constraints.push_back({"oncemore", ConstraintType::Horizontal, {"AB_9"}, 0.0, true});
    }
    const SolveResult whole = solved(s, kNever);
    const SolveResult apart = solved(s, 0);
    checkSame(whole, apart);
    // And as it is used.
    checkSame(whole, solve(s));
}

TEST_CASE("sketch groups: a drag in one group of a large sketch moves as in one system, and nothing else moves") {
    Sketch s = field(14);
    drop(s, "widthAB_4");
    SolveOptions options;
    options.drag = {{"B_4", 83.0, 0.0}};
    const SolveResult whole = solved(s, kNever, options);
    const SolveResult apart = solved(s, 0, options);
    checkSame(whole, apart);
    CHECK(apart.geometry.point("B_4")->x == doctest::Approx(83.0).epsilon(1e-6));
}

TEST_CASE("sketch groups: above the size at which planegcs changes its decomposition a conflict is still named in its own group") {
    Sketch s = field(90);
    s.constraints.push_back({"again", ConstraintType::Distance, {"A_5", "B_5"}, 50.0, true});
    const SolveResult r = solve(s);
    REQUIRE(r.unknownCount >= detail::kNamesFromWholeBelow);
    CHECK(r.status == SolveStatus::Conflicting);
    REQUIRE_FALSE(r.conflicting.empty());
    CHECK(std::find(r.conflicting.begin(), r.conflicting.end(), "again") != r.conflicting.end());
    for (const std::string& id : r.conflicting) CHECK((id == "again" || id.ends_with("_5")));
}

TEST_CASE("sketch groups: the time grows with the number of groups") {
#ifdef NDEBUG
    const auto msOf = [](int count) {
        const Sketch s = field(count);
        const auto start = std::chrono::steady_clock::now();
        const SolveResult r = solve(s);
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
        REQUIRE(r.status == SolveStatus::Solved);
        REQUIRE(r.dof == 0);
        return ms;
    };
    msOf(20);
    const double few = msOf(50), many = msOf(200);
    MESSAGE("50 groups: " << few << " ms, 200 groups: " << many << " ms");
    // Four times the groups: with one system it was more than fifty times the time.
    CHECK(many < 12.0 * few);
#endif
}
