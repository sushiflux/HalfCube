// Shared helpers of the construction spikes: timing (mean over many runs, construction datums are cheap), angles between directions,
// lookups of faces and edges by kind, and the test shapes (a free-form face, splines, a helix).
#pragma once

#include "kernel/shape_check.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepLib.hxx>
#include <BRep_Tool.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <GeomAPI_PointsToBSplineSurface.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Geom_BSplineCurve.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <TopoDS_Wire.hxx>
#include <Geom2d_Line.hxx>
#include <Geom_CylindricalSurface.hxx>
#include <NCollection_Array2.hxx>
#include <NCollection_HArray1.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Ax3.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

namespace b6 {

constexpr double kPi = 3.14159265358979323846;

// Mean time of one call in microseconds over `reps` calls (after one warm-up call).
inline double usPerCall(const std::function<void()>& f, int reps = 2000) {
    f();
    const auto t0 = std::chrono::steady_clock::now();
    for (int i = 0; i < reps; ++i) f();
    return std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - t0).count() / reps;
}

// Angle in radians between two directions, ignoring their sense (0 for parallel and antiparallel).
inline double lineAngle(const gp_Vec& a, const gp_Vec& b) {
    const double c = std::abs(a.Normalized().Dot(b.Normalized()));
    return std::acos(std::min(1.0, c));
}
// Angle in radians between two directions with their sense.
inline double dirAngle(const gp_Vec& a, const gp_Vec& b) { return a.Normalized().Angle(b.Normalized()); }

inline TopoDS_Face firstFace(const TopoDS_Shape& s, GeomAbs_SurfaceType type) {
    for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next()) {
        const TopoDS_Face f = TopoDS::Face(e.Current());
        if (BRepAdaptor_Surface(f).GetType() == type) return f;
    }
    return {};
}

inline TopoDS_Edge firstEdge(const TopoDS_Shape& s, GeomAbs_CurveType type) {
    for (TopExp_Explorer e(s, TopAbs_EDGE); e.More(); e.Next()) {
        const TopoDS_Edge ed = TopoDS::Edge(e.Current());
        if (BRep_Tool::Degenerated(ed)) continue;
        if (BRepAdaptor_Curve(ed).GetType() == type) return ed;
    }
    return {};
}

// The free-form test surface z = f(x, y) over [0, 80] x [0, 60], approximated by a B-spline face through a 17 x 13 grid.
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

inline occ::handle<Geom_Curve> interpolate(const std::vector<gp_Pnt>& p, bool periodic = false) {
    auto pts = new NCollection_HArray1<gp_Pnt>(1, static_cast<int>(p.size()));
    for (int i = 0; i < static_cast<int>(p.size()); ++i) pts->SetValue(i + 1, p[static_cast<std::size_t>(i)]);
    GeomAPI_Interpolate ip(pts, periodic, 1e-9);
    ip.Perform();
    return ip.Curve();
}

// A helix of radius r and pitch h around the z axis, `turns` turns, as an edge on a cylinder (the way a coil is made).
inline TopoDS_Edge helix(double r, double h, double turns) {
    occ::handle<Geom_CylindricalSurface> cyl = new Geom_CylindricalSurface(gp_Ax3(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), r);
    occ::handle<Geom2d_Line> line = new Geom2d_Line(gp_Pnt2d(0, 0), gp_Dir2d(2 * kPi, h));
    const double len = turns * std::sqrt(4 * kPi * kPi + h * h);
    TopoDS_Edge e = BRepBuilderAPI_MakeEdge(line, cyl, 0.0, len).Edge();
    BRepLib::BuildCurves3d(e);
    return e;
}

inline std::string vec3(const gp_XYZ& v) {
    char b[96];
    std::snprintf(b, sizeof b, "(%.6g, %.6g, %.6g)", v.X(), v.Y(), v.Z());
    return b;
}

} // namespace b6
