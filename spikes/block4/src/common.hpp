// Shared helpers of the Block 4 spikes: profile builders, the engine's result check, timing and a history coverage count
// (how many faces of a result the operation's own history reaches, which is what persistent naming needs).
#pragma once

#include "kernel/shape_check.hpp"

#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepBuilderAPI_MakeShape.hxx>
#include <BRepGProp.hxx>
#include <GC_MakeArcOfCircle.hxx>
#include <GProp_GProps.hxx>
#include <Geom_Circle.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax2.hxx>
#include <gp_Circ.hxx>
#include <gp_Pnt.hxx>

#include <chrono>
#include <typeinfo>
#include <cmath>
#include <cstdio>
#include <functional>
#include <string>
#include <vector>

namespace b4 {

using Map = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;
constexpr double kPi = 3.14159265358979323846;

struct Timer {
    std::chrono::steady_clock::time_point t0 = std::chrono::steady_clock::now();
    double ms() const { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); }
};

inline int count(const TopoDS_Shape& s, TopAbs_ShapeEnum kind) {
    Map m;
    if (!s.IsNull()) TopExp::MapShapes(s, kind, m);
    return m.Extent();
}

inline std::string facts(const TopoDS_Shape& s) {
    if (s.IsNull()) return "null shape";
    const hc::kernel::ShapeFacts f = hc::kernel::inspectShape(s);
    char buf[512];
    std::snprintf(buf, sizeof buf, "valid=%s vol=%.6f faces=%d solids=%d%s%s", f.valid ? "yes" : "NO", f.volume, f.faceCount, f.solidCount,
                  f.valid ? "" : " faults: ", f.valid ? "" : f.faults.substr(0, 160).c_str());
    return buf;
}

inline double volume(const TopoDS_Shape& s) { return s.IsNull() ? 0.0 : hc::kernel::inspectShape(s).volume; }
inline bool valid(const TopoDS_Shape& s) { return !s.IsNull() && hc::kernel::inspectShape(s).valid; }

inline double area(const TopoDS_Shape& face) {
    GProp_GProps p;
    BRepGProp::SurfaceProperties(face, p);
    return p.Mass();
}

// Faces of the result that the given lists (the operation's Generated/Modified answers plus first/last shapes) reach.
inline std::string coverage(const TopoDS_Shape& result, const std::vector<TopoDS_Shape>& reached) {
    Map faces;
    TopExp::MapShapes(result, TopAbs_FACE, faces);
    Map hit;
    for (const auto& s : reached) {
        if (s.IsNull()) continue;
        for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next())
            if (faces.Contains(e.Current())) hit.Add(e.Current());
    }
    char buf[96];
    std::snprintf(buf, sizeof buf, "history reaches %d of %d faces", hit.Extent(), faces.Extent());
    return buf;
}

inline void addList(std::vector<TopoDS_Shape>& out, const NCollection_List<TopoDS_Shape>& l) {
    for (const auto& s : l) out.push_back(s);
}

// ------------------------------------------------------------------------------------------------ profiles (plane z = z0)

inline TopoDS_Wire polygon(const std::vector<gp_Pnt>& pts) {
    BRepBuilderAPI_MakePolygon p;
    for (const auto& q : pts) p.Add(q);
    p.Close();
    return p.Wire();
}

inline TopoDS_Wire rectWire(double w, double h, double z = 0, double cx = 0, double cy = 0) {
    return polygon({gp_Pnt(cx - w / 2, cy - h / 2, z), gp_Pnt(cx + w / 2, cy - h / 2, z), gp_Pnt(cx + w / 2, cy + h / 2, z), gp_Pnt(cx - w / 2, cy + h / 2, z)});
}

inline TopoDS_Wire circleWire(double r, double z = 0, double cx = 0, double cy = 0, bool reversed = false) {
    gp_Ax2 ax(gp_Pnt(cx, cy, z), reversed ? gp_Dir(0, 0, -1) : gp_Dir(0, 0, 1));
    TopoDS_Edge e = BRepBuilderAPI_MakeEdge(gp_Circ(ax, r));
    return BRepBuilderAPI_MakeWire(e).Wire();
}

// A slot: two half circles of radius r around (+-L/2, 0) joined by lines.
inline TopoDS_Wire slotWire(double L, double r, double z = 0) {
    const double a = L / 2;
    gp_Pnt p1(-a, -r, z), p2(a, -r, z), p3(a, r, z), p4(-a, r, z);
    BRepBuilderAPI_MakeWire w;
    w.Add(BRepBuilderAPI_MakeEdge(p1, p2));
    w.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(p2, gp_Pnt(a + r, 0, z), p3).Value()));
    w.Add(BRepBuilderAPI_MakeEdge(p3, p4));
    w.Add(BRepBuilderAPI_MakeEdge(GC_MakeArcOfCircle(p4, gp_Pnt(-a - r, 0, z), p1).Value()));
    return w.Wire();
}

inline TopoDS_Face face(const TopoDS_Wire& outer, const std::vector<TopoDS_Wire>& holes = {}) {
    BRepBuilderAPI_MakeFace f(outer, true);
    for (const auto& h : holes) f.Add(TopoDS::Wire(h.Reversed()));
    return f.Face();
}

template <class F>
void guarded(const char* what, F&& fn) {
    try {
        fn();
    } catch (const Standard_Failure& e) {
        std::printf("  %s: OCCT exception %s: %s\n", what, typeid(e).name(), e.what());
    } catch (const std::exception& e) {
        std::printf("  %s: exception %s\n", what, e.what());
    }
}

} // namespace b4
