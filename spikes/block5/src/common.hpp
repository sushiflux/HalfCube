// Shared helpers of the body-change spikes: boxes and lookups of edges and faces by position, the engine's result check, timing,
// relative errors and a history coverage count (how many faces of a result an operation's own history reaches, which is what
// persistent naming needs).
#pragma once

#include "kernel/shape_check.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <GProp_GProps.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Pnt.hxx>

#include <chrono>
#include <cmath>
#include <cstdio>
#include <string>
#include <typeinfo>
#include <vector>

namespace b5 {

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
inline double rel(double got, double want) { return want == 0.0 ? got : (got - want) / want; }

inline double area(const TopoDS_Shape& face) {
    GProp_GProps p;
    BRepGProp::SurfaceProperties(face, p);
    return p.Mass();
}

inline gp_Pnt centroid(const TopoDS_Shape& s) {
    GProp_GProps p;
    if (count(s, TopAbs_SOLID) > 0) BRepGProp::VolumeProperties(s, p);
    else if (count(s, TopAbs_FACE) > 0) BRepGProp::SurfaceProperties(s, p);
    else BRepGProp::LinearProperties(s, p);
    return p.CentreOfMass();
}

// Faces of the result that the given lists (the operation's Generated/Modified answers plus unchanged inputs) reach.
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

inline TopoDS_Shape box(double x0, double y0, double z0, double x1, double y1, double z1) {
    return BRepPrimAPI_MakeBox(gp_Pnt(x0, y0, z0), gp_Pnt(x1, y1, z1)).Shape();
}

// The edge whose middle lies nearest to p.
inline TopoDS_Edge edgeNear(const TopoDS_Shape& s, const gp_Pnt& p) {
    TopoDS_Edge best;
    double d = 1e300;
    for (TopExp_Explorer e(s, TopAbs_EDGE); e.More(); e.Next()) {
        BRepAdaptor_Curve c(TopoDS::Edge(e.Current()));
        const gp_Pnt m = c.Value(0.5 * (c.FirstParameter() + c.LastParameter()));
        if (m.Distance(p) < d) d = m.Distance(p), best = TopoDS::Edge(e.Current());
    }
    return best;
}

// The face nearest to p (distance from the point to the face).
inline TopoDS_Face faceNear(const TopoDS_Shape& s, const gp_Pnt& p) {
    TopoDS_Face best;
    double d = 1e300;
    const TopoDS_Shape v = BRepBuilderAPI_MakeVertex(p).Vertex();
    for (TopExp_Explorer e(s, TopAbs_FACE); e.More(); e.Next()) {
        BRepExtrema_DistShapeShape dist(v, e.Current());
        if (dist.IsDone() && dist.Value() < d) d = dist.Value(), best = TopoDS::Face(e.Current());
    }
    return best;
}

inline TopoDS_Wire polygon(const std::vector<gp_Pnt>& pts) {
    BRepBuilderAPI_MakePolygon p;
    for (const auto& q : pts) p.Add(q);
    p.Close();
    return p.Wire();
}

// Volume of a box a x b x c with every edge rounded by r (Minkowski sum of the inner box with a ball): exact.
inline double roundedBox(double a, double b, double c, double r) {
    const double A = a - 2 * r, B = b - 2 * r, C = c - 2 * r;
    return A * B * C + 2 * r * (A * B + B * C + A * C) + kPi * r * r * (A + B + C) + 4.0 / 3.0 * kPi * r * r * r;
}

// The area between a square corner and a quarter circle of radius r tangent to both sides (what a fillet of a 90-degree edge
// removes per unit length) and the distance of its centroid from the corner along each side.
inline double cornerArea(double r) { return r * r * (1 - kPi / 4); }
inline double cornerCentroid(double r) { return r * (5.0 / 6.0 - kPi / 4) / (1 - kPi / 4); }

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

} // namespace b5
