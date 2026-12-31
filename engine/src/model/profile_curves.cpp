#include "model/profile_curves.hpp"

#include "model/curve_contacts.hpp"

#include <BndLib_Add2dCurve.hxx>
#include <Bnd_Box2d.hxx>
#include <GCPnts_TangentialDeflection.hxx>
#include <Geom2dAPI_ExtremaCurveCurve.hxx>
#include <Geom2dAPI_InterCurveCurve.hxx>
#include <Geom2dAPI_ProjectPointOnCurve.hxx>
#include <Geom2dConvert_ApproxCurve.hxx>
#include <Geom2dConvert_BSplineCurveToBezierCurve.hxx>
#include <Geom2dAdaptor_Curve.hxx>
#include <Geom2dInt_GInter.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <Geom2d_BezierCurve.hxx>
#include <Geom2d_Circle.hxx>
#include <Geom2d_Ellipse.hxx>
#include <Geom2d_OffsetCurve.hxx>
#include <GeomAbs_Shape.hxx>
#include <Geom2d_TrimmedCurve.hxx>
#include <IntRes2d_IntersectionPoint.hxx>
#include <IntRes2d_IntersectionSegment.hxx>
#include <NCollection_Array1.hxx>
#include <Standard_Failure.hxx>
#include <gp_Ax22d.hxx>
#include <gp_Circ2d.hxx>
#include <gp_Elips2d.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec2d.hxx>

#include <algorithm>
#include <cmath>
#include <numbers>
#include <stdexcept>

namespace hc::model::curves {

namespace {

constexpr double kTwoPi = 2.0 * std::numbers::pi;

enum class Type { Line, Circle, Arc, Ellipse, EllipseArc, BSpline };

PlanePoint pp(const gp_Pnt2d& p) { return {p.X(), p.Y()}; }
PlanePoint pv(const gp_Vec2d& v) { return {v.X(), v.Y()}; }
gp_Pnt2d gpnt(PlanePoint p) { return {p.x, p.y}; }
double cross(PlanePoint a, PlanePoint b) { return a.x * b.y - a.y * b.x; }
double dot(PlanePoint a, PlanePoint b) { return a.x * b.x + a.y * b.y; }
double norm(PlanePoint a) { return std::hypot(a.x, a.y); }
PlanePoint sub(PlanePoint a, PlanePoint b) { return {a.x - b.x, a.y - b.y}; }
PlanePoint add(PlanePoint a, PlanePoint b) { return {a.x + b.x, a.y + b.y}; }
PlanePoint scale(PlanePoint a, double s) { return {a.x * s, a.y * s}; }
PlanePoint lerp(PlanePoint a, PlanePoint b, double t) { return {a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t}; }

// Nodes and weights of n-point Gauss-Legendre quadrature on [-1, 1] (Newton on the Legendre polynomial).
struct Gauss {
    std::vector<double> x, w;
    explicit Gauss(int n) {
        x.resize(static_cast<std::size_t>(n));
        w.resize(static_cast<std::size_t>(n));
        for (int i = 0; i < n; ++i) {
            double z = std::cos(std::numbers::pi * (i + 0.75) / (n + 0.5));
            double dp = 0.0;
            for (int it = 0; it < 100; ++it) {
                double p0 = 1.0, p1 = 0.0;
                for (int j = 1; j <= n; ++j) {
                    const double p2 = p1;
                    p1 = p0;
                    p0 = ((2.0 * j - 1.0) * z * p1 - (j - 1.0) * p2) / j;
                }
                dp = n * (z * p0 - p1) / (z * z - 1.0);
                const double dz = p0 / dp;
                z -= dz;
                if (std::abs(dz) < 1e-16) break;
            }
            x[static_cast<std::size_t>(i)] = z;
            w[static_cast<std::size_t>(i)] = 2.0 / ((1.0 - z * z) * dp * dp);
        }
    }
};

const Gauss& gauss16() {
    static const Gauss g(16);
    return g;
}

} // namespace

struct PlaneCurve::Impl {
    Type type = Type::Line;
    occ::handle<Geom2d_Curve> curve;
    occ::handle<Geom2d_BSplineCurve> bspline;  // type BSpline (and Line)
    bool periodic = false;
    double first = 0.0, last = 1.0;
    // Analytic data for the exact chord area: centre and the two half axes (circles and arcs: radius along u and v
    // turned to the start for arcs).
    PlanePoint center, axisA, axisB;
    // The same curve in smooth pieces with bounds (curve_contacts.hpp); empty where there are none, which only makes intersect() slower.
    std::vector<SmoothSpan> spans;
};

namespace {

// The smooth pieces of a B-spline: its Bezier pieces, one per knot span.
std::vector<SmoothSpan> bezierSpans(const LoopBSpline& b, const occ::handle<Geom2d_BSplineCurve>& curve) {
    std::vector<SmoothSpan> out;
    const bool rational = std::any_of(b.weights.begin(), b.weights.end(), [](double w) { return w != 1.0; });
    try {
        if (!b.periodic && b.knots.size() == 2) {
            out.push_back(bezierSpan(b.poles, rational ? b.weights : std::vector<double>{}, b.knots.front(), b.knots.back()));
            return out;
        }
        Geom2dConvert_BSplineCurveToBezierCurve pieces(curve);
        NCollection_Array1<double> knots(1, pieces.NbArcs() + 1);
        pieces.Knots(knots);
        for (int i = 1; i <= pieces.NbArcs(); ++i) {
            const occ::handle<Geom2d_BezierCurve> piece = pieces.Arc(i);
            std::vector<PlanePoint> poles;
            std::vector<double> weights;
            for (int k = 1; k <= piece->NbPoles(); ++k) {
                poles.push_back(pp(piece->Pole(k)));
                if (rational) weights.push_back(piece->Weight(k));
            }
            out.push_back(bezierSpan(std::move(poles), std::move(weights), knots(i), knots(i + 1)));
        }
    } catch (const Standard_Failure&) {
        out.clear();
    } catch (const std::invalid_argument&) {
        out.clear();
    }
    return out;
}

std::shared_ptr<PlaneCurve::Impl> bsplineImpl(const LoopBSpline& b, Type type) {
    const int n = static_cast<int>(b.poles.size());
    const int nk = static_cast<int>(b.knots.size());
    if (n < 2 || nk < 2 || b.mults.size() != b.knots.size() || b.weights.size() != b.poles.size())
        throw std::invalid_argument("B-spline with inconsistent data");
    NCollection_Array1<gp_Pnt2d> poles(1, n);
    NCollection_Array1<double> weights(1, n);
    for (int i = 0; i < n; ++i) {
        poles.SetValue(i + 1, gpnt(b.poles[static_cast<std::size_t>(i)]));
        weights.SetValue(i + 1, b.weights[static_cast<std::size_t>(i)]);
    }
    NCollection_Array1<double> knots(1, nk);
    NCollection_Array1<int> mults(1, nk);
    for (int i = 0; i < nk; ++i) {
        knots.SetValue(i + 1, b.knots[static_cast<std::size_t>(i)]);
        mults.SetValue(i + 1, b.mults[static_cast<std::size_t>(i)]);
    }
    auto impl = std::make_shared<PlaneCurve::Impl>();
    impl->type = type;
    impl->bspline = new Geom2d_BSplineCurve(poles, weights, knots, mults, b.degree, b.periodic);
    impl->curve = impl->bspline;
    impl->periodic = b.periodic;
    impl->first = impl->bspline->FirstParameter();
    impl->last = impl->bspline->LastParameter();
    impl->spans = bezierSpans(b, impl->bspline);
    return impl;
}

// One-sided point and derivatives of a B-spline at t: the knot span on the right (right) or on the left of t, so a
// curve with a corner at a knot answers with the direction of the side asked for.
void bsplineD3(const Geom2d_BSplineCurve& b, bool periodic, double first, double last, double t, bool right, gp_Pnt2d& p, gp_Vec2d& v1,
               gp_Vec2d& v2, gp_Vec2d& v3) {
    double u = t;
    const double period = last - first;
    const double tol = 1e-12 * std::max(1.0, std::abs(period));
    if (periodic) {
        u = first + std::fmod(u - first, period);
        if (u < first) u += period;
        if (!right && u - first <= tol) u += period;  // the left side of the first knot is the end of the period
        if (right && last - u <= tol) u -= period;
    }
    int i1 = 0, i2 = 0;
    b.LocateU(u, tol, i1, i2, false);
    const int nk = b.NbKnots();
    if (i1 == i2) {
        if (right) i2 = i1 + 1;
        else i1 = i2 - 1;
    }
    if (i1 < 1) {
        i1 = 1;
        i2 = 2;
    }
    if (i2 > nk) {
        i2 = nk;
        i1 = nk - 1;
    }
    b.LocalD3(u, i1, i2, p, v1, v2, v3);
}

} // namespace

PlaneCurve PlaneCurve::line(PlanePoint a, PlanePoint b) {
    LoopBSpline s;
    s.poles = {a, b};
    s.weights = {1.0, 1.0};
    s.knots = {0.0, 1.0};
    s.mults = {2, 2};
    s.degree = 1;
    PlaneCurve c;
    c.impl = bsplineImpl(s, Type::Line);
    return c;
}

PlaneCurve PlaneCurve::circle(PlanePoint center, double radius) {
    auto impl = std::make_shared<Impl>();
    impl->type = Type::Circle;
    impl->curve = new Geom2d_Circle(gp_Circ2d(gp_Ax22d(gpnt(center), gp_Dir2d(1.0, 0.0), gp_Dir2d(0.0, 1.0)), radius));
    impl->periodic = true;
    impl->first = 0.0;
    impl->last = kTwoPi;
    impl->center = center;
    impl->axisA = {radius, 0.0};
    impl->axisB = {0.0, radius};
    impl->spans = {roundSpan(impl->center, impl->axisA, impl->axisB, impl->first, impl->last)};
    PlaneCurve c;
    c.impl = impl;
    return c;
}

PlaneCurve PlaneCurve::arc(PlanePoint center, double radius, double startAngle, double sweep) {
    auto impl = std::make_shared<Impl>();
    impl->type = Type::Arc;
    const gp_Dir2d x(std::cos(startAngle), std::sin(startAngle));
    const gp_Dir2d y(-std::sin(startAngle), std::cos(startAngle));
    const occ::handle<Geom2d_Circle> full = new Geom2d_Circle(gp_Circ2d(gp_Ax22d(gpnt(center), x, y), radius));
    impl->curve = new Geom2d_TrimmedCurve(full, 0.0, sweep);
    impl->periodic = false;
    impl->first = 0.0;
    impl->last = sweep;
    impl->center = center;
    impl->axisA = {radius * x.X(), radius * x.Y()};
    impl->axisB = {radius * y.X(), radius * y.Y()};
    impl->spans = {roundSpan(impl->center, impl->axisA, impl->axisB, impl->first, impl->last)};
    PlaneCurve c;
    c.impl = impl;
    return c;
}

namespace {

// The whole ellipse as a curve (periodic, 0 .. 2 pi).
std::shared_ptr<PlaneCurve::Impl> ellipseImpl(const LoopEllipse& e) {
    if (!(e.major >= e.minor && e.minor > 0.0)) throw std::invalid_argument("ellipse with minor radius 0 or above the major one");
    auto impl = std::make_shared<PlaneCurve::Impl>();
    impl->type = Type::Ellipse;
    const double len = norm(e.axis);
    const gp_Dir2d x(e.axis.x / len, e.axis.y / len);
    const gp_Dir2d y(-x.Y(), x.X());
    impl->curve = new Geom2d_Ellipse(gp_Elips2d(gp_Ax22d(gpnt(e.center), x, y), e.major, e.minor));
    impl->periodic = true;
    impl->first = 0.0;
    impl->last = kTwoPi;
    impl->center = e.center;
    impl->axisA = {e.major * x.X(), e.major * x.Y()};
    impl->axisB = {e.minor * y.X(), e.minor * y.Y()};
    impl->spans = {roundSpan(impl->center, impl->axisA, impl->axisB, impl->first, impl->last)};
    return impl;
}

} // namespace

PlaneCurve PlaneCurve::ellipse(const LoopEllipse& e) {
    PlaneCurve c;
    c.impl = ellipseImpl(e);
    return c;
}

PlaneCurve PlaneCurve::ellipseArc(const LoopEllipse& e, double t0, double t1) {
    if (!(t0 >= 0.0 && t0 < kTwoPi && t1 > t0 && t1 < t0 + kTwoPi)) throw std::invalid_argument("ellipse arc with a parameter range outside 0 <= t0 < 2 pi, t0 < t1 < t0 + 2 pi");
    // Geom2d_TrimmedCurve keeps the parameter of the basis curve; with t0 inside the first period it also keeps t1 as given
    // (it only moves t0 into the period), so the parameters of the whole ellipse are the parameters of the arc.
    const std::shared_ptr<Impl> whole = ellipseImpl(e);
    auto impl = std::make_shared<Impl>(*whole);
    impl->type = Type::EllipseArc;
    impl->curve = new Geom2d_TrimmedCurve(whole->curve, t0, t1);
    impl->periodic = false;
    impl->first = t0;
    impl->last = t1;
    impl->spans = {roundSpan(impl->center, impl->axisA, impl->axisB, t0, t1)};
    PlaneCurve c;
    c.impl = impl;
    return c;
}

PlaneCurve PlaneCurve::bspline(const LoopBSpline& b) {
    PlaneCurve c;
    c.impl = bsplineImpl(b, Type::BSpline);
    return c;
}

PlaneCurve PlaneCurve::of(const LoopCurve& c) {
    switch (c.general) {
    case GeneralCurve::Ellipse: return ellipse(c.ellipse);
    case GeneralCurve::BSpline: return bspline(c.bspline);
    case GeneralCurve::None: break;
    }
    throw std::invalid_argument("not a general curve");
}

bool PlaneCurve::periodic() const { return impl->periodic; }
double PlaneCurve::first() const { return impl->first; }
double PlaneCurve::last() const { return impl->last; }
double PlaneCurve::period() const { return impl->last - impl->first; }

double PlaneCurve::wrap(double t) const {
    if (!impl->periodic) return t;
    const double p = period();
    double u = impl->first + std::fmod(t - impl->first, p);
    if (u < impl->first) u += p;
    if (u >= impl->first + p) u -= p;
    return u;
}

PlanePoint PlaneCurve::value(double t) const { return pp(impl->curve->Value(t)); }

void PlaneCurve::d2(double t, PlanePoint& p, PlanePoint& d1, PlanePoint& d2) const {
    gp_Pnt2d gp;
    gp_Vec2d v1, v2;
    impl->curve->D2(t, gp, v1, v2);
    p = pp(gp);
    d1 = pv(v1);
    d2 = pv(v2);
}

void PlaneCurve::leave(double t, bool forward, PlanePoint& direction, double& bend) const {
    gp_Pnt2d p;
    gp_Vec2d v1, v2, v3;
    if (impl->bspline.IsNull()) impl->curve->D3(t, p, v1, v2, v3);
    else bsplineD3(*impl->bspline, impl->periodic, impl->first, impl->last, t, forward, p, v1, v2, v3);
    const double s = forward ? 1.0 : -1.0;
    const double n1 = v1.Magnitude(), n2 = v2.Magnitude();
    // A first derivative this small against the second means a control point on the end point: the curve leaves along the
    // second derivative (P(t + h) ~ P + d2 h^2 / 2 on both sides).
    if (n1 > 1e-9 * n2 || (n1 > 0.0 && n2 == 0.0)) {
        direction = {s * v1.X() / n1, s * v1.Y() / n1};
        bend = s * (v1.X() * v2.Y() - v1.Y() * v2.X()) / (n1 * n1 * n1);
        return;
    }
    const gp_Vec2d& d = n2 > 0.0 ? v2 : v3;
    const double nd = d.Magnitude();
    direction = nd > 0.0 ? PlanePoint{d.X() / nd, d.Y() / nd} : PlanePoint{1.0, 0.0};
    bend = 0.0;
}

void PlaneCurve::box(double& x0, double& y0, double& x1, double& y1) const {
    Bnd_Box2d b;
    BndLib_Add2dCurve::Add(impl->curve, 0.0, b);
    b.Get(x0, y0, x1, y1);
}

IntersectWork& intersectWork() {
    static thread_local IntersectWork work;
    return work;
}

std::vector<Hit> intersect(const PlaneCurve& a, const PlaneCurve& b, double touch, double cluster) { return meetingOf(a, b, touch, cluster).hits; }

Meeting meetingOf(const PlaneCurve& a, const PlaneCurve& b, double touch, double cluster, bool search) {
    IntersectWork& work = intersectWork();
    ++work.pairs;
    Meeting out;
    std::vector<Hit> hits;
    std::vector<double> gaps;
    const auto addHit = [&](double ta, double tb) {
        ta = a.periodic() ? a.wrap(ta) : std::clamp(ta, a.first(), a.last());
        tb = b.periodic() ? b.wrap(tb) : std::clamp(tb, b.first(), b.last());
        const PlanePoint pa = a.value(ta), pb = b.value(tb);
        const double gap = norm(sub(pa, pb));
        if (gap > touch) return;
        const PlanePoint mid = lerp(pa, pb, 0.5);
        for (std::size_t i = 0; i < hits.size(); ++i)
            if (norm(sub(hits[i].p, mid)) <= cluster) {
                if (gap < gaps[i]) {
                    hits[i] = {ta, tb, mid};
                    gaps[i] = gap;
                }
                return;
            }
        hits.push_back({ta, tb, mid});
        gaps.push_back(gap);
    };
    try {
        const Geom2dAPI_InterCurveCurve inter(a.impl->curve, b.impl->curve, 0.1 * touch);
        const Geom2dInt_GInter& g = inter.Intersector();
        for (int i = 1; i <= g.NbPoints(); ++i) addHit(g.Point(i).ParamOnFirst(), g.Point(i).ParamOnSecond());
        for (int i = 1; i <= g.NbSegments(); ++i) {
            const IntRes2d_IntersectionSegment& seg = g.Segment(i);
            if (seg.HasFirstPoint()) addHit(seg.FirstPoint().ParamOnFirst(), seg.FirstPoint().ParamOnSecond());
            if (seg.HasLastPoint()) addHit(seg.LastPoint().ParamOnFirst(), seg.LastPoint().ParamOnSecond());
        }
    } catch (const Standard_Failure&) {
        // Left to the extrema below.
    }
    const auto sorted = [&] {
        std::sort(hits.begin(), hits.end(), [](const Hit& x, const Hit& y) { return x.ta < y.ta; });
        out.hits = std::move(hits);
        return std::move(out);
    };
    // The search for touching places is a global optimisation, by far the dearest part of a sketch with many of these curves. It is left out
    // where it is proven that the curves come this close at the places found above only.
    if (!search && !work.searchAlways) {
        const Contacts contacts =
            nowhereElse({a.impl->spans, a.periodic() ? a.period() : 0.0}, {b.impl->spans, b.periodic() ? b.period() : 0.0}, hits, touch, cluster, work.piecePairs);
        if (contacts == Contacts::Known) return sorted();
        out.together = contacts == Contacts::Together;
    }
    out.searched = true;
    ++work.searches;
    try {
        const Geom2dAPI_ExtremaCurveCurve ext(a.impl->curve, b.impl->curve, a.first(), a.last(), b.first(), b.last());
        for (int i = 1; i <= ext.NbExtrema(); ++i) {
            if (ext.Distance(i) > touch) continue;
            double ua = 0.0, ub = 0.0;
            ext.Parameters(i, ua, ub);
            addHit(ua, ub);
        }
    } catch (const Standard_Failure&) {
        // Parallel or overlapping curves: their crossings and the ends of the common part came from the intersection.
    }
    return sorted();
}

std::vector<Hit> selfIntersect(const PlaneCurve& a, double cluster) {
    std::vector<Hit> hits;
    try {
        const Geom2dAPI_InterCurveCurve inter(a.impl->curve, 1e-7);
        const Geom2dInt_GInter& g = inter.Intersector();
        const double ptol = 1e-9 * std::max(1.0, std::abs(a.last() - a.first()));
        for (int i = 1; i <= g.NbPoints(); ++i) {
            double ta = a.wrap(g.Point(i).ParamOnFirst()), tb = a.wrap(g.Point(i).ParamOnSecond());
            if (ta > tb) std::swap(ta, tb);
            if (tb - ta <= ptol) continue;
            if (a.periodic() && a.period() - (tb - ta) <= ptol) continue;  // the closing point of a periodic curve
            if (!a.periodic() && ta - a.first() <= ptol && a.last() - tb <= ptol) continue;  // ends of a closed open curve
            const PlanePoint pa = a.value(ta), pb = a.value(tb);
            if (norm(sub(pa, pb)) > 1e-6) continue;
            const PlanePoint mid = lerp(pa, pb, 0.5);
            // Two parameters around one place with no loop between them (a corner found as a crossing): no crossing. The
            // part between them, either way round on a closed curve, must leave the place.
            const auto leaves = [&](double from, double to) {
                for (const double f : {0.25, 0.5, 0.75})
                    if (norm(sub(a.value(from + (to - from) * f), mid)) > 10.0 * cluster) return true;
                return false;
            };
            if (!leaves(ta, tb) || (a.periodic() && !leaves(tb, ta + a.period()))) continue;
            bool known = false;
            for (const Hit& h : hits) known = known || norm(sub(h.p, mid)) <= cluster;
            if (!known) hits.push_back({ta, tb, mid});
        }
    } catch (const Standard_Failure&) {
        // No self-crossing found.
    }
    std::sort(hits.begin(), hits.end(), [](const Hit& x, const Hit& y) { return x.ta < y.ta; });
    return hits;
}

std::vector<Hit> selfIntersectPieces(const LoopBSpline& b, double touch, double cluster) {
    const std::size_t n = b.knots.size() > 0 ? b.knots.size() - 1 : 0;
    bool pieces = b.degree == 3 && b.periodic && n >= 2 && b.poles.size() == 3 * n && b.mults.size() == b.knots.size();
    for (std::size_t k = 0; pieces && k <= n; ++k) pieces = b.mults[k] == 3 && b.knots[k] == static_cast<double>(k);
    if (!pieces) throw std::invalid_argument("not a closed curve of cubic Bezier pieces");
    // Piece k runs from parameter k to k + 1: its four control points, the box around them (it holds the piece) and, made
    // when a pair needs it, the piece as a curve of its own over 0 .. 1.
    const auto pole = [&](std::size_t i) { return b.poles[i % b.poles.size()]; };
    struct Piece {
        std::array<PlanePoint, 4> c;
        double x0, y0, x1, y1;
        std::shared_ptr<const PlaneCurve> curve;
    };
    std::vector<Piece> ps(n);
    for (std::size_t k = 0; k < n; ++k) {
        Piece& q = ps[k];
        q.c = {pole(3 * k), pole(3 * k + 1), pole(3 * k + 2), pole(3 * k + 3)};
        q.x0 = q.x1 = q.c[0].x;
        q.y0 = q.y1 = q.c[0].y;
        for (const PlanePoint& v : q.c) {
            q.x0 = std::min(q.x0, v.x);
            q.x1 = std::max(q.x1, v.x);
            q.y0 = std::min(q.y0, v.y);
            q.y1 = std::max(q.y1, v.y);
        }
    }
    const auto curveOf = [&](Piece& q) -> const PlaneCurve& {
        if (!q.curve) {
            LoopBSpline one;
            one.poles.assign(q.c.begin(), q.c.end());
            one.weights.assign(4, 1.0);
            one.knots = {0.0, 1.0};
            one.mults = {4, 4};
            one.degree = 3;
            q.curve = std::make_shared<const PlaneCurve>(PlaneCurve::bspline(one));
        }
        return *q.curve;
    };
    const double ptol = 1e-9 * static_cast<double>(n);
    const auto wrap = [&](double t) { return t >= static_cast<double>(n) - ptol ? t - static_cast<double>(n) : t; };
    std::vector<Hit> hits;
    // Where pieces run on top of each other, every pair is searched (see findRegions).
    const auto collect = [&](bool search) {
        hits.clear();
        for (std::size_t i = 0; i < n; ++i)
            for (std::size_t j = i + 1; j < n; ++j) {
                Piece& a = ps[i];
                Piece& c = ps[j];
                if (a.x0 > c.x1 + touch || c.x0 > a.x1 + touch || a.y0 > c.y1 + touch || c.y0 > a.y1 + touch) continue;
                const Meeting m = meetingOf(curveOf(a), curveOf(c), touch, cluster, search);
                if (m.together) return false;
                for (const Hit& h : m.hits) {
                    // The joint two neighbouring pieces share is no crossing (j follows i, or i = 0 follows j = n - 1).
                    if (j == i + 1 && norm(sub(h.p, c.c[0])) <= cluster) continue;
                    if (i == 0 && j + 1 == n && norm(sub(h.p, a.c[0])) <= cluster) continue;
                    double ta = wrap(static_cast<double>(i) + h.ta), tb = wrap(static_cast<double>(j) + h.tb);
                    if (ta > tb) std::swap(ta, tb);
                    if (tb - ta <= ptol || static_cast<double>(n) - (tb - ta) <= ptol) continue;  // one place of the outline
                    // A joint lying on another piece is found from both pieces at the joint: one crossing.
                    bool known = false;
                    for (const Hit& k : hits)
                        known = known || (std::abs(k.ta - ta) <= ptol && std::abs(k.tb - tb) <= ptol);
                    if (!known) hits.push_back({ta, tb, h.p});
                }
            }
        return true;
    };
    if (!collect(false)) collect(true);
    std::sort(hits.begin(), hits.end(), [](const Hit& x, const Hit& y) { return x.ta != y.ta ? x.ta < y.ta : x.tb < y.tb; });
    return hits;
}

bool nearest(const PlaneCurve& c, PlanePoint p, double& t, double& distance) {
    bool found = false;
    const auto take = [&](double u, double d) {
        if (!found || d < distance) {
            t = c.wrap(u);
            distance = d;
            found = true;
        }
    };
    if (!c.periodic()) {
        take(c.first(), norm(sub(c.value(c.first()), p)));
        take(c.last(), norm(sub(c.value(c.last()), p)));
    }
    try {
        Geom2dAPI_ProjectPointOnCurve proj(gpnt(p), c.impl->curve, c.first(), c.last());
        if (proj.NbPoints() > 0) take(proj.LowerDistanceParameter(), proj.LowerDistance());
    } catch (const Standard_Failure&) {
        // Only the end points then.
    }
    return found;
}

bool nearest(const PlaneCurve& c, PlanePoint p, double t0, double t1, double& t, double& distance) {
    bool found = false;
    const auto take = [&](double u, double d) {
        if (!found || d < distance) {
            t = u;
            distance = d;
            found = true;
        }
    };
    take(t0, norm(sub(c.value(t0), p)));
    take(t1, norm(sub(c.value(t1), p)));
    // A periodic piece over the start of the period is projected on its two parts; shift brings a foot back into [t0, t1].
    const auto project = [&](double lo, double hi, double shift) {
        if (!(hi > lo)) return;
        try {
            Geom2dAPI_ProjectPointOnCurve proj(gpnt(p), c.impl->curve, lo, hi);
            if (proj.NbPoints() > 0) take(std::clamp(proj.LowerDistanceParameter() + shift, t0, t1), proj.LowerDistance());
        } catch (const Standard_Failure&) {
            // Only the end points then.
        }
    };
    if (!c.periodic()) {
        project(std::max(t0, c.first()), std::min(t1, c.last()), 0.0);
        return found;
    }
    const double start = c.wrap(t0), shift = t0 - start;
    const double end = start + (t1 - t0);
    project(start, std::min(end, c.last()), shift);
    if (end > c.last()) project(c.first(), c.first() + (end - c.last()), shift + c.period());
    return found;
}

double chordArea(const PlaneCurve& c, double t0, double t1) {
    const PlaneCurve::Impl& k = *c.impl;
    const PlanePoint p0 = c.value(t0);
    switch (k.type) {
    case Type::Line: return 0.0;
    case Type::Circle:
    case Type::Arc:
    case Type::Ellipse:
    case Type::EllipseArc: {
        // P(t) = C + A cos t + B sin t: (P - P0) x P' = (C - P0) x P' + A x B, so the integral is exact.
        return 0.5 * (cross(sub(k.center, p0), sub(c.value(t1), p0)) + cross(k.axisA, k.axisB) * (t1 - t0));
    }
    case Type::BSpline: break;
    }
    // Gauss-Legendre over every knot span inside [t0, t1], each span cut in four (rational spans are not polynomials).
    std::vector<double> cuts{t0};
    const Geom2d_BSplineCurve& b = *k.bspline;
    const double period = k.last - k.first;
    for (int i = 1; i <= b.NbKnots(); ++i) {
        const double knot = b.Knot(i);
        if (k.periodic) {
            const double shift = std::floor((t0 - knot) / period) + 1.0;
            for (double u = knot + shift * period; u < t1; u += period)
                if (u > t0) cuts.push_back(u);
        } else if (knot > t0 && knot < t1) {
            cuts.push_back(knot);
        }
    }
    cuts.push_back(t1);
    std::sort(cuts.begin(), cuts.end());
    const Gauss& g = gauss16();
    double sum = 0.0;
    for (std::size_t s = 0; s + 1 < cuts.size(); ++s)
        for (int q = 0; q < 4; ++q) {
            const double a = cuts[s] + (cuts[s + 1] - cuts[s]) * q / 4.0, e = cuts[s] + (cuts[s + 1] - cuts[s]) * (q + 1) / 4.0;
            const double half = (e - a) / 2.0, mid = (e + a) / 2.0;
            if (!(half > 0.0)) continue;
            for (std::size_t i = 0; i < g.x.size(); ++i) {
                gp_Pnt2d p;
                gp_Vec2d v;
                k.curve->D1(mid + half * g.x[i], p, v);
                sum += g.w[i] * half * cross(sub(pp(p), p0), pv(v));
            }
        }
    return 0.5 * sum;
}

std::vector<PlanePoint> polyline(const PlaneCurve& c, double t0, double t1, double deflection, double angle) {
    // Cut at the knots (corners of a text outline stay corners) and at the period of a periodic curve.
    std::vector<double> cuts{t0};
    const PlaneCurve::Impl& k = *c.impl;
    const double period = k.last - k.first;
    if (!k.bspline.IsNull()) {
        for (int i = 1; i <= k.bspline->NbKnots(); ++i) {
            const double knot = k.bspline->Knot(i);
            if (k.periodic) {
                const double shift = std::floor((t0 - knot) / period) + 1.0;
                for (double u = knot + shift * period; u < t1; u += period)
                    if (u > t0) cuts.push_back(u);
            } else if (knot > t0 && knot < t1) {
                cuts.push_back(knot);
            }
        }
    } else if (k.periodic) {
        const double shift = std::floor((t0 - k.first) / period) + 1.0;
        for (double u = k.first + shift * period; u < t1; u += period)
            if (u > t0) cuts.push_back(u);
    }
    cuts.push_back(t1);
    std::sort(cuts.begin(), cuts.end());
    std::vector<PlanePoint> out{c.value(t0)};
    const Geom2dAdaptor_Curve adaptor(k.curve);
    for (std::size_t s = 0; s + 1 < cuts.size(); ++s) {
        double a = cuts[s], e = cuts[s + 1];
        if (!(e > a)) continue;
        if (k.periodic) {
            // Both inside one period, so the adaptor (bounded to [first, last]) can evaluate them.
            const double shift = std::floor((a - k.first) / period + 1e-12);
            a -= shift * period;
            e -= shift * period;
            a = std::max(a, k.first);
            e = std::min(e, k.last);
        }
        const GCPnts_TangentialDeflection cut(adaptor, a, e, angle, deflection, 2);
        for (int i = 2; i <= cut.NbPoints(); ++i) out.push_back(c.value(cut.Parameter(i)));
    }
    return out;
}

std::vector<double> corners(const LoopBSpline& spline, double angle) {
    std::vector<double> out;
    const auto impl = bsplineImpl(spline, Type::BSpline);
    const Geom2d_BSplineCurve& b = *impl->bspline;
    const int nk = b.NbKnots();
    const int from = spline.periodic ? 1 : 2, to = nk - 1;
    for (int i = from; i <= to; ++i) {
        if (b.Multiplicity(i) < spline.degree) continue;
        const double t = b.Knot(i);
        PlanePoint in, out2;
        double bend = 0.0;
        // Arriving: the opposite of leaving backwards.
        PlaneCurve c;
        c.impl = impl;
        c.leave(t, false, in, bend);
        c.leave(t, true, out2, bend);
        in = scale(in, -1.0);
        const double turn = std::atan2(cross(in, out2), dot(in, out2));
        if (std::abs(turn) > angle) out.push_back(t);
    }
    return out;
}

// ---- offset curves

bool fitOffset(const PlaneCurve& c, double distance, double tolerance, OffsetFit& out) {
    out = OffsetFit{};
    const PlaneCurve::Impl& k = *c.impl;
    occ::handle<Geom2d_OffsetCurve> offset;
    try {
        // OCCT's offset runs along (d.y, -d.x), to the right of the direction of the curve: the protocol's left is its negative.
        offset = new Geom2d_OffsetCurve(k.curve, -distance);
    } catch (const Standard_Failure& e) {
        out.failure = std::string("the kernel cannot offset this curve (") + e.what() + ")";
        return false;
    }
    double tol = tolerance;
    for (int attempt = 0; attempt < 4; ++attempt, tol *= 0.5) {
        occ::handle<Geom2d_BSplineCurve> fit;
        try {
            const Geom2dConvert_ApproxCurve approx(offset, tol, GeomAbs_C2, 200, 5);
            out.reportedError = approx.MaxError();
            if (!approx.HasResult()) {
                out.failure = "the kernel found no B-spline for the offset";
                return false;
            }
            fit = approx.Curve();
        } catch (const Standard_Failure& e) {
            out.failure = std::string("the kernel failed to approximate the offset (") + e.what() + ")";
            return false;
        }
        if (fit.IsNull() || fit->IsRational() || fit->IsPeriodic() || fit->Degree() > 5) {
            out.failure = "the kernel gave a B-spline of another kind than a non-rational open one of degree at most 5";
            return false;
        }
        // Measured against the exact offset at the same parameter (the approximation keeps the parameter of the curve):
        // dense inside every span of the fit, which is where its error peaks, and at both ends.
        double worst = 0.0;
        const int nk = fit->NbKnots();
        for (int i = 1; i < nk; ++i)
            for (int s = 0; s <= 24; ++s) {
                const double u = fit->Knot(i) + (fit->Knot(i + 1) - fit->Knot(i)) * s / 24.0;
                PlanePoint p, d1, d2;
                c.d2(std::clamp(u, k.first, k.last), p, d1, d2);
                const double n = norm(d1);
                if (!(n > 0.0)) continue;
                const gp_Pnt2d q = fit->Value(u);
                worst = std::max(worst, std::hypot(q.X() - (p.x - distance * d1.y / n), q.Y() - (p.y + distance * d1.x / n)));
            }
        out.maxError = worst;
        if (worst > tolerance) {
            out.failure = "the approximation of the offset misses it by " + std::to_string(worst) + " mm";
            continue;
        }
        out.failure.clear();
        // A spline of the sketch has the degree 2 to 5 (SketchSpline); the kernel answers the offset of a straight piece with a
        // degree 1 fit. Raising the degree changes the poles and knots, not the curve.
        if (fit->Degree() < 2) fit->IncreaseDegree(2);
        out.degree = fit->Degree();
        for (int i = 1; i <= fit->NbPoles(); ++i) out.poles.push_back(pp(fit->Pole(i)));
        for (int i = 1; i <= nk; ++i) {
            out.knots.push_back(fit->Knot(i));
            out.mults.push_back(fit->Multiplicity(i));
        }
        return true;
    }
    return false;
}

// ---- text outlines

namespace {

using Bezier = std::array<PlanePoint, 4>;

PlanePoint bezierAt(const Bezier& b, double u) {
    const PlanePoint a = lerp(b[0], b[1], u), c = lerp(b[1], b[2], u), d = lerp(b[2], b[3], u);
    const PlanePoint e = lerp(a, c, u), f = lerp(c, d, u);
    return lerp(e, f, u);
}

// Signed area of a closed chain of cubic pieces (the integrand is a polynomial of degree 5: three Gauss points are exact,
// eight leave room).
double bezierLoopArea(const std::vector<Bezier>& pieces) {
    static const Gauss g(8);
    double sum = 0.0;
    for (const Bezier& b : pieces)
        for (std::size_t i = 0; i < g.x.size(); ++i) {
            const double u = 0.5 + 0.5 * g.x[i];
            const PlanePoint p = bezierAt(b, u);
            const double v = 1.0 - u;
            const PlanePoint d = add(add(scale(sub(b[1], b[0]), 3.0 * v * v), scale(sub(b[2], b[1]), 6.0 * u * v)), scale(sub(b[3], b[2]), 3.0 * u * u));
            sum += 0.5 * g.w[i] * cross(p, d);
        }
    return 0.5 * sum;
}

} // namespace

std::vector<TextOutline> textOutlines(const sketch::Text& text, PlanePoint anchor, PlanePoint direction, std::vector<std::size_t>* kept) {
    std::vector<TextOutline> result;
    const PlanePoint d = sub(direction, anchor);
    const double len = norm(d);
    if (!(len > 0.0)) return result;
    const PlanePoint u = scale(d, 1.0 / len), v{-u.y, u.x};
    const auto place = [&](double x, double y) { return add(anchor, add(scale(u, x), scale(v, y))); };
    for (std::size_t ci = 0; ci < text.contours.size(); ++ci) {
        const sketch::TextContour& contour = text.contours[ci];
        // In the text frame first: pieces as cubic Bezier curves.
        std::vector<Bezier> frame;
        PlanePoint cur{contour.startX, contour.startY};
        const PlanePoint start = cur;
        const auto push = [&](const Bezier& b) {
            const double reach = std::max({norm(sub(b[1], b[0])), norm(sub(b[2], b[0])), norm(sub(b[3], b[0]))});
            if (reach > 1e-12) frame.push_back(b);
        };
        for (const sketch::TextSegment& s : contour.segments) {
            const PlanePoint e{s.x, s.y};
            switch (s.kind) {
            case sketch::SegmentKind::Line: push({cur, lerp(cur, e, 1.0 / 3.0), lerp(cur, e, 2.0 / 3.0), e}); break;
            case sketch::SegmentKind::Quadratic: {
                const PlanePoint c{s.c1x, s.c1y};
                push({cur, lerp(cur, c, 2.0 / 3.0), lerp(e, c, 2.0 / 3.0), e});
                break;
            }
            case sketch::SegmentKind::Cubic: push({cur, {s.c1x, s.c1y}, {s.c2x, s.c2y}, e}); break;
            }
            cur = e;
        }
        if (norm(sub(cur, start)) > 1e-9) push({cur, lerp(cur, start, 1.0 / 3.0), lerp(cur, start, 2.0 / 3.0), start});
        if (frame.empty()) continue;
        if (frame.size() == 1) {
            // One closed piece: cut in two at its middle (de Casteljau), so the periodic spline has two spans.
            const Bezier& b = frame.front();
            const PlanePoint a = lerp(b[0], b[1], 0.5), c = lerp(b[1], b[2], 0.5), e = lerp(b[2], b[3], 0.5);
            const PlanePoint f = lerp(a, c, 0.5), g = lerp(c, e, 0.5), m = lerp(f, g, 0.5);
            frame = {{b[0], a, f, m}, {m, g, e, b[3]}};
        }
        TextOutline outline;
        for (const Bezier& b : frame) outline.pieces.push_back({place(b[0].x, b[0].y), place(b[1].x, b[1].y), place(b[2].x, b[2].y), place(b[3].x, b[3].y)});
        // Joints exactly equal: each piece starts with the end of the one before, the last ends at the first start.
        for (std::size_t k = 1; k < outline.pieces.size(); ++k) outline.pieces[k][0] = outline.pieces[k - 1][3];
        outline.pieces.back()[3] = outline.pieces.front()[0];
        if (!(std::abs(bezierLoopArea(outline.pieces)) > 1e-12)) continue;
        LoopBSpline& sp = outline.spline;
        sp.degree = 3;
        sp.periodic = true;
        for (std::size_t k = 0; k < outline.pieces.size(); ++k) {
            sp.poles.push_back(outline.pieces[k][0]);
            sp.poles.push_back(outline.pieces[k][1]);
            sp.poles.push_back(outline.pieces[k][2]);
        }
        sp.weights.assign(sp.poles.size(), 1.0);
        for (std::size_t k = 0; k <= outline.pieces.size(); ++k) {
            sp.knots.push_back(static_cast<double>(k));
            sp.mults.push_back(3);
        }
        result.push_back(std::move(outline));
        if (kept) kept->push_back(ci);
    }
    return result;
}

int winding(const std::vector<TextOutline>& outlines, PlanePoint p, PlanePoint ray) {
    const double rl = norm(ray);
    const PlanePoint r = scale(ray, 1.0 / rl);
    // Coordinates along the ray (x) and across it (y), relative to p.
    const auto along = [&](PlanePoint q) { return dot(sub(q, p), r); };
    const auto across = [&](PlanePoint q) { return cross(r, sub(q, p)); };
    int w = 0;
    for (const TextOutline& o : outlines)
        for (const Bezier& b : o.pieces) {
            const double y0 = across(b[0]), y1 = across(b[1]), y2 = across(b[2]), y3 = across(b[3]);
            if ((y0 > 0.0 && y1 > 0.0 && y2 > 0.0 && y3 > 0.0) || (y0 <= 0.0 && y1 <= 0.0 && y2 <= 0.0 && y3 <= 0.0)) continue;
            const double x0 = along(b[0]), x1 = along(b[1]), x2 = along(b[2]), x3 = along(b[3]);
            if (x0 <= 0.0 && x1 <= 0.0 && x2 <= 0.0 && x3 <= 0.0) continue;
            const auto yAt = [&](double u) {
                const double v = 1.0 - u;
                return v * v * v * y0 + 3.0 * v * v * u * y1 + 3.0 * v * u * u * y2 + u * u * u * y3;
            };
            const auto xAt = [&](double u) {
                const double v = 1.0 - u;
                return v * v * v * x0 + 3.0 * v * v * u * x1 + 3.0 * v * u * u * x2 + u * u * u * x3;
            };
            // y'(u) / 3 = a u^2 + b u + c: its roots in (0, 1) cut the piece into parts where y only rises or only falls.
            const double a = -y0 + 3.0 * y1 - 3.0 * y2 + y3, bq = 2.0 * (y0 - 2.0 * y1 + y2), c = y1 - y0;
            std::vector<double> cuts{0.0};
            const auto addCut = [&](double u) {
                if (u > 0.0 && u < 1.0) cuts.push_back(u);
            };
            if (std::abs(a) > 1e-300) {
                const double disc = bq * bq - 4.0 * a * c;
                if (disc >= 0.0) {
                    const double sq = std::sqrt(disc);
                    const double q = -0.5 * (bq + (bq >= 0.0 ? sq : -sq));
                    addCut(q / a);
                    if (std::abs(q) > 1e-300) addCut(c / q);
                }
            } else if (std::abs(bq) > 1e-300) {
                addCut(-c / bq);
            }
            cuts.push_back(1.0);
            std::sort(cuts.begin(), cuts.end());
            std::vector<double> ys;
            for (const double u : cuts) ys.push_back(u == 0.0 ? y0 : u == 1.0 ? y3 : yAt(u));
            for (std::size_t k = 0; k + 1 < cuts.size(); ++k) {
                const double ya = ys[k], yb = ys[k + 1];
                if ((ya > 0.0) == (yb > 0.0)) continue;
                double lo = cuts[k], hi = cuts[k + 1];
                for (int it = 0; it < 80; ++it) {
                    const double mid = 0.5 * (lo + hi);
                    if ((yAt(mid) > 0.0) == (ya > 0.0)) lo = mid;
                    else hi = mid;
                }
                if (xAt(0.5 * (lo + hi)) > 0.0) w += yb > ya ? 1 : -1;
            }
        }
    return w;
}

} // namespace hc::model::curves
