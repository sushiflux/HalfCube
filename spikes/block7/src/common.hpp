// Shared helpers of the Block 7 spikes: timing (adaptive: repeats a call until about 100 ms have passed, so cheap queries are averaged
// and expensive ones run only a few times), relative errors and the test bodies (box, rounded box, plate with a grid of holes, a body
// with a free-form top, primitives placed off the origin).
#pragma once

#include "kernel/shape_check.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_PointsToBSplineSurface.hxx>
#include <Geom_BSplineSurface.hxx>
#include <NCollection_Array2.hxx>
#include <NCollection_List.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Ax2.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>
#include <TopLoc_Location.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

namespace b7 {

constexpr double kPi = 3.14159265358979323846;

using Clock = std::chrono::steady_clock;
inline double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

// Mean time of one call in milliseconds: one warm-up call, then repeats until 100 ms have passed or maxReps calls were made.
inline double msPerCall(const std::function<void()>& f, int maxReps = 2000) {
    f();
    int reps = 0;
    const auto t0 = Clock::now();
    do {
        f();
        ++reps;
    } while (reps < maxReps && msSince(t0) < 100.0);
    return msSince(t0) / reps;
}

inline double rel(double got, double want) { return want == 0.0 ? std::abs(got) : std::abs(got - want) / std::abs(want); }

inline std::string xyz(const gp_XYZ& v) {
    char b[96];
    std::snprintf(b, sizeof b, "(%.6g, %.6g, %.6g)", v.X(), v.Y(), v.Z());
    return b;
}

inline int countOf(const TopoDS_Shape& s, TopAbs_ShapeEnum t) {
    int n = 0;
    for (TopExp_Explorer e(s, t); e.More(); e.Next()) ++n;
    return n;
}

inline TopoDS_Shape box(double a, double b, double c, const gp_Pnt& at = gp_Pnt(0, 0, 0)) { return BRepPrimAPI_MakeBox(at, a, b, c).Shape(); }

// Box a x b x c with its four vertical edges rounded with radius r: V = (a b - (4 - pi) r^2) c.
inline TopoDS_Shape roundedBox(double a, double b, double c, double r) {
    const TopoDS_Shape bx = box(a, b, c);
    BRepFilletAPI_MakeFillet f(bx);
    for (TopExp_Explorer e(bx, TopAbs_EDGE); e.More(); e.Next()) {
        const TopoDS_Edge ed = TopoDS::Edge(e.Current());
        double f0 = 0, f1 = 0;
        const auto c3 = BRep_Tool::Curve(ed, f0, f1);
        const gp_Pnt p0 = c3->Value(f0), p1 = c3->Value(f1);
        if (std::abs(p0.X() - p1.X()) < 1e-9 && std::abs(p0.Y() - p1.Y()) < 1e-9) f.Add(r, ed);
    }
    return f.Shape();
}

// Box with all twelve edges rounded with radius r (cylindrical strips plus spherical corners).
inline TopoDS_Shape fullyRoundedBox(double a, double b, double c, double r) {
    const TopoDS_Shape bx = box(a, b, c);
    BRepFilletAPI_MakeFillet f(bx);
    for (TopExp_Explorer e(bx, TopAbs_EDGE); e.More(); e.Next()) f.Add(r, TopoDS::Edge(e.Current()));
    return f.Shape();
}

// A plate nx*pitch x ny*pitch x t with a hole of radius r through it in the middle of every pitch cell (one boolean, all tools at once).
inline TopoDS_Shape holedPlate(int nx, int ny, double pitch, double r, double t) {
    const TopoDS_Shape plate = box(nx * pitch, ny * pitch, t);
    NCollection_List<TopoDS_Shape> args, tools;
    args.Append(plate);
    for (int i = 0; i < nx; ++i)
        for (int j = 0; j < ny; ++j)
            tools.Append(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt((i + 0.5) * pitch, (j + 0.5) * pitch, -1.0), gp::DZ()), r, t + 2.0).Shape());
    BRepAlgoAPI_Cut cut;
    cut.SetArguments(args);
    cut.SetTools(tools);
    cut.SetRunParallel(false);
    cut.Build();
    return cut.Shape();
}

// The free-form test surface z = f(x, y) over [0, 80] x [0, 60], approximated by a B-spline face through a 17 x 13 grid; the solid
// is that face swept 30 mm down, so its volume is exactly 80 * 60 * 30 = 144000 and its centre lies over (40, 30).
inline double waveZ(double x, double y) { return 6.0 * std::sin(x / 14.0) * std::cos(y / 11.0) + 0.02 * x * y / 10.0; }
inline TopoDS_Face waveFace() {
    NCollection_Array2<gp_Pnt> pts(1, 17, 1, 13);
    for (int i = 1; i <= 17; ++i)
        for (int j = 1; j <= 13; ++j) {
            const double x = (i - 1) * 5.0, y = (j - 1) * 5.0;
            pts.SetValue(i, j, gp_Pnt(x, y, waveZ(x, y)));
        }
    GeomAPI_PointsToBSplineSurface approx(pts, 3, 8, GeomAbs_C2, 1e-6);
    return BRepBuilderAPI_MakeFace(approx.Surface(), 1e-7).Face();
}
inline TopoDS_Shape waveSolid() { return BRepPrimAPI_MakePrism(waveFace(), gp_Vec(0, 0, -30)).Shape(); }

inline TopoDS_Shape moved(const TopoDS_Shape& s, const gp_Vec& v) {
    gp_Trsf t;
    t.SetTranslation(v);
    return s.Moved(TopLoc_Location(t));
}

inline TopoDS_Compound compoundOf(const std::vector<TopoDS_Shape>& shapes) {
    BRep_Builder b;
    TopoDS_Compound c;
    b.MakeCompound(c);
    for (const auto& s : shapes) b.Add(c, s);
    return c;
}

} // namespace b7
