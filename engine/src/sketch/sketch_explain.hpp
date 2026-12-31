// What the sketch solver says beyond planegcs' own lists: the existing constraints that make a
// new one redundant or conflicting (SolveOptions::explain), and the check of proposed constraints (SolveOptions::proposals). Both
// only look at sketches made from the given one by leaving constraints out: the search diagnoses them at the given geometry, the
// check of proposals solves each one. Internal to the sketch solver: solve() calls them, nothing else does.
//
// Rules this keeps:
// - It names what takes part, nothing more: no constraint is swapped, previewed or chosen as a replacement.
// - Every constraint stays an equation without a direction; leaving one out for a diagnosis is the only change made.
#pragma once

#include "sketch/sketch.hpp"
#include "sketch/sketch_solver.hpp"

#include <optional>
#include <string>
#include <vector>

namespace hc::sketch {

// Time of the search for SolveOptions::explain (1 s). Past it, or past its work (kMostSearchWork, solver_work.hpp), the answer has no
// SolveResult::explained and the application names the constraints as before.
inline constexpr double kExplainBudgetMs = 1000.0;
// Time of the check of SolveOptions::proposals. Past it, or past its work (kMostProposalWork, solver_work.hpp),
// the proposals not checked yet are dropped (SolveResult::proposalsCut).
inline constexpr double kProposalsBudgetMs = 2000.0;

// The smallest set of the other constraints and driving dimensions of `sketch` that, together with the constraint or dimension
// `explain`, is redundant (status Redundant) or conflicting (status Conflicting); `status` is the status of the whole sketch, which
// solve() has diagnosed already.
// Candidates: the constraints and driving dimensions of the connected group of `explain` (the geometry joined to its references
// through constraints, curves and patterns; fixed references and fixed geometry join nothing); the internal equations of curves and
// the patterns are part of every diagnosis, constraints outside the group of none. A deletion search with halving
// (QuickXplain-like): leave a block of the candidates out and diagnose whether `explain` with the rest still depends on them; keep
// the block out if so, otherwise split it. "Depends": for status Conflicting a conflicting list; for status Redundant any list
// (redundant, conflicting, or partly redundant beyond what the group without `explain` already had: a text with fixed anchor and
// direction stays out of the answer). This needs O(k log n) diagnoses for a set of k out of n candidates.
// bySolving (a conflict solve() found only by measuring the solution, SolveResult::unsatisfied, or a sketch whose solve failed although
// planegcs named nothing, status Failed): each subset is solved as solve() solves it instead of diagnosed (without the second diagnosis
// of a solved sketch: only its status counts), and "depends" means its status is Conflicting, for status Failed also Failed; the group
// without `explain` must solve cleanly. A subset that failed because its solution shrank a line is solved once more with that line
// turned; when it solves from there, the shrinking came from the start (a vertical on a line lying exactly horizontal) and the subset
// does not depend.
// Returns the set without `explain`, in sketch order; nothing when kExplainBudgetMs ran out, the group without `explain` is already
// redundant or conflicting, or no constraint of the user takes part (only internal equations of curves). Polls options.cancelled
// between diagnoses (EngineError "cancelled").
std::optional<std::vector<std::string>> explainDependency(const Sketch& sketch, const std::string& explain, SolveStatus status,
                                                          const SolveOptions& options, bool bySolving = false);

// The smallest set of driving constraints and dimensions of `sketch` whose solution collapses a curve (SolveResult::collapsed: horizontal
// and vertical on one line), for a solve that had no constraint to explain (a rebuild, an edit without explain; SolveOptions::nameCollapse).
// `curve` is the curve the solve of the whole sketch collapsed; candidates are the driving constraints of its connected group (as for
// explainDependency). Each subset is solved as solve() solves it and collapses when it is refused (Conflicting or Failed); a subset that
// shrank a line only because of its start (a vertical on a line lying exactly horizontal) does not (solved once more with the line turned,
// as explainDependency does). A deletion search with halving over the candidates, within kExplainBudgetMs.
// Returns the set in sketch order when it has two or more constraints; nothing when the time ran out, the candidates do not collapse
// anything on their own, or a single constraint is enough (it contradicts the shape of the curve, not another constraint: a coincidence
// of both ends of one line). Polls options.cancelled between the trials (EngineError "cancelled").
std::optional<std::vector<std::string>> explainCollapse(const Sketch& sketch, const std::string& curve, const SolveOptions& options);

// What checkProposals kept and left out.
struct ProposalOutcome {
    Sketch kept;                       // `sketch` without the dropped proposals; solve() solves this one
    std::vector<std::string> dropped;  // the proposals left out, in the order of the proposals
    bool cut = false;                  // the time or the work of the check ran out; the proposals not checked by then are in dropped
};

// Keeps each proposal (ids of geometric constraints of `sketch`, in the order of priority) only when it makes the sketch neither
// redundant nor conflicting nor partly redundant nor unsolvable. Every trial is solved as solve() solves it and judged by the
// diagnosis that goes with its status, at the solved geometry when it was solved: a drawn sketch is only nearly right-angled, and
// a proposal the others already imply has a row of its own at the drawn geometry.
//  1. solve the sketch without any proposal; when solve() refuses it or cannot solve it, every proposal is dropped;
//  2. solve it with every proposal; when it is solved and no list names anything new, every proposal is kept;
//  3. otherwise drop the proposals planegcs names as redundant or partly redundant and solve again (at most 3 rounds); when planegcs
//     names a conflict (its list holds the whole group that cannot hold together, also proposals that fit without the others), only
//     constraints of the user, or nothing (a contradiction only the solve finds), halve the proposals in the order of priority: a half
//     that keeps the sketch clean is kept, one that does not is split again, and a single proposal that does not is dropped.
// "New" ignores what the solved sketch without the proposals already names (redundant or partly redundant). The trials list the
// user's constraints in sketch order and then the proposals in the order of priority, so planegcs, which names the latest of
// equally popular rows, names proposals of a lower priority first.
// Polls options.cancelled between the trials (EngineError "cancelled").
ProposalOutcome checkProposals(const Sketch& sketch, const std::vector<std::string>& proposals, const SolveOptions& options);

} // namespace hc::sketch
