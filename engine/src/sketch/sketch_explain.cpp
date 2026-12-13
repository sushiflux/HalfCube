// The search for the constraints a new one repeats or contradicts, and the check of proposed constraints (see sketch_explain.hpp).
// Both only look at sketches that differ from the given one by constraints left out. The search only diagnoses them; the check of
// proposals solves each one as solve() does and judges the diagnosis at the solved geometry (see solveTrial).
#include "sketch/sketch_explain.hpp"

#include "sketch/sketch_system.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <map>
#include <set>

namespace hc::sketch {

namespace {

using Clock = std::chrono::steady_clock;

double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

// What planegcs names in one diagnosis.
struct Lists {
    std::vector<std::string> conflicting;
    std::vector<std::string> redundant;
    std::vector<std::string> partial;
};

// The diagnosis of a sketch, as solve() makes it before solving; nothing when the sketch cannot be mapped as it stands (leaving a
// coincident constraint out can take the joint away from a tangency or a curvature constraint, or a mirror its pairing).
std::optional<Lists> diagnose(const Sketch& s, const SolveOptions& options) {
    throwIfCancelled(options.cancelled, "Diagnosing the sketch");
    try {
        const RelationPlan plan = planRelations(s);
        detail::PlanegcsModel m(s, plan);
        Lists out;
        if (!m.hasUnknowns()) return out;
        m.sys.initSolution(GCS::DogLeg);
        SolveResult r;
        m.diagnosis(r);
        out.conflicting = std::move(r.conflicting);
        out.redundant = std::move(r.redundant);
        out.partial = std::move(r.partiallyRedundant);
        return out;
    } catch (const SketchError&) {
        return std::nullopt;
    }
}

// The sketch with only the constraints whose indexes are in `keep` (ascending), in sketch order.
Sketch withConstraints(const Sketch& s, const std::vector<std::size_t>& keep) {
    Sketch out = s;
    out.constraints.clear();
    out.constraints.reserve(keep.size());
    for (std::size_t i : keep) out.constraints.push_back(s.constraints[i]);
    return out;
}

// One trial of checkProposals: the sketch solved as solve() solves it, with the lists of the diagnosis that goes with its status
// (before solving when it was refused, at the solved geometry when it was solved). A drawn sketch is only nearly right-angled or
// parallel; at that geometry a proposal the others already imply (a perpendicular next to a horizontal and a vertical) has a row of
// its own and is not named, only at the solved geometry it is. Nothing when the trial cannot be mapped.
struct Trial {
    SolveStatus status = SolveStatus::Failed;
    Lists lists;
    std::optional<std::string> collapsed;  // the curve the trial's solution shrank to nothing (SolveResult::collapsed)
};

// lists: the trial is judged by its lists (the check of proposals), so a solved sketch is diagnosed again at the solved geometry; without,
// only its status counts (the search by solving) and that second diagnosis is left out. Neither needs the free parameters.
std::optional<Trial> solveTrial(const Sketch& s, const SolveOptions& options, bool lists) {
    throwIfCancelled(options.cancelled, "Checking the proposed constraints");
    SolveOptions plain;
    plain.cancelled = options.cancelled;
    plain.diagnose = lists;
    plain.freedom = false;
    plain.nameCollapse = false;  // judged by its status; a trial never searches again
    try {
        SolveResult r = solve(s, plain);
        if (r.unsupported) return std::nullopt;
        Trial t;
        t.status = r.status;
        t.lists.conflicting = std::move(r.conflicting);
        t.lists.redundant = std::move(r.redundant);
        t.lists.partial = std::move(r.partiallyRedundant);
        if (r.collapsed) t.collapsed = r.collapsed->curve;
        return t;
    } catch (const SketchError&) {
        return std::nullopt;
    }
}

// The angle a line is turned by before a trial that shrank it is solved once more (see explainDependency). Half a radian: no multiple
// of a right angle, so a line that lay exactly along an axis no longer does, and no angle a sketch is likely to hold exactly.
constexpr double kTurnRadians = 0.5;

// `s` with the line `id` turned by kTurnRadians about its middle, or about its first end when only that end is fixed (about its second
// when only that one is). Nothing when `id` is no line, is fixed, has no length or both its ends are fixed.
std::optional<Sketch> turnedLine(const Sketch& s, const std::string& id) {
    const Line* l = s.line(id);
    if (!l || l->fixed) return std::nullopt;
    const Point* a = s.point(l->p1);
    const Point* b = s.point(l->p2);
    if (!a || !b || (a->fixed && b->fixed) || !(std::hypot(b->x - a->x, b->y - a->y) > 0.0)) return std::nullopt;
    const double cx = a->fixed ? a->x : b->fixed ? b->x : 0.5 * (a->x + b->x);
    const double cy = a->fixed ? a->y : b->fixed ? b->y : 0.5 * (a->y + b->y);
    const double c = std::cos(kTurnRadians), sn = std::sin(kTurnRadians);
    Sketch out = s;
    for (Point& p : out.points) {
        if (p.fixed || (p.id != l->p1 && p.id != l->p2)) continue;
        const double dx = p.x - cx, dy = p.y - cy;
        p.x = cx + c * dx - sn * dy;
        p.y = cy + sn * dx + c * dy;
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ connected group

// Union-find over ids of elements and points.
class Groups {
public:
    std::string find(const std::string& id) {
        auto it = parent_.find(id);
        if (it == parent_.end()) {
            parent_.emplace(id, id);
            return id;
        }
        if (it->second == id) return id;
        std::string root = find(it->second);
        parent_[id] = root;
        return root;
    }
    void join(const std::string& a, const std::string& b) {
        const std::string ra = find(a), rb = find(b);
        if (ra != rb) parent_[ra] = rb;
    }

private:
    std::map<std::string, std::string> parent_;
};

// Joins every element with its points, every pattern with its sources and copies and every driving constraint with what it refers
// to. Fixed references and fixed geometry (ids with @) are constants of the solver: a dependency never runs through them.
Groups connect(const Sketch& s) {
    Groups g;
    const auto join = [&g](const std::string& a, const std::string& b) {
        if (isReserved(a) || isReserved(b)) return;
        g.join(a, b);
    };
    for (const Line& l : s.lines) {
        join(l.id, l.p1);
        join(l.id, l.p2);
    }
    for (const Circle& c : s.circles) join(c.id, c.center);
    for (const Arc& a : s.arcs)
        for (const std::string* p : {&a.center, &a.start, &a.end}) join(a.id, *p);
    for (const Ellipse& e : s.ellipses)
        for (const std::string* p : {&e.center, &e.majorEnd, &e.minorEnd}) join(e.id, *p);
    for (const EllipseArc& e : s.ellipseArcs)
        for (const std::string* p : {&e.center, &e.majorEnd, &e.minorEnd, &e.start, &e.end}) join(e.id, *p);
    for (const Spline& sp : s.splines) {
        for (const std::string& p : sp.poles) join(sp.id, p);
        for (const SplineFit& f : sp.fit) join(sp.id, f.point);
    }
    for (const Conic& c : s.conics)
        for (const std::string* p : {&c.start, &c.apex, &c.end}) join(c.id, *p);
    for (const Text& t : s.texts) {
        join(t.id, t.anchor);
        join(t.id, t.direction);
    }
    for (const Pattern& p : s.patterns) {
        for (const std::string& id : p.sources) join(p.id, id);
        for (const PatternInstance& i : p.instances)
            for (const std::string& id : i.copies) join(p.id, id);
        if (p.kind == PatternKind::Circular) join(p.id, p.center);
    }
    for (const Constraint& c : s.constraints) {
        if (!c.driving) continue;
        for (const std::string& r : c.refs) join(c.id, r);
    }
    return g;
}

// Thrown inside the searches when their time is up.
struct OutOfTime {};

// Whether `s` is refused when solved as solve() solves it (a search by solving, within kExplainBudgetMs from t0): its status is
// Conflicting, or Failed when failedCounts. A sketch whose solution shrank a line can owe that to the start alone: a vertical on a line
// that lies exactly horizontal (as a horizontal constraint just solved it) moves only the x coordinates of its ends, so it pulls them
// onto one point although the line could turn instead. Taken as it is, the vertical would fail without the horizontal too, and a search
// would leave the horizontal out and end with nothing of the user's. Such a sketch is solved once more with that line turned
// (turnedLine); a solution from there shows that it holds without shrinking anything, so it is not refused. A sketch that forces the line
// to nothing (horizontal and vertical together) shrinks it from every start and stays refused.
bool refusedBySolving(const Sketch& s, const SolveOptions& options, Clock::time_point t0, bool failedCounts) {
    const auto solvedTimed = [&](const Sketch& x) {
        if (msSince(t0) > kExplainBudgetMs) throw OutOfTime{};
        return solveTrial(x, options, false);
    };
    const std::optional<Trial> t = solvedTimed(s);
    if (!t || !(t->status == SolveStatus::Conflicting || (failedCounts && t->status == SolveStatus::Failed))) return false;
    if (!t->collapsed) return true;
    const std::optional<Sketch> turned = turnedLine(s, *t->collapsed);
    if (!turned) return true;
    const std::optional<Trial> again = solvedTimed(*turned);
    return !(again && again->status == SolveStatus::Solved);
}

// Deletion with halving (QuickXplain-like) over `keep`: leave a block of it out; when `dependent` still holds without the block, the
// block is not needed; otherwise split it. Ends with a set from which no single element can be left out.
template <typename Dependent>
void reduceByHalving(std::vector<std::size_t>& keep, const Dependent& dependent) {
    // keep[from, to) is the block under test, everything outside it stays. Recursion as a function: the second half first, so the
    // indexes of the first half stay valid when the second half shrinks.
    const auto reduce = [&](const auto& self, std::size_t from, std::size_t to) -> void {
        if (from >= to) return;
        std::vector<std::size_t> without;
        without.reserve(keep.size());
        for (std::size_t k = 0; k < keep.size(); ++k)
            if (k < from || k >= to) without.push_back(keep[k]);
        if (dependent(without)) {
            keep = std::move(without);
            return;
        }
        if (to - from == 1) return;  // this one is needed
        const std::size_t mid = from + (to - from) / 2;
        self(self, mid, to);
        self(self, from, mid);
    };
    reduce(reduce, 0, keep.size());
}

} // namespace

// ------------------------------------------------------------------------------------------------ explain

std::optional<std::vector<std::string>> explainDependency(const Sketch& sketch, const std::string& explain, SolveStatus status,
                                                          const SolveOptions& options, bool bySolving) {
    if (status != SolveStatus::Redundant && status != SolveStatus::Conflicting && !(bySolving && status == SolveStatus::Failed)) return std::nullopt;
    const auto t0 = Clock::now();
    std::size_t e = sketch.constraints.size();
    for (std::size_t i = 0; i < sketch.constraints.size(); ++i)
        if (sketch.constraints[i].id == explain) e = i;
    // A reference dimension is never given to planegcs, so it repeats and contradicts nothing.
    if (e == sketch.constraints.size() || !sketch.constraints[e].driving) return std::nullopt;

    // Candidates: the other driving constraints of the connected group of the explained one. Everything outside the group is left out
    // of every diagnosis, so the time grows with the group, not with the sketch.
    Groups groups = connect(sketch);
    const std::string group = groups.find(explain);
    std::vector<std::size_t> candidates;
    for (std::size_t i = 0; i < sketch.constraints.size(); ++i) {
        const Constraint& c = sketch.constraints[i];
        if (i == e || !c.driving) continue;
        if (groups.find(c.id) == group) candidates.push_back(i);
    }

    // With e and the given candidates (ascending): sketch order, so the tags (and planegcs' choices among equals) stay as in the sketch.
    const auto withExplained = [&](const std::vector<std::size_t>& keep) {
        std::vector<std::size_t> all = keep;
        all.insert(std::upper_bound(all.begin(), all.end(), e), e);
        return withConstraints(sketch, all);
    };
    const auto timed = [&](const Sketch& s) {
        if (msSince(t0) > kExplainBudgetMs) throw OutOfTime{};
        return diagnose(s, options);
    };

    // A conflict that only the solution showed (bySolving): every subset is solved; it depends when it is refused as conflicting, and for
    // a sketch whose solve failed also when it fails (the solver's own way of finding no solution for rows that contradict each other).
    // A subset whose solution shrank a line only because of its start does not depend (refusedBySolving).
    const bool failedCounts = status == SolveStatus::Failed;

    try {
        if (bySolving) {
            if (msSince(t0) > kExplainBudgetMs) throw OutOfTime{};
            const std::optional<Trial> base = solveTrial(withConstraints(sketch, candidates), options, false);
            if (!base || base->status != SolveStatus::Solved) return std::nullopt;
        }
        // A partial redundancy the group already has without the explained constraint (a text whose anchor and direction are both
        // fixed) is no part of the answer: it is left out of the test below.
        const std::optional<Lists> before = bySolving ? std::optional<Lists>(Lists{}) : timed(withConstraints(sketch, candidates));
        if (!before || !before->conflicting.empty() || !before->redundant.empty()) return std::nullopt;
        const std::set<std::string> partialBefore(before->partial.begin(), before->partial.end());
        // Whether the explained constraint is still redundant (any list names a row; a redundant sketch can turn partly redundant as
        // rows are left out) or still conflicting together with the kept candidates.
        const auto dependent = [&](const std::vector<std::size_t>& keep) {
            if (bySolving) return refusedBySolving(withExplained(keep), options, t0, failedCounts);
            const std::optional<Lists> d = timed(withExplained(keep));
            if (!d) return false;
            if (status == SolveStatus::Conflicting) return !d->conflicting.empty();
            if (!d->conflicting.empty() || !d->redundant.empty()) return true;
            return std::any_of(d->partial.begin(), d->partial.end(), [&](const std::string& id) { return partialBefore.count(id) == 0; });
        };
        if (!dependent(candidates)) return std::nullopt;

        std::vector<std::size_t> keep = candidates;
        reduceByHalving(keep, dependent);
        // Nothing of the user's: the explained constraint alone repeats or contradicts internal equations of the curves.
        if (keep.empty()) return std::nullopt;
        std::vector<std::string> ids;
        ids.reserve(keep.size());
        for (std::size_t i : keep) ids.push_back(sketch.constraints[i].id);
        return ids;
    } catch (const OutOfTime&) {
        return std::nullopt;
    }
}

std::optional<std::vector<std::string>> explainCollapse(const Sketch& sketch, const std::string& curve, const SolveOptions& options) {
    const auto t0 = Clock::now();
    // Candidates: the driving constraints of the connected group of the curve (the rest cannot move it).
    Groups groups = connect(sketch);
    const std::string group = groups.find(curve);
    std::vector<std::size_t> candidates;
    for (std::size_t i = 0; i < sketch.constraints.size(); ++i) {
        const Constraint& c = sketch.constraints[i];
        if (c.driving && groups.find(c.id) == group) candidates.push_back(i);
    }
    // One constraint alone can only contradict the shape of a curve (a coincidence of both ends of one line), never another constraint.
    if (candidates.size() < 2) return std::nullopt;
    // A set collapses when its sketch is refused (Failed counts: a collapse is a failure); a line shrunk only because of its start does not
    // (refusedBySolving).
    const auto dependent = [&](const std::vector<std::size_t>& keep) { return refusedBySolving(withConstraints(sketch, keep), options, t0, true); };
    try {
        if (!dependent(candidates)) return std::nullopt;
        std::vector<std::size_t> keep = candidates;
        reduceByHalving(keep, dependent);
        if (keep.size() < 2) return std::nullopt;
        std::vector<std::string> ids;
        ids.reserve(keep.size());
        for (std::size_t i : keep) ids.push_back(sketch.constraints[i].id);
        return ids;
    } catch (const OutOfTime&) {
        return std::nullopt;
    }
}

// ------------------------------------------------------------------------------------------------ proposals

ProposalOutcome checkProposals(const Sketch& sketch, const std::vector<std::string>& proposals, const SolveOptions& options) {
    const auto t0 = Clock::now();
    // Priority of each proposal (its place in the list), by constraint index.
    std::map<std::size_t, std::size_t> priority;
    std::map<std::string, std::size_t> indexOf;
    for (std::size_t i = 0; i < sketch.constraints.size(); ++i) indexOf.emplace(sketch.constraints[i].id, i);
    std::vector<std::size_t> ordered;  // constraint indexes of the proposals in priority order
    for (std::size_t p = 0; p < proposals.size(); ++p) {
        const auto it = indexOf.find(proposals[p]);
        if (it == indexOf.end() || priority.count(it->second)) continue;
        priority.emplace(it->second, p);
        ordered.push_back(it->second);
    }
    std::vector<std::size_t> user;  // every other constraint, in sketch order
    for (std::size_t i = 0; i < sketch.constraints.size(); ++i)
        if (!priority.count(i)) user.push_back(i);

    // A sketch for a diagnosis: the user's constraints in sketch order, then the given proposals in priority order. planegcs, among
    // equally popular rows, prefers to name the latest one (GCS.cpp, identifyConflictingRedundantConstraints, rule 3), so it names
    // proposals of a lower priority first.
    const auto trial = [&](const std::vector<std::size_t>& given) {
        Sketch out = sketch;
        out.constraints.clear();
        out.constraints.reserve(user.size() + given.size());
        for (std::size_t i : user) out.constraints.push_back(sketch.constraints[i]);
        for (std::size_t i : given) out.constraints.push_back(sketch.constraints[i]);
        return out;
    };
    std::set<std::size_t> dropped;
    const auto finish = [&](bool cut) {
        ProposalOutcome o;
        o.cut = cut;
        std::vector<std::size_t> keep;
        for (std::size_t i = 0; i < sketch.constraints.size(); ++i)
            if (!dropped.count(i)) keep.push_back(i);
        o.kept = withConstraints(sketch, keep);
        for (std::size_t i : ordered)
            if (dropped.count(i)) o.dropped.push_back(sketch.constraints[i].id);
        return o;
    };

    // 1. Without any proposal: a sketch that solve() refuses or cannot solve keeps none (its status stays as it is).
    const std::optional<Trial> base = solveTrial(trial({}), options, true);
    if (!base || base->status != SolveStatus::Solved) {
        dropped.insert(ordered.begin(), ordered.end());
        return finish(false);
    }
    // What the solved sketch already names without the proposals (a text whose anchor and direction are both fixed, rows that only
    // repeat each other at the exact geometry) is not held against them.
    std::set<std::string> before(base->lists.redundant.begin(), base->lists.redundant.end());
    before.insert(base->lists.partial.begin(), base->lists.partial.end());
    const auto isNew = [&](const std::string& id) { return before.count(id) == 0; };
    const auto clean = [&](const std::optional<Trial>& d) {
        if (!d || d->status != SolveStatus::Solved || !d->lists.conflicting.empty()) return false;
        return std::none_of(d->lists.redundant.begin(), d->lists.redundant.end(), isNew) &&
               std::none_of(d->lists.partial.begin(), d->lists.partial.end(), isNew);
    };
    const auto timed = [&](const std::vector<std::size_t>& given) {
        if (msSince(t0) > kProposalsBudgetMs) throw OutOfTime{};
        return solveTrial(trial(given), options, true);
    };

    std::vector<std::size_t> kept = ordered;
    try {
        // 2. and 3. With every proposal left; while planegcs names proposals in a list, those are dropped (at most three rounds).
        bool done = false;
        bool knownUnclean = false;
        for (int round = 0; round < 3 && !done; ++round) {
            const std::optional<Trial> d = timed(kept);
            if (clean(d)) {
                done = true;
                break;
            }
            knownUnclean = true;
            if (!d) break;
            // A conflict names every row of the group that cannot hold together, also proposals that fit once the others are gone (a
            // parallel and a perpendicular that contradict an angle dimension only together): halving below, nothing dropped here.
            // A repetition names the rows that repeat others; those are dropped directly.
            if (!d->lists.conflicting.empty()) break;
            std::set<std::string> named(d->lists.redundant.begin(), d->lists.redundant.end());
            named.insert(d->lists.partial.begin(), d->lists.partial.end());
            std::vector<std::size_t> remaining;
            for (std::size_t i : kept) {
                if (named.count(sketch.constraints[i].id)) dropped.insert(i);
                else remaining.push_back(i);
            }
            if (remaining.size() == kept.size()) break;  // only constraints of the user are named: halving below
            kept = std::move(remaining);
            knownUnclean = false;
        }
        if (!done) {
            // 3b. Halving over the proposals left, in the order of priority: a part that keeps the sketch clean together with what is
            // accepted so far is accepted; one that does not is split; a single proposal that does not is dropped.
            std::vector<std::size_t> accepted;
            std::size_t next = 0;  // proposals before this index of `kept` are decided (for the cut)
            const auto process = [&](const auto& self, std::size_t from, std::size_t to, bool unclean) -> void {
                if (from >= to) return;
                if (!unclean) {
                    std::vector<std::size_t> given = accepted;
                    given.insert(given.end(), kept.begin() + static_cast<std::ptrdiff_t>(from), kept.begin() + static_cast<std::ptrdiff_t>(to));
                    if (clean(timed(given))) {
                        accepted.insert(accepted.end(), kept.begin() + static_cast<std::ptrdiff_t>(from), kept.begin() + static_cast<std::ptrdiff_t>(to));
                        next = to;
                        return;
                    }
                }
                if (to - from == 1) {
                    dropped.insert(kept[from]);
                    next = to;
                    return;
                }
                const std::size_t mid = from + (to - from) / 2;
                self(self, from, mid, false);
                self(self, mid, to, false);
            };
            try {
                process(process, 0, kept.size(), knownUnclean);
            } catch (const OutOfTime&) {
                for (std::size_t k = next; k < kept.size(); ++k) dropped.insert(kept[k]);
                return finish(true);
            }
        }
    } catch (const OutOfTime&) {
        // Still in the rounds: none of the proposals left was found clean yet.
        dropped.insert(kept.begin(), kept.end());
        return finish(true);
    }
    return finish(false);
}

} // namespace hc::sketch
