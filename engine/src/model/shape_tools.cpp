#include "model/shape_tools.hpp"

#include "core/errors.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBndLib.hxx>
#include <BRepClass_FaceClassifier.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepTools.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <ElSLib.hxx>
#include <GProp_GProps.hxx>
#include <Geom2d_Curve.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopoDS_Compound.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec2d.hxx>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <set>
#include <sstream>
#include <tuple>
#include <vector>

namespace hc::model {

namespace {

constexpr double kMaxExtent = static_cast<double>(protocol::kMaxModelExtentMm);
// Slack of the extent check of a built shape: its bounding box is computed numerically, and a body that ends exactly at
// the limit (a 500 m profile extruded 500 m) must pass.
constexpr double kExtentSlackMm = 1e-3;

} // namespace

namespace detail {

gp_Pnt pnt(Vec3d v) { return gp_Pnt(v.x, v.y, v.z); }
gp_Dir dir(Vec3d v) { return gp_Dir(v.x, v.y, v.z); }

protocol::Problem problem(const char* code, const std::string& message, std::vector<std::string> refs) {
    protocol::Problem p;
    p.code = code;
    p.message = message;
    if (!refs.empty()) p.refs = std::move(refs);
    return p;
}

std::string exactText(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

std::string describeFailure() {
    try {
        throw;
    } catch (const Standard_Failure& e) {
        return std::string(e.ExceptionType()) + ": " + (e.what() && *e.what() ? e.what() : "(no message)");
    } catch (const std::exception& e) {
        return e.what();
    }
}

const char* surfaceKind(const TopoDS_Face& f) {
    const BRepAdaptor_Surface s(f, false);
    switch (s.GetType()) {
    case GeomAbs_Plane: return "plane";
    case GeomAbs_Cylinder: return "cylinder";
    case GeomAbs_Cone: return "cone";
    case GeomAbs_Sphere: return "sphere";
    case GeomAbs_Torus: return "torus";
    case GeomAbs_BSplineSurface: return "bspline";
    default: return "other";
    }
}

const char* curveKind(const TopoDS_Edge& e) {
    const BRepAdaptor_Curve c(e);
    switch (c.GetType()) {
    case GeomAbs_Line: return "line";
    case GeomAbs_Circle: return "circle";
    case GeomAbs_Ellipse: return "ellipse";
    case GeomAbs_BSplineCurve:
    case GeomAbs_BezierCurve: return "bspline";
    default: return "other";
    }
}

// The outward normal of a planar face as it sits in its solid: the surface normal (D1U x D1V, the axis of a direct
// placement, its opposite for an indirect one), reversed for a reversed face; in a valid solid it points out of the material.
gp_Dir outwardNormal(const TopoDS_Face& face, const gp_Pln& plane) {
    gp_Dir normal = plane.Axis().Direction();
    if (!plane.Position().Direct()) normal.Reverse();
    if (face.Orientation() == TopAbs_REVERSED) normal.Reverse();
    return normal;
}

protocol::Vec3 vec3(double x, double y, double z) {
    protocol::Vec3 v;
    v.x = x;
    v.y = y;
    v.z = z;
    return v;
}

// Every face, edge and vertex of the body must carry exactly one name, every name must hit exactly one part, and no name
// may be used twice. A violation is a bug of our naming, never a user error.
void verifyNames(const BodyShape& body, const std::string& label) {
    std::set<std::string> seen;
    for (const auto& [kind, list, what] : {std::tuple{TopAbs_FACE, &body.faces, "face"}, std::tuple{TopAbs_EDGE, &body.edges, "edge"},
                                           std::tuple{TopAbs_VERTEX, &body.vertices, "vertex"}}) {
        ShapeMap all;
        TopExp::MapShapes(body.shape, kind, all);
        std::vector<int> hits(static_cast<std::size_t>(all.Extent()), 0);
        for (const Named& n : *list) {
            if (!seen.insert(n.name).second) throw NameGivenTwice(protocol::err::kInternal, label + ": the name " + n.name + " is given twice.");
            const int index = all.FindIndex(n.shape);
            if (index <= 0) throw EngineError(protocol::err::kInternal, label + ": the name " + n.name + " points at no " + what + " of the result.");
            ++hits[static_cast<std::size_t>(index - 1)];
        }
        for (std::size_t i = 0; i < hits.size(); ++i)
            if (hits[i] != 1)
                throw EngineError(protocol::err::kInternal, label + ": " + what + " " + std::to_string(i + 1) + " of the result has " +
                                                                std::to_string(hits[i]) + " names instead of one.");
    }
}

// The check values of a step and, when the result fails them, the problem.
std::optional<protocol::Problem> checkResult(const kernel::ShapeFacts& facts, const kernel::Expectation& expect, const std::string& label,
                                             protocol::StepCheck& check) {
    check.valid = facts.valid;
    check.volume = facts.volume;
    if (expect.volume) check.expectedVolume = *expect.volume;
    check.faces = facts.faceCount;
    if (expect.faceCount) check.expectedFaces = *expect.faceCount;
    check.solids = facts.solidCount;
    const std::string implausible = kernel::checkPlausible(facts, expect, label);
    if (implausible.empty()) return std::nullopt;
    auto pr = problem(facts.valid ? protocol::problem::kResultImplausible : protocol::problem::kResultInvalid, implausible);
    std::map<std::string, double> values{{"volume", facts.volume}, {"faces", static_cast<double>(facts.faceCount)}, {"solids", static_cast<double>(facts.solidCount)}};
    if (expect.volume) values["expectedVolume"] = *expect.volume;
    if (expect.faceCount) values["expectedFaces"] = static_cast<double>(*expect.faceCount);
    pr.values = std::move(values);
    return pr;
}

// The face of `body` that `named` points at, oriented as it lies in the solid (that orientation says which side is
// outside); the named shape may carry the orientation of the builder that made it.
TopoDS_Face faceInSolid(const BodyShape& body, const Named& named) {
    ShapeMap faces;
    TopExp::MapShapes(body.shape, TopAbs_FACE, faces);
    const int index = faces.FindIndex(named.shape);
    if (index <= 0) throw EngineError(protocol::err::kInternal, "The face " + named.name + " is no face of its body.");
    return TopoDS::Face(faces.FindKey(index));
}

namespace {

// How many grid cells planeOfFace tests between two asks of its checkpoint (one row of the 32 x 32 grid, as before).
constexpr int kGridSide = 32;
// The most edges of the outer wire the fallback of planeOfFace steps in from.
constexpr std::size_t kMaxProbeEdges = 32;

bool isInsideFace(const TopoDS_Face& face, const gp_Pnt2d& uv, double tolerance) {
    return BRepClass_FaceClassifier(face, uv, tolerance).State() == TopAbs_IN;
}

// The cell centre of a kGridSide x kGridSide grid over the parameter range that lies inside the face and nearest to
// `centre`, or nothing when no cell centre does. The cells are ordered by their distance to the centre and tested from the
// nearest on, so the search ends at the first one inside instead of classifying all 1024 (the first inside is the nearest;
// cells at the same distance keep the row order of the grid). The face is prepared once (BRepTopAdaptor_FClass2d turns every
// wire into a polygon with its own box), which answers the cells that are clearly inside or outside without touching the
// edges again; a cell near an edge it hands to the exact classifier itself, and the chosen cell is confirmed by that
// classifier once more.
std::optional<gp_Pnt> nearestGridPointInside(const TopoDS_Face& face, const BRepAdaptor_Surface& surface, const gp_Pnt& centre, double tolerance,
                                             const std::function<void()>& checkpoint) {
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    struct Cell {
        double u, v, squareDistance;
    };
    std::vector<Cell> cells;
    cells.reserve(static_cast<std::size_t>(kGridSide) * kGridSide);
    for (int i = 0; i < kGridSide; ++i)
        for (int j = 0; j < kGridSide; ++j) {
            const double gu = u0 + (u1 - u0) * (i + 0.5) / kGridSide;
            const double gv = v0 + (v1 - v0) * (j + 0.5) / kGridSide;
            cells.push_back({gu, gv, surface.Value(gu, gv).SquareDistance(centre)});
        }
    std::stable_sort(cells.begin(), cells.end(), [](const Cell& a, const Cell& b) { return a.squareDistance < b.squareDistance; });
    const BRepTopAdaptor_FClass2d prepared(face, tolerance);
    for (std::size_t k = 0; k < cells.size(); ++k) {
        if (checkpoint && k % kGridSide == 0) checkpoint();
        const gp_Pnt2d uv(cells[k].u, cells[k].v);
        if (prepared.Perform(uv) != TopAbs_IN || !isInsideFace(face, uv, tolerance)) continue;
        return surface.Value(uv.X(), uv.Y());
    }
    return std::nullopt;
}

// A point inside a face too thin for the grid (a sliver narrower than a grid cell): from the middle of an edge of the outer
// wire (at most kMaxProbeEdges of them, spread over the wire) one step across the edge, to either side, starting with an
// eighth of the face's size and a quarter of the step each time, down to a hundred times the tolerance. The first step that
// ends inside the face (exact classifier) gives the point; the larger the step, the farther the point from the edge it
// started at.
std::optional<gp_Pnt> pointBesideOuterEdge(const TopoDS_Face& face, const BRepAdaptor_Surface& surface, double tolerance,
                                           const std::function<void()>& checkpoint) {
    double u0 = 0.0, u1 = 0.0, v0 = 0.0, v1 = 0.0;
    BRepTools::UVBounds(face, u0, u1, v0, v1);
    const double size = std::max(u1 - u0, v1 - v0);
    const TopoDS_Wire outer = BRepTools::OuterWire(face);
    if (outer.IsNull()) return std::nullopt;
    std::vector<TopoDS_Edge> edges;
    for (TopExp_Explorer e(outer, TopAbs_EDGE); e.More(); e.Next()) {
        const TopoDS_Edge edge = TopoDS::Edge(e.Current());
        if (!BRep_Tool::Degenerated(edge)) edges.push_back(edge);
    }
    const std::size_t stride = std::max<std::size_t>(1, (edges.size() + kMaxProbeEdges - 1) / kMaxProbeEdges);
    const double finest = 100.0 * tolerance;
    for (std::size_t k = 0; k < edges.size(); k += stride) {
        if (checkpoint) checkpoint();
        double first = 0.0, last = 0.0;
        const occ::handle<Geom2d_Curve> curve = BRep_Tool::CurveOnSurface(edges[k], face, first, last);
        if (curve.IsNull()) continue;
        gp_Pnt2d middle;
        gp_Vec2d along;
        curve->D1(0.5 * (first + last), middle, along);
        if (along.Magnitude() < Precision::Confusion()) continue;
        along.Normalize();
        for (double step = size / 8.0; step >= finest; step /= 4.0)
            for (const double side : {1.0, -1.0}) {
                const gp_Pnt2d uv(middle.X() - side * step * along.Y(), middle.Y() + side * step * along.X());
                if (isInsideFace(face, uv, tolerance)) return surface.Value(uv.X(), uv.Y());
            }
    }
    return std::nullopt;
}

} // namespace

// The plane of a face as it sits in its solid, or nothing for a face that is not planar. The point is the centre of the face
// area when that lies on the face; for a ring or an L shape it does not, and then it is the cell centre of a 32 x 32 grid over
// the parameter range that lies inside the face and nearest to that centre. A face too thin for any cell centre (a sliver)
// gets a point one step in from the middle of an edge of its outer wire; only when that finds nothing either, the point stays
// the centre, off the face. No mesh is needed, so the face of an unmeshed body state gets the same point as the meshed one.
std::optional<protocol::FacePlane> planeOfFace(const TopoDS_Face& face, const std::function<void()>& checkpoint) {
    const BRepAdaptor_Surface surface(face, true);
    if (surface.GetType() != GeomAbs_Plane) return std::nullopt;
    const gp_Pln pln = surface.Plane();
    const gp_Dir normal = outwardNormal(face, pln);
    GProp_GProps fp;
    BRepGProp::SurfaceProperties(face, fp);
    const gp_Pnt centre = fp.CentreOfMass();
    gp_Pnt point = centre;
    const double tolerance = BRep_Tool::Tolerance(face);
    double u = 0.0, v = 0.0;
    ElSLib::Parameters(pln, centre, u, v);
    if (!isInsideFace(face, gp_Pnt2d(u, v), tolerance)) {
        if (const auto found = nearestGridPointInside(face, surface, centre, tolerance, checkpoint)) point = *found;
        else if (const auto beside = pointBesideOuterEdge(face, surface, tolerance, checkpoint)) point = *beside;
    }
    protocol::FacePlane plane;
    plane.point = vec3(point.X(), point.Y(), point.Z());
    plane.normal = vec3(normal.X(), normal.Y(), normal.Z());
    return plane;
}

// Persistent names of the parts of one kind of a body, by their index in TopExp::MapShapes order (filled into `all`).
std::vector<std::string> namesByIndex(const TopoDS_Shape& shape, const std::vector<Named>& list, TopAbs_ShapeEnum kind, ShapeMap& all) {
    TopExp::MapShapes(shape, kind, all);
    std::vector<std::string> out(static_cast<std::size_t>(all.Extent()));
    for (const Named& n : list) {
        const int index = all.FindIndex(n.shape);
        if (index > 0) out[static_cast<std::size_t>(index - 1)] = n.name;
    }
    return out;
}

gp_Pnt centreOf(const TopoDS_Shape& s) {
    if (s.ShapeType() == TopAbs_VERTEX) return BRep_Tool::Pnt(TopoDS::Vertex(s));
    GProp_GProps props;
    if (s.ShapeType() == TopAbs_FACE) BRepGProp::SurfaceProperties(s, props);
    else BRepGProp::LinearProperties(s, props);
    return props.CentreOfMass();
}

// Order of pieces that share one name: by position, x first, then y, then z. More stable than the order a kernel
// algorithm happens to list them in, which can change with unrelated parts of the model.
bool placedBefore(const gp_Pnt& a, const gp_Pnt& b) {
    constexpr double eps = 1e-7;
    if (std::abs(a.X() - b.X()) > eps) return a.X() < b.X();
    if (std::abs(a.Y() - b.Y()) > eps) return a.Y() < b.Y();
    if (std::abs(a.Z() - b.Z()) > eps) return a.Z() < b.Z();
    return false;
}

double volumeOf(const TopoDS_Shape& s) {
    // The same rule as kernel::inspectShape (kernel::measureVolume): the fixed Gauss rule is off by up to a few per cent on a
    // B-spline wall (a tapered spline profile, an extruded spline), which would make the independent volume check of a boolean
    // disagree with the result's.
    return kernel::measureVolume(s);
}

std::string kernelErrors(const BRepAlgoAPI_BooleanOperation& op) {
    std::ostringstream os;
    op.DumpErrors(os);
    std::string text = os.str();
    std::replace(text.begin(), text.end(), '\n', ' ');
    while (!text.empty() && text.back() == ' ') text.pop_back();
    return text.empty() ? "no error text" : text;
}

// The single solid of a result, or the result itself when it holds no solid or several.
TopoDS_Shape singleSolid(const TopoDS_Shape& shape) {
    int solids = 0;
    TopoDS_Shape solid;
    for (TopExp_Explorer e(shape, TopAbs_SOLID); e.More(); e.Next(), ++solids) solid = e.Current();
    return solids == 1 ? solid : shape;
}

int solidCount(const TopoDS_Shape& shape) {
    ShapeMap solids;
    TopExp::MapShapes(shape, TopAbs_SOLID, solids);
    return solids.Extent();
}

bool isApart(const TopoDS_Shape& a, const TopoDS_Shape& b, double toleranceOfA, double toleranceOfB) {
    const double tolerance = std::max({Precision::Confusion(), toleranceOfA, toleranceOfB});
    BRepExtrema_DistShapeShape distance(a, b);
    return distance.IsDone() && distance.Value() > tolerance;
}

double vertexTolerance(const TopoDS_Shape& shape) { return BRep_Tool::MaxTolerance(shape, TopAbs_VERTEX); }

bool hasDetachedSolid(const TopoDS_Shape& target, const TopoDS_Shape& tool, const std::function<void()>& checkpoint) {
    std::vector<TopoDS_Shape> pending;
    for (TopExp_Explorer e(tool, TopAbs_SOLID); e.More(); e.Next()) pending.push_back(e.Current());
    BRep_Builder builder;
    TopoDS_Compound reached;
    builder.MakeCompound(reached);
    builder.Add(reached, target);
    double reachedTolerance = vertexTolerance(target);
    // Solids that touch what is reached move over, until none more does; what is left stays apart.
    bool grew = true;
    while (!pending.empty() && grew) {
        grew = false;
        for (auto it = pending.begin(); it != pending.end();) {
            const double tolerance = vertexTolerance(*it);
            const bool apart = isApart(*it, reached, tolerance, reachedTolerance);
            if (checkpoint) checkpoint();
            if (apart) {
                ++it;
                continue;
            }
            builder.Add(reached, *it);
            reachedTolerance = std::max(reachedTolerance, tolerance);
            it = pending.erase(it);
            grew = true;
        }
    }
    return !pending.empty();
}

} // namespace detail

const char* surfaceKindOf(const TopoDS_Face& face) {
    return detail::surfaceKind(face);
}

std::optional<double> extentBeyondLimit(const TopoDS_Shape& shape) {
    Bnd_Box box;
    BRepBndLib::AddOptimal(shape, box, false, false);
    if (box.IsVoid()) return std::nullopt;
    double x0 = 0, y0 = 0, z0 = 0, x1 = 0, y1 = 0, z1 = 0;
    box.Get(x0, y0, z0, x1, y1, z1);
    const double reach = std::max({std::abs(x0), std::abs(y0), std::abs(z0), std::abs(x1), std::abs(y1), std::abs(z1)});
    if (!reachWithinLimit(reach)) return reach;
    return std::nullopt;
}

bool reachWithinLimit(double reach) { return reach <= kMaxExtent + kExtentSlackMm; }

} // namespace hc::model
