#include "drawing/anchors_shapes.hpp"

#include "model/shape_tools.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRep_Tool.hxx>
#include <gp_Circ.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <numbers>

namespace hc::drawing {

protocol::Vec3 vec(const gp_XYZ& v) { return model::detail::vec3(v.X(), v.Y(), v.Z()); }

protocol::DrawingShape shapeOf(const TopoDS_Edge& edge) {
    if (BRep_Tool::Degenerated(edge)) return protocol::DrawingOtherShape{};
    const BRepAdaptor_Curve curve(edge);
    const double first = curve.FirstParameter(), last = curve.LastParameter();
    if (curve.GetType() == GeomAbs_Line) {
        protocol::DrawingLineShape line;
        line.start = vec(curve.Value(first).XYZ());
        line.end = vec(curve.Value(last).XYZ());
        return line;
    }
    if (curve.GetType() == GeomAbs_Circle) {
        const gp_Circ circle = curve.Circle();
        protocol::DrawingCircleShape round;
        round.center = vec(circle.Location().XYZ());
        round.axis = vec(circle.Axis().Direction().XYZ());
        round.radius = circle.Radius();
        if (last - first < 2.0 * std::numbers::pi - 1e-9) {
            round.start = vec(curve.Value(first).XYZ());
            round.end = vec(curve.Value(last).XYZ());
        }
        return round;
    }
    return protocol::DrawingOtherShape{};
}

protocol::DrawingShape shapeOf(const TopoDS_Face& face) {
    const BRepAdaptor_Surface surface(face, false);
    if (surface.GetType() == GeomAbs_Plane) {
        const gp_Pln plane = surface.Plane();
        protocol::DrawingPlaneShape flat;
        flat.at = vec(plane.Location().XYZ());
        flat.normal = vec(model::detail::outwardNormal(face, plane).XYZ());
        return flat;
    }
    if (surface.GetType() == GeomAbs_Cylinder) {
        const gp_Cylinder cylinder = surface.Cylinder();
        protocol::DrawingCylinderShape round;
        round.at = vec(cylinder.Location().XYZ());
        round.axis = vec(cylinder.Axis().Direction().XYZ());
        round.radius = cylinder.Radius();
        return round;
    }
    return protocol::DrawingOtherShape{};
}

} // namespace hc::drawing
