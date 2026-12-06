// Block 8 mass spike: how exact and how fast BRepGProp gives volume, centre of mass and the inertia tensor of the bodies HalfCube
// builds, against closed formulas; the fixed Gauss rule (BRepGProp::VolumeProperties) against the adaptive rule the engine uses for
// free-form bodies (VolumePropertiesGK, eps 1e-9, span by span, engine/src/kernel/shape_check.cpp); the sign convention of the
// products of inertia; several bodies of different density combined with GProp_GProps::Add; and a large body.
// Density 1 throughout: GProp's "mass" is then the volume in mm^3 and the inertia is in mm^5 (multiply by a density in kg/mm^3 to
// get kg*mm^2).
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_GTransform.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRep_Builder.hxx>
#include <GProp_GProps.hxx>
#include <GProp_PrincipalProps.hxx>
#include <TopTools_ListOfShape.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Ax2.hxx>
#include <gp_GTrsf.hxx>
#include <gp_Mat.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <functional>
#include <string>

namespace {

constexpr double kPi = 3.14159265358979323846;

double usPerCall(const std::function<void()>& f, int reps) {
    f();
    const auto t0 = std::chrono::steady_clock::now();
    for (int i = 0; i < reps; ++i) f();
    return std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - t0).count() / reps;
}

double rel(double got, double want) { return want == 0 ? std::abs(got) : std::abs(got - want) / std::abs(want); }

struct Expect {
    double v;
    gp_Pnt g;
    double ixx, iyy, izz;  // about the centre of mass, axes parallel to X, Y, Z (density 1)
};

// Adaptive: exactly the call of kernel::measureVolume (CGFlag and IFlag left at their default false); AdaptiveFull: the same with
// CGFlag and IFlag true, so the centre of mass and the inertia are integrated too.
enum class Rule { Gauss, Adaptive, AdaptiveFull };

const char* ruleName(Rule r) { return r == Rule::Gauss ? "gauss" : r == Rule::Adaptive ? "gk-vol" : "gk-full"; }

GProp_GProps props(const TopoDS_Shape& s, Rule r) {
    GProp_GProps p;
    if (r == Rule::Gauss) BRepGProp::VolumeProperties(s, p);
    else if (r == Rule::Adaptive) BRepGProp::VolumePropertiesGK(s, p, 1e-9, false, true);
    else BRepGProp::VolumePropertiesGK(s, p, 1e-9, false, true, true, true);
    return p;
}

void report(const char* name, const TopoDS_Shape& s, const Expect& e, int reps) {
    for (Rule r : {Rule::Gauss, Rule::Adaptive, Rule::AdaptiveFull}) {
        const GProp_GProps p = props(s, r);
        const gp_Mat m = p.MatrixOfInertia();
        const double dg = p.CentreOfMass().Distance(e.g);
        const double ei = std::max({rel(m(1, 1), e.ixx), rel(m(2, 2), e.iyy), rel(m(3, 3), e.izz)});
        const double off = std::max({std::abs(m(1, 2)), std::abs(m(1, 3)), std::abs(m(2, 3))}) / std::max({m(1, 1), m(2, 2), m(3, 3)});
        const double us = usPerCall([&] { (void)props(s, r); }, r == Rule::AdaptiveFull ? std::max(2, reps / 200) : reps);
        std::printf("%-34s %-8s V rel %.1e  G %.1e mm  I rel %.1e  offdiag/I %.1e  %9.1f us\n", name, ruleName(r),
                    rel(p.Mass(), e.v), dg, ei, off, us);
        std::fflush(stdout);
    }
}

TopoDS_Shape moved(const TopoDS_Shape& s, const gp_Vec& v) {
    gp_Trsf t;
    t.SetTranslation(v);
    return BRepBuilderAPI_Transform(s, t, true).Shape();
}

}  // namespace

int main() {
    std::printf("== 1 Single bodies against formulas (density 1, I about the centre of mass) ==\n");
    {
        const double a = 60, b = 40, c = 20;
        const double V = a * b * c;
        const TopoDS_Shape box = moved(BRepPrimAPI_MakeBox(a, b, c).Shape(), gp_Vec(100, -50, 30));
        report("box 60x40x20 at (100,-50,30)", box, {V, gp_Pnt(130, -30, 40), V * (b * b + c * c) / 12, V * (a * a + c * c) / 12, V * (a * a + b * b) / 12}, 2000);
    }
    {
        const double r = 10, h = 30;
        const double V = kPi * r * r * h;
        const TopoDS_Shape cyl = BRepPrimAPI_MakeCylinder(r, h).Shape();
        report("cylinder r10 h30", cyl, {V, gp_Pnt(0, 0, h / 2), V * (3 * r * r + h * h) / 12, V * (3 * r * r + h * h) / 12, V * r * r / 2}, 2000);
    }
    {
        const double r = 15;
        const double V = 4.0 / 3.0 * kPi * r * r * r;
        report("sphere r15", BRepPrimAPI_MakeSphere(r).Shape(), {V, gp_Pnt(0, 0, 0), 0.4 * V * r * r, 0.4 * V * r * r, 0.4 * V * r * r}, 2000);
    }
    {
        const double R = 30, r = 6;
        const double V = 2 * kPi * kPi * R * r * r;
        report("torus R30 r6", BRepPrimAPI_MakeTorus(R, r).Shape(),
               {V, gp_Pnt(0, 0, 0), V * (R * R / 2 + 5.0 / 8.0 * r * r), V * (R * R / 2 + 5.0 / 8.0 * r * r), V * (R * R + 0.75 * r * r)}, 2000);
    }
    {
        // Box 60x40x20 centred at the origin with a through hole r 10 along Z: both parts share the centre.
        const double a = 60, b = 40, c = 20, r = 10;
        const TopoDS_Shape box = moved(BRepPrimAPI_MakeBox(a, b, c).Shape(), gp_Vec(-a / 2, -b / 2, -c / 2));
        const TopoDS_Shape hole = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, -c), gp_Dir(0, 0, 1)), r, 2 * c).Shape();
        const TopoDS_Shape s = BRepAlgoAPI_Cut(box, hole).Shape();
        const double vb = a * b * c, vc = kPi * r * r * c;
        const Expect e{vb - vc, gp_Pnt(0, 0, 0), vb * (b * b + c * c) / 12 - vc * (3 * r * r + c * c) / 12,
                       vb * (a * a + c * c) / 12 - vc * (3 * r * r + c * c) / 12, vb * (a * a + b * b) / 12 - vc * r * r / 2};
        report("box with hole r10 (boolean)", s, e, 1000);
    }
    {
        // Free-form: a cylinder r 10 h 30 scaled 2 in X and 1 in Y gives an elliptic cylinder a 20 b 10 whose wall is a B-spline.
        const double A = 20, B = 10, h = 30;
        gp_GTrsf g;
        g.SetValue(1, 1, 2.0);
        const TopoDS_Shape s = BRepBuilderAPI_GTransform(BRepPrimAPI_MakeCylinder(10, h).Shape(), g, true).Shape();
        const double V = kPi * A * B * h;
        report("elliptic cylinder 20/10 (B-spline)", s, {V, gp_Pnt(0, 0, h / 2), V * (B * B / 4 + h * h / 12), V * (A * A / 4 + h * h / 12), V * (A * A + B * B) / 4}, 100);
    }

    std::printf("\n== 2 Sign of the products of inertia (box 60x40x20 at the origin turned 30 deg about Z) ==\n");
    {
        const double a = 60, b = 40, c = 20, t = 30 * kPi / 180;
        gp_Trsf rot;
        rot.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), t);
        const TopoDS_Shape s = BRepBuilderAPI_Transform(moved(BRepPrimAPI_MakeBox(a, b, c).Shape(), gp_Vec(-a / 2, -b / 2, -c / 2)), rot, true).Shape();
        const GProp_GProps p = props(s, Rule::Gauss);
        const gp_Mat m = p.MatrixOfInertia();
        const double V = a * b * c;
        // Integral of x*y over the turned box: (Sxx - Syy) sin t cos t with Sxx = V a^2/12, Syy = V b^2/12 (second moments in the box frame).
        const double xy = (V * a * a / 12 - V * b * b / 12) * std::sin(t) * std::cos(t);
        std::printf("m(1,2) = %.6f   +int(xy dV) = %.6f   -int(xy dV) = %.6f\n", m(1, 2), xy, -xy);
        const GProp_PrincipalProps pp = p.PrincipalProperties();
        double i1 = 0, i2 = 0, i3 = 0;
        pp.Moments(i1, i2, i3);
        std::printf("principal moments %.6f %.6f %.6f  (want %.6f %.6f %.6f in some order)\n", i1, i2, i3, V * (b * b + c * c) / 12,
                    V * (a * a + c * c) / 12, V * (a * a + b * b) / 12);
        const gp_Vec ax = pp.FirstAxisOfInertia();
        std::printf("first principal axis (%.6f, %.6f, %.6f)\n", ax.X(), ax.Y(), ax.Z());
        std::printf("principal props %.2f us\n", usPerCall([&] { (void)p.PrincipalProperties(); }, 20000));
    }

    std::printf("\n== 3 Several bodies of different density (GProp_GProps::Add) ==\n");
    {
        // Steel cube 10 mm (7.85 g/cm3 = 7.85e-3 g/mm3) at x 0..10 and a PLA cube 10 mm (1.24e-3 g/mm3) at x 20..30.
        const double rs = 7.85e-3, rp = 1.24e-3;
        const TopoDS_Shape s1 = BRepPrimAPI_MakeBox(10, 10, 10).Shape();
        const TopoDS_Shape s2 = moved(BRepPrimAPI_MakeBox(10, 10, 10).Shape(), gp_Vec(20, 0, 0));
        GProp_GProps sys;
        sys.Add(props(s1, Rule::Gauss), rs);
        sys.Add(props(s2, Rule::Gauss), rp);
        const double m1 = 1000 * rs, m2 = 1000 * rp;
        const double gx = (m1 * 5 + m2 * 25) / (m1 + m2);
        std::printf("mass %.9f g (want %.9f), G.x %.12f (want %.12f)\n", sys.Mass(), m1 + m2, sys.CentreOfMass().X(), gx);
        // Iyy about the common centre: each cube m*(10^2+10^2)/12 plus m*d^2 (Steiner).
        const double iyy = m1 * 200 / 12 + m1 * (5 - gx) * (5 - gx) + m2 * 200 / 12 + m2 * (25 - gx) * (25 - gx);
        std::printf("Iyy %.9f g*mm2 (want %.9f), rel %.1e\n", sys.MatrixOfInertia()(2, 2), iyy, rel(sys.MatrixOfInertia()(2, 2), iyy));
        // The same done by hand from the per-body values (what the app would do with volume, centre and tensor per body).
        std::printf("combine two GProps: %.3f us\n", usPerCall([&] {
                        GProp_GProps x;
                        x.Add(props(s1, Rule::Gauss), rs);
                    }, 2000));
    }

    std::printf("\n== 4 A larger body: plate 200x200x10 with 20x20 through holes r 3 (one boolean) ==\n");
    {
        const TopoDS_Shape plate = BRepPrimAPI_MakeBox(200, 200, 10).Shape();
        BRep_Builder bb;
        TopoDS_Compound tools;
        bb.MakeCompound(tools);
        for (int i = 0; i < 20; ++i)
            for (int j = 0; j < 20; ++j)
                bb.Add(tools, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(5 + 10 * i, 5 + 10 * j, -1), gp_Dir(0, 0, 1)), 3, 12).Shape());
        const auto t0 = std::chrono::steady_clock::now();
        const TopoDS_Shape s = BRepAlgoAPI_Cut(plate, tools).Shape();
        const double msCut = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        const double V = 200.0 * 200 * 10 - 400 * kPi * 9 * 10;
        const double vb = 200.0 * 200 * 10, vc = kPi * 9 * 10;
        // Izz about (100,100,5): plate V(a^2+b^2)/12 minus each hole (m r^2/2 + m d^2).
        double izz = vb * (200.0 * 200 + 200.0 * 200) / 12;
        for (int i = 0; i < 20; ++i)
            for (int j = 0; j < 20; ++j) {
                const double dx = 5 + 10 * i - 100.0, dy = 5 + 10 * j - 100.0;
                izz -= vc * 9 / 2 + vc * (dx * dx + dy * dy);
            }
        std::printf("boolean %.0f ms\n", msCut);
        for (Rule r : {Rule::Gauss, Rule::Adaptive, Rule::AdaptiveFull}) {
            const GProp_GProps p = props(s, r);
            std::printf("%-8s V rel %.1e  G %.1e mm  Izz rel %.1e  %.2f ms\n", ruleName(r), rel(p.Mass(), V),
                        p.CentreOfMass().Distance(gp_Pnt(100, 100, 5)), rel(p.MatrixOfInertia()(3, 3), izz),
                        usPerCall([&] { (void)props(s, r); }, r == Rule::AdaptiveFull ? 1 : 20) / 1000);
        }
    }
    std::printf("\n== 5 Free-form with the full adaptive rule at looser accuracy (elliptic cylinder 20/10 h30) ==\n");
    {
        const double A = 20, B = 10, h = 30;
        gp_GTrsf g;
        g.SetValue(1, 1, 2.0);
        const TopoDS_Shape s = BRepBuilderAPI_GTransform(BRepPrimAPI_MakeCylinder(10, h).Shape(), g, true).Shape();
        const double V = kPi * A * B * h;
        const double ixx = V * (B * B / 4 + h * h / 12), izz = V * (A * A + B * B) / 4;
        for (double eps : {1e-4, 1e-6, 1e-7}) {
            GProp_GProps p;
            const auto t0 = std::chrono::steady_clock::now();
            BRepGProp::VolumePropertiesGK(s, p, eps, false, true, true, true);
            const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
            const gp_Mat m = p.MatrixOfInertia();
            std::printf("eps %.0e  V rel %.1e  G %.1e mm  Ixx rel %.1e  Izz rel %.1e  %.1f ms\n", eps, rel(p.Mass(), V),
                        p.CentreOfMass().Distance(gp_Pnt(0, 0, h / 2)), rel(m(1, 1), ixx), rel(m(3, 3), izz), ms);
            std::fflush(stdout);
        }
        // Two other ways: the full adaptive rule without span-wise integration, and the Eps overload of VolumeProperties (which
        // integrates mass, centre and inertia together).
        struct Way {
            const char* name;
            std::function<void(GProp_GProps&)> run;
        };
        const Way ways[] = {
            {"gk-full no span 1e-6", [&](GProp_GProps& p) { BRepGProp::VolumePropertiesGK(s, p, 1e-6, false, false, true, true); }},
            {"VolumeProperties Eps 1e-6", [&](GProp_GProps& p) { BRepGProp::VolumeProperties(s, p, 1e-6); }},
            {"VolumeProperties Eps 1e-9", [&](GProp_GProps& p) { BRepGProp::VolumeProperties(s, p, 1e-9); }},
        };
        for (const Way& w : ways) {
            GProp_GProps p;
            const auto t0 = std::chrono::steady_clock::now();
            w.run(p);
            const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
            const gp_Mat m = p.MatrixOfInertia();
            std::printf("%-28s V rel %.1e  G %.1e mm  Ixx rel %.1e  Izz rel %.1e  %.1f ms\n", w.name, rel(p.Mass(), V),
                        p.CentreOfMass().Distance(gp_Pnt(0, 0, h / 2)), rel(m(1, 1), ixx), rel(m(3, 3), izz), ms);
            std::fflush(stdout);
        }
        // The same Eps overload on the torus and the sphere (no free-form, for the cost of the overload on analytic faces).
        for (const auto& [label, shape] : {std::pair<const char*, TopoDS_Shape>{"torus VolumeProperties Eps 1e-6", BRepPrimAPI_MakeTorus(30, 6).Shape()},
                                           std::pair<const char*, TopoDS_Shape>{"sphere VolumeProperties Eps 1e-6", BRepPrimAPI_MakeSphere(15).Shape()}}) {
            GProp_GProps p;
            const auto t0 = std::chrono::steady_clock::now();
            BRepGProp::VolumeProperties(shape, p, 1e-6);
            std::printf("%-32s %.1f ms (V %.6f)\n", label, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(), p.Mass());
        }
    }
    return 0;
}
