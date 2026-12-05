#include "model/geometry.hpp"

#include "model/shape_tools.hpp"
#include "model/sketch_plane.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRep_Tool.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <gp_Circ.hxx>
#include <gp_Pln.hxx>

#include <map>
#include <numbers>

namespace hc::model {

using namespace detail;

std::optional<protocol::FacePlane> facePlaneOf(const BodyShape& body, const Named& face, const CancelCheck& cancelled, const std::string& what) {
    if (cancelled) return planeOfFace(faceInSolid(body, face), [&] { throwIfCancelled(cancelled, what); });
    return planeOfFace(faceInSolid(body, face));
}

std::optional<PlanePlacement> planeAndNormalOf(const BodyShape& body, const Named& named) {
    const TopoDS_Face face = faceInSolid(body, named);
    const BRepAdaptor_Surface surface(face, false);
    if (surface.GetType() != GeomAbs_Plane) return std::nullopt;
    const gp_Pln pln = surface.Plane();
    const gp_Pnt p = pln.Location();
    const gp_Dir n = outwardNormal(face, pln);
    return PlanePlacement{{p.X(), p.Y(), p.Z()}, {n.X(), n.Y(), n.Z()}};
}

protocol::ProjectedGeometry projectFaceEdges(const BodyShape& body, const Named& named, const Frame& frame) {
    const TopoDS_Face face = faceInSolid(body, named);
    const auto nameIn = [](const std::vector<Named>& list, const TopoDS_Shape& shape) -> const std::string* {
        for (const Named& n : list)
            if (n.shape.IsSame(shape)) return &n.name;
        return nullptr;
    };
    // Sketch coordinates of a model point: its offset from the frame origin along u and v (the point lies in the plane).
    const auto at = [&frame](const gp_Pnt& p, const std::string& id) {
        const double dx = p.X() - frame.origin.x, dy = p.Y() - frame.origin.y, dz = p.Z() - frame.origin.z;
        protocol::ProjectedPoint out;
        out.id = id;
        out.x = dx * frame.u.x + dy * frame.u.y + dz * frame.u.z;
        out.y = dx * frame.v.x + dy * frame.v.y + dz * frame.v.z;
        return out;
    };
    protocol::ProjectedGeometry out;
    std::map<std::string, protocol::ProjectedPoint> points;
    const auto vertexPoint = [&](const TopoDS_Vertex& v) -> const std::string* {
        const std::string* name = nameIn(body.vertices, v);
        if (!name) return nullptr;
        const std::string id = projectedVertexId(*name);
        points.try_emplace(id, at(BRep_Tool::Pnt(v), id));
        return name;
    };
    ShapeMap edges;
    TopExp::MapShapes(face, TopAbs_EDGE, edges);
    for (int i = 1; i <= edges.Extent(); ++i) {
        const TopoDS_Edge edge = TopoDS::Edge(edges.FindKey(i));
        if (BRep_Tool::Degenerated(edge)) continue;
        const std::string* edgeName = nameIn(body.edges, edge);
        if (!edgeName) continue;  // every edge of a built body is named; an unnamed one is never guessed
        // first: the vertex at the first parameter of the edge's curve, last: at the last one.
        TopoDS_Vertex first, last;
        TopExp::Vertices(edge, first, last);
        if (first.IsNull() || last.IsNull()) continue;
        const BRepAdaptor_Curve curve(edge);
        const std::string id = projectedEdgeId(*edgeName);
        if (curve.GetType() == GeomAbs_Line) {
            const std::string* a = vertexPoint(first);
            const std::string* b = vertexPoint(last);
            if (!a || !b || *a == *b) continue;
            protocol::ProjectedLine line;
            line.id = id;
            line.p1 = projectedVertexId(*a);
            line.p2 = projectedVertexId(*b);
            out.lines.push_back(std::move(line));
        } else if (curve.GetType() == GeomAbs_Circle) {
            const gp_Circ circ = curve.Circle();
            const std::string center = projectedCenterId(*edgeName);
            const bool closed = first.IsSame(last) && curve.LastParameter() - curve.FirstParameter() >= 2.0 * std::numbers::pi - 1e-9;
            if (closed) {
                points.try_emplace(center, at(circ.Location(), center));
                protocol::ProjectedCircle c;
                c.id = id;
                c.center = center;
                c.radius = circ.Radius();
                out.circles.push_back(std::move(c));
                continue;
            }
            const std::string* a = vertexPoint(first);
            const std::string* b = vertexPoint(last);
            if (!a || !b) continue;
            points.try_emplace(center, at(circ.Location(), center));
            // The curve runs counter-clockwise around its own axis; seen from the sketch normal that is reversed when the
            // axis points the other way.
            const gp_Dir axis = circ.Axis().Direction();
            const bool along = axis.X() * frame.normal.x + axis.Y() * frame.normal.y + axis.Z() * frame.normal.z > 0.0;
            protocol::ProjectedArc arc;
            arc.id = id;
            arc.center = center;
            arc.start = projectedVertexId(along ? *a : *b);
            arc.end = projectedVertexId(along ? *b : *a);
            arc.radius = circ.Radius();
            out.arcs.push_back(std::move(arc));
        }
    }
    for (auto& [id, p] : points) out.points.push_back(std::move(p));
    sortProjected(out);
    return out;
}

} // namespace hc::model
