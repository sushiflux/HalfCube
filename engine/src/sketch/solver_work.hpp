// The work one solve may take. planegcs repeats dense factorisations of a whole connected group until it converges, so the time of a solve
// depends on how many iterations a sketch needs, which nobody can tell from its size: up to 100 in every one of several passes, seconds
// each for a large group. solve() therefore counts the work of every iteration while it runs and gives up beyond kMostSolverWork.
//
// Counted in arithmetic, not in time: the same sketch gets the same answer on every machine, on a slow or busy one it only takes longer.
#pragma once

#include "core/errors.hpp"

#include <cstddef>
#include <memory>

namespace hc::sketch {

// The most work of one solve or drag step, with every pass, retry and search in it, in multiplications of the factorisations
// (third_party_shims/planegcs/SolverWork.h). Measured on a fast desktop PC: 1.6e9 to 2e9 of them a second, so at most about 12 s. The
// dearest sketches within maxSolverGroupSize that are drawn like real ones stay below: a drag step on a chain of 170 tangent arcs takes
// 1.3e10, a solve of a chain of lines, a grid or tied copies at most 8.1e9 (solver_work_test.cpp holds the smaller ones to their share).
// A machine four times slower needs about 50 s for all of it, still less than the time limit of a command.
inline constexpr double kMostSolverWork = 2.0e10;
// The value in use. Only tests change it.
double& mostSolverWork();
// The parts of it the direct solve and the one from the middle of a far figure may take when changed dimensions can also be led in steps
// (solveInSteps). Measured on groups up to maxSolverGroupSize: direct solves that find a solution take up to 0.78 of it, with rare ones
// beyond; the steps, where the direct solve finds none, about 0.05.
inline constexpr double kDirectShare = 0.8;
inline constexpr double kNearShare = 0.1;
// The most of it one search after the solve may take (explain, the constraints that collapse a curve). The searches have their own limits
// in time as well, but those are only looked at between two trials.
inline constexpr double kMostSearchWork = 1.0e10;
// The most work of the check of proposals. It runs before the solve and beside it, so that the solve has the same work with and without
// proposals; both together stay below the time limit of a command on a machine four times slower too. Close to what its own limit in
// time (kProposalsBudgetMs) allows on a fast desktop PC.
inline constexpr double kMostProposalWork = 3.0e9;

// Whether planegcs writes the log lines the iterations are counted from. Only tests switch it off, to compare the solutions.
bool& countsIterations();

// Thrown through planegcs when the work is used up. No std::exception, so no general handler on the way takes it for a failure of its own.
struct OutOfSolverWork {};

// Counts the work of the solves on this thread while it lives. The first one on a thread is that of the whole solve; one inside it (a
// trial that solves again) counts into it and changes nothing. A search opens one with `most`: its work counts for the whole solve and is
// limited to `most` as well. Opened with no solve around it (proposals), it counts for itself. Cancelling is also asked between two iterations, once they are large enough to be worth it.
class SolverWorkScope {
public:
    explicit SolverWorkScope(const CancelCheck& cancelled);
    SolverWorkScope(double most, const CancelCheck& cancelled);
    ~SolverWorkScope();
    SolverWorkScope(const SolverWorkScope&) = delete;
    SolverWorkScope& operator=(const SolverWorkScope&) = delete;

    // True for the scope of the whole solve: it is the one that turns OutOfSolverWork into an answer.
    bool outermost() const { return outermost_; }

    // Counts the diagnosis of a system before it starts: it runs in one piece. Throws OutOfSolverWork like an iteration does.
    static void spendDiagnosis(std::size_t equations, std::size_t unknowns);
    // The work of the last whole solve on this thread that has ended (tests).
    static double lastSpent();

private:
    class Counter;
    std::unique_ptr<Counter> own_;
    bool outermost_ = false;
};

} // namespace hc::sketch
