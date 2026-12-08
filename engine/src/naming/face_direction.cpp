#include "naming/face_direction.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRep_Tool.hxx>
#include <Geom_Surface.hxx>
#include <Standard_Failure.hxx>
#include <TopoDS.hxx>
#include <gp_Circ.hxx>
#include <gp_Cone.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Lin.hxx>
#include <gp_Torus.hxx>

#include <cmath>

namespace hc::naming {

namespace {

// Two axes count as one line when the cosine of their angle is at least this (about 0.0006 degrees) and the point of one lies no farther than
// kOneLineMm from the other: wide enough for faces and edges the kernel worked out from one another.
constexpr double kOneLineCosine = 1.0 - 1e-10;
constexpr double kOneLineMm = 1e-4;

bool parallel(const gp_Dir& a, const gp_Dir& b) { return std::abs(a.Dot(b)) >= kOneLineCosine; }
bool oneLine(const gp_Ax1& a, const gp_Ax1& b) { return parallel(a.Direction(), b.Direction()) && gp_Lin(a).Distance(b.Location()) <= kOneLineMm; }

TopoDS_Face faceOf(const model::Named& n) { return TopoDS::Face(n.shape); }

} // namespace

std::optional<gp_Ax1> surfaceAxis(const TopoDS_Face& face) {
    if (BRep_Tool::Surface(face).IsNull()) return std::nullopt;
    const BRepAdaptor_Surface s(face, false);
    switch (s.GetType()) {
    case GeomAbs_Cylinder: return s.Cylinder().Axis();
    case GeomAbs_Cone: return s.Cone().Axis();
    case GeomAbs_Torus: return s.Torus().Axis();
    case GeomAbs_SurfaceOfRevolution: return s.AxeOfRevolution();
    default: return std::nullopt;
    }
}

std::optional<gp_Ax1> directedAxis(const model::Named& face) {
    std::optional<gp_Ax1> axis = surfaceAxis(faceOf(face));
    if (axis && face.against) axis->Reverse();
    return axis;
}

bool carriedAgainstAxis(const model::Named& before, const TopoDS_Face& after) {
    if (before.shape.IsSame(after)) return before.against;
    const std::optional<gp_Ax1> a = directedAxis(before), b = surfaceAxis(after);
    return a && b && a->Direction().Dot(b->Direction()) < 0.0;
}

std::optional<bool> againstAxisBy(const TopoDS_Edge& directed, const TopoDS_Face& made) {
    try {
        const std::optional<gp_Ax1> axis = surfaceAxis(made);
        if (!axis || BRep_Tool::Degenerated(directed)) return std::nullopt;
        const BRepAdaptor_Curve curve(directed);
        gp_Dir along;
        if (curve.GetType() == GeomAbs_Circle) {
            const gp_Ax1 around = curve.Circle().Axis();
            if (!oneLine(*axis, around)) return std::nullopt;
            along = around.Direction();
        } else if (curve.GetType() == GeomAbs_Line) {
            along = curve.Line().Direction();
            if (!parallel(axis->Direction(), along)) return std::nullopt;
        } else {
            return std::nullopt;
        }
        return (axis->Direction().Dot(along) < 0.0) != (directed.Orientation() == TopAbs_REVERSED);
    } catch (const Standard_Failure&) {
        return std::nullopt;  // an edge without a curve in space
    }
}

std::optional<bool> againstAxisLike(const model::Named& source, const TopoDS_Face& made) {
    const std::optional<gp_Ax1> a = directedAxis(source), b = surfaceAxis(made);
    if (!a || !b || !oneLine(*a, *b)) return std::nullopt;
    return a->Direction().Dot(b->Direction()) < 0.0;
}

void directLike(std::vector<model::Named>& made, const std::vector<const model::Named*>& sources) {
    for (model::Named& face : made)
        for (const model::Named* source : sources)
            if (const std::optional<bool> against = againstAxisLike(*source, faceOf(face))) {
                face.against = *against;
                break;
            }
}

} // namespace hc::naming
