// inspect.measure: the sizes of one or two picked things, their distance and angle.
//
// Every picked thing becomes a Thing: the values of its own (MeasuredItem) and the geometry the rules of two things need (a point, a straight
// line, a plane, an axis, a centre, a shape for the kernel's distance). A pair is then worked out by four independent rules: the shortest
// distance with its two end points, the angle where both things are straight or flat, the length of the edges two faces of one body share, and
// the distance of the centres. Nothing is stored, nothing of a body is changed.
#include "inspect/commands.hpp"

#include "inspect/inspect_geometry.hpp"
#include "kernel/interrupt.hpp"
#include "model/placement.hpp"
#include "model/shape_tools.hpp"
#include "naming/edge_direction.hpp"
#include "naming/face_direction.hpp"
#include "naming/resolve.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepClass3d_SolidClassifier.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <Extrema_ExtAlgo.hxx>
#include <Extrema_ExtFlag.hxx>
#include <GeomAbs_CurveType.hxx>
#include <GeomAbs_SurfaceType.hxx>
#include <Standard_Failure.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopAbs_State.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Ax1.hxx>
#include <gp_Circ.hxx>
#include <gp_Dir.hxx>
#include <gp_Elips.hxx>
#include <gp_Lin.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>
#include <gp_XYZ.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <limits>
#include <numbers>
#include <optional>
#include <string>
#include <type_traits>
#include <utility>
#include <variant>
#include <vector>

namespace hc::inspect {

namespace {

constexpr double kInf = std::numeric_limits<double>::infinity();
constexpr double kRadToDeg = 180.0 / std::numbers::pi;
// Two things touch when they are closer than this (mm).
constexpr double kTouchMm = 1e-7;
// Two directions are parallel when the sine of their angle is below this, 1e-6 degrees. The one limit of every rule below: what has no
// angle has a distance side by side, and what has an angle crosses.
constexpr double kParallelSine = 1e-6 * std::numbers::pi / 180.0;

protocol::Vec3 toVec(const gp_XYZ& v) {
    protocol::Vec3 out;
    out.x = v.X();
    out.y = v.Y();
    out.z = v.Z();
    return out;
}
protocol::Vec3 toVec(const gp_Pnt& p) { return toVec(p.XYZ()); }
gp_XYZ toXyz(const protocol::Vec3& v) { return gp_XYZ(v.x, v.y, v.z); }
bool finite(const protocol::Vec3& v) { return std::isfinite(v.x) && std::isfinite(v.y) && std::isfinite(v.z); }

// A unit vector of the same direction, or nothing for a vector without length.
std::optional<gp_XYZ> unitOf(const gp_XYZ& v) {
    const double length = v.Modulus();
    if (!(length > 0.0) || !std::isfinite(length)) return std::nullopt;
    return v / length;
}

// Some unit vector at right angles to n (n is a unit vector).
gp_XYZ anyPerpendicular(const gp_XYZ& n) {
    const gp_XYZ axis = std::abs(n.X()) < 0.9 ? gp_XYZ(1, 0, 0) : gp_XYZ(0, 1, 0);
    return unitOf(n.Crossed(axis)).value_or(gp_XYZ(0, 0, 1));
}

// ------------------------------------------------------------------------------------------------ the picked things

enum class Form { Body, Face, Edge, Vertex, Point, Line, Segment, Plane };

struct Thing {
    Form form = Form::Point;
    protocol::MeasuredItem item;
    bool failed = false;             // the item has a problem: no pair is worked out
    bool isMesh = false;             // a body of triangles: it has no exact shape to measure the distance to
    std::string bodyId;              // a body, face, edge or vertex: the body it is a part of
    TopoDS_Shape shape;              // body, face, edge, vertex, and a point or a segment of the application (a vertex, an edge)
    std::optional<gp_Pnt> point;     // a vertex, a point
    // A straight thing: a line, a segment, a straight edge. `ends` for a finite one.
    std::optional<gp_XYZ> lineAt;
    std::optional<gp_XYZ> lineDir;
    std::optional<std::pair<gp_XYZ, gp_XYZ>> ends;
    // A flat thing: a plane, a planar face (its normal points out of the material).
    std::optional<gp_XYZ> planeAt;
    std::optional<gp_XYZ> planeNormal;
    std::optional<gp_Pnt> anchor;    // a place on the thing to say which side of a crossing it lies on: the centre of a face's area, a point of a plane
    // The centre of a circular or elliptical edge, a sphere, a torus: a point; of a cylinder or a cone: its axis (the point is the one next
    // to the middle of the face).
    std::optional<gp_Pnt> centre;
    std::optional<gp_Ax1> axis;
    bool axisIsCentre = false;
    const model::BodyShape* body = nullptr;
    const model::Named* named = nullptr;
};

protocol::Problem lostProblem(const BuiltBody& body, const std::vector<model::Named>& list, const std::string& name,
                              naming::RefKind kind, const char* field) {
    const naming::Resolution resolution = naming::NameIndex(list).resolve(name, naming::RefUse::Single);
    naming::ReferenceSite site;
    site.what = "Measure";
    site.step = "";
    site.field = field;
    site.kind = kind;
    site.body = body.id;
    site.name = name;
    site.action = "Choose it again.";
    std::optional<protocol::Problem> problem = naming::referenceProblem(resolution, site);
    if (problem) return *problem;
    return model::detail::problem(protocol::problem::kReferenceLost, "Measure: " + std::string(naming::kindWord(kind)) + " " + name + " of body " + body.id + " was not found.",
                                  {body.id, name});
}

double boundaryLength(const TopoDS_Face& face) {
    model::detail::ShapeMap edges;
    TopExp::MapShapes(face, TopAbs_EDGE, edges);
    double sum = 0.0;
    for (int i = 1; i <= edges.Extent(); ++i) {
        const TopoDS_Edge edge = TopoDS::Edge(edges(i));
        // A seam lies twice in the face and is no boundary; a degenerated edge has no length.
        if (BRep_Tool::Degenerated(edge) || BRep_Tool::IsClosed(edge, face)) continue;
        sum += lengthOf(edge);
    }
    return sum;
}

Thing bodyThing(const BuiltBody& body) {
    Thing t;
    t.form = Form::Body;
    t.bodyId = body.id;
    t.isMesh = body.isMesh();
    t.body = body.shape;
    t.item.kind = "body";
    t.item.meshKey = body.meshKey();
    t.item.volume = body.display->info.volume;
    t.item.area = body.display->info.area;
    if (!body.isMesh()) t.shape = body.shape->shape;
    return t;
}

Thing faceThing(const InspectContext& context, const BuiltBody& body, const std::string& name, const char* field) {
    Thing t;
    t.form = Form::Face;
    t.bodyId = body.id;
    t.body = body.shape;
    t.item.kind = "face";
    t.item.meshKey = body.meshKey();
    t.isMesh = body.isMesh();
    // The one face of a mesh body has the size of the body and nothing else: no plane, no radius, no boundary.
    if (body.isMesh() && !body.display->info.faces.empty() && body.display->info.faces.front().name == name) {
        t.item.surface = body.display->info.faces.front().surface;
        t.item.area = body.display->info.area;
        return t;
    }
    const model::Named* part = context.face(body, name);
    if (!part) {
        t.item.problem = lostProblem(body, body.shape->faces, name, naming::RefKind::Face, field);
        t.failed = true;
        return t;
    }
    t.named = part;
    const TopoDS_Face face = model::detail::faceInSolid(*body.shape, *part);
    t.shape = face;
    t.item.surface = model::detail::surfaceKind(face);
    const AreaOfShape area = areaOf(face);
    t.item.area = area.area;
    t.item.length = boundaryLength(face);
    if (area.center) t.anchor = *area.center;
    const BRepAdaptor_Surface surface(face, true);
    switch (surface.GetType()) {
    case GeomAbs_Plane: {
        const auto placement = model::planeAndNormalOf(*body.shape, *part);
        if (placement) {
            const gp_XYZ normal = unitOf(gp_XYZ(placement->normal.x, placement->normal.y, placement->normal.z)).value_or(gp_XYZ(0, 0, 1));
            t.planeAt = gp_XYZ(placement->point.x, placement->point.y, placement->point.z);
            t.planeNormal = normal;
            t.item.direction = toVec(normal);
        }
        break;
    }
    case GeomAbs_Cylinder:
    case GeomAbs_Cone: {
        const std::optional<gp_Ax1> axis = naming::directedAxis(*part);
        if (axis) {
            t.axis = *axis;
            t.axisIsCentre = true;
            t.item.direction = toVec(axis->Direction().XYZ());
            if (surface.GetType() == GeomAbs_Cylinder) t.item.radius = surface.Cylinder().Radius();
            // The point of the axis next to the middle of the face.
            const gp_XYZ middle = (t.anchor ? *t.anchor : axis->Location()).XYZ();
            const gp_XYZ along = axis->Direction().XYZ();
            const gp_XYZ foot = axis->Location().XYZ() + along * ((middle - axis->Location().XYZ()).Dot(along));
            t.centre = gp_Pnt(foot);
            t.item.center = toVec(foot);
        }
        break;
    }
    case GeomAbs_Sphere:
        t.item.radius = surface.Sphere().Radius();
        t.centre = surface.Sphere().Location();
        t.item.center = toVec(*t.centre);
        break;
    case GeomAbs_Torus: {
        t.item.radius = surface.Torus().MajorRadius();
        t.item.minorRadius = surface.Torus().MinorRadius();
        t.centre = surface.Torus().Location();
        t.item.center = toVec(*t.centre);
        if (const std::optional<gp_Ax1> axis = naming::directedAxis(*part)) t.item.direction = toVec(axis->Direction().XYZ());
        break;
    }
    default:
        break;
    }
    return t;
}

Thing edgeThing(const InspectContext& context, const BuiltBody& body, const std::string& name, const char* field) {
    Thing t;
    t.form = Form::Edge;
    t.bodyId = body.id;
    t.body = body.shape;
    t.item.kind = "edge";
    t.item.meshKey = body.meshKey();
    t.isMesh = body.isMesh();
    const model::Named* part = context.edge(body, name);
    if (!part) {
        t.item.problem = lostProblem(body, body.shape->edges, name, naming::RefKind::Edge, field);
        t.failed = true;
        return t;
    }
    t.named = part;
    const TopoDS_Edge edge = naming::directed(*part);
    t.shape = edge;
    t.item.curve = model::detail::curveKind(edge);
    t.item.length = lengthOf(edge);
    const BRepAdaptor_Curve curve(edge);
    switch (curve.GetType()) {
    case GeomAbs_Line: {
        const TopoDS_Vertex v0 = TopExp::FirstVertex(edge, true), v1 = TopExp::LastVertex(edge, true);
        if (v0.IsNull() || v1.IsNull()) break;
        const gp_XYZ a = BRep_Tool::Pnt(v0).XYZ(), b = BRep_Tool::Pnt(v1).XYZ();
        if (const std::optional<gp_XYZ> dir = unitOf(b - a)) {
            t.lineAt = a;
            t.lineDir = *dir;
            t.ends = std::make_pair(a, b);
            t.item.direction = toVec(*dir);
        }
        break;
    }
    case GeomAbs_Circle: {
        const gp_Circ circle = curve.Circle();
        t.item.radius = circle.Radius();
        t.centre = circle.Location();
        t.item.center = toVec(*t.centre);
        t.item.direction = toVec(circle.Axis().Direction().XYZ());
        break;
    }
    case GeomAbs_Ellipse: {
        const gp_Elips ellipse = curve.Ellipse();
        t.item.radius = ellipse.MajorRadius();
        t.item.minorRadius = ellipse.MinorRadius();
        t.centre = ellipse.Location();
        t.item.center = toVec(*t.centre);
        t.item.direction = toVec(ellipse.Axis().Direction().XYZ());
        break;
    }
    default:
        break;
    }
    return t;
}

Thing vertexThing(const InspectContext& context, const BuiltBody& body, const std::string& name, const char* field) {
    Thing t;
    t.form = Form::Vertex;
    t.bodyId = body.id;
    t.body = body.shape;
    t.item.kind = "vertex";
    t.item.meshKey = body.meshKey();
    t.isMesh = body.isMesh();
    const model::Named* part = context.vertex(body, name);
    if (!part) {
        t.item.problem = lostProblem(body, body.shape->vertices, name, naming::RefKind::Vertex, field);
        t.failed = true;
        return t;
    }
    t.named = part;
    t.shape = part->shape;
    t.point = BRep_Tool::Pnt(TopoDS::Vertex(part->shape));
    t.item.point = toVec(*t.point);
    return t;
}

Thing pointThing(const protocol::MeasurePointRef& r) {
    if (!finite(r.point)) throw EngineError(protocol::err::kBadMessage, "inspect.measure: a point has to have finite coordinates.");
    Thing t;
    t.form = Form::Point;
    t.item.kind = "point";
    t.point = gp_Pnt(r.point.x, r.point.y, r.point.z);
    t.item.point = r.point;
    t.shape = BRepBuilderAPI_MakeVertex(*t.point).Vertex();
    return t;
}

Thing lineThing(const protocol::MeasureLineRef& r) {
    if (!finite(r.point) || !finite(r.direction)) throw EngineError(protocol::err::kBadMessage, "inspect.measure: a line has to have a finite point and direction.");
    const std::optional<gp_XYZ> dir = unitOf(toXyz(r.direction));
    if (!dir) throw EngineError(protocol::err::kBadMessage, "inspect.measure: the direction of a line must not be the zero vector.");
    Thing t;
    t.form = Form::Line;
    t.item.kind = "line";
    t.lineAt = toXyz(r.point);
    t.lineDir = *dir;
    t.anchor = gp_Pnt(toXyz(r.point));
    t.item.direction = toVec(*dir);
    return t;
}

Thing segmentThing(const protocol::MeasureSegmentRef& r) {
    if (!finite(r.start) || !finite(r.end)) throw EngineError(protocol::err::kBadMessage, "inspect.measure: a segment has to have finite end points.");
    const gp_XYZ a = toXyz(r.start), b = toXyz(r.end);
    const std::optional<gp_XYZ> dir = unitOf(b - a);
    if (!dir) throw EngineError(protocol::err::kBadMessage, "inspect.measure: the two ends of a segment must lie at different places.");
    Thing t;
    t.form = Form::Segment;
    t.item.kind = "segment";
    t.lineAt = a;
    t.lineDir = *dir;
    t.ends = std::make_pair(a, b);
    t.anchor = gp_Pnt((a + b) * 0.5);
    t.item.length = (b - a).Modulus();
    t.item.direction = toVec(*dir);
    // Ends so near to each other that the kernel makes no edge of them are one place to it.
    BRepBuilderAPI_MakeEdge edge{gp_Pnt(a), gp_Pnt(b)};
    if (edge.IsDone()) t.shape = edge.Edge();
    else t.shape = BRepBuilderAPI_MakeVertex(*t.anchor).Vertex();
    return t;
}

Thing planeThing(const protocol::MeasurePlaneRef& r) {
    if (!finite(r.plane.point) || !finite(r.plane.normal)) throw EngineError(protocol::err::kBadMessage, "inspect.measure: a plane has to have a finite point and normal.");
    const std::optional<gp_XYZ> n = unitOf(toXyz(r.plane.normal));
    if (!n) throw EngineError(protocol::err::kBadMessage, "inspect.measure: the normal of a plane must not be the zero vector.");
    Thing t;
    t.form = Form::Plane;
    t.item.kind = "plane";
    t.planeAt = toXyz(r.plane.point);
    t.planeNormal = *n;
    t.anchor = gp_Pnt(toXyz(r.plane.point));
    t.item.direction = toVec(*n);
    return t;
}

// A body or a part of one. What the kernel cannot read (it throws) is a problem of this item: the other one is still measured.
template <class Make>
Thing partThing(Form form, const char* kind, const BuiltBody& body, Make&& make) {
    try {
        return make(body);
    } catch (const Standard_Failure&) {
        Thing t;
        t.form = form;
        t.bodyId = body.id;
        t.isMesh = body.isMesh();
        t.failed = true;
        t.item.kind = kind;
        t.item.meshKey = body.meshKey();
        t.item.problem = model::detail::problem(protocol::problem::kKernelFailed, "Measure: the kernel could not measure the " + std::string(kind) + " of body " + body.id + ".", {body.id});
        return t;
    }
}

Thing resolveThing(const protocol::MeasureRef& ref, const InspectContext& context, const char* field) {
    return std::visit(
        [&](const auto& r) -> Thing {
            using R = std::decay_t<decltype(r)>;
            if constexpr (std::is_same_v<R, protocol::MeasureBodyRef>) return partThing(Form::Body, "body", context.body(r.body), [](const BuiltBody& b) { return bodyThing(b); });
            else if constexpr (std::is_same_v<R, protocol::BodyFaceGeomRef>) 
                return partThing(Form::Face, "face", context.body(r.face.body), [&](const BuiltBody& b) { return faceThing(context, b, r.face.face, field); });
            else if constexpr (std::is_same_v<R, protocol::BodyEdgeGeomRef>) 
                return partThing(Form::Edge, "edge", context.body(r.edge.body), [&](const BuiltBody& b) { return edgeThing(context, b, r.edge.edge, field); });
            else if constexpr (std::is_same_v<R, protocol::BodyVertexGeomRef>) 
                return partThing(Form::Vertex, "vertex", context.body(r.vertex.body), [&](const BuiltBody& b) { return vertexThing(context, b, r.vertex.vertex, field); });
            else if constexpr (std::is_same_v<R, protocol::MeasurePointRef>) return pointThing(r);
            else if constexpr (std::is_same_v<R, protocol::MeasureLineRef>) return lineThing(r);
            else if constexpr (std::is_same_v<R, protocol::MeasureSegmentRef>) return segmentThing(r);
            else return planeThing(r);
        },
        ref);
}

// Puts a body or a part of one where the command says it lies: everything a Thing knows of places and directions moves with it, lengths and areas stay.
void placeAt(Thing& t, const TopLoc_Location& location) {
    if (location.IsIdentity() || t.failed) return;
    const gp_Trsf trsf = location.Transformation();
    const auto point = [&trsf](gp_XYZ p) {
        trsf.Transforms(p);
        return p;
    };
    const auto direction = [&trsf](const gp_XYZ& d) { return gp_Dir(d).Transformed(trsf).XYZ(); };
    if (!t.shape.IsNull()) t.shape = t.shape.Moved(location);
    for (std::optional<gp_Pnt>* p : {&t.point, &t.anchor, &t.centre})
        if (*p) (*p)->Transform(trsf);
    if (t.lineAt) t.lineAt = point(*t.lineAt);
    if (t.lineDir) t.lineDir = direction(*t.lineDir);
    if (t.ends) t.ends = std::make_pair(point(t.ends->first), point(t.ends->second));
    if (t.planeAt) t.planeAt = point(*t.planeAt);
    if (t.planeNormal) t.planeNormal = direction(*t.planeNormal);
    if (t.axis) t.axis->Transform(trsf);
    if (t.item.point) t.item.point = toVec(point(toXyz(*t.item.point)));
    if (t.item.center) t.item.center = toVec(point(toXyz(*t.item.center)));
    if (t.item.direction) t.item.direction = toVec(direction(toXyz(*t.item.direction)));
}

// ------------------------------------------------------------------------------------------------ distance of things given in coordinates

struct Foot {
    double distance = 0.0;
    gp_XYZ from;
    gp_XYZ to;
};

// A thing in coordinates for the distance rules: a point, a rail (a line without end, or a segment: p + t d for t from lo to hi, d a unit
// vector) or a plane (p, normal d).
struct Free {
    enum class Kind { Point, Rail, Plane } kind = Kind::Point;
    gp_XYZ p;
    gp_XYZ d;
    double lo = -kInf;
    double hi = kInf;
};

gp_XYZ at(const Free& r, double t) { return r.p + r.d * t; }
double nearestT(const Free& r, double q) { return std::min(std::max(q, r.lo), r.hi); }
double nearestOn(const Free& r, const gp_XYZ& q) { return nearestT(r, (q - r.p).Dot(r.d)); }
bool inRange(const Free& r, double t) { return t >= r.lo && t <= r.hi; }

Foot pointRail(const Free& a, const Free& b) {
    const gp_XYZ on = at(b, nearestOn(b, a.p));
    return {(a.p - on).Modulus(), a.p, on};
}

Foot railRail(const Free& a, const Free& b) {
    Foot best{kInf, a.p, b.p};
    const auto consider = [&](const gp_XYZ& pa, const gp_XYZ& pb) {
        const double d = (pa - pb).Modulus();
        if (d < best.distance) best = {d, pa, pb};
    };
    const gp_XYZ across = a.d.Crossed(b.d);
    if (across.Modulus() > kParallelSine) {
        // The squared sine comes from the cross product: 1 - cos^2 has no digits left for lines that are almost parallel.
        const double s = (b.p - a.p).Crossed(b.d).Dot(across) / across.SquareModulus();
        const double t = (at(a, s) - b.p).Dot(b.d);
        if (inRange(a, s) && inRange(b, t)) consider(at(a, s), at(b, t));
    }
    // With an end in play (or parallel lines) the shortest way starts or ends at an end of one of the two.
    for (const double e : {a.lo, a.hi})
        if (std::isfinite(e)) consider(at(a, e), at(b, nearestOn(b, at(a, e))));
    for (const double e : {b.lo, b.hi})
        if (std::isfinite(e)) consider(at(a, nearestOn(a, at(b, e))), at(b, e));
    if (!std::isfinite(best.distance)) consider(a.p, at(b, nearestOn(b, a.p)));
    // Two lines without end that are parallel: the one candidate above is as good as any other.
    if (std::isinf(a.lo) && std::isinf(b.lo)) consider(a.p, at(b, nearestOn(b, a.p)));
    return best;
}

Foot pointPlane(const Free& a, const Free& b) {
    const double s = (a.p - b.p).Dot(b.d);
    return {std::abs(s), a.p, a.p - b.d * s};
}

Foot railPlane(const Free& a, const Free& b) {
    const double along = a.d.Dot(b.d);
    if (std::abs(along) > kParallelSine) {
        const double t = -(a.p - b.p).Dot(b.d) / along;
        if (inRange(a, t)) {
            const gp_XYZ crossing = at(a, t);
            return {0.0, crossing, crossing};
        }
    }
    Foot best{kInf, a.p, a.p};
    const auto consider = [&](const gp_XYZ& q) {
        const double s = (q - b.p).Dot(b.d);
        if (std::abs(s) < best.distance) best = {std::abs(s), q, q - b.d * s};
    };
    for (const double e : {a.lo, a.hi})
        if (std::isfinite(e)) consider(at(a, e));
    // A line without end parallel to the plane: any of its points is as near as any other.
    if (!std::isfinite(best.distance)) consider(a.p);
    return best;
}

// The point of the line in which two planes cross that is nearest to q.
gp_XYZ crossingLineNear(const gp_XYZ& p1, const gp_XYZ& n1, const gp_XYZ& p2, const gp_XYZ& n2, const gp_XYZ& q) {
    // By cross products throughout, so it stays exact for planes that are almost parallel.
    const gp_XYZ along = n1.Crossed(n2);
    const double r1 = n1.Dot(p1 - q), r2 = n2.Dot(p2 - q);
    return q + (n2.Crossed(along) * r1 + along.Crossed(n1) * r2) / along.SquareModulus();
}

Foot planePlane(const Free& a, const Free& b) {
    if (a.d.Crossed(b.d).Modulus() > kParallelSine) {
        // They cross: the point of the crossing line nearest to a's own point stands for both.
        const gp_XYZ q = crossingLineNear(a.p, a.d, b.p, b.d, a.p);
        return {0.0, q, q};
    }
    // Side by side: the distance along the normal, from a's point straight onto b.
    Free point;
    point.kind = Free::Kind::Point;
    point.p = a.p;
    return pointPlane(point, b);
}

int rank(const Free& f) { return f.kind == Free::Kind::Point ? 0 : f.kind == Free::Kind::Rail ? 1 : 2; }

Foot freeDistance(const Free& a, const Free& b) {
    if (rank(a) > rank(b)) {
        Foot f = freeDistance(b, a);
        std::swap(f.from, f.to);
        return f;
    }
    switch (a.kind) {
    case Free::Kind::Point:
        if (b.kind == Free::Kind::Point) return {(a.p - b.p).Modulus(), a.p, b.p};
        return b.kind == Free::Kind::Rail ? pointRail(a, b) : pointPlane(a, b);
    case Free::Kind::Rail:
        return b.kind == Free::Kind::Rail ? railRail(a, b) : railPlane(a, b);
    case Free::Kind::Plane:
        return planePlane(a, b);
    }
    return {kInf, a.p, b.p};
}

bool isFree(const Thing& t) { return t.form == Form::Point || t.form == Form::Line || t.form == Form::Segment || t.form == Form::Plane; }

Free freeOf(const Thing& t) {
    Free f;
    switch (t.form) {
    case Form::Point:
        f.kind = Free::Kind::Point;
        f.p = t.point->XYZ();
        break;
    case Form::Line:
        f.kind = Free::Kind::Rail;
        f.p = *t.lineAt;
        f.d = *t.lineDir;
        break;
    case Form::Segment:
        f.kind = Free::Kind::Rail;
        f.p = t.ends->first;
        f.d = *t.lineDir;
        f.lo = 0.0;
        f.hi = (t.ends->second - t.ends->first).Modulus();
        break;
    default:
        f.kind = Free::Kind::Plane;
        f.p = *t.planeAt;
        f.d = *t.planeNormal;
        break;
    }
    return f;
}

// ------------------------------------------------------------------------------------------------ distance with a shape of the kernel

// A box around the shape: its middle and the distance from the middle to a corner.
std::pair<gp_XYZ, double> reachOf(const TopoDS_Shape& shape) {
    Bnd_Box box;
    BRepBndLib::Add(shape, box, false);
    if (box.IsVoid()) return {gp_XYZ(0, 0, 0), 1.0};
    const gp_Pnt lo = box.CornerMin(), hi = box.CornerMax();
    return {(lo.XYZ() + hi.XYZ()) * 0.5, 0.5 * lo.Distance(hi)};
}

// What the kernel is given for a thing of the application: a point and a segment as they are, a line or a plane as a piece that is long
// enough that the nearest place of the other thing, taken straight onto it, lies on the piece.
TopoDS_Shape standIn(const Thing& t, const std::pair<gp_XYZ, double>& near) {
    switch (t.form) {
    case Form::Line: {
        const double centre = (near.first - *t.lineAt).Dot(*t.lineDir), half = 2.0 * near.second + 1.0;
        return BRepBuilderAPI_MakeEdge(gp_Lin(gp_Pnt(*t.lineAt), gp_Dir(*t.lineDir)), centre - half, centre + half).Edge();
    }
    case Form::Plane: {
        const gp_Pln plane(gp_Pnt(*t.planeAt), gp_Dir(*t.planeNormal));
        const gp_XYZ onPlane = near.first - *t.planeNormal * ((near.first - *t.planeAt).Dot(*t.planeNormal));
        const double u = (onPlane - plane.Location().XYZ()).Dot(plane.XAxis().Direction().XYZ());
        const double v = (onPlane - plane.Location().XYZ()).Dot(plane.YAxis().Direction().XYZ());
        const double half = 2.0 * near.second + 1.0;
        return BRepBuilderAPI_MakeFace(plane, u - half, u + half, v - half, v + half).Face();
    }
    default:
        return t.shape;
    }
}

// The kernel's distance knows the inside of one solid, not of a body of several. Wherever the shapes lie apart by their faces, each
// connected piece of `other` is as a whole inside a solid of `body` or outside all of them, so one of its points decides.
std::optional<gp_XYZ> pointInside(const TopoDS_Shape& other, const Thing& body, const kernel::Interrupt& interrupt, const std::string& what) {
    if (body.form != Form::Body || body.shape.ShapeType() != TopAbs_COMPOUND) return std::nullopt;
    std::vector<gp_Pnt> points;
    const auto addPointOf = [&points](const TopoDS_Shape& piece) {
        const TopExp_Explorer vertex(piece, TopAbs_VERTEX);
        if (vertex.More()) points.push_back(BRep_Tool::Pnt(TopoDS::Vertex(vertex.Current())));
    };
    for (TopExp_Explorer s(other, TopAbs_SOLID); s.More(); s.Next()) addPointOf(s.Current());
    if (points.empty()) addPointOf(other);
    for (TopExp_Explorer s(body.shape, TopAbs_SOLID); s.More(); s.Next()) {
        interrupt.throwIfStopped(what);
        BRepClass3d_SolidClassifier solid(s.Current());
        for (const gp_Pnt& p : points) {
            solid.Perform(p, kTouchMm);
            if (solid.State() == TopAbs_IN) return p.XYZ();
        }
    }
    return std::nullopt;
}

struct PairDistance {
    std::optional<Foot> foot;
    bool failed = false;
};

PairDistance shapeDistance(const Thing& a, const Thing& b, const InspectContext& context) {
    PairDistance out;
    const std::pair<gp_XYZ, double> reachA = a.shape.IsNull() ? std::make_pair(gp_XYZ(0, 0, 0), 1.0) : reachOf(a.shape);
    const std::pair<gp_XYZ, double> reachB = b.shape.IsNull() ? std::make_pair(gp_XYZ(0, 0, 0), 1.0) : reachOf(b.shape);
    const TopoDS_Shape first = standIn(a, reachB), second = standIn(b, reachA);
    try {
        kernel::Interrupt interrupt(context.cancelled());
        BRepExtrema_DistShapeShape extrema(first, second, Extrema_ExtFlag_MIN, Extrema_ExtAlgo_Grad, interrupt.range());
        interrupt.throwIfStopped(context.what());
        if (!extrema.IsDone() || extrema.NbSolution() < 1) {
            out.failed = true;
            return out;
        }
        Foot foot{extrema.Value(), extrema.PointOnShape1(1).XYZ(), extrema.PointOnShape2(1).XYZ()};
        if (foot.distance > kTouchMm) {
            std::optional<gp_XYZ> inside = pointInside(first, b, interrupt, context.what());
            if (!inside) inside = pointInside(second, a, interrupt, context.what());
            if (inside) foot = {0.0, *inside, *inside};
        }
        out.foot = foot;
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        out.failed = true;
    }
    context.stopIfCancelled();
    return out;
}

// ------------------------------------------------------------------------------------------------ angle

struct AngleResult {
    double degrees = 0.0;  // exactly 0 for what is parallel; then there is no place for it
    std::optional<protocol::MeasuredAngle> at;
};

bool isStraight(const Thing& t) { return t.lineDir.has_value(); }
bool isFlat(const Thing& t) { return t.planeNormal.has_value(); }

// The sign that turns `d` to the side of `apex` on which the thing lies (+ when it does not lie on one side, or when it is endless).
gp_XYZ towardsThing(const gp_XYZ& d, const gp_XYZ& apex, const std::optional<gp_XYZ>& place) {
    if (!place) return d;
    return (*place - apex).Dot(d) < -1e-9 ? d * -1.0 : d;
}

// The middle of a thing that has an end (or a face's area centre) to tell the side it lies on; nothing for an endless one.
std::optional<gp_XYZ> sidePlace(const Thing& t) {
    if (t.ends) return (t.ends->first + t.ends->second) * 0.5;
    if (t.form == Form::Face && t.anchor) return t.anchor->XYZ();
    return std::nullopt;
}

// The edges two faces of one body have in common, longest first.
struct SharedEdge {
    TopoDS_Edge edge;
    double length = 0.0;
};
std::vector<SharedEdge> sharedEdges(const Thing& a, const Thing& b) {
    std::vector<SharedEdge> out;
    if (a.form != Form::Face || b.form != Form::Face || a.failed || b.failed || a.isMesh || b.isMesh || a.bodyId != b.bodyId) return out;
    model::detail::ShapeMap first, second;
    TopExp::MapShapes(a.shape, TopAbs_EDGE, first);
    TopExp::MapShapes(b.shape, TopAbs_EDGE, second);
    for (int i = 1; i <= first.Extent(); ++i) {
        if (!second.Contains(first(i))) continue;
        const TopoDS_Edge edge = TopoDS::Edge(first(i));
        if (BRep_Tool::Degenerated(edge)) continue;
        out.push_back({edge, lengthOf(edge)});
    }
    std::sort(out.begin(), out.end(), [](const SharedEdge& x, const SharedEdge& y) { return x.length > y.length; });
    return out;
}

std::optional<AngleResult> angleOf(const Thing& a, const Thing& b, const std::optional<Foot>& foot, const std::vector<SharedEdge>& shared) {
    const bool lineA = isStraight(a), lineB = isStraight(b), flatA = isFlat(a), flatB = isFlat(b);
    if (!((lineA || flatA) && (lineB || flatB))) return std::nullopt;
    AngleResult out;
    protocol::MeasuredAngle arms;
    if (lineA && lineB) {
        const gp_XYZ da = *a.lineDir, db = *b.lineDir;
        const double sine = da.Crossed(db).Modulus();
        if (sine <= kParallelSine) return out;
        out.degrees = std::atan2(sine, std::abs(da.Dot(db))) * kRadToDeg;
        const gp_XYZ apex = foot ? foot->from : *a.lineAt;
        const gp_XYZ armA = towardsThing(da, apex, sidePlace(a));
        gp_XYZ armB = towardsThing(db, apex, sidePlace(b));
        if (armA.Dot(armB) < -1e-12) armB = armB * -1.0;
        arms.apex = toVec(apex);
        arms.a = toVec(armA);
        arms.b = toVec(armB);
    } else if (flatA && flatB) {
        const gp_XYZ na = *a.planeNormal, nb = *b.planeNormal;
        const double sine = na.Crossed(nb).Modulus();
        if (sine <= kParallelSine) return out;
        out.degrees = std::atan2(sine, std::abs(na.Dot(nb))) * kRadToDeg;
        const gp_XYZ along = *unitOf(na.Crossed(nb));
        const gp_XYZ pa = a.planeAt ? *a.planeAt : a.anchor->XYZ(), pb = b.planeAt ? *b.planeAt : b.anchor->XYZ();
        gp_XYZ apex;
        // Where the two faces meet in an edge the angle sits on that edge, else on the crossing line next to the two things.
        const SharedEdge* straight = nullptr;
        for (const SharedEdge& e : shared) {
            if (BRepAdaptor_Curve(e.edge).GetType() == GeomAbs_Line) {
                straight = &e;
                break;
            }
        }
        if (straight) {
            const TopoDS_Vertex v0 = TopExp::FirstVertex(straight->edge, true), v1 = TopExp::LastVertex(straight->edge, true);
            apex = (BRep_Tool::Pnt(v0).XYZ() + BRep_Tool::Pnt(v1).XYZ()) * 0.5;
        } else {
            const gp_XYZ ca = a.anchor ? a.anchor->XYZ() : pa, cb = b.anchor ? b.anchor->XYZ() : pb;
            apex = crossingLineNear(pa, na, pb, nb, (ca + cb) * 0.5);
        }
        const gp_XYZ inA = *unitOf(along.Crossed(na)), inB = *unitOf(along.Crossed(nb));
        const gp_XYZ armA = towardsThing(inA, apex, a.anchor ? std::optional<gp_XYZ>(a.anchor->XYZ()) : std::nullopt);
        gp_XYZ armB = towardsThing(inB, apex, b.anchor ? std::optional<gp_XYZ>(b.anchor->XYZ()) : std::nullopt);
        if (armA.Dot(armB) < -1e-12) armB = armB * -1.0;
        arms.apex = toVec(apex);
        arms.a = toVec(armA);
        arms.b = toVec(armB);
    } else {
        // A straight thing against a flat one.
        const Thing& line = lineA ? a : b;
        const Thing& plane = lineA ? b : a;
        const gp_XYZ d = *line.lineDir, n = *plane.planeNormal;
        const double sine = std::abs(d.Dot(n));
        if (sine <= kParallelSine) return out;
        out.degrees = std::atan2(sine, d.Crossed(n).Modulus()) * kRadToDeg;
        const gp_XYZ pp = plane.planeAt ? *plane.planeAt : plane.anchor->XYZ();
        const double t = (pp - *line.lineAt).Dot(n) / d.Dot(n);
        const gp_XYZ apex = *line.lineAt + d * t;
        const gp_XYZ armLine = towardsThing(d, apex, sidePlace(line));
        const std::optional<gp_XYZ> projected = unitOf(armLine - n * armLine.Dot(n));
        const gp_XYZ armPlane = projected ? *projected : anyPerpendicular(n);
        arms.apex = toVec(apex);
        arms.a = toVec(lineA ? armLine : armPlane);
        arms.b = toVec(lineA ? armPlane : armLine);
    }
    out.at = arms;
    return out;
}

// ------------------------------------------------------------------------------------------------ distance of centres

std::optional<double> centreDistance(const Thing& a, const Thing& b) {
    if (!a.centre || !b.centre) return std::nullopt;
    const bool axisA = a.axisIsCentre && a.axis, axisB = b.axisIsCentre && b.axis;
    if (axisA && axisB) {
        // Two axes: their distance when they run side by side; two that are not parallel have no one distance of centres.
        const gp_XYZ da = a.axis->Direction().XYZ(), db = b.axis->Direction().XYZ();
        if (da.Crossed(db).Modulus() > kParallelSine) return std::nullopt;
        const gp_XYZ w = b.axis->Location().XYZ() - a.axis->Location().XYZ();
        return w.Crossed(da).Modulus();
    }
    if (axisA || axisB) {
        // An axis and a point: the distance of the point from the axis.
        const Thing& ax = axisA ? a : b;
        const Thing& pt = axisA ? b : a;
        const gp_XYZ w = pt.centre->XYZ() - ax.axis->Location().XYZ();
        return w.Crossed(ax.axis->Direction().XYZ()).Modulus();
    }
    return a.centre->Distance(*b.centre);
}

// ------------------------------------------------------------------------------------------------ the pair

protocol::MeasuredPair pairOf(const Thing& a, const Thing& b, const InspectContext& context) {
    protocol::MeasuredPair pair;
    if (a.isMesh || b.isMesh) {
        pair.problem = model::detail::problem(protocol::problem::kReferenceUnsuitable,
                                              "Measure: a mesh body has no exact faces or edges, so its distance to another item is not measured.", {});
        return pair;
    }
    std::optional<Foot> foot;
    if (isFree(a) && isFree(b)) {
        foot = freeDistance(freeOf(a), freeOf(b));
    } else {
        const PairDistance found = shapeDistance(a, b, context);
        foot = found.foot;
        if (found.failed) pair.problem = model::detail::problem(protocol::problem::kKernelFailed, "Measure: the kernel found no shortest distance between the two items.", {});
    }
    if (foot) {
        pair.distance = foot->distance;
        pair.from = toVec(foot->from);
        pair.to = toVec(foot->to);
    }
    context.stopIfCancelled();
    const std::vector<SharedEdge> shared = sharedEdges(a, b);
    if (!shared.empty()) {
        double sum = 0.0;
        for (const SharedEdge& e : shared) sum += e.length;
        pair.sharedEdgeLength = sum;
    }
    if (const std::optional<AngleResult> angle = angleOf(a, b, foot, shared)) {
        pair.angleDeg = angle->degrees;
        pair.angleAt = angle->at;
    }
    pair.centerDistance = centreDistance(a, b);
    return pair;
}

} // namespace

model::Answer<protocol::MeasureResult> measure(const protocol::InspectMeasureCommand& command, const InspectContext& context) {
    const auto started = std::chrono::steady_clock::now();
    model::Answer<protocol::MeasureResult> answer;
    protocol::MeasureResult& out = answer.message;
    out.revision = context.revision();
    const auto isPart = [](const protocol::MeasureRef& ref) {
        return std::holds_alternative<protocol::MeasureBodyRef>(ref) || std::holds_alternative<protocol::BodyFaceGeomRef>(ref) ||
               std::holds_alternative<protocol::BodyEdgeGeomRef>(ref) || std::holds_alternative<protocol::BodyVertexGeomRef>(ref);
    };
    if (command.aAt && !isPart(command.a)) throw EngineError(protocol::err::kBadMessage, "inspect.measure: aAt says where a body lies, and a is none.");
    if (command.bAt && (!command.b || !isPart(*command.b))) throw EngineError(protocol::err::kBadMessage, "inspect.measure: bAt says where a body lies, and b is none.");
    const protocol::OccurrencePlace unmoved{{0.0, 0.0, 0.0}, {0.0, 0.0, 0.0, 1.0}};
    const std::vector<TopLoc_Location> at = model::locationsOf(std::vector{command.aAt.value_or(unmoved), command.bAt.value_or(unmoved)}, 2, "inspect.measure");
    Thing a = resolveThing(command.a, context, "a");
    placeAt(a, at[0]);
    context.stopIfCancelled();
    out.a = a.item;
    if (command.b) {
        Thing b = resolveThing(*command.b, context, "b");
        placeAt(b, at[1]);
        context.stopIfCancelled();
        out.b = b.item;
        if (!a.failed && !b.failed) out.pair = pairOf(a, b, context);
    }
    out.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    return answer;
}

} // namespace hc::inspect
