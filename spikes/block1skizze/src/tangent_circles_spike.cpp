// Spike (b): start solutions for the circle tools "2 tangents + radius" and "3 tangents" with OCCT's Geom2dGcc
// (which hands lines and circles to the analytic GccAna and runs an iterative solver for other curves).
//
// Questions: how many solutions per case, how exact (distance residual |dist(centre, touch point) - r| and the angle
// between the radius and the curve normal at the touch point), how long, and which OCCT libraries are needed.

#include <GCE2d_MakeCircle.hxx>
#include <Geom2dAPI_ProjectPointOnCurve.hxx>
#include <GCE2d_MakeEllipse.hxx>
#include <GCE2d_MakeLine.hxx>
#include <Geom2dAPI_Interpolate.hxx>
#include <Geom2dAdaptor_Curve.hxx>
#include <Geom2dGcc.hxx>
#include <Geom2dGcc_Circ2d2TanRad.hxx>
#include <Geom2dGcc_Circ2d3Tan.hxx>
#include <Geom2dGcc_QualifiedCurve.hxx>
#include <GccAna_Circ2d3Tan.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <Geom2d_Circle.hxx>
#include <Geom2d_Ellipse.hxx>
#include <Geom2d_Line.hxx>
#include <Geom2d_TrimmedCurve.hxx>
#include <NCollection_HArray1.hxx>
#include <Standard_Failure.hxx>
#include <gp_Circ2d.hxx>
#include <gp_Elips2d.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec2d.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <functional>
#include <typeinfo>
#include <string>
#include <vector>

namespace {

constexpr double kPi = 3.14159265358979323846;

occ::handle<Geom2d_Curve> segment(double x1, double y1, double x2, double y2) {
    return GCE2d_MakeLine(gp_Pnt2d(x1, y1), gp_Pnt2d(x2, y2)).Value();
}

occ::handle<Geom2d_Curve> circle(double cx, double cy, double r) {
    return GCE2d_MakeCircle(gp_Pnt2d(cx, cy), r).Value();
}

occ::handle<Geom2d_Curve> ellipse(double cx, double cy, double a, double b) {
    return GCE2d_MakeEllipse(gp_Elips2d(gp_Ax2d(gp_Pnt2d(cx, cy), gp_Dir2d(1, 0)), a, b)).Value();
}

occ::handle<Geom2d_Curve> spline(const std::vector<gp_Pnt2d>& pts) {
    auto arr = new NCollection_HArray1<gp_Pnt2d>(1, static_cast<int>(pts.size()));
    for (std::size_t i = 0; i < pts.size(); ++i) arr->SetValue(static_cast<int>(i) + 1, pts[i]);
    Geom2dAPI_Interpolate it(arr, false, 1e-7);
    it.Perform();
    return it.Curve();
}

// A finite segment: the iterative solver needs finite parameter bounds (Geom2dGcc_Circ2d3TanIter.cxx:85-90 takes them
// from the curve), and sketch lines are segments anyway. Its adaptor still reports GeomAbs_Line, so pure line/circle
// cases keep the analytic path.
occ::handle<Geom2d_Curve> trimmed(const occ::handle<Geom2d_Curve>& line, double length) {
    return new Geom2d_TrimmedCurve(line, 0.0, length);
}

// Independent tangency check, not relying on what the algorithm reports: the touch points of a circle tangent to a
// curve are normal projections of its centre with distance r, so the best |distance - r| over all projections of
// the centre (plus the curve ends) is the residual. Returns the residual in mm.
double tangencyResidual(const gp_Circ2d& c, const occ::handle<Geom2d_Curve>& crv) {
    Geom2dAPI_ProjectPointOnCurve proj(c.Location(), crv);
    double best = 1e300;
    for (int i = 1; i <= proj.NbPoints(); ++i) best = std::min(best, std::abs(proj.Distance(i) - c.Radius()));
    return best;
}

struct Arg {
    const char* name;
    occ::handle<Geom2d_Curve> curve;
    double startParam;  // start value of the iterative solver (ignored for lines and circles)
};

// Start parameter from a click point: the parameter of its nearest projection onto the curve.
double paramFromClick(const occ::handle<Geom2d_Curve>& crv, double x, double y) {
    Geom2dAPI_ProjectPointOnCurve proj(gp_Pnt2d(x, y), crv);
    return proj.NbPoints() > 0 ? proj.LowerDistanceParameter() : crv->FirstParameter();
}

template <typename Algo>
void printSolutions(const Algo& algo, const std::vector<Arg>& args, double ms) {
    if (!algo.IsDone()) {
        std::printf("  not done, %.3f ms\n", ms);
        return;
    }
    const int n = algo.NbSolutions();
    double worst = 0.0;
    int falseOnes = 0;
    std::printf("  %d solution(s), %.3f ms\n", n, ms);
    for (int i = 1; i <= n; ++i) {
        const gp_Circ2d c = algo.ThisSolution(i);
        double res = 0.0;
        for (const Arg& a : args) res = std::max(res, tangencyResidual(c, a.curve));
        std::printf("    centre (%.4f, %.4f) r %.4f, tangency residual %.2e mm%s\n", c.Location().X(), c.Location().Y(),
                    c.Radius(), res, res > 1e-6 ? "  <- NOT tangent" : "");
        if (res > 1e-6) ++falseOnes;
        else worst = std::max(worst, res);
    }
    if (n > 0) std::printf("  worst residual of the true solutions %.2e mm, false solutions %d\n", worst, falseOnes);
}

// Own damped Newton for "circle tangent to three curves", as an alternative to Geom2dGcc_Circ2d3TanIter.
// Unknowns (cx, cy, r, u1, u2, u3); per curve i with P = C(u), T = C'(u):
//   |c - P|^2 - r^2 = 0      (the touch point lies on the circle)
//   (c - P) . T     = 0      (the radius is normal to the curve there)
// Start: u from the click points, centre and radius from the circle through the three projected points.
bool solveGauss(double A[6][6], double b[6], double x[6]) {
    int idx[6] = {0, 1, 2, 3, 4, 5};
    for (int col = 0; col < 6; ++col) {
        int piv = col;
        for (int r = col + 1; r < 6; ++r)
            if (std::abs(A[r][col]) > std::abs(A[piv][col])) piv = r;
        if (std::abs(A[piv][col]) < 1e-14) return false;
        for (int k = 0; k < 6; ++k) std::swap(A[col][k], A[piv][k]);
        std::swap(b[col], b[piv]);
        for (int r = col + 1; r < 6; ++r) {
            const double f = A[r][col] / A[col][col];
            for (int k = col; k < 6; ++k) A[r][k] -= f * A[col][k];
            b[r] -= f * b[col];
        }
    }
    (void)idx;
    for (int r = 5; r >= 0; --r) {
        double s = b[r];
        for (int k = r + 1; k < 6; ++k) s -= A[r][k] * x[k];
        x[r] = s / A[r][r];
    }
    return true;
}

void ownNewton(const char* title, const std::vector<Arg>& a) {
    std::printf("%s (own Newton)\n", title);
    const auto t0 = std::chrono::steady_clock::now();
    double u[3] = {a[0].startParam, a[1].startParam, a[2].startParam};
    gp_Pnt2d p[3];
    for (int i = 0; i < 3; ++i) p[i] = a[static_cast<std::size_t>(i)].curve->Value(u[i]);
    GccAna_Circ2d3Tan start(p[0], p[1], p[2], 1e-9);
    if (!start.IsDone() || start.NbSolutions() < 1) {
        std::printf("  no start circle (points collinear)\n");
        return;
    }
    double cx = start.ThisSolution(1).Location().X(), cy = start.ThisSolution(1).Location().Y();
    double r = start.ThisSolution(1).Radius();
    int it = 0;
    double norm = 1e300;
    for (; it < 50; ++it) {
        double J[6][6] = {};
        double f[6];
        norm = 0.0;
        for (int i = 0; i < 3; ++i) {
            const auto& crv = a[static_cast<std::size_t>(i)].curve;
            const double lo = crv->FirstParameter(), hi = crv->LastParameter();
            u[i] = std::clamp(u[i], lo, hi);
            gp_Pnt2d P;
            gp_Vec2d T, D2;
            crv->D2(u[i], P, T, D2);
            const double dx = cx - P.X(), dy = cy - P.Y();
            f[2 * i] = dx * dx + dy * dy - r * r;
            f[2 * i + 1] = dx * T.X() + dy * T.Y();
            J[2 * i][0] = 2 * dx;
            J[2 * i][1] = 2 * dy;
            J[2 * i][2] = -2 * r;
            J[2 * i][3 + i] = -2 * (dx * T.X() + dy * T.Y());
            J[2 * i + 1][0] = T.X();
            J[2 * i + 1][1] = T.Y();
            J[2 * i + 1][3 + i] = -(T.X() * T.X() + T.Y() * T.Y()) + dx * D2.X() + dy * D2.Y();
            norm = std::max({norm, std::abs(f[2 * i]) / std::max(1.0, r), std::abs(f[2 * i + 1]) / std::max(1e-12, T.Magnitude())});
        }
        if (norm < 1e-10) break;
        double rhs[6], dxv[6];
        for (int k = 0; k < 6; ++k) rhs[k] = -f[k];
        if (!solveGauss(J, rhs, dxv)) break;
        // Damping: never move the centre or the radius by more than the current radius in one step.
        double step = 1.0;
        const double big = std::max({std::abs(dxv[0]), std::abs(dxv[1]), std::abs(dxv[2])});
        if (big > r && r > 0) step = r / big;
        cx += step * dxv[0];
        cy += step * dxv[1];
        r += step * dxv[2];
        for (int i = 0; i < 3; ++i) u[i] += step * dxv[3 + i];
        r = std::abs(r);
    }
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    const gp_Circ2d c(gp_Ax2d(gp_Pnt2d(cx, cy), gp_Dir2d(1, 0)), r);
    double res = 0.0;
    for (const Arg& arg : a) res = std::max(res, tangencyResidual(c, arg.curve));
    std::printf("  %s after %d iterations, %.3f ms: centre (%.4f, %.4f) r %.4f, tangency residual %.2e mm\n",
                norm < 1e-10 ? "converged" : "NOT converged", it, ms, cx, cy, r, res);
}

void threeTan(const char* title, const std::vector<Arg>& a, double tol = 1e-7) {
    std::printf("%s (tolerance %.0e)\n", title, tol);
    try {
        const auto t0 = std::chrono::steady_clock::now();
        Geom2dAdaptor_Curve c1(a[0].curve), c2(a[1].curve), c3(a[2].curve);
        Geom2dGcc_Circ2d3Tan algo(Geom2dGcc::Unqualified(c1), Geom2dGcc::Unqualified(c2), Geom2dGcc::Unqualified(c3),
                                  tol, a[0].startParam, a[1].startParam, a[2].startParam);
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        printSolutions(algo, a, ms);
    } catch (const Standard_Failure& e) {
        std::printf("  OCCT exception %s: %s\n", typeid(e).name(), e.what());
    }
}

void twoTanRad(const char* title, const std::vector<Arg>& a, double r) {
    std::printf("%s (r %.1f)\n", title, r);
    try {
        const auto t0 = std::chrono::steady_clock::now();
        Geom2dAdaptor_Curve c1(a[0].curve), c2(a[1].curve);
        Geom2dGcc_Circ2d2TanRad algo(Geom2dGcc::Unqualified(c1), Geom2dGcc::Unqualified(c2), r, 1e-7);
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        printSolutions(algo, a, ms);
    } catch (const Standard_Failure& e) {
        std::printf("  OCCT exception %s: %s\n", typeid(e).name(), e.what());
    }
}

}  // namespace

int main() {
    // Triangle (0,0) (100,0) (30,80): the incircle and three excircles are expected.
    const auto l1 = segment(0, 0, 100, 0), l2 = segment(100, 0, 30, 80), l3 = segment(30, 80, 0, 0);
    threeTan("1 three lines (triangle)", {{"l1", l1, 0}, {"l2", l2, 0}, {"l3", l3, 0}});
    // Apollonius: up to eight circles.
    threeTan("2 line + two circles", {{"l1", l1, 0}, {"c1", circle(20, 30, 10), 0}, {"c2", circle(70, 35, 15), 0}});
    threeTan("3 three circles", {{"c1", circle(0, 0, 10), 0}, {"c2", circle(50, 0, 15), 0}, {"c3", circle(20, 40, 8), 0}});

    // General curves: the iterative path. Ellipse centre (50,40), a 30, b 15 (bottom at (50,25)); the x axis as a
    // segment from (-50,0) to (150,0) (parameter = x + 50); a vertical segment x = 50 from (50,-10) to (50,100)
    // (parameter = y + 10). Wanted: the circle in the gap between x axis, vertical line and the lower left of the
    // ellipse (about centre (36.7, 13.3), r 13.3).
    const auto e = ellipse(50, 40, 30, 15);
    const auto ax = trimmed(segment(-50, 0, 150, 0), 200);
    const auto v = trimmed(segment(50, -10, 50, 100), 110);
    std::printf("-- infinite lines (Geom2d_Line) on the iterative path:\n");
    threeTan("4a ellipse + infinite x axis + infinite vertical line, good start params",
             {{"e", e, 1.5 * kPi - 0.4}, {"l1", segment(-50, 0, 150, 0), 87}, {"v", segment(50, -10, 50, 100), 23}});
    std::printf("-- finite segments:\n");
    threeTan("4 ellipse + x axis + vertical line, good start params", {{"e", e, 1.5 * kPi - 0.4}, {"ax", ax, 87}, {"v", v, 23}});
    threeTan("5 same, poor start params (ellipse top, far along the lines)", {{"e", e, 0.5 * kPi}, {"ax", ax, 190}, {"v", v, 100}});
    // Start parameters from three rough click points of a user, one per curve.
    threeTan("5b same, start params from click points (35,30) (30,2) (48,15)",
             {{"e", e, paramFromClick(e, 35, 30)}, {"ax", ax, paramFromClick(ax, 30, 2)}, {"v", v, paramFromClick(v, 48, 15)}});
    const auto s = spline({gp_Pnt2d(0, 50), gp_Pnt2d(20, 65), gp_Pnt2d(40, 50), gp_Pnt2d(60, 65), gp_Pnt2d(80, 50)});
    const auto c6 = circle(40, 25, 6);
    threeTan("6 spline + x axis + circle, start params from click points (30,52) (30,2) (36,25)",
             {{"s", s, paramFromClick(s, 30, 52)}, {"ax", ax, paramFromClick(ax, 30, 2)}, {"c", c6, paramFromClick(c6, 36, 25)}});
    threeTan("6b same, start params in the middle of each curve",
             {{"s", s, 0.5 * (s->FirstParameter() + s->LastParameter())}, {"ax", ax, 100}, {"c", c6, kPi}});
    std::printf("-- same general cases with a looser tolerance:\n");
    threeTan("4 ellipse + x axis + vertical line, good start params", {{"e", e, 1.5 * kPi - 0.4}, {"ax", ax, 87}, {"v", v, 23}}, 1e-3);
    threeTan("5b click points", {{"e", e, paramFromClick(e, 35, 30)}, {"ax", ax, paramFromClick(ax, 30, 2)}, {"v", v, paramFromClick(v, 48, 15)}}, 1e-3);
    std::printf("-- own damped Newton (6 unknowns) on the same general cases:\n");
    ownNewton("4 good start params", {{"e", e, 1.5 * kPi - 0.4}, {"ax", ax, 87}, {"v", v, 23}});
    ownNewton("5 poor start params", {{"e", e, 0.5 * kPi}, {"ax", ax, 190}, {"v", v, 100}});
    ownNewton("5b click points", {{"e", e, paramFromClick(e, 35, 30)}, {"ax", ax, paramFromClick(ax, 30, 2)}, {"v", v, paramFromClick(v, 48, 15)}});
    ownNewton("6 click points", {{"s", s, paramFromClick(s, 30, 52)}, {"ax", ax, paramFromClick(ax, 30, 2)}, {"c", c6, paramFromClick(c6, 36, 25)}});
    ownNewton("6b middle of each curve", {{"s", s, 0.5 * (s->FirstParameter() + s->LastParameter())}, {"ax", ax, 100}, {"c", c6, kPi}});
    ownNewton("1 triangle, click points near the incircle touches (40,2) (60,30) (12,30)",
              {{"l1", trimmed(l1, 100), paramFromClick(trimmed(l1, 100), 40, 2)},
               {"l2", trimmed(l2, 106.3), paramFromClick(trimmed(l2, 106.3), 60, 30)},
               {"l3", trimmed(l3, 85.44), paramFromClick(trimmed(l3, 85.44), 12, 30)}});

    twoTanRad("7 two lines", {{"l1", l1, 0}, {"l3", l3, 0}}, 10);
    twoTanRad("8 line + circle", {{"l1", l1, 0}, {"c", circle(50, 20, 12), 0}}, 8);
    twoTanRad("9 two circles", {{"c1", circle(0, 0, 10), 0}, {"c2", circle(40, 0, 10), 0}}, 15);
    twoTanRad("10 ellipse + x axis", {{"e", e, 0}, {"ax", ax, 0}}, 15);
    twoTanRad("11 spline + x axis", {{"s", s, 0}, {"ax", ax, 0}}, 30);
    twoTanRad("12 ellipse + vertical line", {{"e", e, 0}, {"v", v, 0}}, 5);
    return 0;
}
