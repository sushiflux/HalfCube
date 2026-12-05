// Block 2 sketch spike, OCCT part. Questions (each section prints its own table):
//   A  ChFi2d_FilletAPI on line, arc, ellipse and spline corners: does it find a fillet, what curve is it, how tangent is it,
//      what happens to crossing curves and to a radius that does not fit, how long does it take
//   B  ChFi2d_ChamferAPI: line-line and line-arc
//   C  BRepOffsetAPI_MakeOffset on closed and open chains with arcs, an ellipse and a spline: which curve kinds come back,
//      how far they are from the exact offset distance, what happens when the offset is larger than the curvature radius
//   D  exact pieces (Segment) of a cubic fit-point-like B-spline, a periodic B-spline and a conic (rational quadratic Bezier):
//      does the piece keep the stored structure (poles = distinct knots + 2; a conic in standard form with a new rho)
//   E  Geom2dAPI_InterCurveCurve on ellipse, spline and conic: points, segments and time
// Nothing here is product code.

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepOffsetAPI_MakeOffset.hxx>
#include <BRep_Tool.hxx>
#include <ChFi2d_ChamferAPI.hxx>
#include <ChFi2d_FilletAPI.hxx>
#include <GCE2d_MakeSegment.hxx>
#include <Geom2dAPI_InterCurveCurve.hxx>
#include <Geom2dAPI_ProjectPointOnCurve.hxx>
#include <Geom2dConvert_ApproxCurve.hxx>
#include <Geom2d_OffsetCurve.hxx>
#include <Geom2dAPI_Interpolate.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <Geom2d_Ellipse.hxx>
#include <Geom2d_TrimmedCurve.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_Circle.hxx>
#include <Geom_Ellipse.hxx>
#include <Geom_OffsetCurve.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_HArray1.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Vertex.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax2.hxx>
#include <gp_Ax22d.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Pnt2d.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <functional>
#include <map>
#include <string>
#include <vector>

namespace {

constexpr double kPi = 3.14159265358979323846;

double microsSince(std::chrono::steady_clock::time_point t0) {
    return std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - t0).count();
}

TopoDS_Edge line(double x1, double y1, double x2, double y2) {
    return BRepBuilderAPI_MakeEdge(gp_Pnt(x1, y1, 0), gp_Pnt(x2, y2, 0)).Edge();
}

// Counter-clockwise arc around (cx, cy) from angle a0 to a1 (radians).
TopoDS_Edge arc(double cx, double cy, double r, double a0, double a1) {
    occ::handle<Geom_Circle> c = new Geom_Circle(gp_Ax2(gp_Pnt(cx, cy, 0), gp::DZ(), gp::DX()), r);
    return BRepBuilderAPI_MakeEdge(c, a0, a1).Edge();
}

TopoDS_Edge ellipseArc(double cx, double cy, double a, double b, double t0, double t1) {
    occ::handle<Geom_Ellipse> e = new Geom_Ellipse(gp_Ax2(gp_Pnt(cx, cy, 0), gp::DZ(), gp::DX()), a, b);
    return BRepBuilderAPI_MakeEdge(e, t0, t1).Edge();
}

TopoDS_Edge fullEllipse(double cx, double cy, double a, double b) {
    occ::handle<Geom_Ellipse> e = new Geom_Ellipse(gp_Ax2(gp_Pnt(cx, cy, 0), gp::DZ(), gp::DX()), a, b);
    return BRepBuilderAPI_MakeEdge(e).Edge();
}

TopoDS_Edge spline(const std::vector<gp_Pnt>& pts) {
    occ::handle<NCollection_HArray1<gp_Pnt>> arr = new NCollection_HArray1<gp_Pnt>(1, static_cast<int>(pts.size()));
    for (int i = 0; i < static_cast<int>(pts.size()); ++i) arr->SetValue(i + 1, pts[static_cast<std::size_t>(i)]);
    GeomAPI_Interpolate interp(arr, false, 1e-7);
    interp.Perform();
    return BRepBuilderAPI_MakeEdge(interp.Curve()).Edge();
}

// Name of the curve kind under trims and offsets ("Geom_Circle", "Geom_BSplineCurve", ...).
std::string kindOf(const TopoDS_Edge& e) {
    double f = 0.0, l = 0.0;
    occ::handle<Geom_Curve> c = BRep_Tool::Curve(e, f, l);
    if (c.IsNull()) return "none";
    std::string prefix;
    for (int guard = 0; guard < 8; ++guard) {
        if (auto t = occ::down_cast<Geom_TrimmedCurve>(c); !t.IsNull()) {
            c = t->BasisCurve();
            continue;
        }
        if (auto o = occ::down_cast<Geom_OffsetCurve>(c); !o.IsNull()) {
            prefix += "Offset(";
            c = o->BasisCurve();
            continue;
        }
        break;
    }
    std::string name = c->DynamicType()->Name();
    if (!prefix.empty()) name = prefix + name + std::string(std::count(prefix.begin(), prefix.end(), '('), ')');
    return name;
}

double radiusOf(const TopoDS_Edge& e) {
    double f = 0.0, l = 0.0;
    occ::handle<Geom_Curve> c = BRep_Tool::Curve(e, f, l);
    if (auto t = occ::down_cast<Geom_TrimmedCurve>(c); !t.IsNull()) c = t->BasisCurve();
    if (auto ci = occ::down_cast<Geom_Circle>(c); !ci.IsNull()) return ci->Radius();
    return -1.0;
}

struct EndInfo {
    gp_Pnt p;
    gp_Vec t;  // unit tangent in the edge's parameter direction
};

EndInfo endOf(const TopoDS_Edge& e, bool first) {
    BRepAdaptor_Curve c(e);
    const double u = first ? c.FirstParameter() : c.LastParameter();
    gp_Pnt p;
    gp_Vec v;
    c.D1(u, p, v);
    if (v.Magnitude() > 0) v.Normalize();
    return {p, v};
}

// Angle (degrees, 0..90) between the tangents of two edges where they meet; -1 when they do not share an end point.
double tangentGapDeg(const TopoDS_Edge& a, const TopoDS_Edge& b, gp_Pnt* where = nullptr) {
    double best = 1e9;
    double gap = -1.0;
    for (bool fa : {true, false}) {
        for (bool fb : {true, false}) {
            const EndInfo ea = endOf(a, fa), eb = endOf(b, fb);
            const double d = ea.p.Distance(eb.p);
            if (d < best) {
                best = d;
                double ang = ea.t.Angle(eb.t) * 180.0 / kPi;
                if (ang > 90.0) ang = 180.0 - ang;
                gap = ang;
                if (where) *where = ea.p;
            }
        }
    }
    return best < 1e-5 ? gap : -1.0;
}

// ------------------------------------------------------------------------------------------------ A: fillet

void filletCase(const char* name, const TopoDS_Edge& e1, const TopoDS_Edge& e2, gp_Pnt corner, double r) {
    try {
        const auto t0 = std::chrono::steady_clock::now();
        ChFi2d_FilletAPI api(e1, e2, gp_Pln(gp::XOY()));
        const bool ok = api.Perform(r);
        int n = ok ? api.NbResults(corner) : 0;
        TopoDS_Edge m1, m2, f;
        if (n > 0) f = api.Result(corner, m1, m2);
        const double us = microsSince(t0);
        if (f.IsNull()) {
            std::printf("A | %-34s | r=%5.2f | ok=%d n=%d | no fillet | %8.0f us\n", name, r, ok ? 1 : 0, n, us);
            return;
        }
        gp_Pnt c1, c2;
        const double g1 = tangentGapDeg(f, m1, &c1);
        const double g2 = tangentGapDeg(f, m2, &c2);
        std::printf("A | %-34s | r=%5.2f | ok=%d n=%d | %-18s R=%7.4f | contact1 (%7.3f,%7.3f) gap %.2e deg | contact2 (%7.3f,%7.3f) gap %.2e deg | e1 now %s, e2 now %s | %8.0f us\n",
                    name, r, ok ? 1 : 0, n, kindOf(f).c_str(), radiusOf(f), c1.X(), c1.Y(), g1, c2.X(), c2.Y(), g2,
                    kindOf(m1).c_str(), kindOf(m2).c_str(), us);
    } catch (const Standard_Failure& ex) {
        std::printf("A | %-34s | r=%5.2f | exception %s\n", name, r, ex.what());
    }
}

void sectionA() {
    std::printf("\n== A: ChFi2d_FilletAPI (plane XOY) ==\n");
    filletCase("line-line 90 deg", line(0, 0, 20, 0), line(20, 0, 20, 15), gp_Pnt(20, 0, 0), 3);
    const double c150 = std::cos(150.0 * kPi / 180.0), s150 = std::sin(150.0 * kPi / 180.0);
    filletCase("line-line 30 deg", line(0, 0, 20, 0), line(20, 0, 20 + 15 * c150, 15 * s150), gp_Pnt(20, 0, 0), 3);
    filletCase("line-line 170 deg (flat)", line(0, 0, 20, 0), line(20, 0, 35, 15 * std::tan(10 * kPi / 180)), gp_Pnt(20, 0, 0), 3);
    filletCase("line-arc common point", line(0, 0, 20, 0), arc(30, 0, 10, kPi / 2, kPi), gp_Pnt(20, 0, 0), 3);
    filletCase("arc-arc common point", arc(0, 10, 10, -kPi / 2, 0), arc(10, 20, 10, 1.5 * kPi, 2 * kPi), gp_Pnt(10, 10, 0), 3);
    filletCase("line-ellipse common point", line(35, 0, 20, 0), ellipseArc(0, 0, 20, 10, 0, kPi / 2), gp_Pnt(20, 0, 0), 3);
    const TopoDS_Edge s1 = spline({gp_Pnt(0, 0, 0), gp_Pnt(10, 5, 0), gp_Pnt(20, 0, 0), gp_Pnt(30, 5, 0)});
    filletCase("line-spline common point", line(0, -15, 0, 0), s1, gp_Pnt(0, 0, 0), 2);
    const TopoDS_Edge s2 = spline({gp_Pnt(30, 5, 0), gp_Pnt(35, 15, 0), gp_Pnt(30, 25, 0)});
    filletCase("spline-spline common point", s1, s2, gp_Pnt(30, 5, 0), 2);
    filletCase("spline-spline common point", s1, s2, gp_Pnt(30, 5, 0), 0.5);
    filletCase("spline-spline, pick near (31,6)", s1, s2, gp_Pnt(31, 6, 0), 0.5);
    const TopoDS_Edge s3 = spline({gp_Pnt(30, 5, 0), gp_Pnt(40, 10, 0), gp_Pnt(45, 25, 0)});
    filletCase("spline-spline wider corner", s1, s3, gp_Pnt(30, 5, 0), 2);
    filletCase("spline-spline reversed second", s1, spline({gp_Pnt(30, 25, 0), gp_Pnt(35, 15, 0), gp_Pnt(30, 5, 0)}), gp_Pnt(30, 5, 0), 2);
    filletCase("lines crossing (no common pt)", line(0, 0, 30, 0), line(10, -10, 10, 10), gp_Pnt(10, 0, 0), 3);
    filletCase("lines crossing, pick (7,-3)", line(0, 0, 30, 0), line(10, -10, 10, 10), gp_Pnt(7, -3, 0), 3);
    filletCase("lines crossing, pick (12,3)", line(0, 0, 30, 0), line(10, -10, 10, 10), gp_Pnt(12, 3, 0), 3);
    filletCase("lines apart (gap 2 mm)", line(0, 0, 20, 0), line(22, 2, 22, 15), gp_Pnt(21, 1, 0), 3);
    filletCase("radius too large", line(0, 0, 5, 0), line(5, 0, 5, 5), gp_Pnt(5, 0, 0), 20);
    filletCase("tangent joint line-arc", line(0, 0, 20, 0), arc(20, 10, 10, -kPi / 2, 0), gp_Pnt(20, 0, 0), 3);
}

// ------------------------------------------------------------------------------------------------ B: chamfer

void chamferCase(const char* name, const TopoDS_Edge& e1, const TopoDS_Edge& e2, double d1, double d2) {
    try {
        ChFi2d_ChamferAPI api(e1, e2);
        const bool ok = api.Perform();
        TopoDS_Edge m1, m2, c;
        if (ok) c = api.Result(m1, m2, d1, d2);
        if (c.IsNull()) {
            std::printf("B | %-28s | d1=%g d2=%g | ok=%d | no chamfer\n", name, d1, d2, ok ? 1 : 0);
            return;
        }
        const EndInfo a = endOf(c, true), b = endOf(c, false);
        std::printf("B | %-28s | d1=%g d2=%g | ok=1 | %s from (%.3f,%.3f) to (%.3f,%.3f) | e1 now %s, e2 now %s\n", name, d1, d2,
                    kindOf(c).c_str(), a.p.X(), a.p.Y(), b.p.X(), b.p.Y(), kindOf(m1).c_str(), kindOf(m2).c_str());
    } catch (const Standard_Failure& ex) {
        std::printf("B | %-28s | exception %s\n", name, ex.what());
    }
}

void sectionB() {
    std::printf("\n== B: ChFi2d_ChamferAPI ==\n");
    chamferCase("line-line 90 deg", line(0, 0, 20, 0), line(20, 0, 20, 15), 2, 3);
    chamferCase("line-arc common point", line(0, 0, 20, 0), arc(30, 0, 10, kPi / 2, kPi), 2, 3);
    chamferCase("lines crossing", line(0, 0, 30, 0), line(10, -10, 10, 10), 2, 3);
}

// ------------------------------------------------------------------------------------------------ C: offset

TopoDS_Wire wire(const std::vector<TopoDS_Edge>& edges) {
    BRepBuilderAPI_MakeWire mk;
    for (const TopoDS_Edge& e : edges) mk.Add(e);
    return mk.Wire();
}

void offsetCase(const char* name, const TopoDS_Wire& w, double d, GeomAbs_JoinType join, bool open, bool approx = false) {
    try {
        const auto t0 = std::chrono::steady_clock::now();
        BRepOffsetAPI_MakeOffset mk(w, join, open);
        if (approx) mk.SetApprox(true);
        mk.Perform(d);
        const double us = microsSince(t0);
        if (!mk.IsDone()) {
            std::printf("C | %-32s | d=%5.1f %-5s%s | not done | %8.0f us\n", name, d, join == GeomAbs_Arc ? "arc" : "inter", approx ? " approx" : "", us);
            return;
        }
        std::map<std::string, int> kinds;
        int edges = 0, wires = 0;
        double worst = 0.0;
        for (TopExp_Explorer ex(mk.Shape(), TopAbs_WIRE); ex.More(); ex.Next()) ++wires;
        for (TopExp_Explorer ex(mk.Shape(), TopAbs_EDGE); ex.More(); ex.Next()) {
            const TopoDS_Edge e = TopoDS::Edge(ex.Current());
            ++edges;
            ++kinds[kindOf(e)];
            BRepAdaptor_Curve c(e);
            for (int i = 0; i <= 20; ++i) {
                const double u = c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * i / 20.0;
                BRepExtrema_DistShapeShape dist(BRepBuilderAPI_MakeVertex(c.Value(u)).Vertex(), w);
                if (dist.IsDone()) worst = std::max(worst, std::abs(dist.Value() - std::abs(d)));
            }
        }
        std::string k;
        for (const auto& [n, c] : kinds) k += n + " x" + std::to_string(c) + "; ";
        std::printf("C | %-32s | d=%5.1f %-5s%s | wires %d, edges %d | %s| worst |dist-d| %.2e mm | %8.0f us\n", name, d,
                    join == GeomAbs_Arc ? "arc" : "inter", approx ? " approx" : "", wires, edges, k.c_str(), worst, us);
    } catch (const Standard_Failure& ex) {
        std::printf("C | %-32s | d=%5.1f | exception %s\n", name, d, ex.what());
    }
}

void sectionC() {
    std::printf("\n== C: BRepOffsetAPI_MakeOffset (worst = largest |distance to the source - |d|| over 21 samples per edge) ==\n");
    const TopoDS_Wire rect = wire({line(0, 0, 20, 0), line(20, 0, 20, 10), line(20, 10, 0, 10), line(0, 10, 0, 0)});
    for (double d : {3.0, -3.0, -4.9, -6.0}) {
        offsetCase("rectangle 20x10", rect, d, GeomAbs_Arc, false);
        offsetCase("rectangle 20x10", rect, d, GeomAbs_Intersection, false);
    }
    const TopoDS_Wire poly = wire({line(0, 0, 10, 0), line(10, 0, 15, 8), line(15, 8, 25, 8)});
    for (double d : {2.0, -2.0}) {
        offsetCase("open polyline 3 segments", poly, d, GeomAbs_Arc, true);
        offsetCase("open polyline 3 segments", poly, d, GeomAbs_Intersection, true);
    }
    const TopoDS_Wire slot = wire({line(0, -5, 20, -5), arc(20, 0, 5, -kPi / 2, kPi / 2), line(20, 5, 0, 5), arc(0, 0, 5, kPi / 2, 1.5 * kPi)});
    for (double d : {2.0, -2.0, -4.9, -5.0}) offsetCase("slot r5 length 20", slot, d, GeomAbs_Arc, false);
    const TopoDS_Wire ell = wire({fullEllipse(0, 0, 20, 10)});
    for (double d : {3.0, -3.0, -4.0, -6.0}) {
        offsetCase("full ellipse 20/10 (min R 5)", ell, d, GeomAbs_Arc, false);
        offsetCase("full ellipse 20/10 (min R 5)", ell, d, GeomAbs_Arc, false, true);
    }
    const TopoDS_Wire spl = wire({spline({gp_Pnt(0, 0, 0), gp_Pnt(10, 5, 0), gp_Pnt(20, 0, 0), gp_Pnt(30, 5, 0), gp_Pnt(40, 0, 0)})});
    for (double d : {2.0, -2.0}) {
        offsetCase("open spline 5 fit points", spl, d, GeomAbs_Arc, true);
        offsetCase("open spline 5 fit points", spl, d, GeomAbs_Arc, true, true);
    }
    const TopoDS_Wire la = wire({line(0, 0, 10, 0), arc(10, 5, 5, -kPi / 2, kPi / 2)});
    for (double d : {2.0, -2.0}) offsetCase("line + tangent arc (open)", la, d, GeomAbs_Arc, true);
    const TopoDS_Wire le = wire({line(35, 0, 20, 0), ellipseArc(0, 0, 20, 10, 0, kPi / 2)});
    offsetCase("line + ellipse arc corner (open)", le, 2.0, GeomAbs_Arc, true);
    offsetCase("line + ellipse arc corner (open)", le, 2.0, GeomAbs_Intersection, true);
}

// ------------------------------------------------------------------------------------------------ C2: offsets of general curves as one cubic B-spline

// The exact offset of an ellipse or a spline is no curve kind of the sketch (section C: Geom_OffsetCurve). How many poles a
// non-rational cubic B-spline needs to stay within a tolerance of it (Geom2dConvert_ApproxCurve, C2, up to 200 segments).
void approxCase(const char* name, const occ::handle<Geom2d_Curve>& base, double d, double tol) {
    try {
        const auto t0 = std::chrono::steady_clock::now();
        occ::handle<Geom2d_OffsetCurve> off = new Geom2d_OffsetCurve(base, d);
        Geom2dConvert_ApproxCurve ap(off, tol, GeomAbs_C2, 200, 3);
        const double us = microsSince(t0);
        if (!ap.HasResult()) {
            std::printf("C2 | %-30s | d=%5.1f tol %.0e | no result | %8.0f us\n", name, d, tol, us);
            return;
        }
        occ::handle<Geom2d_BSplineCurve> b = ap.Curve();
        double worst = 0.0;
        for (int i = 0; i <= 400; ++i) {
            const double u = b->FirstParameter() + (b->LastParameter() - b->FirstParameter()) * i / 400.0;
            const gp_Pnt2d q = b->Value(u);
            Geom2dAPI_ProjectPointOnCurve proj(q, base);
            if (proj.NbPoints() > 0) worst = std::max(worst, std::abs(proj.LowerDistance() - std::abs(d)));
        }
        std::printf("C2 | %-30s | d=%5.1f tol %.0e | degree %d, poles %d, knots %d, rational %d, periodic %d | reported max error %.1e, |dist-d| on 401 samples %.1e mm | %8.0f us\n",
                    name, d, tol, b->Degree(), b->NbPoles(), b->NbKnots(), b->IsRational() ? 1 : 0, b->IsPeriodic() ? 1 : 0, ap.MaxError(), worst, us);
    } catch (const Standard_Failure& ex) {
        std::printf("C2 | %-30s | d=%5.1f | exception %s\n", name, d, ex.what());
    }
}

void sectionC2() {
    std::printf("\n== C2: offset of general curves approximated by one cubic B-spline ==\n");
    occ::handle<Geom2d_Curve> ell = new Geom2d_Ellipse(gp_Ax22d(gp_Pnt2d(0, 0), gp_Dir2d(1, 0), gp_Dir2d(0, 1)), 20, 10);
    occ::handle<NCollection_HArray1<gp_Pnt2d>> pts = new NCollection_HArray1<gp_Pnt2d>(1, 5);
    const gp_Pnt2d fp[5] = {{0, 0}, {10, 5}, {20, 0}, {30, 5}, {40, 0}};
    for (int i = 0; i < 5; ++i) pts->SetValue(i + 1, fp[i]);
    Geom2dAPI_Interpolate interp(pts, false, 1e-9);
    interp.Perform();
    occ::handle<Geom2d_Curve> spl = interp.Curve();
    for (double tol : {1e-3, 1e-4}) {
        approxCase("full ellipse 20/10", ell, 3.0, tol);
        approxCase("full ellipse 20/10", ell, -3.0, tol);
        approxCase("open spline 5 fit points", spl, 2.0, tol);
        approxCase("open spline 5 fit points", spl, -2.0, tol);
    }
}

// ------------------------------------------------------------------------------------------------ D: exact pieces

int distinctKnots(const occ::handle<Geom2d_BSplineCurve>& c) { return c->NbKnots(); }

void segmentFitLike() {
    // A cubic, clamped spline with simple inner knots: the structure of a fit point spline (fit point i at knot i,
    // poles = knots + 2). Poles from an interpolation through 6 points at chord-length parameters.
    const std::vector<gp_Pnt2d> fit = {{0, 0}, {10, 6}, {20, 0}, {30, 6}, {40, 0}, {50, 6}};
    occ::handle<NCollection_HArray1<gp_Pnt2d>> pts = new NCollection_HArray1<gp_Pnt2d>(1, 6);
    occ::handle<NCollection_HArray1<double>> par = new NCollection_HArray1<double>(1, 6);
    double acc = 0.0;
    for (int i = 0; i < 6; ++i) {
        if (i > 0) acc += fit[static_cast<std::size_t>(i)].Distance(fit[static_cast<std::size_t>(i - 1)]);
        pts->SetValue(i + 1, fit[static_cast<std::size_t>(i)]);
        par->SetValue(i + 1, acc);
    }
    Geom2dAPI_Interpolate interp(pts, par, false, 1e-9);
    interp.Perform();
    occ::handle<Geom2d_BSplineCurve> c = interp.Curve();
    // Geom2dAPI_Interpolate drops the second and second-to-last knots (not-a-knot); insert them back so the structure is
    // the fit point one (every fit point is a knot).
    for (int i = 2; i <= 5; ++i) c->InsertKnot(par->Value(i));
    std::printf("D | fit-like cubic, 6 fit points     | knots %d, poles %d (knots + 2 = %d)\n", c->NbKnots(), c->NbPoles(), c->NbKnots() + 2);
    struct Cut {
        double u1, u2;
        const char* what;
    };
    const double k2 = par->Value(2), k3 = par->Value(3), k4 = par->Value(4), k5 = par->Value(5);
    for (const Cut& cut : {Cut{0.5 * (k2 + k3), par->Value(6), "cut inside span 2 to end"},
                           Cut{0.5 * (k2 + k3), 0.5 * (k4 + k5), "cut inside span 2 and span 4"},
                           Cut{k3, par->Value(6), "cut exactly at knot 3 to end"}}) {
        occ::handle<Geom2d_BSplineCurve> s = occ::down_cast<Geom2d_BSplineCurve>(c->Copy());
        s->Segment(cut.u1, cut.u2);
        // How far the piece is from the original over its range.
        double worst = 0.0;
        for (int i = 0; i <= 200; ++i) {
            const double u = cut.u1 + (cut.u2 - cut.u1) * i / 200.0;
            worst = std::max(worst, s->Value(u).Distance(c->Value(u)));
        }
        gp_Pnt2d p;
        gp_Vec2d v1, v2;
        s->D2(s->FirstParameter(), p, v1, v2);
        const double bendStart = v2.Magnitude();
        s->D2(s->LastParameter(), p, v1, v2);
        const double bendEnd = v2.Magnitude();
        int innerMultOne = 1;
        for (int i = 2; i < s->NbKnots(); ++i)
            if (s->Multiplicity(i) != 1) innerMultOne = 0;
        std::printf("D | %-33s | knots %d, poles %d, knots+2 %d, inner mults all 1: %d, first knot %.3f last %.3f | deviation %.1e mm | |C''| start %.4f end %.4f\n",
                    cut.what, s->NbKnots(), s->NbPoles(), s->NbKnots() + 2, innerMultOne, s->FirstParameter(), s->LastParameter(), worst, bendStart, bendEnd);
    }
}

void segmentPeriodic() {
    NCollection_Array1<gp_Pnt2d> poles(1, 6);
    for (int i = 0; i < 6; ++i) poles.SetValue(i + 1, gp_Pnt2d(10 * std::cos(i * kPi / 3), 6 * std::sin(i * kPi / 3)));
    NCollection_Array1<double> knots(1, 7);
    NCollection_Array1<int> mults(1, 7);
    for (int i = 0; i < 7; ++i) {
        knots.SetValue(i + 1, i * 10.0);
        mults.SetValue(i + 1, 1);
    }
    occ::handle<Geom2d_BSplineCurve> c = new Geom2d_BSplineCurve(poles, knots, mults, 3, true);
    occ::handle<Geom2d_BSplineCurve> s = occ::down_cast<Geom2d_BSplineCurve>(c->Copy());
    s->Segment(15.0, 45.0);
    double worst = 0.0;
    for (int i = 0; i <= 200; ++i) {
        const double u = 15.0 + 30.0 * i / 200.0;
        worst = std::max(worst, s->Value(u).Distance(c->Value(u)));
    }
    std::printf("D | periodic cubic 6 poles, piece 15..45 | periodic before %d after %d | knots %d, poles %d, end mults %d/%d | deviation %.1e mm\n",
                c->IsPeriodic() ? 1 : 0, s->IsPeriodic() ? 1 : 0, s->NbKnots(), s->NbPoles(), s->Multiplicity(1), s->Multiplicity(s->NbKnots()), worst);
    // A piece across the seam (where the periodic parameter wraps).
    occ::handle<Geom2d_BSplineCurve> w = occ::down_cast<Geom2d_BSplineCurve>(c->Copy());
    try {
        w->Segment(50.0, 70.0);
        double worstW = 0.0;
        for (int i = 0; i <= 200; ++i) {
            const double u = 50.0 + 20.0 * i / 200.0;
            worstW = std::max(worstW, w->Value(u).Distance(c->Value(u)));
        }
        std::printf("D | periodic piece across the seam 50..70 | periodic after %d | knots %d, poles %d | deviation %.1e mm\n", w->IsPeriodic() ? 1 : 0,
                    w->NbKnots(), w->NbPoles(), worstW);
    } catch (const Standard_Failure& ex) {
        std::printf("D | periodic piece across the seam | exception %s\n", ex.what());
    }
}

void segmentConic(double rho, double u1, double u2) {
    const double w = rho / (1.0 - rho);
    NCollection_Array1<gp_Pnt2d> poles(1, 3);
    poles.SetValue(1, gp_Pnt2d(0, 0));
    poles.SetValue(2, gp_Pnt2d(10, 12));
    poles.SetValue(3, gp_Pnt2d(25, 0));
    NCollection_Array1<double> weights(1, 3);
    weights.SetValue(1, 1.0);
    weights.SetValue(2, w);
    weights.SetValue(3, 1.0);
    NCollection_Array1<double> knots(1, 2);
    knots.SetValue(1, 0.0);
    knots.SetValue(2, 1.0);
    NCollection_Array1<int> mults(1, 2);
    mults.SetValue(1, 3);
    mults.SetValue(2, 3);
    occ::handle<Geom2d_BSplineCurve> c = new Geom2d_BSplineCurve(poles, weights, knots, mults, 2);
    occ::handle<Geom2d_BSplineCurve> s = occ::down_cast<Geom2d_BSplineCurve>(c->Copy());
    s->Segment(u1, u2);
    // Standard form: end weights 1, middle weight w' = w1 / sqrt(w0 w2); the new rho = w' / (1 + w').
    const double w0 = s->Weight(1), w1 = s->Weight(2), w2 = s->Weight(3);
    const double ws = w1 / std::sqrt(w0 * w2);
    const double rhoNew = ws / (1.0 + ws);
    NCollection_Array1<double> wStd(1, 3);
    wStd.SetValue(1, 1.0);
    wStd.SetValue(2, ws);
    wStd.SetValue(3, 1.0);
    NCollection_Array1<gp_Pnt2d> pStd(1, 3);
    for (int i = 1; i <= 3; ++i) pStd.SetValue(i, s->Pole(i));
    occ::handle<Geom2d_BSplineCurve> std2 = new Geom2d_BSplineCurve(pStd, wStd, knots, mults, 2);
    // Compare the curves as point sets (the parametrisations differ): distance from samples of the standard form to the original.
    double worst = 0.0;
    for (int i = 0; i <= 200; ++i) {
        const gp_Pnt2d q = std2->Value(i / 200.0);
        Geom2dAPI_ProjectPointOnCurve proj(q, c, u1, u2);
        if (proj.NbPoints() > 0) worst = std::max(worst, proj.LowerDistance());
        else worst = 1e9;
    }
    std::printf("D | conic rho %.2f, piece %.2f..%.2f       | poles %d, degree %d | weights %.4f %.4f %.4f | standard w' %.4f, new rho %.4f | apex (%.3f,%.3f) | standard form off the piece by %.1e mm (projection)\n",
                rho, u1, u2, s->NbPoles(), s->Degree(), w0, w1, w2, ws, rhoNew, s->Pole(2).X(), s->Pole(2).Y(), worst);
}

void sectionD() {
    std::printf("\n== D: exact pieces (Geom2d_BSplineCurve::Segment) ==\n");
    segmentFitLike();
    segmentPeriodic();
    segmentConic(0.4, 0.2, 0.7);
    segmentConic(0.5, 0.0, 0.5);
    segmentConic(0.8, 0.3, 1.0);
}

// ------------------------------------------------------------------------------------------------ E: intersections

void interCase(const char* name, const occ::handle<Geom2d_Curve>& a, const occ::handle<Geom2d_Curve>& b) {
    const auto t0 = std::chrono::steady_clock::now();
    Geom2dAPI_InterCurveCurve in(a, b, 1e-7);
    const double us = microsSince(t0);
    std::string pts;
    for (int i = 1; i <= in.NbPoints(); ++i) {
        char buf[64];
        std::snprintf(buf, sizeof buf, "(%.4f,%.4f) ", in.Point(i).X(), in.Point(i).Y());
        pts += buf;
    }
    std::printf("E | %-34s | points %d, segments %d | %s| %6.0f us\n", name, in.NbPoints(), in.NbSegments(), pts.c_str(), us);
}

void sectionE() {
    std::printf("\n== E: Geom2dAPI_InterCurveCurve (tolerance 1e-7) ==\n");
    occ::handle<Geom2d_Curve> ell = new Geom2d_Ellipse(gp_Ax22d(gp_Pnt2d(0, 0), gp_Dir2d(1, 0), gp_Dir2d(0, 1)), 20, 10);
    occ::handle<Geom2d_Curve> ell2 = new Geom2d_Ellipse(gp_Ax22d(gp_Pnt2d(0, 0), gp_Dir2d(0, 1), gp_Dir2d(-1, 0)), 15, 8);
    auto seg = [](double x1, double y1, double x2, double y2) -> occ::handle<Geom2d_Curve> {
        return GCE2d_MakeSegment(gp_Pnt2d(x1, y1), gp_Pnt2d(x2, y2)).Value();
    };
    interCase("ellipse - line through", ell, seg(-30, 3, 30, 3));
    interCase("ellipse - ellipse (crossed)", ell, ell2);
    interCase("ellipse - line tangent (y = 10)", ell, seg(-30, 10, 30, 10));
    occ::handle<NCollection_HArray1<gp_Pnt2d>> pts = new NCollection_HArray1<gp_Pnt2d>(1, 5);
    const gp_Pnt2d fp[5] = {{0, 0}, {10, 5}, {20, 0}, {30, 5}, {40, 0}};
    for (int i = 0; i < 5; ++i) pts->SetValue(i + 1, fp[i]);
    Geom2dAPI_Interpolate interp(pts, false, 1e-9);
    interp.Perform();
    occ::handle<Geom2d_Curve> spl = interp.Curve();
    interCase("spline - line", spl, seg(-5, 2.5, 45, 2.5));
    interCase("spline - ellipse", spl, ell);
    NCollection_Array1<gp_Pnt2d> poles(1, 3);
    poles.SetValue(1, gp_Pnt2d(0, 0));
    poles.SetValue(2, gp_Pnt2d(10, 12));
    poles.SetValue(3, gp_Pnt2d(25, 0));
    NCollection_Array1<double> weights(1, 3);
    weights.SetValue(1, 1.0);
    weights.SetValue(2, 0.4 / 0.6);
    weights.SetValue(3, 1.0);
    NCollection_Array1<double> knots(1, 2);
    knots.SetValue(1, 0.0);
    knots.SetValue(2, 1.0);
    NCollection_Array1<int> mults(1, 2);
    mults.SetValue(1, 3);
    mults.SetValue(2, 3);
    occ::handle<Geom2d_Curve> conic = new Geom2d_BSplineCurve(poles, weights, knots, mults, 2);
    interCase("conic - line", conic, seg(-5, 3, 30, 3));
    interCase("conic - spline", conic, spl);
}

}  // namespace

int main() {
    std::printf("Block 2 sketch spike, OCCT part\n");
    sectionA();
    sectionB();
    sectionC();
    sectionC2();
    sectionD();
    sectionE();
    return 0;
}
