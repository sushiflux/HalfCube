// The work planegcs does, reported while it runs. planegcs has no way to stop a solve from outside: one run makes up to 100
// iterations, and each factorises a dense matrix of the whole system. This header is the place where the engine counts that work and
// ends a run that takes too much. planegcs itself stays unchanged; its own two seams are used:
//  - DogLeg writes one line to its log when it starts (with the size of the system) and one after every iteration, when its debugMode is
//    IterationLevel. Base/Console.h here hands those lines on (onSolverLog).
//  - The solve with drag targets (SQP) calls the free function qp_eq once per iteration. GCS.cpp is compiled with that name replaced by
//    hcMeasuredQpEq (cmake/HalfCubeDeps.cmake), which reports the work and calls the real one.
#ifndef HALFCUBE_PLANEGCS_SHIM_SOLVER_WORK_H
#define HALFCUBE_PLANEGCS_SHIM_SOLVER_WORK_H

namespace hc::planegcs
{

// Told the work of each iteration on the thread that solves. It may throw: the exception leaves planegcs through System::solve or
// System::initSolution, after which the system may only be destroyed (its constraints can still point into the run that ended) and the
// parameters hold what the last applySolution or resetToReference put there. A run that ends inside the test of redundant constraints
// leaves the equations' index of that test (a SubSystem) behind in memory; planegcs owns it through a plain pointer.
class WorkObserver
{
public:
    virtual ~WorkObserver() = default;
    // units: about the multiplications of the iteration's factorisation (see iterationWork and qpWork).
    virtual void spend(double units) = 0;
};

// The observer of this thread, or nullptr.
WorkObserver*& workObserver();

// One DogLeg iteration on a system of `rows` equations and `columns` unknowns: the LU factorisation with full pivoting. A
// matrix too large for the processor's cache counts for more, by its size.
double iterationWork(double rows, double columns);
// One iteration of the solve with drag targets: a QR factorisation with full pivoting, its orthogonal matrix and the reduced Hessian. In
// the units of iterationWork, fitted to measured times.
double qpWork(double rows, double columns);

// The diagnosis: two QR factorisations and, for each of the equations that depend on others, the search for the ones it depends on. The
// second part grows with the share of equations beyond the unknowns and is by far the larger one then.
double diagnosisWork(double rows, double columns);

// A line of planegcs' log.
void onSolverLog(const char* text);

}  // namespace hc::planegcs

#endif
