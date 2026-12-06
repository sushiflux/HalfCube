// Block 6 datum spike: every construction kind of Block 6 computed with the OCCT classes the plan proposes, checked against a closed
// formula (or, on free-form geometry, against the surface's own central differences), timed, and pushed into its edge cases.
// Output: one line per case. "err" values are absolute (mm or rad) unless marked rel.
#include "common.hpp"

#include <cstdarg>

#include <BRepAdaptor_CompCurve.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepIntCurveSurface_Inter.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRepTools.hxx>
#include <ElSLib.hxx>
#include <GCPnts_AbscissaPoint.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <GeomAPI_ExtremaCurveCurve.hxx>
#include <GeomAPI_IntCS.hxx>
#include <GeomAPI_ProjectPointOnCurve.hxx>
#include <GeomAPI_ProjectPointOnSurf.hxx>
#include <GeomLProp_SLProps.hxx>
#include <Geom_Line.hxx>
#include <Geom_Plane.hxx>
#include <Geom_Circle.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <IntAna_Int3Pln.hxx>
#include <GeomAdaptor_Curve.hxx>
#include <IntAna_QuadQuadGeo.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>

using namespace b6;

namespace {

// ------------------------------------------------------------------------------------------------ shared kernels of the plan

// A face's foot point and unit normal (out of the material: reversed with the face) at the point of the face nearest to p.
struct Foot {
    bool ok = false;
    gp_Pnt point;
    gp_Dir normal;
    double u = 0, v = 0, distance = 0;
};
Foot footOnFace(const TopoDS_Face& f, const gp_Pnt& p) {
    Foot out;
    occ::handle<Geom_Surface> s = BRep_Tool::Surface(f);
    double u0, u1, v0, v1;
    BRepTools::UVBounds(f, u0, u1, v0, v1);
    GeomAPI_ProjectPointOnSurf proj(p, s, u0, u1, v0, v1);
    if (!proj.IsDone() || proj.NbPoints() == 0) return out;
    proj.LowerDistanceParameters(out.u, out.v);
    out.distance = proj.LowerDistance();
    BRepAdaptor_Surface a(f);
    BRepLProp_SLProps props(a, out.u, out.v, 1, 1e-9);
    if (!props.IsNormalDefined()) return out;
    out.point = props.Value();
    out.normal = props.Normal();
    if (f.Orientation() == TopAbs_REVERSED) out.normal.Reverse();
    out.ok = true;
    return out;
}

// Normal from the surface's own central differences (h in parameter space), the reference on free-form faces.
gp_Dir fdNormal(const TopoDS_Face& f, double u, double v, double h) {
    BRepAdaptor_Surface a(f);
    const gp_Vec su(a.Value(u - h, v), a.Value(u + h, v));
    const gp_Vec sv(a.Value(u, v - h), a.Value(u, v + h));
    gp_Dir n(su.Crossed(sv));
    if (f.Orientation() == TopAbs_REVERSED) n.Reverse();
    return n;
}

// The chain as one curve and the point and unit tangent at a fraction (0..1) of its length from its start.
struct OnPath {
    bool ok = false;
    gp_Pnt point;
    gp_Dir tangent;
    double length = 0;
};
OnPath alongPath(const TopoDS_Wire& w, double fraction) {
    OnPath out;
    BRepAdaptor_CompCurve c(w, true);
    out.length = GCPnts_AbscissaPoint::Length(c, 1e-9);
    if (fraction < 0 || fraction > 1) return out;
    GCPnts_AbscissaPoint at(1e-9, c, fraction * out.length, c.FirstParameter());
    if (!at.IsDone()) return out;
    gp_Vec d1;
    c.D1(at.Parameter(), out.point, d1);
    if (d1.Magnitude() < 1e-12) return out;
    out.tangent = gp_Dir(d1);
    out.ok = true;
    return out;
}

// The tangent of an edge at the point of the edge nearest to p (its foot), and the foot.
struct CurveFoot {
    bool ok = false;
    gp_Pnt point;
    gp_Dir tangent;
    double param = 0, distance = 0;
};
CurveFoot footOnEdge(const TopoDS_Edge& e, const gp_Pnt& p) {
    CurveFoot out;
    double f, l;
    occ::handle<Geom_Curve> c = BRep_Tool::Curve(e, f, l);
    GeomAPI_ProjectPointOnCurve proj(p, c, f, l);
    if (proj.NbPoints() == 0) return out;
    out.param = proj.LowerDistanceParameter();
    out.distance = proj.LowerDistance();
    gp_Vec d1;
    c->D1(out.param, out.point, d1);
    if (d1.Magnitude() < 1e-12) return out;
    out.tangent = gp_Dir(d1);
    if (e.Orientation() == TopAbs_REVERSED) out.tangent.Reverse();
    out.ok = true;
    return out;
}

void line(const char* fmt, ...) {
    va_list a;
    va_start(a, fmt);
    std::vprintf(fmt, a);
    va_end(a);
    std::printf("\n");
}

TopoDS_Edge seg(const gp_Pnt& a, const gp_Pnt& b) { return BRepBuilderAPI_MakeEdge(a, b).Edge(); }

// ------------------------------------------------------------------------------------------------ 6a planes

void tangentPlanes() {
    line("== 6a-1 tangent plane at a point (foot point + normal: GeomAPI_ProjectPointOnSurf, BRepLProp_SLProps)");
    struct Case {
        const char* name;
        TopoDS_Face face;
        gp_Pnt p;
        std::function<gp_Dir(const gp_Pnt&)> exact;  // exact outward normal at a foot point (null: free-form, compare with differences)
    };
    const double R = 20, H = 40;
    const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(R, H).Shape();
    // Cone: base radius 20, top radius 8, height 30 (semi-angle atan(12/30)).
    const TopoDS_Shape cone = BRepPrimAPI_MakeCone(20, 8, 30).Shape();
    const TopoDS_Shape sph = BRepPrimAPI_MakeSphere(gp_Pnt(5, -3, 2), 15).Shape();
    const TopoDS_Shape tor = BRepPrimAPI_MakeTorus(30, 6).Shape();
    const double alpha = std::atan2(12.0, 30.0);
    std::vector<Case> cases = {
        {"cylinder, point off the face (r 26, 30 deg, z 17)", firstFace(cyl, GeomAbs_Cylinder), gp_Pnt(26 * std::cos(kPi / 6), 26 * std::sin(kPi / 6), 17),
         [](const gp_Pnt& q) { return gp_Dir(q.X(), q.Y(), 0); }},
        {"cone, point off the face (110 deg, z 12)", firstFace(cone, GeomAbs_Cone), gp_Pnt(25 * std::cos(1.92), 25 * std::sin(1.92), 12),
         [&](const gp_Pnt& q) {
             const gp_Dir radial(q.X(), q.Y(), 0);
             return gp_Dir(gp_Vec(radial) * std::cos(alpha) + gp_Vec(0, 0, 1) * std::sin(alpha));
         }},
        {"sphere, point inside it", firstFace(sph, GeomAbs_Sphere), gp_Pnt(9, 1, 7), [](const gp_Pnt& q) { return gp_Dir(gp_Vec(gp_Pnt(5, -3, 2), q)); }},
        {"torus, outer side, point off the face", firstFace(tor, GeomAbs_Torus), gp_Pnt(38, 10, 3),
         [](const gp_Pnt& q) {
             const gp_Dir radial(q.X(), q.Y(), 0);
             const gp_Pnt ring(30 * radial.X(), 30 * radial.Y(), 0);
             return gp_Dir(gp_Vec(ring, q));
         }},
    };
    for (auto& c : cases) {
        Foot ft;
        const double us = usPerCall([&] { ft = footOnFace(c.face, c.p); }, 2000);
        if (!ft.ok) {
            line("  %-48s no foot point", c.name);
            continue;
        }
        const gp_Dir ex = c.exact(ft.point);
        // The plane through the foot with the normal: the given point lies on the normal line through the foot (projection).
        const double offLine = gp_Vec(ft.point, c.p).Crossed(gp_Vec(ft.normal)).Magnitude();
        line("  %-48s normal err %.2e rad, foot off normal line by %.2e mm, %.1f us", c.name, dirAngle(gp_Vec(ft.normal), gp_Vec(ex)), offLine, us);
    }
    // Free-form: the normal against the surface's own differences; a point above the face.
    {
        const TopoDS_Face w = waveFace();
        double worst = 0, us = 0, worstOff = 0;
        int n = 0;
        for (double x : {7.0, 23.0, 41.0, 66.0})
            for (double y : {4.0, 29.0, 53.0}) {
                const gp_Pnt p(x, y, waveZ(x, y) + 3.0);
                Foot ft;
                us += usPerCall([&] { ft = footOnFace(w, p); }, 300);
                ++n;
                if (!ft.ok) continue;
                worst = std::max(worst, dirAngle(gp_Vec(ft.normal), gp_Vec(fdNormal(w, ft.u, ft.v, 1e-5))));
                worstOff = std::max(worstOff, gp_Vec(ft.point, p).Crossed(gp_Vec(ft.normal)).Magnitude());
            }
        line("  %-48s normal vs differences max %.2e rad, foot off normal line max %.2e mm, %.1f us mean (12 points)", "free-form B-spline face",
             worst, worstOff, us / n);
    }
    // Edge cases: a point on the axis of the cylinder (every generator is nearest), the centre of the sphere, the apex side of the cone.
    {
        Foot ft = footOnFace(firstFace(cyl, GeomAbs_Cylinder), gp_Pnt(0, 0, 10));
        line("  %-48s ok=%d foot %s distance %.6g", "EDGE point on the cylinder axis", ft.ok, vec3(ft.point.XYZ()).c_str(), ft.distance);
        ft = footOnFace(firstFace(sph, GeomAbs_Sphere), gp_Pnt(5, -3, 2));
        line("  %-48s ok=%d foot %s distance %.6g", "EDGE point at the sphere centre", ft.ok, vec3(ft.point.XYZ()).c_str(), ft.distance);
        ft = footOnFace(firstFace(cyl, GeomAbs_Cylinder), gp_Pnt(30, 0, 70));
        line("  %-48s ok=%d foot %s distance %.6g (bounded projection)", "EDGE point beyond the cylinder's top", ft.ok,
             vec3(ft.point.XYZ()).c_str(), ft.distance);
        // The same point onto the untrimmed surface (the face's surface without its bounds): the tangent plane of the surface.
        occ::handle<Geom_Surface> s = BRep_Tool::Surface(firstFace(cyl, GeomAbs_Cylinder));
        int n = 0;
        gp_Pnt q;
        const double us = usPerCall([&] {
            GeomAPI_ProjectPointOnSurf pr(gp_Pnt(30, 0, 70), s);
            n = pr.IsDone() ? pr.NbPoints() : -1;
            if (n > 0) q = pr.NearestPoint();
        });
        line("  %-48s points %d nearest %s, %.1f us", "  ... onto the untrimmed surface", n, vec3(q.XYZ()).c_str(), us);
        GeomAPI_ProjectPointOnSurf onAxis(gp_Pnt(0, 0, 10), s);
        line("  %-48s done=%d points %d", "  point on the axis, untrimmed surface", onAxis.IsDone(), onAxis.IsDone() ? onAxis.NbPoints() : -1);
        // The free-form face: a point outside its parameter range.
        const TopoDS_Face w = waveFace();
        Foot out = footOnFace(w, gp_Pnt(95, 30, 0));
        line("  %-48s ok=%d foot %s distance %.4g", "EDGE free-form, point beyond its edge", out.ok, vec3(out.point.XYZ()).c_str(), out.distance);
    }

    line("== 6a-1b tangent plane along a line: round face + reference plane + angle (analytic, contact generator)");
    // Cylinder axis z, reference plane XZ (normal +Y); the plane touches along the generator turned by the angle from the
    // reference plane's normal around the axis.
    for (double deg : {0.0, 30.0, 135.0}) {
        const BRepAdaptor_Surface a(firstFace(cyl, GeomAbs_Cylinder));
        const gp_Cylinder c = a.Cylinder();
        const gp_Ax1 ax = c.Axis();
        gp_Dir d;
        gp_Pnt on;
        const double us = usPerCall([&] {
            gp_Vec ref(0, 1, 0);
            ref = ref - gp_Vec(ax.Direction()) * ref.Dot(gp_Vec(ax.Direction()));
            d = gp_Dir(ref).Rotated(ax, deg * kPi / 180);
            on = ax.Location().Translated(gp_Vec(d) * c.Radius());
        });
        // Check: the plane (on, d) touches the cylinder: distance from the axis = R and the normal is radial.
        const gp_Lin axisLine(ax);
        line("  cylinder, %5.1f deg: plane-to-axis distance err %.2e mm, %.2f us", deg, std::abs(axisLine.Distance(on) - R), us);
    }
    {
        // Cone: the tangent plane along a generator; normal from the cone's own formula vs GeomLProp at two points of that generator.
        const TopoDS_Face cf = firstFace(cone, GeomAbs_Cone);
        const gp_Cone k = BRepAdaptor_Surface(cf).Cone();
        double worst = 0;
        for (double deg : {0.0, 50.0, 200.0}) {
            const double u = deg * kPi / 180;
            for (double v : {2.0, 20.0}) {
                gp_Vec du, dv;
                gp_Pnt p;
                ElSLib::ConeD1(u, v, k.Position(), k.RefRadius(), k.SemiAngle(), p, du, dv);
                const gp_Dir n(du.Crossed(dv));
                gp_Dir n0;
                ElSLib::ConeD1(u, 2.0, k.Position(), k.RefRadius(), k.SemiAngle(), p, du, dv);
                n0 = gp_Dir(du.Crossed(dv));
                worst = std::max(worst, dirAngle(gp_Vec(n), gp_Vec(n0)));
            }
        }
        line("  cone: normal along one generator constant to %.2e rad (so one plane touches along the line)", worst);
        line("  sphere, torus, free-form: no contact line exists in general -> only the point form");
    }
}

void perpendicularPlanes() {
    line("== 6a-2 plane perpendicular to an edge at a point (foot on the edge: GeomAPI_ProjectPointOnCurve, tangent D1)");
    const double r = 15, h = 8;
    struct Case {
        const char* name;
        TopoDS_Edge e;
        gp_Pnt p;
        std::function<gp_Dir(const gp_Pnt&)> exact;  // exact tangent at a foot point
    };
    const TopoDS_Edge helixEdge = helix(r, h, 2.5);
    std::vector<Case> cases = {
        {"straight edge, skew point", seg(gp_Pnt(0, 0, 0), gp_Pnt(50, 20, 10)), gp_Pnt(20, 30, -4), [](const gp_Pnt&) { return gp_Dir(50, 20, 10); }},
        {"circle r 15, point outside", BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 15)).Edge(), gp_Pnt(20, 9, 4),
         [](const gp_Pnt& q) { return gp_Dir(-q.Y(), q.X(), 0); }},
        {"helix r 15 pitch 8", helixEdge, gp_Pnt(18, 4, 9),
         [&](const gp_Pnt& q) {
             const double t = std::atan2(q.Y(), q.X());
             return gp_Dir(-r * std::sin(t), r * std::cos(t), h / (2 * kPi));
         }},
    };
    for (auto& c : cases) {
        CurveFoot ft;
        const double us = usPerCall([&] { ft = footOnEdge(c.e, c.p); });
        // The given point lies in the plane through the foot with the tangent as normal (property of the projection).
        const double inPlane = std::abs(gp_Vec(ft.point, c.p).Dot(gp_Vec(ft.tangent)));
        line("  %-34s ok=%d tangent err %.2e rad, given point off the plane %.2e mm, %.1f us", c.name, ft.ok,
             lineAngle(gp_Vec(ft.tangent), gp_Vec(c.exact(ft.point))), inPlane, us);
    }
    {
        // Free-form curve: tangent against the curve's own central difference.
        const occ::handle<Geom_Curve> s = interpolate({gp_Pnt(0, 0, 0), gp_Pnt(20, 15, 5), gp_Pnt(45, -5, 12), gp_Pnt(70, 10, 0), gp_Pnt(90, 30, -8)});
        const TopoDS_Edge e = BRepBuilderAPI_MakeEdge(s).Edge();
        double worst = 0, worstIn = 0;
        for (const gp_Pnt& p : {gp_Pnt(10, 12, 0), gp_Pnt(40, 8, 20), gp_Pnt(80, 5, -3)}) {
            CurveFoot ft = footOnEdge(e, p);
            const double hh = 1e-6;
            const gp_Vec fd(s->Value(ft.param - hh), s->Value(ft.param + hh));
            worst = std::max(worst, lineAngle(gp_Vec(ft.tangent), fd));
            worstIn = std::max(worstIn, std::abs(gp_Vec(ft.point, p).Dot(gp_Vec(ft.tangent))));
        }
        line("  %-34s tangent vs differences max %.2e rad, given point off the plane max %.2e mm", "spline through 5 points", worst, worstIn);
    }
    {
        // Edge case: a point beyond the end of a straight edge: the foot is the end, the given point is NOT in the plane any more.
        const TopoDS_Edge e = seg(gp_Pnt(0, 0, 0), gp_Pnt(50, 0, 0));
        CurveFoot ft = footOnEdge(e, gp_Pnt(60, 5, 0));
        line("  %-34s foot %s, given point off the plane %.4g mm", "EDGE point beyond the end", vec3(ft.point.XYZ()).c_str(),
             std::abs(gp_Vec(ft.point, gp_Pnt(60, 5, 0)).Dot(gp_Vec(ft.tangent))));
        // A point at the centre of a circle: every point of the circle is nearest.
        const TopoDS_Edge c = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 15)).Edge();
        ft = footOnEdge(c, gp_Pnt(0, 0, 0));
        line("  %-34s ok=%d foot %s (any point would do)", "EDGE point at the circle centre", ft.ok, vec3(ft.point.XYZ()).c_str());
    }
}

void twoEdgePlanes() {
    line("== 6a-3 plane through two straight edges (normal d1 x d2, or d1 x (p2 - p1) when parallel)");
    const double tolLin = 1e-6, tolAng = 1e-7;
    struct Case {
        const char* name;
        gp_Pnt a0, a1, b0, b1;
    };
    std::vector<Case> cases = {
        {"two edges meeting at a corner", gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0), gp_Pnt(0, 0, 0), gp_Pnt(0, 40, 0)},
        {"two parallel opposite edges (diagonal)", gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0), gp_Pnt(0, 40, 20), gp_Pnt(60, 40, 20)},
        {"crossing only when extended", gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0), gp_Pnt(30, 5, 0), gp_Pnt(30, 20, 0)},
        {"SKEW edges 5 mm apart", gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0), gp_Pnt(30, -20, 5), gp_Pnt(30, 20, 5)},
        {"SKEW by 1e-4 mm", gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0), gp_Pnt(30, -20, 1e-4), gp_Pnt(30, 20, 1e-4)},
        {"COLLINEAR edges", gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0), gp_Pnt(20, 0, 0), gp_Pnt(30, 0, 0)},
    };
    for (auto& c : cases) {
        std::string verdict;
        gp_Dir n;
        double offPlane = 0;
        const double us = usPerCall([&] {
            const gp_Vec d1(c.a0, c.a1), d2(c.b0, c.b1), between(c.a0, c.b0);
            gp_Vec cross = d1.Crossed(d2);
            if (cross.Magnitude() <= std::sin(tolAng) * d1.Magnitude() * d2.Magnitude()) {
                // Parallel: the plane through both lines, unless they are one line.
                cross = d1.Crossed(between);
                if (cross.Magnitude() <= tolLin * d1.Magnitude()) {
                    verdict = "degenerate: one line";
                    return;
                }
            }
            n = gp_Dir(cross);
            // Both edges must lie in it: the distance of the second edge's points from the plane through the first.
            offPlane = std::max(std::abs(gp_Vec(c.a0, c.b0).Dot(gp_Vec(n))), std::abs(gp_Vec(c.a0, c.b1).Dot(gp_Vec(n))));
            verdict = offPlane <= tolLin ? "plane" : "degenerate: skew";
        });
        line("  %-40s %-20s normal %s, second edge off plane %.3g mm, %.2f us", c.name, verdict.c_str(), vec3(n.XYZ()).c_str(), offPlane, us);
    }
}

TopoDS_Wire testPath() {
    // Line (0,0,0)-(40,0,0), quarter arc r 20 centre (40,20,0) to (60,20,0), spline on to (90,50,10): known lengths for the first two.
    BRepBuilderAPI_MakeWire w;
    w.Add(seg(gp_Pnt(0, 0, 0), gp_Pnt(40, 0, 0)));
    occ::handle<Geom_TrimmedCurve> arc = GC_MakeArcOfCircle(gp_Pnt(40, 0, 0), gp_Pnt(40 + 20 * std::sin(kPi / 4), 20 - 20 * std::cos(kPi / 4), 0), gp_Pnt(60, 20, 0)).Value();
    w.Add(BRepBuilderAPI_MakeEdge(arc).Edge());
    w.Add(BRepBuilderAPI_MakeEdge(interpolate({gp_Pnt(60, 20, 0), gp_Pnt(65, 35, 4), gp_Pnt(90, 50, 10)})).Edge());
    return w.Wire();
}

void alongPathCases() {
    line("== 6a-4 / 6c-5 plane and point along a path (BRepAdaptor_CompCurve + GCPnts_AbscissaPoint)");
    const TopoDS_Wire w = testPath();
    const double arcLen = 20 * kPi / 2;
    OnPath first = alongPath(w, 0.0);
    const double L = first.length;
    line("  path length %.9f mm (line 40 + arc %.9f + spline)", L, arcLen);
    for (double t : {0.0, 0.2, 0.5, 1.0}) {
        OnPath o;
        const double us = usPerCall([&] { o = alongPath(w, t); }, 500);
        const double s = t * L;
        std::string exact = "-";
        double perr = -1, terr = -1;
        if (s <= 40) {
            perr = o.point.Distance(gp_Pnt(s, 0, 0));
            terr = dirAngle(gp_Vec(o.tangent), gp_Vec(1, 0, 0));
        } else if (s <= 40 + arcLen) {
            const double phi = (s - 40) / 20;
            perr = o.point.Distance(gp_Pnt(40 + 20 * std::sin(phi), 20 - 20 * std::cos(phi), 0));
            terr = dirAngle(gp_Vec(o.tangent), gp_Vec(std::cos(phi), std::sin(phi), 0));
        } else if (t == 1.0) {
            perr = o.point.Distance(gp_Pnt(90, 50, 10));
        }
        line("  t %.2f ok=%d point %s, err point %.2e mm, tangent %.2e rad, %.1f us", t, o.ok, vec3(o.point.XYZ()).c_str(), perr, terr, us);
    }
    OnPath beyond = alongPath(w, 1.0000001);
    line("  EDGE t 1.0000001: ok=%d (refused by the range check, the kernel is not asked)", beyond.ok);
    // At the joint line -> arc the tangent is continuous (G1); at the joint arc -> spline it is whatever the spline starts with.
    OnPath j1 = alongPath(w, 40.0 / L);
    line("  EDGE exactly at the line/arc joint: tangent %s", vec3(j1.tangent.XYZ()).c_str());
    // A closed path (full circle): t 0 and t 1 give the same point.
    BRepBuilderAPI_MakeWire cw(BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 10)).Edge());
    OnPath c0 = alongPath(cw.Wire(), 0), c1 = alongPath(cw.Wire(), 1), cq = alongPath(cw.Wire(), 0.25);
    line("  closed circle r 10: t0 %s t1 %s (gap %.2e), t 0.25 err %.2e mm", vec3(c0.point.XYZ()).c_str(), vec3(c1.point.XYZ()).c_str(),
         c0.point.Distance(c1.point), cq.point.Distance(gp_Pnt(0, 10, 0)));
    // A reversed edge in the wire: the chain runs against it.
    BRepBuilderAPI_MakeWire rw;
    rw.Add(seg(gp_Pnt(0, 0, 0), gp_Pnt(40, 0, 0)));
    rw.Add(TopoDS::Edge(seg(gp_Pnt(40, 30, 0), gp_Pnt(40, 0, 0)).Reversed()));
    OnPath r = alongPath(rw.Wire(), 0.75);
    line("  line + reversed line (L 70), t 0.75: point %s (want (40, 12.5, 0)), err %.2e", vec3(r.point.XYZ()).c_str(), r.point.Distance(gp_Pnt(40, 12.5, 0)));
}

// ------------------------------------------------------------------------------------------------ 6b axes

void torusAxes() {
    line("== 6b-1 axis through a torus (BRepAdaptor_Surface GetType -> Torus().Axis(), as geom_ref.cpp faceAxis)");
    struct T {
        const char* name;
        double R, r, angle;
    };
    for (const T& t : {T{"ring R 30 r 6", 30, 6, 2 * kPi}, T{"ring, 120 deg segment", 30, 6, 2 * kPi / 3}, T{"horn R 10 r 10", 10, 10, 2 * kPi},
                       T{"spindle R 5 r 10", 5, 10, 2 * kPi}, T{"R 0 r 10 (a sphere)", 0, 10, 2 * kPi}}) {
        try {
            BRepPrimAPI_MakeTorus mk(gp_Ax2(gp_Pnt(3, 4, 5), gp_Dir(1, 1, 0)), t.R, t.r, t.angle);
            mk.Build();
            if (!mk.IsDone()) {
                line("  %-26s MakeTorus not done", t.name);
                continue;
            }
            const TopoDS_Shape s = mk.Shape();
            const auto facts = hc::kernel::inspectShape(s);
            const TopoDS_Face f = firstFace(s, GeomAbs_Torus);
            if (f.IsNull()) {
                line("  %-26s valid=%d, no face of type torus", t.name, facts.valid);
                continue;
            }
            gp_Ax1 ax;
            const double us = usPerCall([&] { ax = BRepAdaptor_Surface(f, true).Torus().Axis(); });
            line("  %-26s valid=%d vol %.4f (Pappus %.4f) axis err %.2e rad, point err %.2e mm, %.2f us", t.name, facts.valid, facts.volume,
                 t.R > t.r ? 2 * kPi * kPi * t.R * t.r * t.r * t.angle / (2 * kPi) : -1.0, dirAngle(gp_Vec(ax.Direction()), gp_Vec(1, 1, 0)),
                 gp_Lin(gp_Pnt(3, 4, 5), gp_Dir(1, 1, 0)).Distance(ax.Location()), us);
        } catch (const Standard_Failure& e) {
            line("  %-26s OCCT throws: %s", t.name, e.what());
        }
    }
}

void normalAxes() {
    line("== 6b-2 axis normal to a face at a point: same foot + normal as 6a-1 (see there); a point on the face:");
    const TopoDS_Face w = waveFace();
    const gp_Pnt on(33, 21, waveZ(33, 21));
    Foot ft = footOnFace(w, on);
    line("  free-form, point given on the surface function (B-spline differs by %.2e mm): foot distance %.2e, ok=%d", ft.distance, ft.distance, ft.ok);
}

void twoPlaneAxes() {
    line("== 6b-3 axis through two planes (line of intersection): IntAna_QuadQuadGeo vs the formula of construction_ops.cpp midPlane");
    const gp_Pln p1(gp_Pnt(0, 0, 10), gp_Dir(0, 0, 1));
    for (double deg : {90.0, 30.0, 1.0, 1e-3, 1e-5, 5.73e-6, 1e-7}) {
        const double a = deg * kPi / 180;
        const gp_Pln p2(gp_Pnt(7, 0, 10), gp_Dir(std::sin(a), 0, std::cos(a)));
        // Own formula (as midPlane): x0 = ((n2 x c) d1 + (c x n1) d2) / |c|^2.
        gp_Pnt own;
        gp_Dir ownDir(1, 0, 0);
        bool ownOk = false;
        const double usOwn = usPerCall([&] {
            const gp_Vec n1(p1.Axis().Direction()), n2(p2.Axis().Direction());
            const gp_Vec c = n1.Crossed(n2);
            if (c.Magnitude() <= std::sin(1e-7)) {
                ownOk = false;
                return;
            }
            const double d1 = gp_Vec(p1.Location().XYZ()).Dot(n1), d2 = gp_Vec(p2.Location().XYZ()).Dot(n2);
            own = gp_Pnt(((n2.Crossed(c) * d1 + c.Crossed(n1) * d2) / c.SquareMagnitude()).XYZ());
            ownDir = gp_Dir(c);
            ownOk = true;
        });
        IntAna_QuadQuadGeo q;
        const double usAna = usPerCall([&] { q.Perform(p1, p2, 1e-7, 1e-6); });
        std::string ana = "not done";
        double anaErr = -1;
        if (q.IsDone()) {
            if (q.TypeInter() == IntAna_Line && q.NbSolutions() == 1) {
                const gp_Lin l = q.Line(1);
                anaErr = std::max(p1.Distance(l.Location()), p2.Distance(l.Location()));
                ana = "line " + vec3(l.Location().XYZ());
            } else ana = q.TypeInter() == IntAna_Same ? "same" : q.TypeInter() == IntAna_Empty ? "empty (parallel)" : "other";
        }
        const double ownErr = ownOk ? std::max(p1.Distance(own), p2.Distance(own)) : -1;
        line("  %9.3g deg: own ok=%d at %s off-planes %.2e (%.2f us) | IntAna %s off-planes %.2e (%.2f us)", deg, ownOk, vec3(own.XYZ()).c_str(), ownErr,
             usOwn, ana.c_str(), anaErr, usAna);
    }
    const gp_Pln p3(gp_Pnt(0, 0, 25), gp_Dir(0, 0, -1));
    IntAna_QuadQuadGeo q(p1, p3, 1e-7, 1e-6);
    line("  parallel (opposite normals): IntAna type %s", q.TypeInter() == IntAna_Empty ? "empty" : "other");
    IntAna_QuadQuadGeo s(p1, gp_Pln(gp_Pnt(5, 5, 10), gp_Dir(0, 0, -1)), 1e-7, 1e-6);
    line("  same plane: IntAna type %s", s.TypeInter() == IntAna_Same ? "same" : "other");
}

// ------------------------------------------------------------------------------------------------ 6c points

void twoEdgePoints() {
    line("== 6c-1 point through two edges (GeomAPI_ExtremaCurveCurve on the curves, BRepExtrema_DistShapeShape on the bounded edges)");
    struct Case {
        const char* name;
        TopoDS_Edge a, b;
        gp_Pnt want;  // (0,0,0) with wantValid=false when there is no single point
        bool wantValid;
    };
    const TopoDS_Edge circle = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 15)).Edge();
    const occ::handle<Geom_Curve> s1 = interpolate({gp_Pnt(0, 0, 0), gp_Pnt(10, 5, 0), gp_Pnt(20, 0, 3)});
    const occ::handle<Geom_Curve> s2 = interpolate({gp_Pnt(5, -5, 2), gp_Pnt(10, 5, 0), gp_Pnt(12, 15, -1)});
    std::vector<Case> cases = {
        {"edges meeting at a corner", seg(gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0)), seg(gp_Pnt(0, 0, 0), gp_Pnt(0, 40, 0)), gp_Pnt(0, 0, 0), true},
        {"crossing in their middles, 3D", seg(gp_Pnt(-10, 2, -3), gp_Pnt(30, 2, 17)), seg(gp_Pnt(10, -20, 7), gp_Pnt(10, 20, 7)), gp_Pnt(10, 2, 7), true},
        {"two splines crossing at (10,5,0)", BRepBuilderAPI_MakeEdge(s1).Edge(), BRepBuilderAPI_MakeEdge(s2).Edge(), gp_Pnt(10, 5, 0), true},
        {"crossing only when extended", seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0)), seg(gp_Pnt(30, 5, 0), gp_Pnt(30, 20, 0)), gp_Pnt(30, 0, 0), true},
        {"SKEW lines 5 mm apart", seg(gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0)), seg(gp_Pnt(30, -20, 5), gp_Pnt(30, 20, 5)), gp_Pnt(), false},
        {"PARALLEL lines", seg(gp_Pnt(0, 0, 0), gp_Pnt(60, 0, 0)), seg(gp_Pnt(0, 10, 0), gp_Pnt(60, 10, 0)), gp_Pnt(), false},
        {"segment through a circle (2 hits)", seg(gp_Pnt(-30, 3, 0), gp_Pnt(30, 3, 0)), circle, gp_Pnt(), false},
        {"segment ending inside circle (1 hit)", seg(gp_Pnt(-30, 3, 0), gp_Pnt(0, 3, 0)), circle, gp_Pnt(-std::sqrt(225.0 - 9.0), 3, 0), true},
    };
    for (auto& c : cases) {
        double f1, l1, f2, l2;
        occ::handle<Geom_Curve> g1 = BRep_Tool::Curve(c.a, f1, l1), g2 = BRep_Tool::Curve(c.b, f2, l2);
        // Unbounded curves (a line edge carries an infinite Geom_Line underneath): extended edges.
        int nExt = -1;
        double dExt = -1;
        gp_Pnt pa, pb;
        bool parallel = false;
        const double usExt = usPerCall([&] {
            try {
                GeomAPI_ExtremaCurveCurve x(g1, g2);
                nExt = x.NbExtrema();
                parallel = x.Extrema().IsParallel();
                if (nExt > 0 && !parallel) {
                    x.NearestPoints(pa, pb);
                    dExt = x.LowerDistance();
                }
            } catch (const Standard_Failure&) {
                nExt = -2;
            }
        }, 500);
        // Bounded edges: how many separate solutions at distance ~0.
        int nB = 0;
        double dB = -1;
        gp_Pnt qb;
        const double usB = usPerCall([&] {
            BRepExtrema_DistShapeShape d(c.a, c.b);
            if (!d.IsDone()) return;
            dB = d.Value();
            nB = d.NbSolution();
            if (nB > 0) qb = d.PointOnShape1(1);
        }, 500);
        const double err = c.wantValid ? (dExt >= 0 ? gp_Pnt((pa.XYZ() + pb.XYZ()) * 0.5).Distance(c.want) : -1) : -1;
        line("  %-38s extended: n=%d parallel=%d dist %.3g err %.2e (%.1f us) | bounded: n=%d dist %.3g at %s (%.1f us)", c.name, nExt, parallel, dExt, err,
             usExt, nB, dB, vec3(qb.XYZ()).c_str(), usB);
    }
}

void threePlanePoints() {
    line("== 6c-2 point through three planes (IntAna_Int3Pln)");
    struct Case {
        const char* name;
        gp_Pln a, b, c;
    };
    const double tilt = 1e-7;
    std::vector<Case> cases = {
        {"three faces of a box at (60,40,10)", gp_Pln(gp_Pnt(60, 0, 0), gp_Dir(1, 0, 0)), gp_Pln(gp_Pnt(0, 40, 0), gp_Dir(0, 1, 0)), gp_Pln(gp_Pnt(0, 0, 10), gp_Dir(0, 0, 1))},
        {"oblique planes", gp_Pln(gp_Pnt(1, 2, 3), gp_Dir(1, 2, 2)), gp_Pln(gp_Pnt(1, 2, 3), gp_Dir(-2, 1, 0.5)), gp_Pln(gp_Pnt(1, 2, 3), gp_Dir(0.3, -1, 4))},
        {"TWO PARALLEL", gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(0, 0, 1)), gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0))},
        {"THREE THROUGH ONE LINE (z axis)", gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(1, 1, 0))},
        {"NEARLY through one line (1e-7 rad)", gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(1, 0, 0)), gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)),
         gp_Pln(gp_Pnt(0, 0, 1), gp_Dir(1, 1, tilt))},
    };
    for (auto& c : cases) {
        IntAna_Int3Pln x;
        const double us = usPerCall([&] { x.Perform(c.a, c.b, c.c); });
        if (!x.IsDone() || x.IsEmpty()) {
            line("  %-38s no point (IsEmpty), %.2f us", c.name, us);
            continue;
        }
        const gp_Pnt p = x.Value();
        const double err = std::max({c.a.Distance(p), c.b.Distance(p), c.c.Distance(p)});
        // Determinant of the unit normals: how far from degenerate.
        const gp_Vec n1(c.a.Axis().Direction()), n2(c.b.Axis().Direction()), n3(c.c.Axis().Direction());
        line("  %-38s at %s, off planes %.2e mm, det %.3g, %.2f us", c.name, vec3(p.XYZ()).c_str(), err, std::abs(n1.Dot(n2.Crossed(n3))), us);
    }
}

void centrePoints() {
    line("== 6c-3 centre of a circle, arc, sphere, torus (BRepAdaptor_Curve/Surface Location); ellipse for comparison");
    const gp_Ax2 at(gp_Pnt(3, -4, 7), gp_Dir(1, 2, 3));
    const TopoDS_Edge c = BRepBuilderAPI_MakeEdge(gp_Circ(at, 12)).Edge();
    const TopoDS_Edge arc = BRepBuilderAPI_MakeEdge(gp_Circ(at, 12), 0.3, 1.9).Edge();
    const TopoDS_Face sph = firstFace(BRepPrimAPI_MakeSphere(at, 9).Shape(), GeomAbs_Sphere);
    const TopoDS_Face tor = firstFace(BRepPrimAPI_MakeTorus(at, 25, 4).Shape(), GeomAbs_Torus);
    gp_Pnt p;
    double us = usPerCall([&] { p = BRepAdaptor_Curve(c).Circle().Location(); });
    line("  circle edge: err %.2e mm, %.2f us", p.Distance(at.Location()), us);
    us = usPerCall([&] { p = BRepAdaptor_Curve(arc).Circle().Location(); });
    line("  arc edge:    err %.2e mm, %.2f us", p.Distance(at.Location()), us);
    us = usPerCall([&] { p = BRepAdaptor_Surface(sph, true).Sphere().Location(); });
    line("  sphere face: err %.2e mm, %.2f us", p.Distance(at.Location()), us);
    us = usPerCall([&] { p = BRepAdaptor_Surface(tor, true).Torus().Location(); });
    line("  torus face:  err %.2e mm, %.2f us", p.Distance(at.Location()), us);
    // A sphere made by revolving a sketch arc comes out as what type?
    const TopoDS_Face sph2 = firstFace(BRepPrimAPI_MakeSphere(gp_Pnt(0, 0, 0), 9, kPi / 3).Shape(), GeomAbs_Sphere);
    line("  sphere segment (60 deg) face type sphere found: %d", !sph2.IsNull());
}

void edgePlanePoints() {
    line("== 6c-4 point at an edge and a plane (GeomAPI_IntCS on the edge's curve; BRepIntCurveSurface_Inter on the bounded edge)");
    struct Case {
        const char* name;
        TopoDS_Edge e;
        gp_Pln pl;
        gp_Pnt want;
        bool single;
    };
    const occ::handle<Geom_Curve> spl = interpolate({gp_Pnt(0, 0, -10), gp_Pnt(5, 8, 0), gp_Pnt(15, 3, 12)});
    std::vector<Case> cases = {
        {"oblique line through z 4", seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 5, 20)), gp_Pln(gp_Pnt(0, 0, 4), gp_Dir(0, 0, 1)), gp_Pnt(2, 1, 4), true},
        {"spline through its point (5,8,0)", BRepBuilderAPI_MakeEdge(spl).Edge(), gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), gp_Pnt(5, 8, 0), true},
        {"line ending before the plane", seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 5, 2)), gp_Pln(gp_Pnt(0, 0, 4), gp_Dir(0, 0, 1)), gp_Pnt(20, 10, 4), true},
        {"CIRCLE crossing the plane twice", BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), 10)).Edge(),
         gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(0, 0, 1)), gp_Pnt(), false},
        {"LINE PARALLEL to the plane", seg(gp_Pnt(0, 0, 0), gp_Pnt(10, 0, 0)), gp_Pln(gp_Pnt(0, 0, 4), gp_Dir(0, 0, 1)), gp_Pnt(), false},
        {"LINE IN the plane", seg(gp_Pnt(0, 0, 4), gp_Pnt(10, 0, 4)), gp_Pln(gp_Pnt(0, 0, 4), gp_Dir(0, 0, 1)), gp_Pnt(), false},
    };
    for (auto& c : cases) {
        double f, l;
        occ::handle<Geom_Curve> g = BRep_Tool::Curve(c.e, f, l);
        occ::handle<Geom_Plane> gp = new Geom_Plane(c.pl);
        int n = -1, segs = -1;
        gp_Pnt p;
        const double us = usPerCall([&] {
            GeomAPI_IntCS x(g, gp);
            if (!x.IsDone()) return;
            n = x.NbPoints();
            segs = x.NbSegments();
            if (n > 0) p = x.Point(1);
        }, 500);
        int nb = 0;
        const double usB = usPerCall([&] {
            BRepIntCurveSurface_Inter bi;
            bi.Init(BRepBuilderAPI_MakeFace(c.pl, -100, 100, -100, 100).Face(), GeomAdaptor_Curve(g, f, l), 1e-7);
            nb = 0;
            for (; bi.More(); bi.Next()) ++nb;
        }, 200);
        line("  %-34s extended: points %d segments %d at %s err %.2e (%.1f us) | bounded edge: %d (%.1f us)", c.name, n, segs, vec3(p.XYZ()).c_str(),
             c.single && n > 0 ? p.Distance(c.want) : -1.0, us, nb, usB);
    }
}

// ------------------------------------------------------------------------------------------------ 6d user coordinate system

void coordinateSystems() {
    line("== 6d user coordinate system: origin + X direction + Z direction (Gram-Schmidt) vs gp_Ax3(P, N, Vx)");
    struct Case {
        const char* name;
        gp_Pnt o;
        gp_Vec x, z;
    };
    std::vector<Case> cases = {
        {"orthogonal inputs", gp_Pnt(10, 5, 0), gp_Vec(1, 0, 0), gp_Vec(0, 0, 1)},
        {"X along a box edge, Z 10 deg off normal", gp_Pnt(0, 0, 0), gp_Vec(60, 0, 0), gp_Vec(0, std::sin(0.1745), std::cos(0.1745))},
        {"oblique", gp_Pnt(-3, 7, 2), gp_Vec(1, 2, 3), gp_Vec(-2, 1, 4)},
        {"NEARLY PARALLEL (1e-6 rad)", gp_Pnt(0, 0, 0), gp_Vec(1, 0, 0), gp_Vec(1, 1e-6, 0)},
        {"PARALLEL", gp_Pnt(0, 0, 0), gp_Vec(1, 0, 0), gp_Vec(-3, 0, 0)},
    };
    for (auto& c : cases) {
        const double sinAng = c.x.Normalized().Crossed(c.z.Normalized()).Magnitude();
        if (sinAng <= std::sin(1e-7)) {
            line("  %-40s degenerate: X and Z parallel (sin %.2e)", c.name, sinAng);
            continue;
        }
        gp_Dir X, Y, Z;
        const double us = usPerCall([&] {
            // Z is kept as given; X is the given X made square to it (the frame rule a sketch on a face uses: the normal wins).
            Z = gp_Dir(c.z);
            const gp_Vec xs = c.x - gp_Vec(Z) * c.x.Dot(gp_Vec(Z));
            X = gp_Dir(xs);
            Y = Z.Crossed(X);
        });
        gp_Ax3 ax;
        const double usAx = usPerCall([&] { ax = gp_Ax3(c.o, gp_Dir(c.z), gp_Dir(c.x)); });
        const double orth = std::max({std::abs(gp_Vec(X).Dot(gp_Vec(Y))), std::abs(gp_Vec(Y).Dot(gp_Vec(Z))), std::abs(gp_Vec(Z).Dot(gp_Vec(X)))});
        const double det = gp_Vec(X).Dot(gp_Vec(Y).Crossed(gp_Vec(Z)));
        line("  %-40s orthogonality %.1e, det %.15f, vs gp_Ax3 X %.1e Y %.1e rad, %.2f / %.2f us; X turned by %.4g deg", c.name, orth, det,
             dirAngle(gp_Vec(X), gp_Vec(ax.XDirection())), dirAngle(gp_Vec(Y), gp_Vec(ax.YDirection())), us, usAx,
             dirAngle(gp_Vec(X), c.x) * 180 / kPi);
    }
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    tangentPlanes();
    perpendicularPlanes();
    twoEdgePlanes();
    alongPathCases();
    torusAxes();
    normalAxes();
    twoPlaneAxes();
    twoEdgePoints();
    threePlanePoints();
    centrePoints();
    edgePlanePoints();
    coordinateSystems();
    return 0;
}
