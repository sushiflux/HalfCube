#include "features/planar_faces.hpp"

#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <GeomLib_IsPlanarSurface.hxx>
#include <GeomProjLib.hxx>
#include <Geom2d_Curve.hxx>
#include <Geom_Curve.hxx>
#include <Geom_Plane.hxx>
#include <Geom_Surface.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <gp_Ax3.hxx>
#include <gp_Pln.hxx>
#include <gp_Vec.hxx>

#include <algorithm>

namespace hc::features {

int flattenPlanarFaces(const TopoDS_Shape& shape) {
    BRep_Builder builder;
    int changed = 0;
    for (TopExp_Explorer ex(shape, TopAbs_FACE); ex.More(); ex.Next()) {
        const TopoDS_Face& face = TopoDS::Face(ex.Current());
        TopLoc_Location location;
        const occ::handle<Geom_Surface> surface = BRep_Tool::Surface(face, location);
        if (surface.IsNull() || surface->IsKind(STANDARD_TYPE(Geom_Plane))) continue;
        const GeomLib_IsPlanarSurface planar(surface, 1e-7);
        if (!planar.IsPlanar()) continue;
        double u1 = 0.0, u2 = 0.0, v1 = 0.0, v2 = 0.0;
        BRepTools::UVBounds(face, u1, u2, v1, v2);
        gp_Pnt p;
        gp_Vec du, dv;
        surface->D1((u1 + u2) / 2, (v1 + v2) / 2, p, du, dv);
        const gp_Pln& found = planar.Plan();
        const bool turned = (du ^ dv).Dot(gp_Vec(found.Axis().Direction())) < 0.0;
        const gp_Ax3 frame(found.Location(), turned ? found.Axis().Direction().Reversed() : found.Axis().Direction(), found.XAxis().Direction());
        const occ::handle<Geom_Plane> plane = new Geom_Plane(frame);
        builder.UpdateFace(face, plane, location, BRep_Tool::Tolerance(face));
        for (TopExp_Explorer ed(face, TopAbs_EDGE); ed.More(); ed.Next()) {
            const TopoDS_Edge& edge = TopoDS::Edge(ed.Current());
            double first = 0.0, last = 0.0;
            occ::handle<Geom_Curve> curve = BRep_Tool::Curve(edge, first, last);
            if (curve.IsNull()) throw Standard_Failure("an edge of a flat face has no 3D curve");
            // The curve in the face's own frame (the plane is given in it).
            if (!location.IsIdentity()) curve = occ::down_cast<Geom_Curve>(curve->Transformed(location.Inverted().Transformation()));
            double tolerance = Precision::Confusion();
            const occ::handle<Geom2d_Curve> onPlane = GeomProjLib::Curve2d(curve, first, last, plane, tolerance);
            if (onPlane.IsNull()) throw Standard_Failure("an edge of a flat face could not be put on its plane");
            builder.UpdateEdge(edge, onPlane, face, std::max(tolerance, BRep_Tool::Tolerance(edge)));
        }
        ++changed;
    }
    return changed;
}

} // namespace hc::features
