// 7a Measure and 7d Centre of mass: volume, area, centre of mass and inertia (BRepGProp, fixed Gauss rule against the adaptive rule the
// engine uses for free-form bodies), minimum distances between faces, edges and bodies (BRepExtrema_DistShapeShape), lengths of edges
// and areas of faces, each against its formula, with the time of one call; then the same queries on a large body.
#include "common.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepLib.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <GCPnts_AbscissaPoint.hxx>
#include <GProp_GProps.hxx>
#include <Geom2d_Line.hxx>
#include <Geom_CylindricalSurface.hxx>
#include <gp_Ax3.hxx>
#include <gp_Elips.hxx>
#include <gp_Mat.hxx>

using namespace b7;

namespace {

struct Truth {
    double volume;
    double area;  // < 0: not known in closed form
    gp_XYZ centre;
    double ixx, iyy, izz;  // about the centre of mass, density 1; < 0: not known
};

void massCase(const char* name, const TopoDS_Shape& s, const Truth& t) {
    GProp_GProps g, gk, sp;
    const double tGauss = msPerCall([&] { GProp_GProps p; BRepGProp::VolumeProperties(s, p); g = p; }, 200);
    // The adaptive rule with centre and inertia took 2.2 to 9.4 s on the cylinder, sphere, torus and cone (first run); only free form here.
    const bool ff = hc::kernel::hasFreeForm(s);
    const double tGK = ff ? msPerCall([&] { GProp_GProps p; BRepGProp::VolumePropertiesGK(s, p, 1e-9, false, true, true, true); gk = p; }, 50) : 0.0;
    if (!ff) gk = g;
    const double tArea = msPerCall([&] { GProp_GProps p; BRepGProp::SurfaceProperties(s, p); sp = p; }, 200);
    const double tEngine = msPerCall([&] { (void)hc::kernel::measureVolume(s); }, 50);
    for (const auto& [rule, p, ms] : {std::tuple{"gauss", &g, tGauss}, std::tuple{"gk1e-9", &gk, tGK}}) {
        const gp_Mat m = p->MatrixOfInertia();
        const double dc = (p->CentreOfMass().XYZ() - t.centre).Modulus();
        std::printf("  %-26s %-7s V rel %.1e  CoM off %.1e mm  Ixx rel %s  Izz rel %s  %.3f ms\n", name, rule, rel(p->Mass(), t.volume), dc,
                    t.ixx < 0 ? "  -   " : (std::to_string(rel(m(1, 1), t.ixx)).substr(0, 8)).c_str(),
                    t.izz < 0 ? "  -   " : (std::to_string(rel(m(3, 3), t.izz)).substr(0, 8)).c_str(), ms);
    }
    std::printf("  %-26s area    rel %s  %.3f ms; engine measureVolume %.3f ms (free form: %s); faces %d\n", name,
                t.area < 0 ? "-" : std::to_string(rel(sp.Mass(), t.area)).c_str(), tArea, tEngine, hc::kernel::hasFreeForm(s) ? "yes" : "no",
                countOf(s, TopAbs_FACE));
}

void distCase(const char* name, const TopoDS_Shape& a, const TopoDS_Shape& b, double want) {
    bool done = false;
    double value = 0;
    int solutions = 0;
    const double ms = msPerCall([&] {
        BRepExtrema_DistShapeShape x(a, b);
        done = x.IsDone();
        value = done ? x.Value() : -1;
        solutions = done ? x.NbSolution() : 0;
    }, 200);
    if (want < 0)
        std::printf("  %-44s done %d  d %.12g  (no formula)  solutions %d  %.3f ms\n", name, done ? 1 : 0, value, solutions, ms);
    else
        std::printf("  %-44s done %d  d %.12g  err %.1e  solutions %d  %.3f ms\n", name, done ? 1 : 0, value, std::abs(value - want), solutions, ms);
}

TopoDS_Shape firstFace(const TopoDS_Shape& s, GeomAbs_SurfaceType type) {
    for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next())
        if (BRepAdaptor_Surface(TopoDS::Face(e.Current())).GetType() == type) return e.Current();
    return {};
}

TopoDS_Edge helixEdge(double r, double pitch, double turns) {
    occ::handle<Geom_CylindricalSurface> cyl = new Geom_CylindricalSurface(gp_Ax3(gp_Pnt(0, 0, 0), gp::DZ()), r);
    occ::handle<Geom2d_Line> line = new Geom2d_Line(gp_Pnt2d(0, 0), gp_Dir2d(2 * kPi, pitch));
    const double len = turns * std::sqrt(4 * kPi * kPi + pitch * pitch);
    TopoDS_Edge e = BRepBuilderAPI_MakeEdge(line, cyl, 0.0, len).Edge();
    BRepLib::BuildCurves3d(e);
    return e;
}

// Perimeter of an ellipse by the Gauss-Kummer series (converges fast for a/b = 2; 40 terms are far below 1e-15 relative).
double ellipsePerimeter(double a, double b) {
    const double h = (a - b) * (a - b) / ((a + b) * (a + b));
    double sum = 1.0, coef = 1.0, hp = 1.0;
    for (int n = 1; n < 40; ++n) {
        // binomial(1/2, n)^2
        coef *= (0.5 - (n - 1)) / n;
        hp *= h;
        sum += coef * coef * hp;
    }
    return kPi * (a + b) * sum;
}

void lengthCase(const char* name, const TopoDS_Edge& e, double want) {
    double lAbs = 0, lProp = 0, lTol6 = 0, lTol9 = 0;
    const double t1 = msPerCall([&] { lAbs = GCPnts_AbscissaPoint::Length(BRepAdaptor_Curve(e)); }, 500);
    const double t2 = msPerCall([&] { GProp_GProps p; BRepGProp::LinearProperties(e, p); lProp = p.Mass(); }, 500);
    const double t3 = msPerCall([&] { lTol6 = GCPnts_AbscissaPoint::Length(BRepAdaptor_Curve(e), 1e-6); }, 500);
    const double t4 = msPerCall([&] { lTol9 = GCPnts_AbscissaPoint::Length(BRepAdaptor_Curve(e), 1e-9); }, 500);
    std::printf("  %-28s Length() rel %.1e (%.4f ms)  LinearProperties rel %.1e (%.4f ms)  Length(tol 1e-6) rel %.1e (%.4f ms)  Length(tol 1e-9) rel %.1e (%.4f ms)\n", name,
                rel(lAbs, want), t1, rel(lProp, want), t2, rel(lTol6, want), t3, rel(lTol9, want), t4);
}

void areaCase(const char* name, const TopoDS_Shape& f, double want) {
    double a = 0, agk = 0;
    const double t1 = msPerCall([&] { GProp_GProps p; BRepGProp::SurfaceProperties(f, p); a = p.Mass(); }, 500);
    const double t2 = msPerCall([&] { GProp_GProps p; BRepGProp::SurfaceProperties(f, p, 1e-9); agk = p.Mass(); }, 200);
    std::printf("  %-34s area rel gauss %.1e (%.4f ms)  gk %.1e (%.4f ms)\n", name, rel(a, want), t1, rel(agk, want), t2);
}

} // namespace

int main() {
    std::printf("== 7d/7a mass properties (density 1; inertia about the centre of mass, axes parallel to the model axes)\n");
    {
        const double a = 60, b = 40, c = 20, V = a * b * c;
        massCase("box 60x40x20", box(a, b, c), {V, 2 * (a * b + b * c + c * a), gp_XYZ(30, 20, 10), V * (b * b + c * c) / 12, -1, V * (a * a + b * b) / 12});
    }
    {
        const double r = 10, h = 30, V = kPi * r * r * h;
        const TopoDS_Shape s = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(100, -50, 7), gp::DZ()), r, h).Shape();
        massCase("cylinder r10 h30 off-origin", s, {V, 2 * kPi * r * h + 2 * kPi * r * r, gp_XYZ(100, -50, 22), V * (3 * r * r + h * h) / 12, -1, V * r * r / 2});
    }
    {
        const double r = 15, V = 4.0 / 3.0 * kPi * r * r * r;
        massCase("sphere r15 at (5,6,7)", BRepPrimAPI_MakeSphere(gp_Pnt(5, 6, 7), r).Shape(), {V, 4 * kPi * r * r, gp_XYZ(5, 6, 7), 0.4 * V * r * r, -1, 0.4 * V * r * r});
    }
    {
        const double R = 30, r = 6, V = 2 * kPi * kPi * R * r * r;
        massCase("torus R30 r6", BRepPrimAPI_MakeTorus(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), R, r).Shape(),
                 {V, 4 * kPi * kPi * R * r, gp_XYZ(0, 0, 0), V * (R * R / 2 + 5.0 / 8.0 * r * r), -1, V * (R * R + 0.75 * r * r)});
    }
    {
        const double r1 = 20, r2 = 8, h = 30;
        const double V = kPi * h * (r1 * r1 + r1 * r2 + r2 * r2) / 3;
        const double zc = h * (r1 * r1 + 2 * r1 * r2 + 3 * r2 * r2) / (4 * (r1 * r1 + r1 * r2 + r2 * r2));
        const double s = std::sqrt(h * h + (r1 - r2) * (r1 - r2));
        massCase("cone frustum 20/8 h30", BRepPrimAPI_MakeCone(r1, r2, h).Shape(), {V, kPi * (r1 + r2) * s + kPi * (r1 * r1 + r2 * r2), gp_XYZ(0, 0, zc), -1, -1, -1});
    }
    {
        const double a = 60, b = 40, c = 20, r = 5;
        massCase("box, 4 vertical edges r5", roundedBox(a, b, c, r), {(a * b - (4 - kPi) * r * r) * c, -1, gp_XYZ(30, 20, 10), -1, -1, -1});
    }
    {
        const double a = 400, b = 400, t = 10, r = 4;
        const auto t0 = Clock::now();
        const TopoDS_Shape plate = holedPlate(20, 20, 20, r, t);
        std::printf("  (plate 400x400x10 with 400 holes built in %.0f ms)\n", msSince(t0));
        massCase("plate 400 holes r4", plate, {(a * b - 400 * kPi * r * r) * t, 2 * (a * b - 400 * kPi * r * r) + 2 * (a + b) * t + 400 * 2 * kPi * r * t, gp_XYZ(200, 200, 5), -1, -1, -1});
    }
    {
        // Volume and x, y of the centre are exact for a vertical prism of a face over the rectangle [0,80] x [0,60]; z is not checked.
        const TopoDS_Shape w = waveSolid();
        GProp_GProps ref;
        BRepGProp::VolumePropertiesGK(w, ref, 1e-12, false, true, true, true);
        const gp_XYZ c = ref.CentreOfMass().XYZ();
        massCase("free-form top prism", w, {144000.0, -1, gp_XYZ(40, 30, c.Z()), -1, -1, -1});
        for (const double eps : {1e-4, 1e-6, 1e-7}) {
            GProp_GProps p;
            const double ms = msPerCall([&] { GProp_GProps q; BRepGProp::VolumePropertiesGK(w, q, eps, false, true, true, true); p = q; }, 20);
            std::printf("  free-form top prism gk %.0e with centre: V rel %.1e  CoM off %.1e mm  %.1f ms\n", eps, rel(p.Mass(), 144000.0),
                        (p.CentreOfMass().XYZ() - gp_XYZ(40, 30, c.Z())).Modulus(), ms);
        }
        {
            GProp_GProps p;
            const double ms = msPerCall([&] { GProp_GProps q; BRepGProp::VolumePropertiesGK(w, q, 1e-9, false, true); p = q; }, 20);
            std::printf("  free-form top prism gk 1e-9 volume only (engine rule): V rel %.1e  %.1f ms\n", rel(p.Mass(), 144000.0), ms);
        }
        std::printf("  (reference z of its centre from gk 1e-12: %.12g)\n", c.Z());
    }

    std::printf("\n== 7a minimum distance (BRepExtrema_DistShapeShape) against the formula\n");
    {
        const TopoDS_Shape s1 = BRepPrimAPI_MakeSphere(gp_Pnt(0, 0, 0), 10).Shape();
        const TopoDS_Shape s2 = BRepPrimAPI_MakeSphere(gp_Pnt(30, 40, 0), 15).Shape();
        distCase("sphere r10 - sphere r15, centres 50 apart", s1, s2, 25.0);
        const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), 10, 40).Shape();
        distCase("vertex (25,0,20) - cylinder side face", BRepBuilderAPI_MakeVertex(gp_Pnt(25, 0, 20)).Vertex(), firstFace(cyl, GeomAbs_Cylinder), 15.0);
        distCase("vertex (3,4,20) inside - cylinder side face", BRepBuilderAPI_MakeVertex(gp_Pnt(3, 4, 20)).Vertex(), firstFace(cyl, GeomAbs_Cylinder), 5.0);
        const TopoDS_Shape tor = BRepPrimAPI_MakeTorus(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), 30, 6).Shape();
        distCase("vertex on torus axis z 40 - torus", BRepBuilderAPI_MakeVertex(gp_Pnt(0, 0, 40)).Vertex(), tor, 50.0 - 6.0);
        const TopoDS_Edge l1 = BRepBuilderAPI_MakeEdge(gp_Pnt(-50, 0, 0), gp_Pnt(50, 0, 0)).Edge();
        const TopoDS_Edge l2 = BRepBuilderAPI_MakeEdge(gp_Pnt(0, -50, 7), gp_Pnt(0, 50, 7)).Edge();
        distCase("skew lines 7 apart", l1, l2, 7.0);
        const TopoDS_Edge l3 = BRepBuilderAPI_MakeEdge(gp_Pnt(-50, 3, 0), gp_Pnt(50, 3, 0)).Edge();
        distCase("parallel lines 3 apart (infinitely many)", l1, l3, 3.0);
        const TopoDS_Edge circ = BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), 10)).Edge();
        distCase("circle r10 - point on its axis z 5 (whole circle)", circ, BRepBuilderAPI_MakeVertex(gp_Pnt(0, 0, 5)).Vertex(), std::sqrt(125.0));
        distCase("box - box 2.5 gap", box(10, 10, 10), box(10, 10, 10, gp_Pnt(12.5, 0, 0)), 2.5);
        distCase("box - box touching (shared face)", box(10, 10, 10), box(10, 10, 10, gp_Pnt(10, 0, 0)), 0.0);
        distCase("box - box overlapping", box(10, 10, 10), box(10, 10, 10, gp_Pnt(5, 5, 5)), 0.0);
        const TopoDS_Shape w = waveSolid();
        distCase("vertex 50 above - free-form top prism", BRepBuilderAPI_MakeVertex(gp_Pnt(40, 30, 50)).Vertex(), w, -1.0);
    }
    {
        // A pin r2 in the hole of cell (10, 10) of the big plate, its axis 1 mm off the hole axis: wall gap 4 - (1 + 2) = 1.
        const TopoDS_Shape plate = holedPlate(20, 20, 20, 4, 10);
        const TopoDS_Shape pin = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(10.5 * 20 + 1.0, 10.5 * 20, -5), gp::DZ()), 2, 20).Shape();
        distCase("plate 400 holes - pin 1 mm off a hole wall", plate, pin, 1.0);
        const TopoDS_Shape above = box(50, 50, 5, gp_Pnt(100, 100, 13));
        distCase("plate 400 holes - box 3 mm above", plate, above, 3.0);
    }

    std::printf("\n== 7a lengths of edges and areas of faces\n");
    lengthCase("circle r10", BRepBuilderAPI_MakeEdge(gp_Circ(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), 10)).Edge(), 2 * kPi * 10);
    lengthCase("ellipse a20 b10", BRepBuilderAPI_MakeEdge(gp_Elips(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), 20, 10)).Edge(), ellipsePerimeter(20, 10));
    lengthCase("helix r15 pitch 8, 3 turns", helixEdge(15, 8, 3), 3 * std::sqrt(std::pow(2 * kPi * 15, 2) + 64));
    lengthCase("line 0..(30,40,0)", BRepBuilderAPI_MakeEdge(gp_Pnt(0, 0, 0), gp_Pnt(30, 40, 0)).Edge(), 50.0);
    {
        const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp::DZ()), 10, 40).Shape();
        areaCase("cylinder side r10 h40", firstFace(cyl, GeomAbs_Cylinder), 2 * kPi * 10 * 40);
        areaCase("sphere face r15", firstFace(BRepPrimAPI_MakeSphere(15).Shape(), GeomAbs_Sphere), 4 * kPi * 225);
        areaCase("torus face R30 r6", firstFace(BRepPrimAPI_MakeTorus(30, 6).Shape(), GeomAbs_Torus), 4 * kPi * kPi * 180);
        GProp_GProps ref;
        const TopoDS_Face wf = waveFace();
        BRepGProp::SurfaceProperties(wf, ref, 1e-13);
        areaCase("free-form face (ref gk 1e-13)", wf, ref.Mass());
    }
    return 0;
}
