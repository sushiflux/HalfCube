#include "features/split_ops.hpp"

#include "core/errors.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BOPTools_AlgoTools3D.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Section.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepClass3d_SolidClassifier.hxx>
#include <BRepGProp.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRepLib.hxx>
#include <BRepOffsetAPI_NormalProjection.hxx>
#include <BRepProj_Projection.hxx>
#include <BRepTools.hxx>
#include <BRepTopAdaptor_TopolTool.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Contap_Contour.hxx>
#include <GC_MakeSegment2d.hxx>
#include <GProp_GProps.hxx>
#include <Geom2dAPI_PointsToBSpline.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <Geom2d_TrimmedCurve.hxx>
#include <GeomAPI_ProjectPointOnSurf.hxx>
#include <GeomLProp_SLProps.hxx>
#include <Geom_ConicalSurface.hxx>
#include <Geom_RectangularTrimmedSurface.hxx>
#include <Geom_Surface.hxx>
#include <IntSurf_PntOn2S.hxx>
#include <IntTools_Context.hxx>
#include <NCollection_Array1.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Cone.hxx>
#include <gp_Cylinder.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Sphere.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <sstream>
#include <type_traits>
#include <variant>

namespace hc::features::split {

using model::detail::ShapeMap;

namespace {

constexpr double kPi = 3.14159265358979323846;

gp_Pnt centreOfBox(const Bnd_Box& box, double& diagonal) {
    double x0, y0, z0, x1, y1, z1;
    box.Get(x0, y0, z0, x1, y1, z1);
    diagonal = std::sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0) + (z1 - z0) * (z1 - z0));
    return gp_Pnt((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}

// The normal of a face at (u, v) as the face lies in its shape: the surface normal, reversed for a reversed face.
std::optional<gp_Dir> normalAt(const TopoDS_Face& face, double u, double v) {
    BRepAdaptor_Surface s(face);
    BRepLProp_SLProps props(s, u, v, 1, 1e-9);
    if (!props.IsNormalDefined()) return std::nullopt;
    gp_Dir n = props.Normal();
    if (face.Orientation() == TopAbs_REVERSED) n.Reverse();
    return n;
}

double areaOf(const TopoDS_Shape& face) {
    GProp_GProps g;
    BRepGProp::SurfaceProperties(face, g);
    return g.Mass();
}

// The nearest point of a face's surface to p, with the face's normal there (as the face is oriented), or nothing.
struct SurfacePoint {
    gp_Pnt point;
    gp_Dir normal;
    double distance = 0.0;
};
std::optional<SurfacePoint> nearestOn(const TopoDS_Face& face, const gp_Pnt& p) {
    const occ::handle<Geom_Surface> s = BRep_Tool::Surface(face);
    if (s.IsNull()) return std::nullopt;
    GeomAPI_ProjectPointOnSurf proj(p, s);
    if (!proj.IsDone() || proj.NbPoints() == 0) return std::nullopt;
    double u = 0, v = 0;
    proj.LowerDistanceParameters(u, v);
    GeomLProp_SLProps props(s, u, v, 1, 1e-9);
    if (!props.IsNormalDefined()) return std::nullopt;
    gp_Dir n = props.Normal();
    if (face.Orientation() == TopAbs_REVERSED) n.Reverse();
    return SurfacePoint{proj.NearestPoint(), n, proj.LowerDistance()};
}

int signOf(double v, double tolerance) { return v > tolerance ? 1 : v < -tolerance ? -1 : 0; }

// A point strictly inside a solid: its centre of mass when that lies inside, otherwise a point a little inside one of its faces.
std::optional<gp_Pnt> interiorPoint(const TopoDS_Shape& solid, const occ::handle<IntTools_Context>& context) {
    GProp_GProps g;
    BRepGProp::VolumeProperties(solid, g);
    const gp_Pnt centre = g.CentreOfMass();
    BRepClass3d_SolidClassifier classify(solid);
    classify.Perform(centre, 1e-7);
    if (classify.State() == TopAbs_IN) return centre;
    Bnd_Box box;
    BRepBndLib::Add(solid, box, false);
    double size = 0.0;
    centreOfBox(box, size);
    for (TopExp_Explorer e(solid, TopAbs_FACE); e.More(); e.Next()) {
        const TopoDS_Face f = TopoDS::Face(e.Current());
        gp_Pnt p;
        gp_Pnt2d uv;
        if (BOPTools_AlgoTools3D::PointInFace(f, p, uv, context) != 0) continue;
        const auto n = normalAt(f, uv.X(), uv.Y());
        if (!n) continue;
        for (const double step : {1e-2, 1e-3, 1e-4}) {
            const gp_Pnt q = p.Translated(gp_Vec(*n) * (-step * size));
            classify.Perform(q, 1e-7);
            if (classify.State() == TopAbs_IN) return q;
        }
    }
    return std::nullopt;
}

// Which side of the tool a point lies on: +1 where its normal points, -1 behind, 0 on it or unknown.
int pointSide(const gp_Pnt& p, const BodyTool& tool) {
    if (tool.plane) return signOf(gp_Vec(tool.plane->Location(), p).Dot(gp_Vec(tool.plane->Axis().Direction())), 1e-7);
    if (tool.body) {
        BRepClass3d_SolidClassifier classify(*tool.body);
        classify.Perform(p, 1e-7);
        return classify.State() == TopAbs_OUT ? 1 : classify.State() == TopAbs_IN ? -1 : 0;
    }
    std::optional<SurfacePoint> best;
    for (const TopoDS_Face& f : tool.faces) {
        const auto near = nearestOn(f, p);
        if (near && (!best || near->distance < best->distance)) best = near;
    }
    if (!best) return 0;
    return signOf(gp_Vec(best->point, p).Dot(gp_Vec(best->normal)), 1e-7);
}

// The side of one solid of the result: from the faces it got from the tool (the solid lies on the + side where its own outward
// normal there points against the tool's normal), weighted by their areas; a solid with no such face by a point inside it.
int solidSide(const TopoDS_Shape& solid, const BodyTool& tool, const std::vector<std::pair<TopoDS_Shape, int>>& images,
              const occ::handle<IntTools_Context>& context) {
    double sum = 0.0;
    for (TopExp_Explorer e(solid, TopAbs_FACE); e.More(); e.Next()) {
        const TopoDS_Face f = TopoDS::Face(e.Current());
        const auto hit = std::find_if(images.begin(), images.end(), [&](const auto& im) { return im.first.IsSame(f); });
        if (hit == images.end()) continue;
        gp_Pnt p;
        gp_Pnt2d uv;
        if (BOPTools_AlgoTools3D::PointInFace(f, p, uv, context) != 0) continue;
        const auto mine = normalAt(f, uv.X(), uv.Y());
        if (!mine) continue;
        std::optional<gp_Dir> theirs;
        if (tool.plane) theirs = tool.plane->Axis().Direction();
        else if (const auto near = nearestOn(tool.faces[static_cast<std::size_t>(hit->second)], p)) theirs = near->normal;
        if (!theirs) continue;
        const double dot = mine->Dot(*theirs);
        if (std::abs(dot) < 1e-6) continue;
        sum += (dot < 0 ? 1.0 : -1.0) * areaOf(f);
    }
    if (sum > 0) return 1;
    if (sum < 0) return -1;
    const auto inside = interiorPoint(solid, context);
    return inside ? pointSide(*inside, tool) : 0;
}

// The rank of a side in the order: + first, then undetermined, then -.
int rankOf(int side) { return side > 0 ? 0 : side == 0 ? 1 : 2; }

TopoDS_Shape compoundOf(const std::vector<TopoDS_Shape>& solids) {
    if (solids.size() == 1) return solids.front();
    BRep_Builder b;
    TopoDS_Compound c;
    b.MakeCompound(c);
    for (const TopoDS_Shape& s : solids) b.Add(c, s);
    return c;
}

// One line of the splitter's error text.
std::string errorsOf(const BRepAlgoAPI_Splitter& op) {
    std::ostringstream os;
    op.DumpErrors(os);
    std::string text = os.str();
    std::replace(text.begin(), text.end(), '\n', ' ');
    while (!text.empty() && text.back() == ' ') text.pop_back();
    return text.empty() ? "no error text" : text;
}

} // namespace

// ------------------------------------------------------------------------------------------------ tools

Bnd_Box reachOf(const TopoDS_Shape& shape) {
    Bnd_Box box;
    if (!shape.IsNull()) BRepBndLib::Add(shape, box, false);
    if (box.IsVoid()) box.Update(-1, -1, -1, 1, 1, 1);
    double diagonal = 0.0;
    centreOfBox(box, diagonal);
    box.Enlarge(std::max(1.0, diagonal));
    return box;
}

TopoDS_Face planeFace(const gp_Pln& plane, const Bnd_Box& reach) {
    double diagonal = 0.0;
    const gp_Pnt c = centreOfBox(reach, diagonal);
    const gp_Dir n = plane.Axis().Direction();
    const double along = gp_Vec(plane.Location(), c).Dot(gp_Vec(n));
    // The square is centred where the box's centre meets the plane, with direct axes so that its normal is n.
    const gp_Pln square(c.Translated(gp_Vec(n) * -along), n);
    const double h = std::max(1.0, diagonal / 2);
    return BRepBuilderAPI_MakeFace(square, -h, h, -h, h).Face();
}

std::optional<TopoDS_Face> extendedFace(const TopoDS_Face& face, const Bnd_Box& reach) {
    occ::handle<Geom_Surface> s = BRep_Tool::Surface(face);  // with the face's location applied
    if (s.IsNull()) return std::nullopt;
    while (const auto trimmed = occ::down_cast<Geom_RectangularTrimmedSurface>(s)) s = trimmed->BasisSurface();
    double u1 = 0, u2 = 0, v1 = 0, v2 = 0;
    s->Bounds(u1, u2, v1, v2);
    double size = 0.0;
    const gp_Pnt c = centreOfBox(reach, size);
    double uc = 0, vc = 0;
    {
        GeomAPI_ProjectPointOnSurf proj(c, s);
        if (proj.IsDone() && proj.NbPoints() > 0) proj.LowerDistanceParameters(uc, vc);
    }
    // Unbounded directions are cut off at the size of the box around the box's centre.
    if (Precision::IsInfinite(u1)) u1 = uc - size;
    if (Precision::IsInfinite(u2)) u2 = uc + size;
    if (Precision::IsInfinite(v1)) v1 = vc - size;
    if (Precision::IsInfinite(v2)) v2 = vc + size;
    // A cone ends at its apex on the side the face lies on (beyond it the other nappe would begin).
    if (const auto cone = occ::down_cast<Geom_ConicalSurface>(s)) {
        const double apex = -cone->RefRadius() / std::sin(cone->SemiAngle());
        double fu1 = 0, fu2 = 0, fv1 = 0, fv2 = 0;
        BRepTools::UVBounds(face, fu1, fu2, fv1, fv2);
        if (fv1 >= apex - Precision::Confusion()) v1 = std::max(v1, apex);
        else v2 = std::min(v2, apex);
    }
    if (!(u2 > u1) || !(v2 > v1)) return std::nullopt;
    BRepBuilderAPI_MakeFace make(s, u1, u2, v1, v2, Precision::Confusion());
    if (!make.IsDone()) return std::nullopt;
    TopoDS_Face out = make.Face();
    // The same side as the face: compare the normals where a point of the face lies.
    const occ::handle<IntTools_Context> context = new IntTools_Context;
    gp_Pnt p;
    gp_Pnt2d uv;
    if (BOPTools_AlgoTools3D::PointInFace(face, p, uv, context) == 0) {
        const auto was = normalAt(face, uv.X(), uv.Y());
        const auto now = nearestOn(out, p);
        if (was && now && was->Dot(now->normal) < 0) out.Reverse();
    } else if (face.Orientation() == TopAbs_REVERSED) {
        out.Reverse();
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ the splitter

Run splitShape(const TopoDS_Shape& arg, const std::vector<TopoDS_Shape>& tools, kernel::Interrupt& interrupt, const std::string& what, const std::string& step) {
    Run run;
    run.op = std::make_shared<BRepAlgoAPI_Splitter>();
    NCollection_List<TopoDS_Shape> args, toolList;
    args.Append(arg);
    for (const TopoDS_Shape& t : tools) toolList.Append(t);
    run.op->SetArguments(args);
    run.op->SetTools(toolList);
    run.op->SetNonDestructive(true);
    run.op->Build(interrupt.range());
    interrupt.throwIfStopped(what);
    if (!run.op->IsDone() || run.op->HasErrors()) {
        run.problem = makeProblem(protocol::problem::kKernelFailed, what + ": the kernel could not split (" + errorsOf(*run.op) + ").", {step});
        return run;
    }
    run.shape = run.op->Shape();
    return run;
}

std::vector<TopoDS_Shape> imagesOf(BRepAlgoAPI_Splitter& op, const TopoDS_Shape& part, const TopoDS_Shape& result) {
    ShapeMap all;
    TopExp::MapShapes(result, part.ShapeType(), all);
    std::vector<TopoDS_Shape> out;
    if (op.IsDeleted(part)) return out;
    const NCollection_List<TopoDS_Shape>& modified = op.Modified(part);
    if (modified.IsEmpty()) {
        if (all.Contains(part)) out.push_back(part);
        return out;
    }
    for (const TopoDS_Shape& s : modified)
        if (all.Contains(s) && std::none_of(out.begin(), out.end(), [&](const TopoDS_Shape& x) { return x.IsSame(s); })) out.push_back(s);
    return out;
}

bool hasDanglingEdge(const TopoDS_Shape& result) {
    for (TopExp_Explorer f(result, TopAbs_FACE); f.More(); f.Next())
        for (TopExp_Explorer e(f.Current(), TopAbs_EDGE); e.More(); e.Next())
            if (e.Current().Orientation() == TopAbs_INTERNAL) return true;
    return false;
}

// ------------------------------------------------------------------------------------------------ split body

std::vector<Piece> piecesOf(const Run& run, const std::vector<BodyTool>& tools) {
    const occ::handle<IntTools_Context> context = new IntTools_Context;
    // The faces of the result each tool made, with the index of the tool face they come from.
    std::vector<std::vector<std::pair<TopoDS_Shape, int>>> images(tools.size());
    for (std::size_t i = 0; i < tools.size(); ++i)
        for (std::size_t k = 0; k < tools[i].faces.size(); ++k)
            for (const TopoDS_Shape& im : imagesOf(*run.op, tools[i].faces[k], run.shape)) images[i].push_back({im, static_cast<int>(k)});

    std::map<std::vector<int>, std::vector<TopoDS_Shape>> groups;
    std::vector<std::vector<int>> order;  // the signatures in the order they were met (std::map orders them otherwise)
    for (TopExp_Explorer e(run.shape, TopAbs_SOLID); e.More(); e.Next()) {
        std::vector<int> sides;
        for (std::size_t i = 0; i < tools.size(); ++i) sides.push_back(solidSide(e.Current(), tools[i], images[i], context));
        auto& group = groups[sides];
        if (group.empty()) order.push_back(sides);
        group.push_back(e.Current());
    }

    std::vector<Piece> pieces;
    for (const auto& sides : order) {
        Piece p;
        p.solids = groups[sides];
        naming::sortByPlace(p.solids, [](const TopoDS_Shape& s) { return model::detail::centreOf(s); });
        p.shape = compoundOf(p.solids);
        p.sides = sides;
        GProp_GProps g;
        BRepGProp::VolumeProperties(p.shape, g);
        p.centre = g.CentreOfMass();
        p.volume = g.Mass();
        pieces.push_back(std::move(p));
    }
    const auto before = [&](const Piece& a, const Piece& b) {
        for (std::size_t i = 0; i < a.sides.size(); ++i)
            if (a.sides[i] != b.sides[i]) return rankOf(a.sides[i]) < rankOf(b.sides[i]);
        if (!tools.empty() && tools.front().plane) {
            const gp_Vec n(tools.front().plane->Axis().Direction());
            const double da = gp_Vec(tools.front().plane->Location(), a.centre).Dot(n);
            const double db = gp_Vec(tools.front().plane->Location(), b.centre).Dot(n);
            if (std::abs(da - db) > 1e-9) return da > db;
        }
        if (model::detail::placedBefore(a.centre, b.centre)) return true;
        if (model::detail::placedBefore(b.centre, a.centre)) return false;
        return a.volume > b.volume;
    };
    std::stable_sort(pieces.begin(), pieces.end(), before);
    for (std::size_t i = 0; i + 1 < pieces.size(); ++i)
        if (!before(pieces[i], pieces[i + 1])) naming::noteDecidedByOrder();
    return pieces;
}

std::vector<model::BodyShape> divideNames(const model::BodyShape& whole, const std::vector<Piece>& pieces) {
    std::vector<model::BodyShape> out;
    for (const Piece& p : pieces) {
        ShapeMap faces, edges, vertices;
        TopExp::MapShapes(p.shape, TopAbs_FACE, faces);
        TopExp::MapShapes(p.shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(p.shape, TopAbs_VERTEX, vertices);
        model::BodyShape b;
        b.shape = p.shape;
        for (const model::Named& n : whole.faces)
            if (faces.Contains(n.shape)) b.faces.push_back(n);
        for (const model::Named& n : whole.edges)
            if (edges.Contains(n.shape)) b.edges.push_back(n);
        for (const model::Named& n : whole.vertices)
            if (vertices.Contains(n.shape)) b.vertices.push_back(n);
        b.history = whole.history;
        out.push_back(std::move(b));
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ edges on a face

std::vector<TopoDS_Edge> sectionEdges(const TopoDS_Face& face, const TopoDS_Shape& tool, kernel::Interrupt& interrupt, const std::string& what) {
    BRepAlgoAPI_Section section(face, tool, false);
    // The body must stay as it is: without this the kernel writes larger tolerances into the faces it is given.
    section.SetNonDestructive(true);
    section.ComputePCurveOn1(true);
    section.Approximation(true);
    section.Build(interrupt.range());
    interrupt.throwIfStopped(what);
    std::vector<TopoDS_Edge> out;
    if (!section.IsDone() || section.HasErrors()) return out;
    for (TopExp_Explorer e(section.Shape(), TopAbs_EDGE); e.More(); e.Next()) out.push_back(TopoDS::Edge(e.Current()));
    return out;
}

std::vector<TopoDS_Edge> projectAlong(const TopoDS_Face& face, const std::vector<TopoDS_Edge>& curves, const gp_Dir& direction) {
    std::vector<TopoDS_Edge> out;
    for (const TopoDS_Edge& curve : curves) {
        try {
            const TopoDS_Wire wire = BRepBuilderAPI_MakeWire(curve).Wire();
            BRepProj_Projection projection(wire, face, direction);
            if (!projection.IsDone()) continue;
            for (; projection.More(); projection.Next())
                for (TopExp_Explorer e(projection.Current(), TopAbs_EDGE); e.More(); e.Next()) out.push_back(TopoDS::Edge(e.Current()));
        } catch (const Standard_Failure&) {
            // The kernel finds no projection onto this face (the lines along the direction miss it): nothing from this curve.
        }
    }
    return out;
}

std::vector<TopoDS_Edge> projectNormal(const TopoDS_Face& face, const std::vector<TopoDS_Edge>& curves) {
    std::vector<TopoDS_Edge> out;
    try {
        BRepOffsetAPI_NormalProjection projection(face);
        for (const TopoDS_Edge& curve : curves) projection.Add(curve);
        projection.SetLimit(true);
        projection.Build();
        if (!projection.IsDone()) return out;
        for (TopExp_Explorer e(projection.Projection(), TopAbs_EDGE); e.More(); e.Next()) out.push_back(TopoDS::Edge(e.Current()));
    } catch (const Standard_Failure&) {
        out.clear();
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ silhouette

namespace {

// The plane-section silhouette: the face cut by a plane, which meets it exactly in its silhouette lines.
std::vector<TopoDS_Edge> sectionByPlane(const TopoDS_Face& face, const gp_Pln& plane, kernel::Interrupt& interrupt, const std::string& what) {
    return sectionEdges(face, planeFace(plane, reachOf(face)), interrupt, what);
}

// The largest |n.d| over a grid of the face's parameter range: below a hair the face is seen exactly edge-on everywhere.
double largestDot(const TopoDS_Face& face, const gp_Dir& d) {
    double u1 = 0, u2 = 0, v1 = 0, v2 = 0;
    BRepTools::UVBounds(face, u1, u2, v1, v2);
    double worst = 0.0;
    for (int i = 0; i <= 6; ++i)
        for (int j = 0; j <= 6; ++j) {
            const auto n = normalAt(face, u1 + (u2 - u1) * i / 6.0, v1 + (v2 - v1) * j / 6.0);
            if (n) worst = std::max(worst, std::abs(n->Dot(d)));
        }
    return worst;
}

// One traced line as (u, v) runs: a periodic surface's line that crosses its seam is cut there, each run ending exactly on the seam.
std::vector<std::vector<gp_Pnt2d>> runsOf(const std::vector<gp_Pnt2d>& points, const BRepAdaptor_Surface& s, const TopoDS_Face& face) {
    double u1 = 0, u2 = 0, v1 = 0, v2 = 0;
    BRepTools::UVBounds(face, u1, u2, v1, v2);
    const bool uPeriodic = s.IsUPeriodic(), vPeriodic = s.IsVPeriodic();
    const double uPeriod = uPeriodic ? s.UPeriod() : 0.0, vPeriod = vPeriodic ? s.VPeriod() : 0.0;
    std::vector<std::vector<gp_Pnt2d>> runs(1);
    for (std::size_t k = 0; k < points.size(); ++k) {
        if (k > 0) {
            const gp_Pnt2d a = runs.back().back();
            gp_Pnt2d b = points[k];
            // A jump by more than half a period is a crossing of the seam: cut the run where the line meets the seam.
            const auto cross = [&](bool inU) {
                const double period = inU ? uPeriod : vPeriod;
                const double pa = inU ? a.X() : a.Y();
                double pb = inU ? b.X() : b.Y();
                if (period <= 0 || std::abs(pb - pa) <= period / 2) return false;
                pb += pb < pa ? period : -period;  // b as the continuation of a
                const double seam = pb > pa ? (inU ? u2 : v2) : (inU ? u1 : v1);
                const double t = (seam - pa) / (pb - pa);
                const double other = inU ? a.Y() + t * (b.Y() - a.Y()) : a.X() + t * (b.X() - a.X());
                const gp_Pnt2d end = inU ? gp_Pnt2d(seam, other) : gp_Pnt2d(other, seam);
                const double back = pb > pa ? seam - period : seam + period;
                const gp_Pnt2d start = inU ? gp_Pnt2d(back, other) : gp_Pnt2d(other, back);
                runs.back().push_back(end);
                runs.emplace_back();
                runs.back().push_back(start);
                return true;
            };
            if (!cross(true)) cross(false);
        }
        runs.back().push_back(points[k]);
    }
    return runs;
}

// An edge on the face through (u, v) points: a B-spline fitted to them (a segment for fewer than four).
std::optional<TopoDS_Edge> edgeThrough(const std::vector<gp_Pnt2d>& uv, const TopoDS_Face& face) {
    if (uv.size() < 2) return std::nullopt;
    const occ::handle<Geom_Surface> surface = BRep_Tool::Surface(face);
    occ::handle<Geom2d_Curve> curve;
    if (uv.size() < 4) {
        if (uv.front().Distance(uv.back()) < Precision::PConfusion()) return std::nullopt;
        GC_MakeSegment2d segment(uv.front(), uv.back());
        if (!segment.IsDone()) return std::nullopt;
        curve = segment.Value();
    } else {
        NCollection_Array1<gp_Pnt2d> points(1, static_cast<int>(uv.size()));
        for (std::size_t k = 0; k < uv.size(); ++k) points(static_cast<int>(k) + 1) = uv[k];
        Geom2dAPI_PointsToBSpline fit(points, 3, 8, GeomAbs_C2, 1e-7);
        if (!fit.IsDone()) return std::nullopt;
        curve = fit.Curve();
    }
    BRepBuilderAPI_MakeEdge make(curve, surface);
    if (!make.IsDone()) return std::nullopt;
    TopoDS_Edge e = make.Edge();
    BRepLib::BuildCurves3d(e);
    return e;
}

Silhouette traced(const TopoDS_Face& face, const gp_Dir& d) {
    Silhouette out;
    const occ::handle<BRepAdaptor_Surface> surface = new BRepAdaptor_Surface(face);
    const occ::handle<BRepTopAdaptor_TopolTool> domain = new BRepTopAdaptor_TopolTool(surface);
    Contap_Contour contour;
    contour.Perform(surface, domain, gp_Vec(d));
    if (!contour.IsDone()) return out;
    const occ::handle<Geom_Surface> geom = BRep_Tool::Surface(face);
    for (int i = 1; i <= contour.NbLines(); ++i) {
        const Contap_Line& line = contour.Line(i);
        if (line.TypeContour() != Contap_Walking) continue;
        std::vector<gp_Pnt2d> uv;
        for (int k = 1; k <= line.NbPnts(); ++k) {
            const IntSurf_PntOn2S& p = line.Point(k);
            double u = 0, v = 0;
            p.ParametersOnS2(u, v);
            // The traced point's (u, v) must name the traced point; otherwise it is found on the surface.
            if (surface->Value(u, v).Distance(p.Value()) > 1e-6) {
                GeomAPI_ProjectPointOnSurf proj(p.Value(), geom);
                if (!proj.IsDone() || proj.NbPoints() == 0) continue;
                proj.LowerDistanceParameters(u, v);
            }
            uv.emplace_back(u, v);
            if (const auto n = normalAt(face, u, v)) out.worstDot = std::max(out.worstDot, std::abs(n->Dot(d)));
        }
        for (const auto& run : runsOf(uv, *surface, face))
            if (const auto e = edgeThrough(run, face)) out.edges.push_back(*e);
    }
    out.kind = out.edges.empty() ? SilhouetteKind::None : SilhouetteKind::Lines;
    return out;
}

} // namespace

Silhouette silhouetteOf(const TopoDS_Face& face, const gp_Dir& d, kernel::Interrupt& interrupt, const std::string& what) {
    Silhouette out;
    const BRepAdaptor_Surface s(face);
    switch (s.GetType()) {
    case GeomAbs_Plane:
        out.kind = std::abs(s.Plane().Axis().Direction().Dot(d)) < 1e-9 ? SilhouetteKind::Whole : SilhouetteKind::Flat;
        return out;
    case GeomAbs_Cylinder: {
        // The two lines where the radius is perpendicular to the view: the plane through the axis whose normal is the direction's
        // part across the axis. Seen along the axis, every point of the side is on the silhouette.
        const gp_Cylinder c = s.Cylinder();
        const gp_Vec a(c.Axis().Direction());
        const gp_Vec across = gp_Vec(d) - a * gp_Vec(d).Dot(a);
        if (across.Magnitude() < 1e-9) {
            out.kind = SilhouetteKind::Whole;
            return out;
        }
        out.edges = sectionByPlane(face, gp_Pln(c.Location(), gp_Dir(across)), interrupt, what);
        break;
    }
    case GeomAbs_Sphere:
        // The great circle perpendicular to the direction.
        out.edges = sectionByPlane(face, gp_Pln(s.Sphere().Location(), d), interrupt, what);
        break;
    case GeomAbs_Cone: {
        // The normal on the ruling at angle u is cos(a) r(u) - sin(a) z (r the radial direction, a the half-angle, z the axis), so
        // n.d = 0 where cos(a) (dx cos u + dy sin u) = sin(a) dz: two rulings through the apex, which one plane through the apex
        // meets exactly. None when the direction looks into the cone's opening.
        const gp_Cone cone = s.Cone();
        const gp_Ax3 frame = cone.Position();
        const gp_Vec X(frame.XDirection()), Y(frame.YDirection()), Z(frame.Direction());
        const double alpha = cone.SemiAngle();
        const double A = std::cos(alpha) * gp_Vec(d).Dot(X), B = std::cos(alpha) * gp_Vec(d).Dot(Y), C = std::sin(alpha) * gp_Vec(d).Dot(Z);
        const double M = std::hypot(A, B);
        if (M < 1e-12 || std::abs(C) >= M * (1 - 1e-9)) {
            out.kind = SilhouetteKind::None;
            return out;
        }
        const double phi = std::atan2(B, A), delta = std::acos(C / M);
        const auto ruling = [&](double u) { return (X * std::cos(u) + Y * std::sin(u)) * std::sin(alpha) + Z * std::cos(alpha); };
        const gp_Vec normal = ruling(phi + delta).Crossed(ruling(phi - delta));
        if (normal.Magnitude() < 1e-12) {
            out.kind = SilhouetteKind::None;
            return out;
        }
        out.edges = sectionByPlane(face, gp_Pln(cone.Apex(), gp_Dir(normal)), interrupt, what);
        break;
    }
    default: {
        if (largestDot(face, d) < 1e-9) {
            out.kind = SilhouetteKind::Whole;
            return out;
        }
        out = traced(face, d);
        interrupt.throwIfStopped(what);
        return out;
    }
    }
    out.kind = out.edges.empty() ? SilhouetteKind::None : SilhouetteKind::Lines;
    return out;
}

// ------------------------------------------------------------------------------------------------ the steps' inputs

std::vector<std::string> listedBodies(const protocol::HalfCubeDocument& doc, const std::string& step) {
    std::vector<std::string> out;
    for (const protocol::Component& c : doc.components)
        for (const protocol::Body& b : c.bodies)
            if (b.createdBy == step) out.push_back(b.id);
    return out;
}

namespace {

GeomSite fieldOf(const GeomSite& site, const std::string& field) { return {site.what, site.step, site.field + "." + field}; }

std::vector<protocol::GeomRef> curveRefs(const protocol::SplitCurvesTool& t) {
    std::vector<protocol::GeomRef> out;
    for (const std::string& c : t.curves) out.push_back(protocol::SketchCurveGeomRef{"sketchCurve", t.sketch, c});
    return out;
}

std::optional<protocol::Problem> upstreamBody(const std::string& body, const StepContext& ctx, const std::string& what) {
    if (ctx.body(body)) return std::nullopt;
    return missingBodyProblem(ctx, body, what);
}

TopoDS_Shape compoundOfFaces(const std::vector<TopoDS_Face>& faces) {
    if (faces.size() == 1) return faces.front();
    BRep_Builder b;
    TopoDS_Compound c;
    b.MakeCompound(c);
    for (const TopoDS_Face& f : faces) b.Add(c, f);
    return c;
}

// Whether a step of the timeline is a constructionPlane step.
bool isConstructionPlane(const StepContext& ctx, const std::string& id) {
    for (const protocol::Feature& step : ctx.document().timeline)
        if (idOf(step) == id) return typeOf(step) == "constructionPlane";
    return false;
}

} // namespace

std::string toolKey(const protocol::SplitTool& tool, const StepContext& ctx, const GeomSite& site) {
    return std::visit(
        [&](const auto& t) -> std::string {
            using T = std::decay_t<decltype(t)>;
            if constexpr (std::is_same_v<T, protocol::SplitPlaneTool>) {
                return "plane " + resolveGeom(t.plane, GeomWant::Plane, ctx, fieldOf(site, "plane")).key;
            } else if constexpr (std::is_same_v<T, protocol::SplitFaceTool>) {
                return "face " + t.face.body + " " + ctx.stateKey(t.face.body) + " " + t.face.face;
            } else if constexpr (std::is_same_v<T, protocol::SplitBodyTool>) {
                return "body " + t.body + " " + ctx.stateKey(t.body);
            } else {
                const std::optional<StepRecord> sketch = ctx.step(t.sketch);
                std::string k = "curves " + t.sketch + " " + (sketch ? shortHash(sketch->key) : std::string("unbuilt")) + " " + t.project;
                for (const std::string& c : t.curves) k += " " + c;
                if (t.direction) k += "\n" + resolveGeom(*t.direction, GeomWant::Axis, ctx, fieldOf(site, "direction")).key;
                return k;
            }
        },
        tool);
}

BodyToolLookup bodyToolOf(const protocol::SplitTool& tool, bool extend, const std::string& role, const Bnd_Box& reach, const StepContext& ctx, const GeomSite& site) {
    BodyToolLookup out;
    BodyTool made;
    made.role = role;
    std::visit(
        [&](const auto& t) {
            using T = std::decay_t<decltype(t)>;
            if constexpr (std::is_same_v<T, protocol::SplitPlaneTool>) {
                const ResolvedGeom g = resolveGeom(t.plane, GeomWant::Plane, ctx, fieldOf(site, "plane"));
                if (g.problem) {
                    out.problem = g.problem;
                    return;
                }
                made.plane = *g.plane;
                made.faces.push_back(planeFace(*g.plane, reach));
                made.shape = made.faces.front();
            } else if constexpr (std::is_same_v<T, protocol::SplitFaceTool>) {
                const FoundParts found = findBodyPart(t.face.body, t.face.face, naming::RefKind::Face, naming::RefUse::Set, ctx, fieldOf(site, "face"));
                if (found.problem) {
                    out.problem = found.problem;
                    return;
                }
                for (const model::Named* part : found.parts) {
                    made.faces.push_back(model::detail::faceInSolid(*found.body, *part));
                    made.named.push_back(*part);
                }
                if (extend) {
                    // All pieces of one face lie on one surface: the first one extended covers them all.
                    const auto whole = extendedFace(made.faces.front(), reach);
                    if (!whole) {
                        out.problem = makeProblem(protocol::problem::kReferenceUnsuitable,
                                                  site.what + ": the face " + t.face.face + " of body " + t.face.body + " cannot be extended to its whole surface.",
                                                  {t.face.body, t.face.face});
                        return;
                    }
                    made.faces = {*whole};
                    made.named.resize(1);
                }
                made.shape = compoundOfFaces(made.faces);
            } else if constexpr (std::is_same_v<T, protocol::SplitBodyTool>) {
                if (auto missing = upstreamBody(t.body, ctx, site.what)) {
                    out.problem = std::move(missing);
                    return;
                }
                const auto state = ctx.body(t.body);
                const TopoDS_Shape solid = state->shape.shape;
                made.body = solid;
                made.shape = solid;
                for (TopExp_Explorer e(solid, TopAbs_FACE); e.More(); e.Next()) {
                    made.faces.push_back(TopoDS::Face(e.Current()));
                    const auto& all = state->shape.faces;
                    const auto it = std::find_if(all.begin(), all.end(), [&](const model::Named& n) { return n.shape.IsSame(e.Current()); });
                    made.named.push_back(it == all.end() ? model::Named{"", e.Current()} : *it);
                }
            } else {
                throw EngineError(protocol::err::kInternal, site.what + ": curves are no tool of a split body (the document check rules them out).");
            }
        },
        tool);
    if (!out.problem) out.tool = std::move(made);
    return out;
}

FaceTool faceToolOf(const protocol::SplitTool& tool, const Bnd_Box& reach, const StepContext& ctx, const GeomSite& site) {
    FaceTool out;
    std::visit(
        [&](const auto& t) {
            using T = std::decay_t<decltype(t)>;
            if constexpr (std::is_same_v<T, protocol::SplitPlaneTool>) {
                const ResolvedGeom g = resolveGeom(t.plane, GeomWant::Plane, ctx, fieldOf(site, "plane"));
                if (g.problem) out.problem = g.problem;
                else out.plane = planeFace(*g.plane, reach);
            } else if constexpr (std::is_same_v<T, protocol::SplitFaceTool>) {
                // The face as it is: a face tool of a split face is never extended (to cut along its whole surface, the user chooses a plane).
                const FoundParts found = findBodyPart(t.face.body, t.face.face, naming::RefKind::Face, naming::RefUse::Set, ctx, fieldOf(site, "face"));
                if (found.problem) {
                    out.problem = found.problem;
                    return;
                }
                std::vector<TopoDS_Face> faces;
                for (const model::Named* part : found.parts) faces.push_back(model::detail::faceInSolid(*found.body, *part));
                out.faces = compoundOfFaces(faces);
            } else if constexpr (std::is_same_v<T, protocol::SplitCurvesTool>) {
                const ResolvedCurves curves = resolveCurves(curveRefs(t), ctx, fieldOf(site, "curves"));
                if (curves.problem) {
                    out.problem = curves.problem;
                    return;
                }
                for (const ResolvedCurve& c : curves.curves) out.curves.push_back(*c.edge);
                if (t.project == "along" && t.direction) {
                    const ResolvedGeom g = resolveGeom(*t.direction, GeomWant::Axis, ctx, fieldOf(site, "direction"));
                    if (g.problem) out.problem = g.problem;
                    else out.along = g.axis->Direction();
                }
            } else {
                throw EngineError(protocol::err::kInternal, site.what + ": a body is no tool of a split face (the document check rules it out).");
            }
        },
        tool);
    return out;
}

std::vector<TopoDS_Edge> toolEdges(const TopoDS_Face& face, const FaceTool& tool, kernel::Interrupt& interrupt, const std::string& what) {
    if (tool.plane) return sectionEdges(face, *tool.plane, interrupt, what);
    if (tool.faces) return sectionEdges(face, *tool.faces, interrupt, what);
    return tool.along ? projectAlong(face, tool.curves, *tool.along) : projectNormal(face, tool.curves);
}

DirectionLookup directionOf(const protocol::GeomRef& ref, const StepContext& ctx, const GeomSite& site) {
    const GeomWant want = std::visit(
        [&](const auto& r) {
            using R = std::decay_t<decltype(r)>;
            if constexpr (std::is_same_v<R, protocol::OriginPlaneRef> || std::is_same_v<R, protocol::BodyFaceGeomRef>) return GeomWant::Plane;
            else if constexpr (std::is_same_v<R, protocol::ConstructionGeomRef>) return isConstructionPlane(ctx, r.step) ? GeomWant::Plane : GeomWant::Axis;
            else if constexpr (std::is_same_v<R, protocol::CoordinateSystemGeomRef>) return coordinateSystemPartWant(r.part) == GeomWant::Plane ? GeomWant::Plane : GeomWant::Axis;
            else return GeomWant::Axis;
        },
        ref);
    const ResolvedGeom g = resolveGeom(ref, want, ctx, site);
    DirectionLookup out;
    out.key = g.key;
    if (g.problem) out.problem = g.problem;
    else if (g.plane) out.direction = g.plane->Axis().Direction();
    else if (g.axis) out.direction = g.axis->Direction();
    return out;
}

} // namespace hc::features::split
