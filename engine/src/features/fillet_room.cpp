#include "features/fillet_room.hpp"

#include "kernel/curve_length.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <BRep_Tool.hxx>
#include <ElSLib.hxx>
#include <Geom2d_Curve.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <memory>

namespace hc::features {

namespace {

// Places along the edge that are looked at.
constexpr int kPlaces = 128;

// One of the two faces, seen from the edge.
struct Side {
    TopoDS_Face face;  // FORWARD, so its natural normal and the direction of its edges belong together
    TopoDS_Edge edge;  // as the face has it
    occ::handle<Geom2d_Curve> onFace;
    std::shared_ptr<BRepAdaptor_Surface> surface;
    std::shared_ptr<BRepTopAdaptor_FClass2d> inside;  // only for a flat face
    gp_Pln plane;

    // The direction from the edge into the face, square to the edge, at a parameter of the edge.
    std::optional<gp_Vec> inward(double u, const gp_Vec& along) const {
        const gp_Pnt2d uv = onFace->Value(u);
        gp_Pnt p;
        gp_Vec du, dv;
        surface->D1(uv.X(), uv.Y(), p, du, dv);
        gp_Vec into = du.Crossed(dv).Crossed(edge.Orientation() == TopAbs_REVERSED ? along.Reversed() : along);
        if (into.Magnitude() < Precision::Confusion()) return std::nullopt;
        return into.Normalized();
    }
};

std::optional<Side> sideOf(const TopoDS_Edge& edge, const TopoDS_Face& face) {
    Side s;
    s.face = TopoDS::Face(face.Oriented(TopAbs_FORWARD));
    for (TopExp_Explorer e(s.face, TopAbs_EDGE); e.More() && s.edge.IsNull(); e.Next())
        if (e.Current().IsSame(edge)) s.edge = TopoDS::Edge(e.Current());
    if (s.edge.IsNull()) return std::nullopt;
    double from = 0, to = 0;
    s.onFace = BRep_Tool::CurveOnSurface(s.edge, s.face, from, to);
    if (s.onFace.IsNull()) return std::nullopt;
    s.surface = std::make_shared<BRepAdaptor_Surface>(s.face, false);
    if (s.surface->GetType() == GeomAbs_Plane) {
        s.plane = s.surface->Plane();
        s.inside = std::make_shared<BRepTopAdaptor_FClass2d>(s.face, Precision::PConfusion());
    }
    return s;
}

} // namespace

std::optional<NarrowFace> narrowFaceAt(const TopoDS_Edge& edge, const TopoDS_Face& a, const TopoDS_Face& b, double radius) {
    try {
        const std::optional<Side> first = sideOf(edge, a), second = sideOf(edge, b);
        if (!first || !second) return std::nullopt;
        const std::array<const Side*, 2> sides{&*first, &*second};
        const BRepAdaptor_Curve curve(edge);
        const double u0 = curve.FirstParameter(), u1 = curve.LastParameter();
        std::array<NarrowFace, 2> found;
        double whole = 0.0;
        for (int i = 0; i < kPlaces; ++i) {
            const double from = u0 + (u1 - u0) * i / kPlaces, to = u0 + (u1 - u0) * (i + 1) / kPlaces, u = 0.5 * (from + to);
            const double length = kernel::curveLength(curve, from, to);
            whole += length;
            gp_Pnt p;
            gp_Vec along;
            curve.D1(u, p, along);
            if (along.Magnitude() < Precision::Confusion()) continue;
            along.Normalize();
            const std::optional<gp_Vec> into1 = first->inward(u, along), into2 = second->inward(u, along);
            if (!into1 || !into2) continue;
            const double half = 0.5 * into1->Angle(*into2);
            if (half < Precision::Angular()) continue;
            const double reach = radius / std::tan(half);
            for (std::size_t k = 0; k < sides.size(); ++k) {
                if (!sides[k]->inside) continue;
                const gp_Pnt touch = p.Translated((k == 0 ? *into1 : *into2) * reach);
                double x = 0, y = 0;
                ElSLib::Parameters(sides[k]->plane, touch, x, y);
                if (sides[k]->inside->Perform(gp_Pnt2d(x, y), false) != TopAbs_OUT) continue;
                found[k].length += length;
                found[k].reach = std::max(found[k].reach, reach);
            }
        }
        const NarrowFace& worst = found[0].length >= found[1].length ? found[0] : found[1];
        const bool everywhere = worst.length > 0.0 && worst.length >= whole * (1.0 - 0.5 / kPlaces);
        if (!everywhere && !(worst.length > 2.0 * worst.reach)) return std::nullopt;
        return worst.length > 0.0 ? std::optional<NarrowFace>(worst) : std::nullopt;
    } catch (const Standard_Failure&) {
        return std::nullopt;
    }
}

} // namespace hc::features
