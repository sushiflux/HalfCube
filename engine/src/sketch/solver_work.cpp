#include "sketch/solver_work.hpp"

#include <SolverWork.h>

namespace hc::sketch {

namespace {

// Iterations of less work than this (about 5 ms) do not ask for a cancel; the solver phases do so anyway.
constexpr double kWorthCancelling = 1.0e7;

thread_local double lastWork = 0.0;

} // namespace

double& mostSolverWork() {
    static double most = kMostSolverWork;
    return most;
}

bool& countsIterations() {
    static bool counts = true;
    return counts;
}

class SolverWorkScope::Counter final : public planegcs::WorkObserver {
public:
    Counter(double most, const CancelCheck& cancelled, planegcs::WorkObserver* outer) : most_(most), cancelled_(cancelled), outer_(outer) {}

    void spend(double units) override {
        used_ += units;
        if (outer_) outer_->spend(units);
        else if (units >= kWorthCancelling) throwIfCancelled(cancelled_, "Solving the sketch");
        if (used_ > most_) throw OutOfSolverWork{};
    }
    double used() const { return used_; }
    planegcs::WorkObserver* outer() const { return outer_; }

private:
    double used_ = 0.0;
    const double most_;
    const CancelCheck cancelled_;
    planegcs::WorkObserver* const outer_;
};

SolverWorkScope::SolverWorkScope(const CancelCheck& cancelled) {
    planegcs::WorkObserver*& now = planegcs::workObserver();
    if (now) return;
    own_ = std::make_unique<Counter>(mostSolverWork(), cancelled, nullptr);
    now = own_.get();
    outermost_ = true;
}

SolverWorkScope::SolverWorkScope(double most, const CancelCheck& cancelled) {
    planegcs::WorkObserver*& now = planegcs::workObserver();
    own_ = std::make_unique<Counter>(most, cancelled, now);
    now = own_.get();
}

SolverWorkScope::~SolverWorkScope() {
    if (!own_) return;
    if (outermost_) lastWork = own_->used();
    planegcs::workObserver() = own_->outer();
}

void SolverWorkScope::spendDiagnosis(std::size_t equations, std::size_t unknowns) {
    planegcs::WorkObserver* now = planegcs::workObserver();
    if (now && equations > 0) now->spend(planegcs::diagnosisWork(static_cast<double>(equations), static_cast<double>(unknowns)));
}

double SolverWorkScope::lastSpent() { return lastWork; }

} // namespace hc::sketch
