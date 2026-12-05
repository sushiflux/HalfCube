// Spike (a): a fit-point spline in planegcs, stored as a control-point spline (cubic, clamped, weights and knots as
// constants) whose interior fit points are tied to their knots with InternalAlignmentKnotPoint. The end fit points
// are the end poles themselves (no extra unknowns), as the solver test's driver does it.
//
// Questions: degrees of freedom, how dragging one fit point moves the other fit points and the curve, and how far
// the result lies from a fresh interpolation. The drag runs exactly like the engine's solveDrag: a temporary
// coincident constraint (tag -1) to a constant target, moved in steps of at most 1 mm, initSolution between steps.

#include <Constraints.h>
#include <GCS.h>
#include <Geo.h>

#include <Eigen/Dense>

#include <Geom2dAPI_Interpolate.hxx>
#include <Geom2dAPI_ProjectPointOnCurve.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_HArray1.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec2d.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

constexpr double kPi = 3.14159265358979323846;

struct P2 {
    double x = 0.0;
    double y = 0.0;
};

double dist(P2 a, P2 b) { return std::hypot(a.x - b.x, a.y - b.y); }

// planegcs keeps raw pointers into the parameter storage, so it must never reallocate (and stays contiguous in a
// fixed order, like the engine's ParameterBlock).
class Pool {
public:
    explicit Pool(std::size_t capacity) { values_.reserve(capacity); }
    double* add(double v) {
        if (values_.size() == values_.capacity()) throw std::logic_error("parameter pool full");
        values_.push_back(v);
        return &values_.back();
    }

private:
    std::vector<double> values_;
};

// The NURBS Book, algorithm A2.2, spread over all poles. flat: flattened knot vector, n: number of poles.
std::vector<double> basisAll(const std::vector<double>& flat, int p, int n, double u) {
    int k = p;
    if (u >= flat[static_cast<std::size_t>(n)]) {
        k = n - 1;
    } else {
        while (k < n - 1 && u >= flat[static_cast<std::size_t>(k + 1)]) ++k;
    }
    std::vector<double> N(static_cast<std::size_t>(p + 1), 0.0), left(N.size()), right(N.size());
    N[0] = 1.0;
    for (int j = 1; j <= p; ++j) {
        left[static_cast<std::size_t>(j)] = u - flat[static_cast<std::size_t>(k + 1 - j)];
        right[static_cast<std::size_t>(j)] = flat[static_cast<std::size_t>(k + j)] - u;
        double saved = 0.0;
        for (int r = 0; r < j; ++r) {
            const double tmp = N[static_cast<std::size_t>(r)] /
                               (right[static_cast<std::size_t>(r + 1)] + left[static_cast<std::size_t>(j - r)]);
            N[static_cast<std::size_t>(r)] = saved + right[static_cast<std::size_t>(r + 1)] * tmp;
            saved = left[static_cast<std::size_t>(j - r)] * tmp;
        }
        N[static_cast<std::size_t>(j)] = saved;
    }
    std::vector<double> all(static_cast<std::size_t>(n), 0.0);
    for (int j = 0; j <= p; ++j) all[static_cast<std::size_t>(k - p + j)] = N[static_cast<std::size_t>(j)];
    return all;
}

struct SplineDef {
    int degree = 3;
    std::vector<double> knots;  // distinct knots = fit point parameters
    std::vector<int> mults;
    std::vector<double> flat;
    std::vector<P2> poles;
};

std::vector<double> flatten(const std::vector<double>& knots, const std::vector<int>& mults) {
    std::vector<double> flat;
    for (std::size_t i = 0; i < knots.size(); ++i)
        for (int m = 0; m < mults[i]; ++m) flat.push_back(knots[i]);
    return flat;
}

// Factors of the second derivative at the start (P0, P1, P2) and at the end (Pm-3, Pm-2, Pm-1), up to a common scale:
// S'' ~ (P2 - P1) / b - (P1 - P0) / a with the knot spans of the first derivative's poles.
void naturalFactors(const SplineDef& s, int m, std::vector<double>& startF, std::vector<double>& endF) {
    const int p = s.degree;
    const auto& t = s.flat;
    auto span = [&](int i) { return t[static_cast<std::size_t>(i + p + 1)] - t[static_cast<std::size_t>(i + 1)]; };
    const double a = span(0), b = span(1);
    startF = {1.0 / a, -(1.0 / a + 1.0 / b), 1.0 / b};
    const double c0 = span(m - 3), c1 = span(m - 2);
    endF = {1.0 / c0, -(1.0 / c0 + 1.0 / c1), 1.0 / c1};
}

// Cubic interpolation through the fit points at the given knots with natural ends (S'' = 0 at both ends).
std::vector<P2> interpolateNatural(const SplineDef& shape, const std::vector<P2>& fit) {
    const int n = static_cast<int>(fit.size());
    const int m = n + 2;
    Eigen::MatrixXd A = Eigen::MatrixXd::Zero(m, m);
    Eigen::VectorXd bx = Eigen::VectorXd::Zero(m), by = Eigen::VectorXd::Zero(m);
    for (int i = 0; i < n; ++i) {
        const auto N = basisAll(shape.flat, shape.degree, m, shape.knots[static_cast<std::size_t>(i)]);
        for (int j = 0; j < m; ++j) A(i, j) = N[static_cast<std::size_t>(j)];
        bx(i) = fit[static_cast<std::size_t>(i)].x;
        by(i) = fit[static_cast<std::size_t>(i)].y;
    }
    std::vector<double> sf, ef;
    naturalFactors(shape, m, sf, ef);
    for (int j = 0; j < 3; ++j) {
        A(n, j) = sf[static_cast<std::size_t>(j)];
        A(n + 1, m - 3 + j) = ef[static_cast<std::size_t>(j)];
    }
    const Eigen::PartialPivLU<Eigen::MatrixXd> lu(A);
    const Eigen::VectorXd x = lu.solve(bx), y = lu.solve(by);
    std::vector<P2> poles(static_cast<std::size_t>(m));
    for (int j = 0; j < m; ++j) poles[static_cast<std::size_t>(j)] = {x(j), y(j)};
    return poles;
}

occ::handle<Geom2d_BSplineCurve> toOcct(const SplineDef& s, const std::vector<P2>& poles) {
    NCollection_Array1<gp_Pnt2d> P(1, static_cast<int>(poles.size()));
    for (std::size_t i = 0; i < poles.size(); ++i) P.SetValue(static_cast<int>(i) + 1, gp_Pnt2d(poles[i].x, poles[i].y));
    NCollection_Array1<double> K(1, static_cast<int>(s.knots.size()));
    NCollection_Array1<int> M(1, static_cast<int>(s.knots.size()));
    for (std::size_t i = 0; i < s.knots.size(); ++i) {
        K.SetValue(static_cast<int>(i) + 1, s.knots[i]);
        M.SetValue(static_cast<int>(i) + 1, s.mults[i]);
    }
    return new Geom2d_BSplineCurve(P, K, M, s.degree);
}

occ::handle<Geom2d_BSplineCurve> interpolateOcct(const std::vector<P2>& fit) {
    auto pts = new NCollection_HArray1<gp_Pnt2d>(1, static_cast<int>(fit.size()));
    for (std::size_t i = 0; i < fit.size(); ++i) pts->SetValue(static_cast<int>(i) + 1, gp_Pnt2d(fit[i].x, fit[i].y));
    Geom2dAPI_Interpolate interp(pts, false, 1e-7);
    interp.Perform();
    if (!interp.IsDone()) throw std::runtime_error("OCCT interpolation failed");
    return interp.Curve();
}

// Distance from a point to a curve (nearest projection, or the nearer end when no projection exists).
double distToCurve(const gp_Pnt2d& p, const occ::handle<Geom2d_Curve>& c) {
    Geom2dAPI_ProjectPointOnCurve proj(p, c);
    double d = std::min(p.Distance(c->Value(c->FirstParameter())), p.Distance(c->Value(c->LastParameter())));
    if (proj.NbPoints() > 0) d = std::min(d, proj.LowerDistance());
    return d;
}

// Two-sided sampled distance between two curves (approximate Hausdorff distance), 400 samples each way.
double curveDeviation(const occ::handle<Geom2d_Curve>& a, const occ::handle<Geom2d_Curve>& b) {
    double worst = 0.0;
    for (int pass = 0; pass < 2; ++pass) {
        const auto& from = pass == 0 ? a : b;
        const auto& to = pass == 0 ? b : a;
        const double u0 = from->FirstParameter(), u1 = from->LastParameter();
        for (int i = 0; i <= 400; ++i) worst = std::max(worst, distToCurve(from->Value(u0 + (u1 - u0) * i / 400.0), to));
    }
    return worst;
}

// Largest pointwise difference at equal parameters inside the knot span [k0, k1] (same knot vector on both curves).
double spanDifference(const occ::handle<Geom2d_Curve>& a, const occ::handle<Geom2d_Curve>& b, double k0, double k1) {
    double worst = 0.0;
    for (int i = 0; i <= 100; ++i) {
        const double u = k0 + (k1 - k0) * i / 100.0;
        worst = std::max(worst, a->Value(u).Distance(b->Value(u)));
    }
    return worst;
}

struct Options {
    bool naturalEnds = false;    // second derivative zero at both ends, two linear equations per end
    bool holdOthers = false;     // the other fit points get drag targets at their current positions
    bool tangentLine = false;    // a line ending in the spline start, tangent there (AngleViaPoint, locked 0 or pi)
    bool pointOnSpline = false;  // a free point bound to the curve with PointOnBSpline and its own hidden parameter
};

struct Outcome {
    int dof = -1;
    std::size_t conflicting = 0;
    std::size_t redundant = 0;
    int steps = 0;
    bool complete = true;
    double ms = 0.0;
    std::vector<P2> poles;
    std::vector<P2> fit;
    double tangentResidualDeg = 0.0;
    double pointOnCurveResidual = 0.0;
    double pointOnCurveMoved = 0.0;
};

Outcome runCase(const SplineDef& def, const std::vector<P2>& fit0, const Options& o, int dragIndex, P2 target) {
    const auto t0 = std::chrono::steady_clock::now();
    const int n = static_cast<int>(fit0.size());
    const int m = static_cast<int>(def.poles.size());
    Pool pool(4096);
    GCS::System sys;
    sys.debugMode = GCS::NoDebug;
    std::vector<double*> unknowns;

    // Poles first (x, y), then the interior fit points, then the constants of the spline, then the extras.
    std::vector<GCS::Point> poles;
    for (const P2& p : def.poles) {
        double* x = pool.add(p.x);
        double* y = pool.add(p.y);
        unknowns.push_back(x);
        unknowns.push_back(y);
        poles.emplace_back(x, y);
    }
    std::vector<GCS::Point> fitPts(static_cast<std::size_t>(n));
    fitPts.front() = poles.front();
    fitPts.back() = poles.back();
    for (int i = 1; i < n - 1; ++i) {
        double* x = pool.add(fit0[static_cast<std::size_t>(i)].x);
        double* y = pool.add(fit0[static_cast<std::size_t>(i)].y);
        unknowns.push_back(x);
        unknowns.push_back(y);
        fitPts[static_cast<std::size_t>(i)] = GCS::Point(x, y);
    }
    GCS::BSpline b;
    b.poles = poles;
    for (int j = 0; j < m; ++j) b.weights.push_back(pool.add(1.0));
    for (double k : def.knots) b.knots.push_back(pool.add(k));
    b.mult = def.mults;
    b.degree = def.degree;
    b.periodic = false;
    b.setupFlattenedKnots();
    b.start = b.poles.front();
    b.end = b.poles.back();
    b.knotpointGeoids.assign(b.knots.size(), -2000);

    for (int i = 1; i < n - 1; ++i)
        sys.addConstraintInternalAlignmentKnotPoint(b, fitPts[static_cast<std::size_t>(i)], static_cast<unsigned>(i), 0, true);

    if (o.naturalEnds) {
        std::vector<double> sf, ef;
        naturalFactors(def, m, sf, ef);
        double* zero = pool.add(0.0);
        auto addLin = [&](const std::vector<double>& f, int first) {
            for (int axis = 0; axis < 2; ++axis) {
                std::vector<double*> pvec{zero};
                for (int j = 0; j < 3; ++j) {
                    const GCS::Point& p = poles[static_cast<std::size_t>(first + j)];
                    pvec.push_back(axis == 0 ? p.x : p.y);
                }
                for (int j = 0; j < 3; ++j) pvec.push_back(b.weights[static_cast<std::size_t>(first + j)]);
                auto* c = new GCS::ConstraintWeightedLinearCombination(3, pvec, f);
                c->setTag(0);
                sys.addConstraint(c);
            }
        };
        addLin(sf, 0);
        addLin(ef, m - 3);
    }

    GCS::Line line;
    double* lockedAngle = nullptr;
    if (o.tangentLine) {
        // A line from Q to the spline start, Q placed backwards along the start tangent.
        const P2 p0 = def.poles[0], p1 = def.poles[1];
        const double len = dist(p0, p1);
        double* qx = pool.add(p0.x - 20.0 * (p1.x - p0.x) / len);
        double* qy = pool.add(p0.y - 20.0 * (p1.y - p0.y) / len);
        unknowns.push_back(qx);
        unknowns.push_back(qy);
        line.p1 = GCS::Point(qx, qy);
        line.p2 = b.start;
        lockedAngle = pool.add(0.0);
        const double now = sys.calculateAngleViaPoint(line, b, b.start);
        // Locked to the nearer of 0 and pi, as the engine's tangent at a shared endpoint (sketch_solver.cpp:485-502).
        *lockedAngle = std::abs(std::remainder(now, 2.0 * kPi)) < kPi / 2.0 ? 0.0 : kPi;
        sys.addConstraintAngleViaPoint(line, b, b.start, lockedAngle, 1, true);
    }

    GCS::Point onPt;
    double* onParam = nullptr;
    P2 onStart;
    if (o.pointOnSpline) {
        const double u = 0.5 * (def.knots[1] + def.knots[2]);
        const auto c = toOcct(def, def.poles);
        const gp_Pnt2d p = c->Value(u);
        onStart = {p.X(), p.Y()};
        double* x = pool.add(p.X());
        double* y = pool.add(p.Y());
        onParam = pool.add(u);
        unknowns.push_back(x);
        unknowns.push_back(y);
        unknowns.push_back(onParam);
        onPt = GCS::Point(x, y);
        sys.addConstraintPointOnBSpline(onPt, b, onParam, 2, true);
    }

    // Drag targets last: the dragged fit point, plus the held ones at their current positions.
    struct Drag {
        int index;
        double* tx;
        double* ty;
        P2 from;
        P2 to;
    };
    std::vector<Drag> drags;
    for (int i = 0; i < n; ++i) {
        if (i != dragIndex && !o.holdOthers) continue;
        const P2 from = fit0[static_cast<std::size_t>(i)];
        const P2 to = i == dragIndex ? target : from;
        Drag d{i, pool.add(from.x), pool.add(from.y), from, to};
        GCS::Point tp(d.tx, d.ty);
        sys.addConstraintP2PCoincident(tp, fitPts[static_cast<std::size_t>(i)], GCS::DefaultTemporaryConstraint, true);
        drags.push_back(d);
    }

    sys.declareUnknowns(unknowns);
    sys.initSolution(GCS::DogLeg);
    Outcome out;
    out.dof = sys.dofsNumber();
    std::vector<int> conflicting, redundant;
    sys.getConflicting(conflicting);
    sys.getRedundant(redundant);
    out.conflicting = conflicting.size();
    out.redundant = redundant.size();

    const double longest = dist(fit0[static_cast<std::size_t>(dragIndex)], target);
    const int steps = std::max(1, static_cast<int>(std::ceil(longest / 1.0)));
    for (int k = 1; k <= steps; ++k) {
        const double t = static_cast<double>(k) / steps;
        for (Drag& d : drags) {
            *d.tx = d.from.x + (d.to.x - d.from.x) * t;
            *d.ty = d.from.y + (d.to.y - d.from.y) * t;
        }
        if (k > 1) sys.initSolution(GCS::DogLeg);
        if (sys.solve(true, GCS::DogLeg) != GCS::Success) {
            out.complete = false;
            break;
        }
        sys.applySolution();
        ++out.steps;
    }
    for (const GCS::Point& p : poles) out.poles.push_back({*p.x, *p.y});
    for (const GCS::Point& p : fitPts) out.fit.push_back({*p.x, *p.y});
    if (o.tangentLine) {
        const double a = sys.calculateAngleViaPoint(line, b, b.start);
        out.tangentResidualDeg = std::abs(std::remainder(a - *lockedAngle, 2.0 * kPi)) * 180.0 / kPi;
    }
    if (o.pointOnSpline) {
        const auto c = toOcct(def, out.poles);
        const gp_Pnt2d p(*onPt.x, *onPt.y);
        out.pointOnCurveResidual = p.Distance(c->Value(*onParam));
        out.pointOnCurveMoved = dist(onStart, {*onPt.x, *onPt.y});
    }
    sys.clear();
    out.ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    return out;
}

void report(const char* name, const SplineDef& def, const std::vector<P2>& fit0, int dragIndex, P2 target,
            const Options& o) {
    const Outcome r = runCase(def, fit0, o, dragIndex, target);
    double drift = 0.0;
    for (std::size_t i = 0; i < fit0.size(); ++i)
        if (static_cast<int>(i) != dragIndex) drift = std::max(drift, dist(fit0[i], r.fit[i]));
    const double dragErr = dist(r.fit[static_cast<std::size_t>(dragIndex)], target);
    double poleMove = 0.0;
    for (std::size_t i = 0; i < def.poles.size(); ++i) poleMove = std::max(poleMove, dist(def.poles[i], r.poles[i]));
    const auto solved = toOcct(def, r.poles);
    double knotRes = 0.0;
    for (std::size_t i = 0; i < r.fit.size(); ++i) {
        const gp_Pnt2d p = solved->Value(def.knots[i]);
        knotRes = std::max(knotRes, std::hypot(p.X() - r.fit[i].x, p.Y() - r.fit[i].y));
    }
    // References: natural interpolation with the same knots through the fit points where they ended up (R1), the
    // same through the fit points a user would expect (others unmoved, dragged one at the target) (R1x), OCCT's fresh
    // interpolation through the expected points (R2), and the curve before the drag (R0).
    std::vector<P2> expected = fit0;
    expected[static_cast<std::size_t>(dragIndex)] = target;
    const auto r1 = toOcct(def, interpolateNatural(def, r.fit));
    const auto r1x = toOcct(def, interpolateNatural(def, expected));
    const auto r2 = interpolateOcct(expected);
    const auto r0 = toOcct(def, def.poles);
    std::printf("%s\n", name);
    std::printf("  dof %d, conflicting %zu, redundant %zu, steps %d%s, %.2f ms\n", r.dof, r.conflicting, r.redundant,
                r.steps, r.complete ? "" : " (incomplete)", r.ms);
    std::printf("  dragged fit point error %.2e mm, max drift of the other fit points %.4f mm, max pole move %.3f mm\n",
                dragErr, drift, poleMove);
    std::printf("  fit points on the curve at their knots: max residual %.2e mm\n", knotRes);
    std::printf("  deviation from: R1 natural through own fit points %.4f mm, R1x natural through expected points "
                "%.4f mm, R2 fresh OCCT interpolation %.4f mm, R0 curve before %.3f mm\n",
                curveDeviation(solved, r1), curveDeviation(solved, r1x), curveDeviation(solved, r2),
                curveDeviation(solved, r0));
    std::printf("  change against R0 per knot span (pointwise):");
    for (std::size_t i = 0; i + 1 < def.knots.size(); ++i)
        std::printf(" [%zu] %.3f", i, spanDifference(solved, r0, def.knots[i], def.knots[i + 1]));
    std::printf(" mm\n");
    if (o.tangentLine) std::printf("  tangent line at the start: angle residual %.2e deg\n", r.tangentResidualDeg);
    if (o.pointOnSpline)
        std::printf("  point on spline: residual %.2e mm, slid %.3f mm\n", r.pointOnCurveResidual, r.pointOnCurveMoved);
    std::printf("  fit points after:");
    for (const P2& p : r.fit) std::printf(" (%.3f, %.3f)", p.x, p.y);
    std::printf("\n");
}

}  // namespace

int main() {
    try {
        const std::vector<P2> fit = {{0, 0}, {20, 15}, {40, 0}, {60, 15}, {80, 0}};
        const auto occ = interpolateOcct(fit);
        SplineDef def;
        def.degree = occ->Degree();
        for (int i = 1; i <= occ->NbKnots(); ++i) {
            def.knots.push_back(occ->Knot(i));
            def.mults.push_back(occ->Multiplicity(i));
        }
        def.flat = flatten(def.knots, def.mults);
        def.poles = interpolateNatural(def, fit);
        std::printf("start poles (natural ends):");
        for (const P2& p : def.poles) std::printf(" (%.4f, %.4f)", p.x, p.y);
        std::printf("\n");
        std::printf("fit points 5: (0,0) (20,15) (40,0) (60,15) (80,0); OCCT Geom2dAPI_Interpolate: degree %d, %d poles, "
                    "knots",
                    occ->Degree(), occ->NbPoles());
        for (std::size_t i = 0; i < def.knots.size(); ++i) std::printf(" %.4f(x%d)", def.knots[i], def.mults[i]);
        std::printf("\nstart curve: natural ends with OCCT's knots; deviation from OCCT's own end conditions %.3f mm\n\n",
                    curveDeviation(toOcct(def, def.poles), occ));

        const P2 target{40, 10};
        report("B  knot alignment only, nothing held; drag fit point 2 (40,0) -> (40,10)", def, fit, 2, target, {});
        report("A  knot alignment, other fit points held by drag targets", def, fit, 2, target, {false, true});
        report("C  knot alignment + natural ends, nothing held", def, fit, 2, target, {true, false});
        report("D  knot alignment + natural ends, other fit points held", def, fit, 2, target, {true, true});
        report("D' as D, fit point 1 (20,15) -> (20,45)", def, fit, 1, {20, 45}, {true, true});
        report("E  as D plus a tangent line at the start and a point on the spline", def, fit, 2, target,
               {true, true, true, true});
        report("F  as B plus a tangent line at the start and a point on the spline", def, fit, 2, target,
               {false, false, true, true});
        // Larger spline: 12 fit points on a wave, drag the 6th by 15 mm.
        std::vector<P2> wave;
        for (int i = 0; i < 12; ++i) wave.push_back({i * 10.0, 8.0 * std::sin(i * 0.9)});
        const auto occ12 = interpolateOcct(wave);
        SplineDef def12;
        def12.degree = occ12->Degree();
        for (int i = 1; i <= occ12->NbKnots(); ++i) {
            def12.knots.push_back(occ12->Knot(i));
            def12.mults.push_back(occ12->Multiplicity(i));
        }
        def12.flat = flatten(def12.knots, def12.mults);
        def12.poles = interpolateNatural(def12, wave);
        const P2 t12{wave[5].x, wave[5].y + 15.0};
        report("G  12 fit points, nothing held, drag fit point 5 by 15 mm", def12, wave, 5, t12, {});
        report("H  12 fit points, natural ends, others held, drag fit point 5 by 15 mm", def12, wave, 5, t12,
               {true, true});
    } catch (const std::exception& e) {
        std::fprintf(stderr, "error: %s\n", e.what());
        return 1;
    }
    return 0;
}
