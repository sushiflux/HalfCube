#include "SolverWork.h"

#include "qp_eq.h"

#include <algorithm>
#include <cstdlib>
#include <cstring>

namespace hc::planegcs
{

namespace
{

// The number after `name` in `text`, or 0.
double numberAfter(const char* text, const char* name)
{
    const char* at = std::strstr(text, name);
    return at ? std::strtod(at + std::strlen(name), nullptr) : 0.0;
}

// The multiplications of an elimination with full pivoting.
double elimination(double rows, double columns)
{
    const double p = std::min(rows, columns), q = std::max(rows, columns);
    return p * p * q / 2.0 - p * p * p / 6.0;
}

// The entries of a matrix (16 MB) from which on memory, not arithmetic, decides how long an elimination takes.
constexpr double kEntriesInCache = 2.0e6;

}  // namespace

WorkObserver*& workObserver()
{
    static thread_local WorkObserver* observer = nullptr;
    return observer;
}

double iterationWork(double rows, double columns)
{
    return elimination(rows, columns) * std::max(1.0, rows * columns / kEntriesInCache);
}

double diagnosisWork(double rows, double columns)
{
    const double beyond = std::max(0.0, 1.0 - columns / rows);
    return 0.5 * elimination(rows, columns) + 6.0 * beyond * iterationWork(rows, columns);
}

double qpWork(double rows, double columns)
{
    return 2.5 * iterationWork(rows, columns) + columns * columns * std::max(0.0, columns - rows);
}

void onSolverLog(const char* text)
{
    static thread_local double perIteration = 0.0;
    WorkObserver* observer = workObserver();
    if (!observer) {
        return;
    }
    if (std::strncmp(text, "DL: tolg", 8) == 0) {
        perIteration = iterationWork(numberAfter(text, "csize: "), numberAfter(text, "xsize: "));
    }
    else if (std::strncmp(text, "DL, Iteration", 13) == 0) {
        observer->spend(perIteration);
    }
}

}  // namespace hc::planegcs

int hcMeasuredQpEq(
    Eigen::MatrixXd& H,
    Eigen::VectorXd& g,
    Eigen::MatrixXd& A,
    Eigen::VectorXd& c,
    Eigen::VectorXd& x,
    Eigen::MatrixXd& Y,
    Eigen::MatrixXd& Z
)
{
    if (hc::planegcs::WorkObserver* observer = hc::planegcs::workObserver()) {
        observer->spend(hc::planegcs::qpWork(static_cast<double>(A.rows()), static_cast<double>(A.cols())));
    }
    return qp_eq(H, g, A, c, x, Y, Z);
}
