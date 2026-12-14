#include "features/geom_ref.hpp"

#include "features/construction_data.hpp"
#include "features/curve3d_data.hpp"
#include "features/problem_reason.hpp"
#include "features/sketch.hpp"
#include "features/sketch_input.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "model/shape_tools.hpp"
#include "model/sketch_plane.hpp"
#include "naming/edge_direction.hpp"
#include "naming/face_direction.hpp"
#include "naming/resolve.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRep_Tool.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_BezierCurve.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Ax3.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <variant>

namespace hc::features {

namespace {

using model::Vec3d;

gp_Pnt toPnt(Vec3d v) { return gp_Pnt(v.x, v.y, v.z); }

// The stored sketch step of the document with this id, or null.
const protocol::SketchFeature* sketchStepOf(const protocol::HalfCubeDocument& doc, const std::string& id) {
    for (const protocol::Feature& f : doc.timeline)
        if (const auto* s = std::get_if<protocol::SketchFeature>(&f); s && s->id == id) return s;
    return nullptr;
}

template <class List>
bool listHas(const List& list, const std::string& id) {
    return std::any_of(list.begin(), list.end(), [&](const auto& e) { return e.id == id; });
}
template <class List>
bool listHas(const std::optional<List>& list, const std::string& id) {
    return list && listHas(*list, id);
}

std::string point3(const gp_Pnt& p) { return exactNumber(p.X()) + " " + exactNumber(p.Y()) + " " + exactNumber(p.Z()); }
std::string dir3(const gp_Dir& d) { return exactNumber(d.X()) + " " + exactNumber(d.Y()) + " " + exactNumber(d.Z()); }

// The key text of a found reference, from the geometry it resolved to.
void keyFound(ResolvedGeom& r) {
    if (r.plane) r.key = "plane " + point3(r.plane->Location()) + " " + dir3(r.plane->Axis().Direction()) + " " + dir3(r.plane->XAxis().Direction());
    else if (r.axis) r.key = "axis " + point3(r.axis->Location()) + " " + dir3(r.axis->Direction());
    else if (r.point) r.key = "point " + point3(*r.point);
}

ResolvedGeom failedWith(protocol::Problem p) {
    ResolvedGeom r;
    r.key = "unresolved " + protocol::toJsonValue(p).dump();
    r.problem = std::move(p);
    return r;
}

} // namespace

protocol::Problem partProblem(const char* code, const std::string& message, const GeomSite& site, naming::RefKind kind, const std::string& body,
                              const std::string& name) {
    protocol::Problem p = makeProblem(code, message, {body, name});
    protocol::ReferenceIssue issue;
    issue.step = site.step;
    issue.field = site.field;
    issue.kind = naming::kindWord(kind);
    issue.body = body;
    issue.name = name;
    p.reference = std::move(issue);
    return p;
}

std::optional<protocol::Problem> setOnlyReference(const naming::Resolution& found, const naming::ReferenceSite& site, const StepContext& ctx) {
    if (found.status == naming::Resolution::Status::Lost || site.kind != naming::RefKind::Face) return std::nullopt;
    const std::string& name = site.name;
    if (name.find('@') != std::string::npos) return std::nullopt;
    const std::string step = stepOfName(name);
    if (step.empty() || name.size() <= step.size() + 1) return std::nullopt;
    // The role: the rest after "<step>:", without trailing piece numbers (#1, #1#2 ...).
    std::string role = name.substr(step.size() + 1);
    for (;;) {
        const std::size_t hash = role.find_last_of('#');
        if (hash == std::string::npos || hash + 1 == role.size() || role.find_first_not_of("0123456789", hash + 1) != std::string::npos) break;
        role.erase(hash);
    }
    const auto record = ctx.step(step);
    if (!record || !record->data || !record->data->setOnlyRole(role)) return std::nullopt;
    auto p = makeProblem(protocol::problem::kReferenceUnsuitable,
                         site.what + ": the face " + name + " of body " + site.body + " belongs to the role " + role + " of step " + step +
                             ", whose faces come in pieces that change in number with that step's values; it can be referred to only as a set, not as one face. " +
                             site.action,
                         {site.body, name});
    protocol::ReferenceIssue issue;
    issue.step = site.step;
    issue.field = site.field;
    issue.kind = naming::kindWord(site.kind);
    issue.body = site.body;
    issue.name = name;
    p.reference = std::move(issue);
    return p;
}

namespace {

// A named part of a body by its stored name at this point of the rebuild: the part, or the problem why not.
struct FoundPart {
    const model::BodyShape* shape = nullptr;
    const model::Named* part = nullptr;
    std::optional<protocol::Problem> problem;
};

FoundPart findPart(const std::string& body, const std::string& name, naming::RefKind kind, const StepContext& ctx, const GeomSite& site, const char* noun) {
    FoundPart out;
    const auto state = ctx.body(body);
    if (!state) {
        out.problem = missingBodyProblem(ctx, body, site.what);
        return out;
    }
    const std::vector<model::Named>& parts = kind == naming::RefKind::Face   ? state->shape.faces
                                             : kind == naming::RefKind::Edge ? state->shape.edges
                                                                             : state->shape.vertices;
    const naming::Resolution found = naming::NameIndex(parts).resolve(name, naming::RefUse::Single);
    if (auto unsuitable = setOnlyReference(found, {site.what, site.step, site.field, kind, body, name, std::string("Choose the ") + noun + " again."}, ctx)) {
        out.problem = std::move(unsuitable);
        return out;
    }
    if (const model::Named* part = found.part()) {
        out.shape = &state->shape;
        out.part = part;
        return out;
    }
    const std::string madeBy = stepOfName(name);
    if (found.status == naming::Resolution::Status::Lost && ctx.failed(madeBy)) {
        out.problem = makeProblem(protocol::problem::kUpstreamFailed,
                                  site.what + " refers to the " + noun + " " + name + ", which step " + madeBy + " makes; that step failed.", {madeBy});
        return out;
    }
    out.problem = naming::referenceProblem(found, {site.what, site.step, site.field, kind, body, name, std::string("Choose the ") + noun + " again."});
    return out;
}

// The centre of a face that is a sphere or a torus, or nothing.
std::optional<gp_Pnt> faceCentre(const TopoDS_Face& face) {
    const BRepAdaptor_Surface s(face, true);
    switch (s.GetType()) {
    case GeomAbs_Sphere: return s.Sphere().Location();
    case GeomAbs_Torus: return s.Torus().Location();
    default: return std::nullopt;
    }
}

ResolvedGeom resolveFace(const protocol::BodyFaceGeomRef& r, GeomWant want, const StepContext& ctx, const GeomSite& site) {
    FoundPart found = findPart(r.face.body, r.face.face, naming::RefKind::Face, ctx, site, "face");
    if (found.problem) return failedWith(std::move(*found.problem));
    ResolvedGeom out;
    if (want == GeomWant::Point) {
        const auto centre = faceCentre(model::detail::faceInSolid(*found.shape, *found.part));
        if (!centre)
            return failedWith(partProblem(protocol::problem::kReferenceUnsuitable,
                                          site.what + ": the face " + r.face.face + " of body " + r.face.body +
                                              " is no sphere or torus, so it has no centre for " + site.field + ".",
                                          site, naming::RefKind::Face, r.face.body, r.face.face));
        out.point = *centre;
    } else if (want == GeomWant::Plane) {
        const auto placement = model::planeAndNormalOf(*found.shape, *found.part);
        if (!placement)
            return failedWith(partProblem(protocol::problem::kFaceNotPlanar,
                                          site.what + ": the face " + r.face.face + " of body " + r.face.body + " is not planar; " + site.field +
                                              " needs a plane.",
                                          site, naming::RefKind::Face, r.face.body, r.face.face));
        out.plane = gp_Pln(toPnt(placement->point), gp_Dir(placement->normal.x, placement->normal.y, placement->normal.z));
    } else {
        const auto axis = naming::directedAxis(*found.part);
        if (!axis)
            return failedWith(partProblem(protocol::problem::kReferenceUnsuitable,
                                          site.what + ": the face " + r.face.face + " of body " + r.face.body +
                                              " is no cylinder, cone, torus or surface of revolution, so it has no axis for " + site.field + ".",
                                          site, naming::RefKind::Face, r.face.body, r.face.face));
        out.axis = *axis;
    }
    keyFound(out);
    return out;
}


ResolvedGeom resolveEdge(const protocol::BodyEdgeGeomRef& r, GeomWant want, const StepContext& ctx, const GeomSite& site) {
    FoundPart found = findPart(r.edge.body, r.edge.edge, naming::RefKind::Edge, ctx, site, "edge");
    if (found.problem) return failedWith(std::move(*found.problem));
    const TopoDS_Edge edge = naming::directed(*found.part);
    const BRepAdaptor_Curve curve(edge);
    ResolvedGeom out;
    if (want == GeomWant::Axis) {
        const TopoDS_Vertex v0 = TopExp::FirstVertex(edge, true), v1 = TopExp::LastVertex(edge, true);
        if (curve.GetType() != GeomAbs_Line || v0.IsNull() || v1.IsNull())
            return failedWith(partProblem(protocol::problem::kReferenceUnsuitable,
                                          site.what + ": the edge " + r.edge.edge + " of body " + r.edge.body + " is not straight, so it is no axis for " +
                                              site.field + ".",
                                          site, naming::RefKind::Edge, r.edge.body, r.edge.edge));
        const gp_Pnt a = BRep_Tool::Pnt(v0), b = BRep_Tool::Pnt(v1);
        // Along the edge in the direction it runs; a straight edge always has length.
        out.axis = gp_Ax1(a, gp_Dir(gp_Vec(a, b)));
    } else {
        if (curve.GetType() != GeomAbs_Circle)
            return failedWith(partProblem(protocol::problem::kReferenceUnsuitable,
                                          site.what + ": the edge " + r.edge.edge + " of body " + r.edge.body + " is not circular, so it has no centre for " +
                                              site.field + ".",
                                          site, naming::RefKind::Edge, r.edge.body, r.edge.edge));
        out.point = curve.Circle().Location();
    }
    keyFound(out);
    return out;
}

ResolvedGeom resolveVertex(const protocol::BodyVertexGeomRef& r, const StepContext& ctx, const GeomSite& site) {
    FoundPart found = findPart(r.vertex.body, r.vertex.vertex, naming::RefKind::Vertex, ctx, site, "vertex");
    if (found.problem) return failedWith(std::move(*found.problem));
    ResolvedGeom out;
    out.point = BRep_Tool::Pnt(TopoDS::Vertex(found.part->shape));
    keyFound(out);
    return out;
}

// The solved sketch a sketch reference reads, or the problem of a sketch that failed.
const SketchStepData* solvedSketch(const std::string& sketch, const StepContext& ctx, const GeomSite& site, std::optional<protocol::Problem>& problem) {
    const SketchStepData* data = ctx.data<SketchStepData>(sketch);
    if (!data) {
        if (ctx.failed(sketch)) {
            problem = makeProblem(protocol::problem::kUpstreamFailed, site.what + " needs sketch " + sketch + ", which failed.", {sketch});
            return nullptr;
        }
        throw EngineError(protocol::err::kInternal, site.what + ": its sketch " + sketch + " was not built before it.");
    }
    if (!data->usable) {
        problem = makeProblem(protocol::problem::kUpstreamFailed, site.what + " needs sketch " + sketch + ", which failed.", {sketch});
        return nullptr;
    }
    return data;
}

Vec3d sketchPointAt(const SketchStepData& data, const std::string& id, const GeomSite& site) {
    const sketch::Point* p = data.solved.point(id);
    if (!p) throw EngineError(protocol::err::kInternal, site.what + ": the solved sketch has no point " + id + ".");
    return data.frame.at(p->x, p->y);
}

ResolvedGeom resolveSketchCurve(const protocol::SketchCurveGeomRef& r, GeomWant want, const StepContext& ctx, const GeomSite& site) {
    std::optional<protocol::Problem> problem;
    const SketchStepData* data = solvedSketch(r.sketch, ctx, site, problem);
    if (!data) return failedWith(std::move(*problem));
    const sketch::Sketch& s = data->solved;
    ResolvedGeom out;
    if (want == GeomWant::Axis) {
        const sketch::Line* l = s.line(r.curve);
        if (!l) throw EngineError(protocol::err::kInternal, site.what + ": the solved sketch " + r.sketch + " has no line " + r.curve + ".");
        const Vec3d a = sketchPointAt(*data, l->p1, site), b = sketchPointAt(*data, l->p2, site);
        const gp_Vec along(toPnt(a), toPnt(b));
        if (along.Magnitude() <= 1e-12)
            return failedWith(makeProblem(protocol::problem::kReferenceUnsuitable,
                                          site.what + ": the line " + r.curve + " of sketch " + r.sketch + " has no length, so it is no axis for " + site.field + ".",
                                          {r.sketch, r.curve}));
        out.axis = gp_Ax1(toPnt(a), gp_Dir(along));
    } else {
        std::string centre;
        if (const auto* c = s.circle(r.curve)) centre = c->center;
        else if (const auto* a = s.arc(r.curve)) centre = a->center;
        else if (const auto* e = s.ellipse(r.curve)) centre = e->center;
        else if (const auto* ea = s.ellipseArc(r.curve)) centre = ea->center;
        else throw EngineError(protocol::err::kInternal, site.what + ": the solved sketch " + r.sketch + " has no curve with a centre " + r.curve + ".");
        out.point = toPnt(sketchPointAt(*data, centre, site));
    }
    keyFound(out);
    return out;
}

ResolvedGeom resolveSketchPoint(const protocol::SketchPointGeomRef& r, const StepContext& ctx, const GeomSite& site) {
    std::optional<protocol::Problem> problem;
    const SketchStepData* data = solvedSketch(r.sketch, ctx, site, problem);
    if (!data) return failedWith(std::move(*problem));
    ResolvedGeom out;
    out.point = toPnt(sketchPointAt(*data, r.point, site));
    keyFound(out);
    return out;
}

// A part of an earlier coordinate system step, as it published it in this rebuild.
ResolvedGeom resolveCoordinateSystem(const protocol::CoordinateSystemGeomRef& r, GeomWant want, const StepContext& ctx, const GeomSite& site) {
    const auto* data = ctx.data<CoordinateSystemStepData>(r.step);
    if (!data) {
        if (ctx.failed(r.step))
            return failedWith(makeProblem(protocol::problem::kUpstreamFailed, site.what + " needs coordinate system " + r.step + ", which failed.", {r.step}));
        throw EngineError(protocol::err::kInternal, site.what + ": its coordinate system " + r.step + " was not built before it.");
    }
    if (coordinateSystemPartWant(r.part) != want)
        throw EngineError(protocol::err::kInternal, site.what + ": the part " + r.part + " of coordinate system " + r.step + " is not " + wantWord(want) + ".");
    ResolvedGeom out;
    const ConstructionStepData part = coordinateSystemPart(data->axes, r.part);
    const gp_Pnt o = toPnt(part.origin);
    if (want == GeomWant::Point) {
        out.point = o;
    } else if (want == GeomWant::Axis) {
        out.axis = gp_Ax1(o, gp_Dir(part.direction.x, part.direction.y, part.direction.z));
    } else {
        // The plane with the frame a sketch on it gets, so its x direction is the frame's u.
        const model::Frame f = coordinateSystemFrame(data->axes, r.part);
        out.plane = gp_Pln(gp_Ax3(o, gp_Dir(f.normal.x, f.normal.y, f.normal.z), gp_Dir(f.u.x, f.u.y, f.u.z)));
    }
    keyFound(out);
    return out;
}

ResolvedGeom resolveConstruction(const protocol::ConstructionGeomRef& r, GeomWant want, const StepContext& ctx, const GeomSite& site) {
    const auto* data = ctx.data<ConstructionStepData>(r.step);
    if (!data) {
        if (ctx.failed(r.step))
            return failedWith(makeProblem(protocol::problem::kUpstreamFailed, site.what + " needs construction step " + r.step + ", which failed.", {r.step}));
        throw EngineError(protocol::err::kInternal, site.what + ": its construction step " + r.step + " was not built before it.");
    }
    const DatumKind expected = want == GeomWant::Plane ? DatumKind::Plane : want == GeomWant::Axis ? DatumKind::Axis : DatumKind::Point;
    if (data->kind != expected)
        throw EngineError(protocol::err::kInternal, site.what + ": the construction step " + r.step + " made something else than " + wantWord(want) + ".");
    ResolvedGeom out;
    const gp_Pnt o = toPnt(data->origin);
    if (want == GeomWant::Point) out.point = o;
    else {
        const gp_Dir d(data->direction.x, data->direction.y, data->direction.z);
        if (want == GeomWant::Plane) out.plane = gp_Pln(o, d);
        else out.axis = gp_Ax1(o, d);
    }
    keyFound(out);
    return out;
}

} // namespace

GeomWant coordinateSystemPartWant(const std::string& part) {
    switch (coordinateSystemPartKind(part)) {
    case DatumKind::Plane: return GeomWant::Plane;
    case DatumKind::Axis: return GeomWant::Axis;
    case DatumKind::Point: return GeomWant::Point;
    }
    return GeomWant::Point;
}

const char* wantWord(GeomWant want) {
    switch (want) {
    case GeomWant::Plane: return "a plane";
    case GeomWant::Axis: return "an axis";
    case GeomWant::Point: return "a point";
    case GeomWant::Curve: return "a curve";
    }
    return "a point";
}

void checkGeomRef(const protocol::GeomRef& ref, GeomWant want, const DocumentScan& scan, const std::string& where, const std::string& step,
                  bool allowProjected) {
    const std::string at = where + " (" + step + ")";
    const auto wrongKind = [&](const char* kind) {
        scan.bad(at + " is " + kind + ", which is never " + wantWord(want) + "; this field needs " + wantWord(want) + ".");
    };
    const auto needBody = [&](const std::string& body, const std::string& name, const char* field) {
        if (!scan.created(body)) scan.bad(at + " names the body \"" + body + "\", which no earlier step of the timeline creates.");
        if (name.empty()) scan.bad(at + "." + field + " is empty; a reference to a part of a body names it.");
    };
    const auto needSketch = [&](const std::string& sketch) -> const protocol::SketchFeature& {
        const protocol::SketchFeature* s = scan.earlierStep(sketch, "sketch") ? sketchStepOf(scan.document(), sketch) : nullptr;
        if (!s) scan.bad(at + " refers to \"" + sketch + "\", which is no sketch earlier in the timeline.");
        return *s;
    };
    std::visit(
        [&](const auto& r) {
            using R = std::decay_t<decltype(r)>;
            if constexpr (std::is_same_v<R, protocol::OriginPlaneRef>) {
                if (want != GeomWant::Plane) wrongKind("an origin plane");
            } else if constexpr (std::is_same_v<R, protocol::OriginAxisRef>) {
                if (want != GeomWant::Axis) wrongKind("an origin axis");
            } else if constexpr (std::is_same_v<R, protocol::OriginPointRef>) {
                if (want != GeomWant::Point) wrongKind("the origin point");
            } else if constexpr (std::is_same_v<R, protocol::ConstructionGeomRef>) {
                if (want == GeomWant::Curve) wrongKind("a construction step");
                const DatumKind kind = want == GeomWant::Plane ? DatumKind::Plane : want == GeomWant::Axis ? DatumKind::Axis : DatumKind::Point;
                if (!scan.earlierStep(r.step, constructionStepType(kind)))
                    scan.bad(at + " refers to \"" + r.step + "\", which is no " + constructionStepType(kind) + " step earlier in the timeline; this field needs " +
                             wantWord(want) + ".");
            } else if constexpr (std::is_same_v<R, protocol::BodyFaceGeomRef>) {
                // As a point a face gives the centre of a sphere or torus; whether it is one is the rebuild's answer.
                if (want == GeomWant::Curve) wrongKind("a body face");
                needBody(r.face.body, r.face.face, "face.face");
            } else if constexpr (std::is_same_v<R, protocol::BodyEdgeGeomRef>) {
                if (want == GeomWant::Plane) wrongKind("a body edge");
                needBody(r.edge.body, r.edge.edge, "edge.edge");
            } else if constexpr (std::is_same_v<R, protocol::BodyVertexGeomRef>) {
                if (want != GeomWant::Point) wrongKind("a body vertex");
                needBody(r.vertex.body, r.vertex.vertex, "vertex.vertex");
            } else if constexpr (std::is_same_v<R, protocol::SketchCurveGeomRef>) {
                if (want == GeomWant::Plane) wrongKind("a sketch curve");
                const protocol::SketchData& sd = needSketch(r.sketch).sketch;
                if (want == GeomWant::Axis && !listHas(sd.lines, r.curve))
                    scan.bad(at + " names \"" + r.curve + "\", which is no line of sketch " + r.sketch + "; only a line is an axis.");
                if (want == GeomWant::Curve && allowProjected && sketch::isReserved(r.curve)) return;
                if (want == GeomWant::Curve && !listHas(sd.lines, r.curve) && !listHas(sd.circles, r.curve) && !listHas(sd.arcs, r.curve) &&
                    !listHas(sd.ellipses, r.curve) && !listHas(sd.ellipseArcs, r.curve) && !listHas(sd.splines, r.curve) && !listHas(sd.conics, r.curve))
                    scan.bad(at + " names \"" + r.curve + "\", which is no line, circle, arc, ellipse, ellipse arc, spline or conic of sketch " + r.sketch + ".");
                if (want == GeomWant::Point && !listHas(sd.circles, r.curve) && !listHas(sd.arcs, r.curve) && !listHas(sd.ellipses, r.curve) &&
                    !listHas(sd.ellipseArcs, r.curve))
                    scan.bad(at + " names \"" + r.curve + "\", which is no circle, arc, ellipse or ellipse arc of sketch " + r.sketch +
                             "; only their centres are points.");
            } else if constexpr (std::is_same_v<R, protocol::SketchPointGeomRef>) {
                if (want != GeomWant::Point) wrongKind("a sketch point");
                if (!listHas(needSketch(r.sketch).sketch.points, r.point)) scan.bad(at + " names \"" + r.point + "\", which is no point of sketch " + r.sketch + ".");
            } else if constexpr (std::is_same_v<R, protocol::Curve3dGeomRef>) {
                if (want != GeomWant::Curve) wrongKind("a 3D curve");
                if (!scan.earlierStep(r.step, kCurve3dStepType))
                    scan.bad(at + " refers to \"" + r.step + "\", which is no curve3d step earlier in the timeline.");
            } else {
                static_assert(std::is_same_v<R, protocol::CoordinateSystemGeomRef>, "a GeomRef variant without a check");
                if (want == GeomWant::Curve) wrongKind("a part of a coordinate system");
                if (!scan.earlierStep(r.step, kCoordinateSystemStepType))
                    scan.bad(at + " refers to \"" + r.step + "\", which is no coordinateSystem step earlier in the timeline.");
                const GeomWant part = coordinateSystemPartWant(r.part);
                if (part != want)
                    scan.bad(at + " names the part " + r.part + " of a coordinate system, which is " + wantWord(part) + "; this field needs " + wantWord(want) + ".");
            }
        },
        ref);
}

std::vector<std::string> geomNeeds(const protocol::GeomRef& ref, const StepContext& ctx) {
    return std::visit(
        [&](const auto& r) -> std::vector<std::string> {
            using R = std::decay_t<decltype(r)>;
            if constexpr (std::is_same_v<R, protocol::ConstructionGeomRef> || std::is_same_v<R, protocol::CoordinateSystemGeomRef> ||
                          std::is_same_v<R, protocol::Curve3dGeomRef>)
                return {r.step};
            else if constexpr (std::is_same_v<R, protocol::BodyFaceGeomRef>) return {ctx.creatorOf(r.face.body), stepOfName(r.face.face)};
            else if constexpr (std::is_same_v<R, protocol::BodyEdgeGeomRef>) return {ctx.creatorOf(r.edge.body), stepOfName(r.edge.edge)};
            else if constexpr (std::is_same_v<R, protocol::BodyVertexGeomRef>) return {ctx.creatorOf(r.vertex.body), stepOfName(r.vertex.vertex)};
            else if constexpr (std::is_same_v<R, protocol::SketchCurveGeomRef> || std::is_same_v<R, protocol::SketchPointGeomRef>) return {r.sketch};
            else return {};
        },
        ref);
}

ResolvedGeom resolveGeom(const protocol::GeomRef& ref, GeomWant want, const StepContext& ctx, const GeomSite& site) {
    if (ctx.cancelled() && ctx.cancelled()()) throw EngineError(protocol::err::kCancelled, site.what + " was cancelled.");
    if (want == GeomWant::Curve) throw EngineError(protocol::err::kInternal, site.what + ": " + site.field + " is a curve; curves are not resolved here.");
    try {
        // The origin: checkGeomRef made sure the kind fits what is asked.
        const auto origin = [&](GeomWant is, ResolvedGeom out) {
            if (is != want) throw EngineError(protocol::err::kInternal, site.what + ": " + site.field + " is not " + wantWord(want) + ".");
            keyFound(out);
            return out;
        };
        return std::visit(
            [&](const auto& r) -> ResolvedGeom {
                using R = std::decay_t<decltype(r)>;
                ResolvedGeom out;
                if constexpr (std::is_same_v<R, protocol::OriginPlaneRef>) {
                    const model::Frame f = model::frameOf(r);
                    out.plane = gp_Pln(gp_Ax3(toPnt(f.origin), gp_Dir(f.normal.x, f.normal.y, f.normal.z), gp_Dir(f.u.x, f.u.y, f.u.z)));
                    return origin(GeomWant::Plane, std::move(out));
                } else if constexpr (std::is_same_v<R, protocol::OriginAxisRef>) {
                    out.axis = gp_Ax1(gp_Pnt(0, 0, 0), r.axis == "x" ? gp_Dir(1, 0, 0) : r.axis == "y" ? gp_Dir(0, 1, 0) : gp_Dir(0, 0, 1));
                    return origin(GeomWant::Axis, std::move(out));
                } else if constexpr (std::is_same_v<R, protocol::OriginPointRef>) {
                    out.point = gp_Pnt(0, 0, 0);
                    return origin(GeomWant::Point, std::move(out));
                } else if constexpr (std::is_same_v<R, protocol::ConstructionGeomRef>) {
                    return resolveConstruction(r, want, ctx, site);
                } else if constexpr (std::is_same_v<R, protocol::BodyFaceGeomRef>) {
                    return resolveFace(r, want, ctx, site);
                } else if constexpr (std::is_same_v<R, protocol::BodyEdgeGeomRef>) {
                    return resolveEdge(r, want, ctx, site);
                } else if constexpr (std::is_same_v<R, protocol::BodyVertexGeomRef>) {
                    return resolveVertex(r, ctx, site);
                } else if constexpr (std::is_same_v<R, protocol::SketchCurveGeomRef>) {
                    return resolveSketchCurve(r, want, ctx, site);
                } else if constexpr (std::is_same_v<R, protocol::CoordinateSystemGeomRef>) {
                    return resolveCoordinateSystem(r, want, ctx, site);
                } else if constexpr (std::is_same_v<R, protocol::Curve3dGeomRef>) {
                    // checkGeomRef lets a 3D curve only into a curve field, and curves are not resolved here.
                    throw EngineError(protocol::err::kInternal, site.what + ": " + site.field + " is a 3D curve, which is never " + wantWord(want) + ".");
                } else {
                    static_assert(std::is_same_v<R, protocol::SketchPointGeomRef>, "a GeomRef variant without a resolver");
                    return resolveSketchPoint(r, ctx, site);
                }
            },
            ref);
    } catch (const Standard_Failure&) {
        // Reading a found part never fails for a valid body; if the kernel throws all the same, the step fails by name.
        return failedWith(makeProblem(protocol::problem::kKernelFailed,
                                      site.what + ": the kernel could not read " + site.field + " (" + model::detail::describeFailure() + ")."));
    }
}

// ------------------------------------------------------------------------------------------------ curves, chains and sets of body parts

namespace {

void throwIfCancelled(const StepContext& ctx, const GeomSite& site) {
    if (ctx.cancelled() && ctx.cancelled()()) throw EngineError(protocol::err::kCancelled, site.what + " was cancelled.");
}

std::string unresolvedKey(const protocol::Problem& p) { return "unresolved " + protocol::toJsonValue(p).dump(); }

ResolvedCurve curveFailed(ResolvedCurve out, protocol::Problem p) {
    out.edge.reset();
    out.key = unresolvedKey(p);
    out.problem = std::move(p);
    return out;
}

// "the curve l1 of sketch f1", "the edge f2:lateral:p2 of body b1", for messages.
template <class C>
std::string curveLabel(const C& c) {
    if (!c.curve3d.empty()) return "the piece " + c.name + " of 3D curve " + c.curve3d;
    return c.body.empty() ? "the curve " + c.name + " of sketch " + c.sketch : "the edge " + c.name + " of body " + c.body;
}

// The ends of an edge in the direction it is oriented, and the largest tolerance of its vertices.
struct CurveEnds {
    gp_Pnt start;
    gp_Pnt end;
    double tolerance = 0;
};

std::optional<CurveEnds> endsOf(const TopoDS_Edge& edge) {
    TopoDS_Vertex v0, v1;
    TopExp::Vertices(edge, v0, v1, true);
    if (v0.IsNull() || v1.IsNull()) return std::nullopt;
    return CurveEnds{BRep_Tool::Pnt(v0), BRep_Tool::Pnt(v1), std::max(BRep_Tool::Tolerance(v0), BRep_Tool::Tolerance(v1))};
}

// What a few points of a curve do not fix, as a short hash after a space: the poles, weights and knots of a B-spline or Bezier curve,
// of which a part can move while the points at the quarters stay (only the spans next to a pole follow it), and points all along a
// curve of another kind. Nothing for a line, a circle, an ellipse, a parabola or a hyperbola: the points of curveKey fix those.
std::string shapeKey(const BRepAdaptor_Curve& c) {
    std::string text;
    const auto add = [&](double v) { text += exactNumber(v) + " "; };
    const auto addPoint = [&](const gp_Pnt& p) { text += point3(p) + " "; };
    switch (c.GetType()) {
    case GeomAbs_Line:
    case GeomAbs_Circle:
    case GeomAbs_Ellipse:
    case GeomAbs_Parabola:
    case GeomAbs_Hyperbola: return {};
    case GeomAbs_BSplineCurve: {
        const occ::handle<Geom_BSplineCurve> b = c.BSpline();
        add(b->Degree());
        for (int i = 1; i <= b->NbPoles(); ++i) {
            addPoint(b->Pole(i));
            add(b->Weight(i));
        }
        for (int i = 1; i <= b->NbKnots(); ++i) {
            add(b->Knot(i));
            add(b->Multiplicity(i));
        }
        break;
    }
    case GeomAbs_BezierCurve: {
        const occ::handle<Geom_BezierCurve> b = c.Bezier();
        for (int i = 1; i <= b->NbPoles(); ++i) {
            addPoint(b->Pole(i));
            add(b->Weight(i));
        }
        break;
    }
    default: {
        constexpr int kPoints = 64;
        for (int i = 0; i <= kPoints; ++i) addPoint(c.Value(c.FirstParameter() + (c.LastParameter() - c.FirstParameter()) * i / kPoints));
        break;
    }
    }
    add(c.FirstParameter());
    add(c.LastParameter());
    return " " + shortHash(text);
}

// The curve as exact text: its start, two inner points and its end as the edge is oriented (three distinct points fix a
// circle, so a closed curve is told apart from another one through the same start), and for a free-form curve its shape.
std::string curveKey(const std::string& label, const TopoDS_Edge& edge) {
    const BRepAdaptor_Curve c(edge);
    const double f = c.FirstParameter(), l = c.LastParameter();
    const bool reversed = edge.Orientation() == TopAbs_REVERSED;
    const auto at = [&](double t) { return point3(c.Value(reversed ? l - t * (l - f) : f + t * (l - f))); };
    return "curve " + label + " " + at(0) + " " + at(0.25) + " " + at(0.5) + " " + at(1) + shapeKey(c);
}

ResolvedCurve resolveSketchCurveEdge(const protocol::SketchCurveGeomRef& r, const StepContext& ctx, const GeomSite& site) {
    ResolvedCurve out;
    out.name = r.curve;
    out.sketch = r.sketch;
    std::optional<protocol::Problem> problem;
    const SketchStepData* data = solvedSketch(r.sketch, ctx, site, problem);
    if (!data) return curveFailed(std::move(out), std::move(*problem));
    const std::optional<SketchEdge> edge = sketchCurveEdge(*data, r.curve);
    if (!edge) {
        // The problem first: the order in which call arguments are evaluated is unspecified, and out is moved into one.
        // A projected curve (an id with the '@' of the sketch's fixed geometry) is worked out at every rebuild, so it can be gone: the face or the
        // sketch it came from changed, or the sketch stopped projecting it.
        protocol::Problem p =
            sketch::isReserved(r.curve)
                ? withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                         site.what + ": sketch " + r.sketch + " projects no curve " + r.curve + " any more, so it is no curve for " + site.field + ".", {r.sketch, r.curve}),
                             "projected_curve_gone")
                : withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                         site.what + ": " + curveLabel(out) + " has no length, so it is no curve for " + site.field + ".", {r.sketch, r.curve}),
                             "curve_no_length");
        return curveFailed(std::move(out), std::move(p));
    }
    out.edge = edge->edge;
    return out;
}

ResolvedCurve resolveBodyEdge(const protocol::BodyEdgeGeomRef& r, const StepContext& ctx, const GeomSite& site) {
    ResolvedCurve out;
    out.name = r.edge.edge;
    out.body = r.edge.body;
    FoundPart found = findPart(r.edge.body, r.edge.edge, naming::RefKind::Edge, ctx, site, "edge");
    if (found.problem) return curveFailed(std::move(out), std::move(*found.problem));
    // The direction it keeps under its name, so a single edge as a path runs the same way after a change elsewhere on the body.
    const TopoDS_Edge edge = naming::directed(*found.part);
    if (BRep_Tool::Degenerated(edge) || !endsOf(edge)) {
        protocol::Problem p = withReason(partProblem(protocol::problem::kReferenceUnsuitable,
                                                     site.what + ": " + curveLabel(out) + " has no length, so it is no curve for " + site.field + ".", site,
                                                     naming::RefKind::Edge, r.edge.body, r.edge.edge),
                                         "curve_no_length");
        return curveFailed(std::move(out), std::move(p));
    }
    out.edge = edge;
    return out;
}

// The pieces of an earlier 3D curve, each as a found curve in the curve's order and direction; or the problem of a curve step that
// failed (upstream_failed). The key of each piece holds the curve step's key, so a change before the curve reaches the step that uses it.
std::vector<ResolvedCurve> curve3dPieces(const protocol::Curve3dGeomRef& r, const StepContext& ctx, const GeomSite& site, std::optional<protocol::Problem>& problem,
                                         const Curve3dStepData*& data) {
    data = ctx.data<Curve3dStepData>(r.step);
    if (!data) {
        if (ctx.failed(r.step)) {
            problem = makeProblem(protocol::problem::kUpstreamFailed, site.what + " needs the 3D curve " + r.step + ", which failed.", {r.step});
            return {};
        }
        throw EngineError(protocol::err::kInternal, site.what + ": its 3D curve " + r.step + " was not built before it.");
    }
    const std::optional<StepRecord> record = ctx.step(r.step);
    const std::string stepKey = record ? shortHash(record->key) : std::string("-");
    std::vector<ResolvedCurve> out;
    for (const Curve3dPiece& piece : data->pieces) {
        ResolvedCurve c;
        c.name = piece.name;
        c.curve3d = r.step;
        c.edge = piece.edge;
        c.key = curveKey(r.step + " " + stepKey + " " + piece.name, piece.edge);
        out.push_back(std::move(c));
    }
    return out;
}

ResolvedChain chainFailed(protocol::Problem p) {
    ResolvedChain out;
    out.key = unresolvedKey(p);
    out.problem = std::move(p);
    return out;
}

GeomSite elementSite(const GeomSite& site, std::size_t i) {
    GeomSite out = site;
    out.field = site.field + "[" + std::to_string(i) + "]";
    return out;
}

} // namespace

ResolvedCurve resolveCurve(const protocol::GeomRef& ref, const StepContext& ctx, const GeomSite& site) {
    throwIfCancelled(ctx, site);
    try {
        ResolvedCurve out;
        if (const auto* c3 = std::get_if<protocol::Curve3dGeomRef>(&ref)) {
            std::optional<protocol::Problem> problem;
            const Curve3dStepData* data = nullptr;
            std::vector<ResolvedCurve> pieces = curve3dPieces(*c3, ctx, site, problem, data);
            if (problem) {
                out.curve3d = c3->step;
                return curveFailed(std::move(out), std::move(*problem));
            }
            if (pieces.size() != 1) {
                out.curve3d = c3->step;
                return curveFailed(std::move(out), withReason(makeProblem(protocol::problem::kReferenceUnsuitable,
                                                                          site.what + ": the 3D curve " + c3->step + " has " + std::to_string(pieces.size()) +
                                                                              " pieces, but " + site.field + " needs one curve.",
                                                                          {c3->step}),
                                                              "curve3d_pieces", {{"count", static_cast<double>(pieces.size())}}));
            }
            return std::move(pieces.front());
        }
        if (const auto* s = std::get_if<protocol::SketchCurveGeomRef>(&ref)) out = resolveSketchCurveEdge(*s, ctx, site);
        else if (const auto* e = std::get_if<protocol::BodyEdgeGeomRef>(&ref)) out = resolveBodyEdge(*e, ctx, site);
        else throw EngineError(protocol::err::kInternal, site.what + ": " + site.field + " is no sketch curve, body edge or 3D curve, so it is not a curve.");
        if (out.found()) out.key = curveKey(out.body.empty() ? out.sketch + " " + out.name : out.body + " " + out.name, *out.edge);
        return out;
    } catch (const Standard_Failure&) {
        ResolvedCurve out;
        return curveFailed(std::move(out), makeProblem(protocol::problem::kKernelFailed, site.what + ": the kernel could not read " + site.field + " (" +
                                                                                              model::detail::describeFailure() + ")."));
    }
}

ResolvedCurves resolveCurves(const std::vector<protocol::GeomRef>& refs, const StepContext& ctx, const GeomSite& site) {
    ResolvedCurves out;
    for (std::size_t i = 0; i < refs.size(); ++i) {
        ResolvedCurve c = resolveCurve(refs[i], ctx, elementSite(site, i));
        if (!c.found() && !out.problem) out.problem = c.problem;
        out.key += (i ? "; " : "") + c.key;
        out.curves.push_back(std::move(c));
    }
    return out;
}

ResolvedChain resolveChain(const std::vector<protocol::GeomRef>& refs, const StepContext& ctx, const GeomSite& site) {
    throwIfCancelled(ctx, site);
    const auto unsuitable = [&](const char* reason, const std::string& message, std::vector<std::string> names) {
        return chainFailed(withReason(makeProblem(protocol::problem::kReferenceUnsuitable, site.what + ": " + message, std::move(names)), reason));
    };
    if (refs.empty()) return unsuitable("chain_empty", site.field + " names no curve; it needs at least one.", {});

    std::vector<ResolvedCurve> curves;
    for (std::size_t i = 0; i < refs.size(); ++i) {
        if (const auto* c3 = std::get_if<protocol::Curve3dGeomRef>(&refs[i])) {
            // A 3D curve is one link however many pieces it has: they come in its own order and direction.
            throwIfCancelled(ctx, site);
            std::optional<protocol::Problem> problem;
            const Curve3dStepData* data = nullptr;
            std::vector<ResolvedCurve> pieces;
            try {
                pieces = curve3dPieces(*c3, ctx, elementSite(site, i), problem, data);
            } catch (const Standard_Failure&) {
                return chainFailed(makeProblem(protocol::problem::kKernelFailed, site.what + ": the kernel could not read " + site.field + "[" + std::to_string(i) +
                                                                                     "] (" + model::detail::describeFailure() + ")."));
            }
            if (problem) return chainFailed(std::move(*problem));
            if (data->chains > 1)
                return unsuitable("curve3d_separate",
                                  "the 3D curve " + c3->step + " has " + std::to_string(data->chains) + " separate parts; " + site.field + " needs one connected chain.",
                                  {c3->step});
            if (data->closed && refs.size() > 1)
                return unsuitable("chain_closed_with_others",
                                  "the 3D curve " + c3->step + " is closed; a closed curve is a chain on its own, so " + site.field + " cannot take it together with other curves.",
                                  {c3->step});
            for (ResolvedCurve& c : pieces) curves.push_back(std::move(c));
            continue;
        }
        ResolvedCurve c = resolveCurve(refs[i], ctx, elementSite(site, i));
        if (!c.found()) return chainFailed(std::move(*c.problem));
        curves.push_back(std::move(c));
    }
    const std::size_t n = curves.size();
    try {
        // The same curve twice: by its reference, or two names that found the same edge.
        for (std::size_t i = 0; i < n; ++i)
            for (std::size_t j = i + 1; j < n; ++j)
                if ((curves[i].name == curves[j].name && curves[i].body == curves[j].body && curves[i].sketch == curves[j].sketch && curves[i].curve3d == curves[j].curve3d) ||
                    curves[i].edge->IsSame(*curves[j].edge))
                    return unsuitable("chain_curve_twice", site.field + " names " + curveLabel(curves[j]) + " twice; a chain takes every curve once.", {curves[j].name});

        // Ends meet within the largest vertex tolerance: the same tolerance BRepBuilderAPI_MakeWire joins them with, so a chain
        // that passes these checks is one the kernel can build.
        std::vector<CurveEnds> ends;
        double tolerance = Precision::Confusion();
        for (const ResolvedCurve& c : curves) {
            const std::optional<CurveEnds> e = endsOf(*c.edge);
            if (!e) throw EngineError(protocol::err::kInternal, site.what + ": " + curveLabel(c) + " was resolved without ends.");
            tolerance = std::max(tolerance, e->tolerance);
            ends.push_back(*e);
        }
        const auto meets = [&](const gp_Pnt& a, const gp_Pnt& b) { return a.Distance(b) <= tolerance; };

        ResolvedChain out;
        std::vector<bool> reversed(n, false);
        if (n == 1) {
            out.closed = meets(ends[0].start, ends[0].end);
        } else {
            for (std::size_t i = 0; i < n; ++i)
                if (meets(ends[i].start, ends[i].end))
                    return unsuitable("chain_closed_with_others",
                                      curveLabel(curves[i]) + " is closed; a closed curve is a chain on its own, so " + site.field + " cannot take it together with other curves.",
                                      {curves[i].name});

            // A branch: three or more curve ends at one point. Checked before the order, so the message names the branch
            // instead of a gap behind it.
            for (std::size_t i = 0; i < 2 * n; ++i) {
                const gp_Pnt& p = i % 2 ? ends[i / 2].end : ends[i / 2].start;
                std::vector<std::size_t> at;
                for (std::size_t j = 0; j < 2 * n; ++j)
                    if (meets(p, j % 2 ? ends[j / 2].end : ends[j / 2].start)) at.push_back(j / 2);
                if (at.size() < 3) continue;
                std::vector<std::string> names;
                std::string labels;
                for (std::size_t k = 0; k < n; ++k) {
                    if (std::find(at.begin(), at.end(), k) == at.end()) continue;
                    labels += (names.empty() ? "" : ", ") + curveLabel(curves[k]);
                    names.push_back(curves[k].name);
                }
                return unsuitable("chain_branch", labels + " meet at one point, so " + site.field + " branches there; it needs one chain without branches.",
                                  std::move(names));
            }

            const auto gap = [&](std::size_t before, std::size_t next) {
                return unsuitable("chain_gap",
                                  curveLabel(curves[next]) + " does not continue where " + curveLabel(curves[before]) + " ends; " + site.field +
                                      " needs one connected chain in the order of its curves.",
                                  {curves[before].name, curves[next].name});
            };
            // The first curve runs away from where it meets the second.
            if (meets(ends[0].end, ends[1].start) || meets(ends[0].end, ends[1].end)) reversed[0] = false;
            else if (meets(ends[0].start, ends[1].start) || meets(ends[0].start, ends[1].end)) reversed[0] = true;
            else return gap(0, 1);
            gp_Pnt at = reversed[0] ? ends[0].start : ends[0].end;
            for (std::size_t i = 1; i < n; ++i) {
                if (meets(at, ends[i].start)) {
                    at = ends[i].end;
                } else if (meets(at, ends[i].end)) {
                    reversed[i] = true;
                    at = ends[i].start;
                } else {
                    return gap(i - 1, i);
                }
            }
            out.closed = meets(at, reversed[0] ? ends[0].end : ends[0].start);
        }

        BRepBuilderAPI_MakeWire wire;
        out.key = std::string("chain ") + (out.closed ? "closed" : "open");
        for (std::size_t i = 0; i < n; ++i) {
            ChainCurve c;
            c.name = curves[i].name;
            c.body = curves[i].body;
            c.sketch = curves[i].sketch;
            c.curve3d = curves[i].curve3d;
            c.reversed = reversed[i];
            c.edge = reversed[i] ? TopoDS::Edge(curves[i].edge->Reversed()) : *curves[i].edge;
            wire.Add(c.edge);
            if (!wire.IsDone())
                return unsuitable("chain_join_failed", "the kernel could not join " + curveLabel(c) + " to the chain of " + site.field + ".", {c.name});
            out.key += "; " + curves[i].key + (c.reversed ? " reversed" : "");
            out.curves.push_back(std::move(c));
        }
        out.wire = wire.Wire();
        return out;
    } catch (const Standard_Failure&) {
        return chainFailed(makeProblem(protocol::problem::kKernelFailed,
                                       site.what + ": the kernel could not join the curves of " + site.field + " (" + model::detail::describeFailure() + ")."));
    }
}

namespace {

// findBodyParts and findBodyPart: fieldOf(i) is the field a problem about name i names.
template <class FieldOf>
FoundParts findParts(const std::string& body, const std::vector<std::string>& names, naming::RefKind kind, naming::RefUse use, const StepContext& ctx,
                     const GeomSite& site, const FieldOf& fieldOf) {
    throwIfCancelled(ctx, site);
    FoundParts out;
    const auto state = ctx.body(body);
    if (!state) {
        out.problem = missingBodyProblem(ctx, body, site.what);
        return out;
    }
    const std::vector<model::Named>& parts = kind == naming::RefKind::Face   ? state->shape.faces
                                             : kind == naming::RefKind::Edge ? state->shape.edges
                                                                             : state->shape.vertices;
    const char* noun = naming::kindWord(kind);
    const naming::NameIndex index(parts);
    std::vector<const model::Named*> taken;
    for (std::size_t i = 0; i < names.size(); ++i) {
        const naming::Resolution found = index.resolve(names[i], use);
        if (use == naming::RefUse::Single) {
            if (auto unsuitable = setOnlyReference(found, {site.what, site.step, fieldOf(i), kind, body, names[i], std::string("Choose the ") + noun + " again."}, ctx)) {
                out.problem = std::move(unsuitable);
                return out;
            }
        }
        if (found.found()) {
            for (const model::Named* part : found.parts)
                if (std::find(taken.begin(), taken.end(), part) == taken.end()) taken.push_back(part);
            continue;
        }
        const std::string madeBy = stepOfName(names[i]);
        if (found.status == naming::Resolution::Status::Lost && ctx.failed(madeBy)) {
            out.problem = makeProblem(protocol::problem::kUpstreamFailed,
                                      site.what + " refers to the " + noun + " " + names[i] + ", which step " + madeBy + " makes; that step failed.", {madeBy});
            return out;
        }
        out.problem =
            naming::referenceProblem(found, {site.what, site.step, fieldOf(i), kind, body, names[i], std::string("Choose the ") + noun + " again."});
        return out;
    }
    out.body = &state->shape;
    out.parts = std::move(taken);
    return out;
}

} // namespace

FoundParts findBodyParts(const std::string& body, const std::vector<std::string>& names, naming::RefKind kind, naming::RefUse use,
                         const StepContext& ctx, const GeomSite& site) {
    return findParts(body, names, kind, use, ctx, site, [&](std::size_t i) { return elementSite(site, i).field; });
}

// ------------------------------------------------------------------------------------------------ one named body part

FoundParts findBodyPart(const std::string& body, const std::string& name, naming::RefKind kind, naming::RefUse use, const StepContext& ctx,
                        const GeomSite& site) {
    return findParts(body, {name}, kind, use, ctx, site, [&](std::size_t) { return site.field; });
}

ResolvedPlane resolvePlane(const protocol::PlaneRef& plane, const StepContext& ctx, const GeomSite& site, const std::string& noun) {
    throwIfCancelled(ctx, site);
    ResolvedPlane out;
    const auto fail = [&](protocol::Problem p) {
        out.key = "unresolved\n" + protocol::toJsonValue(p).dump();
        out.problem = std::move(p);
        return std::move(out);
    };
    const auto placed = [&](model::Frame frame) {
        out.frame = frame;
        out.key = "frame\n" + protocol::toJsonValue(model::toProtocol(out.frame)).dump();
        return std::move(out);
    };
    const SketchPlaneKind kind = planeOf(plane);
    if (kind.origin) return placed(model::frameOf(*kind.origin));
    if (kind.construction) {
        const std::string& step = kind.construction->step;
        const auto* datum = ctx.data<ConstructionStepData>(step);
        if (!datum || ctx.failed(step))
            return fail(makeProblem(protocol::problem::kUpstreamFailed, site.what + " stands on the construction plane " + step + ", which failed.", {step}));
        if (datum->kind != DatumKind::Plane) throw EngineError(protocol::err::kInternal, site.what + ": step " + step + " published no plane.");
        if (!kind.up) throw EngineError(protocol::err::kInternal, site.what + ": the construction plane " + step + " is stored without an up direction.");
        return placed(model::faceSketchFrame(datum->origin, datum->direction, *kind.up, out.turned));
    }
    if (kind.coordinateSystem) {
        const std::string& step = kind.coordinateSystem->step;
        const auto* data = ctx.data<CoordinateSystemStepData>(step);
        if (!data || ctx.failed(step))
            return fail(makeProblem(protocol::problem::kUpstreamFailed, site.what + " stands on a plane of the coordinate system " + step + ", which failed.", {step}));
        return placed(coordinateSystemFrame(data->axes, kind.coordinateSystem->part));
    }
    if (!kind.face) throw EngineError(protocol::err::kInternal, site.what + ": " + site.field + " is a kind of plane this engine does not know.");
    const std::string& bodyId = kind.face->face.body;
    const std::string& faceName = kind.face->face.face;
    const auto body = ctx.body(bodyId);
    if (!body) return fail(missingBodyProblem(ctx, bodyId, site.what, "stands on a face of body"));
    // A single reference: the exact name, or the only piece left of it; never another face (naming/resolve.hpp).
    const naming::Resolution found = naming::NameIndex(body->shape.faces).resolve(faceName, naming::RefUse::Single);
    if (auto unsuitable =
            setOnlyReference(found, {site.what, site.step, site.field + ".face", naming::RefKind::Face, bodyId, faceName, "Choose the plane again."}, ctx))
        return fail(std::move(*unsuitable));
    const model::Named* named = found.part();
    if (!named) {
        const std::string madeBy = stepOfName(faceName);
        if (found.status == naming::Resolution::Status::Lost && ctx.failed(madeBy))
            return fail(makeProblem(protocol::problem::kUpstreamFailed,
                                    site.what + " stands on the face " + faceName + ", which step " + madeBy + " makes; that step failed.", {madeBy}));
        auto problem =
            naming::referenceProblem(found, {site.what, site.step, site.field + ".face", naming::RefKind::Face, bodyId, faceName, "Choose the plane again."});
        if (!problem) throw EngineError(protocol::err::kInternal, site.what + ": the face " + faceName + " was neither found nor reported.");
        return fail(std::move(*problem));
    }
    const auto placement = model::planeAndNormalOf(body->shape, *named);
    if (!placement)
        return fail(makeProblem(protocol::problem::kFaceNotPlanar,
                                site.what + ": the face " + faceName + " of body " + bodyId + " is not planar; " + noun + " stands on a plane or a planar face.",
                                {bodyId, faceName}));
    const auto& up = kind.face->up;
    return placed(model::faceSketchFrame(placement->point, placement->normal, {up.x, up.y, up.z}, out.turned));
}

} // namespace hc::features
