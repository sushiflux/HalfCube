#include "features/replace_face_ops.hpp"

#include "features/body_operation.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"
#include "naming/carry.hpp"

#include <BOPTools_AlgoTools3D.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakePrism.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <ElSLib.hxx>
#include <GeomAPI_ProjectPointOnSurf.hxx>
#include <Geom_ConicalSurface.hxx>
#include <Geom_CylindricalSurface.hxx>
#include <Geom_Plane.hxx>
#include <Geom_RectangularTrimmedSurface.hxx>
#include <Geom_Surface.hxx>
#include <GProp_GProps.hxx>
#include <IntCurvesFace_ShapeIntersector.hxx>
#include <IntTools_Context.hxx>
#include <NCollection_List.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Lin.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>
#include <limits>
#include <memory>
#include <optional>
#include <string>
#include <unordered_map>
#include <tuple>
#include <utility>
#include <vector>

namespace hc::features::face_replace {

using model::Named;
using model::detail::AncestorMap;
using model::detail::ShapeMap;

namespace {

constexpr double kPi = 3.14159265358979323846;
// A face of a piece of the column lies at a level of the column (an end cap, the face's own plane) when its centre is this close to it,
// relative to the column's half length, and its normal is the column's direction.
constexpr double kLevelTolerance = 1e-7;
// A planar target this close to the plane of a face (mm, and parallel to it) is that plane: the face stays as it is.
constexpr double kSamePlane = 1e-7;
// A face of the result lies on the target when a point inside it is this close to the target surface (mm), on top of the face's own
// tolerance.
constexpr double kOnTarget = 1e-5;
// A plane whose normal is closer than this to standing square on the column's direction (|cos|) runs along the column: the extra length a
// steep plane needs is not added for it, and the split then tells whether it separates the column's ends.
constexpr double kAlongColumn = 1e-3;

[[noreturn]] void cancelledNow(const Params& p) { throw EngineError(protocol::err::kCancelled, p.what + " was cancelled."); }

void stopIfCancelled(const Params& p) {
    if (p.cancelled && p.cancelled()) cancelledNow(p);
}

protocol::Problem problemOf(const char* code, const Params& p, const std::string& why, std::vector<std::string> refs) {
    refs.insert(refs.begin(), p.bodyId);
    return makeProblem(code, p.what + ": " + why, std::move(refs));
}

protocol::Problem kernelProblem(const Params& p, const std::string& why) {
    return makeProblem(protocol::problem::kKernelFailed, p.what + ": " + why, {p.step});
}

KernelStep refusedStep(protocol::Problem problem) {
    KernelStep k;
    k.problem = std::move(problem);
    return k;
}

double diagonalOf(const TopoDS_Shape& shape) {
    Bnd_Box box;
    BRepBndLib::Add(shape, box);
    return box.IsVoid() ? 0.0 : std::sqrt(box.SquareExtent());
}

std::vector<TopoDS_Shape> solidsOf(const TopoDS_Shape& shape) {
    std::vector<TopoDS_Shape> out;
    if (shape.IsNull()) return out;
    for (TopExp_Explorer ex(shape, TopAbs_SOLID); ex.More(); ex.Next()) out.push_back(ex.Current());
    return out;
}

TopoDS_Compound compoundOf(const std::vector<TopoDS_Shape>& shapes) {
    TopoDS_Compound compound;
    BRep_Builder builder;
    builder.MakeCompound(compound);
    for (const TopoDS_Shape& s : shapes) builder.Add(compound, s);
    return compound;
}

NCollection_List<TopoDS_Shape> listOf(const std::vector<TopoDS_Shape>& shapes) {
    NCollection_List<TopoDS_Shape> out;
    for (const TopoDS_Shape& s : shapes) out.Append(s);
    return out;
}

// The target's surface with its place in space, without the trim of a trimmed surface (the trim is what the face itself bounds).
occ::handle<Geom_Surface> basisSurface(const TopoDS_Face& face) {
    occ::handle<Geom_Surface> s = BRep_Tool::Surface(face);
    while (const auto trimmed = occ::down_cast<Geom_RectangularTrimmedSurface>(s)) s = trimmed->BasisSurface();
    return s;
}

// A square of the plane with half side `reach`, centred on the foot of `centre`.
TopoDS_Face planeAround(const gp_Pln& plane, const gp_Pnt& centre, double reach) {
    double u = 0.0, v = 0.0;
    ElSLib::Parameters(plane, centre, u, v);
    return BRepBuilderAPI_MakeFace(plane, u - reach, u + reach, v - reach, v + reach).Face();
}

// The target as a face that crosses the whole column of a face: every point of the column lies within `reach` of `centre`, and every
// point of the target within `reach` of a column point lies within `reach` of the foot of `centre` on the target, so a window of that
// size around the foot is enough. A cylinder is taken whole around, a cone up to its apex on the side the face lies on; a sphere, a
// torus and every other bounded surface whole; an unbounded surface of another kind only as far as the face (it may then miss parts
// of the column, which the split tells).
TopoDS_Face extendedTarget(const Target& t, const gp_Pnt& centre, double reach) {
    if (t.plane) return planeAround(*t.plane, centre, reach);
    const occ::handle<Geom_Surface> s = basisSurface(t.face);
    if (const auto plane = occ::down_cast<Geom_Plane>(s)) return planeAround(plane->Pln(), centre, reach);
    if (const auto cylinder = occ::down_cast<Geom_CylindricalSurface>(s)) {
        const gp_Ax3& ax = cylinder->Position();
        const double v0 = gp_Vec(ax.Location(), centre).Dot(gp_Vec(ax.Direction()));
        return BRepBuilderAPI_MakeFace(s, 0.0, 2.0 * kPi, v0 - reach, v0 + reach, Precision::Confusion()).Face();
    }
    if (const auto cone = occ::down_cast<Geom_ConicalSurface>(s)) {
        const gp_Ax3& ax = cone->Position();
        const double a = cone->SemiAngle();
        const double v0 = gp_Vec(ax.Location(), centre).Dot(gp_Vec(ax.Direction())) / std::cos(a);
        const double apex = -cone->RefRadius() / std::sin(a);
        double u1 = 0.0, u2 = 0.0, fv1 = 0.0, fv2 = 0.0;
        BRepTools::UVBounds(t.face, u1, u2, fv1, fv2);
        double v1 = std::min(v0, fv1) - reach, v2 = std::max(v0, fv2) + reach;
        if (0.5 * (fv1 + fv2) > apex) v1 = std::max(v1, apex);
        else v2 = std::min(v2, apex);
        return BRepBuilderAPI_MakeFace(s, 0.0, 2.0 * kPi, v1, v2, Precision::Confusion()).Face();
    }
    double u1 = 0.0, u2 = 0.0, v1 = 0.0, v2 = 0.0;
    s->Bounds(u1, u2, v1, v2);
    if (!Precision::IsInfinite(u1) && !Precision::IsInfinite(u2) && !Precision::IsInfinite(v1) && !Precision::IsInfinite(v2))
        return BRepBuilderAPI_MakeFace(s, u1, u2, v1, v2, Precision::Confusion()).Face();
    return t.face;
}

// How far `point` is from the target surface (the plane, or the surface of the face as far as it reaches).
double distanceToTarget(const Target& t, const gp_Pnt& point) {
    if (t.plane) return t.plane->Distance(point);
    const occ::handle<Geom_Surface> s = basisSurface(t.face);
    if (const auto plane = occ::down_cast<Geom_Plane>(s)) return plane->Pln().Distance(point);
    GeomAPI_ProjectPointOnSurf projection(point, s);
    if (projection.NbPoints() > 0) return projection.LowerDistance();
    BRepExtrema_DistShapeShape d(BRepBuilderAPI_MakeVertex(point).Vertex(), t.face);
    return d.IsDone() ? d.Value() : std::numeric_limits<double>::infinity();
}

// The kind of the target surface as BRepAdaptor_Surface names it (a face of the result on the target has the same kind).
GeomAbs_SurfaceType targetType(const Target& t) {
    if (t.plane) return GeomAbs_Plane;
    return BRepAdaptor_Surface(t.face).GetType();
}

// Where a face of a piece lies along the column: its position along n from the face's plane when it is a plane square to n (an end cap,
// a part of the cut at the face's own plane), nothing otherwise.
std::optional<double> levelOf(const TopoDS_Face& face, const gp_Pnt& origin, const gp_Dir& n) {
    const BRepAdaptor_Surface surface(face, false);
    if (surface.GetType() != GeomAbs_Plane) return std::nullopt;
    if (std::abs(std::abs(surface.Plane().Axis().Direction().Dot(n)) - 1.0) > 1e-9) return std::nullopt;
    return gp_Vec(origin, model::detail::centreOf(face)).Dot(gp_Vec(n));
}

bool atLevel(const std::optional<double>& level, double want, double far) {
    return level && std::abs(*level - want) <= kLevelTolerance * std::max(1.0, far);
}

double alongOf(const TopoDS_Shape& solid, const gp_Pnt& origin, const gp_Dir& n) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(solid, props);
    return gp_Vec(origin, props.CentreOfMass()).Dot(gp_Vec(n));
}

// How far a piece reaches from the face's plane along the column (its farthest corner): the fallback measure of a crossing.
double depthOf(const TopoDS_Shape& solid, const gp_Pnt& origin, const gp_Dir& n) {
    double depth = 0.0;
    for (TopExp_Explorer ex(solid, TopAbs_VERTEX); ex.More(); ex.Next())
        depth = std::max(depth, std::abs(gp_Vec(origin, BRep_Tool::Pnt(TopoDS::Vertex(ex.Current()))).Dot(gp_Vec(n))));
    return depth;
}

// The crossings of the line through `at` along n with the target nearest to the face's plane: the distance to the nearest one ahead (along
// n) and to the nearest one behind; infinity where the line meets none.
std::pair<double, double> nearestCrossings(const TopoDS_Face& target, const gp_Pnt& at, const gp_Dir& n, double far) {
    constexpr double none = std::numeric_limits<double>::infinity();
    double ahead = none, behind = none;
    IntCurvesFace_ShapeIntersector hit;
    hit.Load(target, Precision::Confusion());
    hit.Perform(gp_Lin(at, n), -far, far);
    if (hit.IsDone())
        for (int i = 1; i <= hit.NbPnt(); ++i) {
            const double w = hit.WParameter(i);
            if (w > 0.0) ahead = std::min(ahead, w);
            else if (w < 0.0) behind = std::min(behind, -w);
        }
    return {ahead, behind};
}

// One piece of the split column: on which side of the face it lies, whether it reaches the column's end cap on that side (no crossing
// with the target closes it there), and whether it becomes part of the body (outer) or leaves it (inner).
struct Piece {
    TopoDS_Shape solid;
    bool outer = false;
    bool open = false;
    bool used = false;
};

// What the column of one face gives: the pieces that leave the body and those that join it, or that the target misses some of the face.
struct ColumnResult {
    std::vector<TopoDS_Shape> cutters;
    std::vector<TopoDS_Shape> insides;
    bool misses = false;
    bool failed = false;
};

// The column of one face, split by the target and by the face's own plane. Every line of the column ends at the crossing with the target
// nearest to the face: the pieces at the face's plane are read in pairs, the piece ahead of a part of the face and the piece behind it.
//   - both reach their end caps: the target does not cross these lines (misses);
//   - only the piece behind is closed: the target lies behind, the body is cut back by that piece;
//   - only the piece ahead is closed: the target lies ahead, the body grows by that piece;
//   - both are closed (a cylinder around the lines, a target that bends back): the nearer crossing on a line through that part decides.
// A piece is used when one of the parts of the face it lies at says so (the case of a piece whose parts disagree, where the nearer
// crossing changes sides inside one part, is not handled more finely).
ColumnResult splitColumn(const TopoDS_Face& face, const gp_Pln& own, const gp_Dir& n, const gp_Pnt& origin, double far, const Target& target,
                         kernel::Interrupt& interrupt, const Params& p) {
    ColumnResult out;
    gp_Trsf back;
    back.SetTranslation(gp_Vec(n) * -far);
    const TopoDS_Shape low = BRepBuilderAPI_Transform(face, back, true).Shape();
    const TopoDS_Shape column = BRepPrimAPI_MakePrism(low, gp_Vec(n) * (2.0 * far)).Shape();
    const double reach = far + diagonalOf(face) + 10.0;
    const TopoDS_Face crossing = extendedTarget(target, origin, reach);
    stopIfCancelled(p);

    BRepAlgoAPI_Splitter split;
    split.SetArguments(listOf({column}));
    split.SetTools(listOf({crossing, planeAround(own, origin, reach)}));
    split.SetRunParallel(false);
    split.Build(interrupt.range());
    interrupt.throwIfStopped(p.what);
    if (split.HasErrors() || !split.IsDone()) {
        out.failed = true;
        return out;
    }
    const TopoDS_Shape result = split.Shape();

    ShapeMap solids;
    TopExp::MapShapes(result, TopAbs_SOLID, solids);
    std::vector<Piece> pieces;
    for (int i = 1; i <= solids.Extent(); ++i) {
        Piece piece;
        piece.solid = solids(i);
        piece.outer = alongOf(piece.solid, origin, n) > 0.0;
        for (TopExp_Explorer ex(piece.solid, TopAbs_FACE); ex.More() && !piece.open; ex.Next())
            piece.open = atLevel(levelOf(TopoDS::Face(ex.Current()), origin, n), piece.outer ? far : -far, far);
        pieces.push_back(piece);
    }
    stopIfCancelled(p);

    AncestorMap faceSolids;
    TopExp::MapShapesAndAncestors(result, TopAbs_FACE, TopAbs_SOLID, faceSolids);
    const occ::handle<IntTools_Context> context = new IntTools_Context();
    int parts = 0;
    for (int i = 1; i <= faceSolids.Extent(); ++i) {
        const TopoDS_Face part = TopoDS::Face(faceSolids.FindKey(i));
        if (!atLevel(levelOf(part, origin, n), 0.0, far)) continue;
        std::optional<std::size_t> ahead, behind;
        for (const TopoDS_Shape& s : faceSolids(i)) {
            const int k = solids.FindIndex(s);
            if (k < 1) continue;
            const auto at = static_cast<std::size_t>(k - 1);
            (pieces[at].outer ? ahead : behind) = at;
        }
        if (!ahead || !behind) continue;
        ++parts;
        Piece& up = pieces[*ahead];
        Piece& down = pieces[*behind];
        if (up.open && down.open) out.misses = true;
        else if (down.open) up.used = true;
        else if (up.open) down.used = true;
        else {
            double toAhead = std::numeric_limits<double>::infinity(), toBehind = toAhead;
            gp_Pnt at;
            gp_Pnt2d uv;
            if (BOPTools_AlgoTools3D::PointInFace(part, at, uv, context) == 0) std::tie(toAhead, toBehind) = nearestCrossings(crossing, at, n, far);
            if (!std::isfinite(toAhead) || !std::isfinite(toBehind)) {
                toAhead = depthOf(up.solid, origin, n);
                toBehind = depthOf(down.solid, origin, n);
            }
            (toAhead <= toBehind ? up : down).used = true;
        }
    }
    // The face's own plane always cuts the column; a split without that cut is a kernel failure, never a guess.
    if (parts == 0) out.failed = true;
    for (const Piece& piece : pieces)
        if (piece.used) (piece.outer ? out.insides : out.cutters).push_back(piece.solid);
    return out;
}

// The length of the column of a face: far enough out on both sides that the target crosses every line of the column inside it where it
// crosses at all. Twice the face's size and its distance to the target, and for a plane that stands steep to the face the farthest
// point where a line through a corner of the face's box meets it.
double farOf(const TopoDS_Face& face, const gp_Pnt& centre, const gp_Dir& n, const Target& t) {
    const double size = diagonalOf(face);
    double far = 2.0 * (size + distanceToTarget(t, centre)) + 10.0;
    std::optional<gp_Pln> plane = t.plane;
    if (!plane)
        if (const auto p = occ::down_cast<Geom_Plane>(basisSurface(t.face))) plane = p->Pln();
    if (plane) {
        const gp_Dir m = plane->Axis().Direction();
        const double cosine = m.Dot(n);
        if (std::abs(cosine) >= kAlongColumn) {
            Bnd_Box box;
            BRepBndLib::Add(face, box);
            double x0, y0, z0, x1, y1, z1;
            box.Get(x0, y0, z0, x1, y1, z1);
            for (const double x : {x0, x1})
                for (const double y : {y0, y1})
                    for (const double z : {z0, z1}) {
                        const double hit = gp_Vec(gp_Pnt(x, y, z), plane->Location()).Dot(gp_Vec(m)) / cosine;
                        far = std::max(far, 2.0 * std::abs(hit) + size + 10.0);
                    }
        }
    }
    return far;
}

// ------------------------------------------------------------------------------------------------ the history of both booleans

// What one boolean on the body did to a part: its images, nothing when the boolean removed it, the part itself when it left it alone. An
// operation that did not run (nothing to cut, nothing to add) leaves every part alone.
NCollection_List<TopoDS_Shape> through(BRepAlgoAPI_BooleanOperation* op, const TopoDS_Shape& s) {
    NCollection_List<TopoDS_Shape> out;
    if (!op) {
        out.Append(s);
        return out;
    }
    const NCollection_List<TopoDS_Shape>& modified = op->Modified(s);
    if (!modified.IsEmpty()) {
        for (const TopoDS_Shape& m : modified) out.Append(m);
        return out;
    }
    if (!op->IsDeleted(s)) out.Append(s);
    return out;
}

// The cut and then the fuse as one history: the parts of the body through the cut, each of what came out through the fuse. Composed by us,
// never with BRepTools_History::Merge (modify_body.hpp). The answers are kept, because ShapeHistory hands out references.
struct ReplaceRun {
    std::unique_ptr<BRepAlgoAPI_Cut> cut;
    std::unique_ptr<BRepAlgoAPI_Fuse> fuse;
    std::unordered_map<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher, TopTools_ShapeMapHasher> images;
    NCollection_List<TopoDS_Shape> none;

    const NCollection_List<TopoDS_Shape>& imageOf(const TopoDS_Shape& s) {
        if (const auto it = images.find(s); it != images.end()) return it->second;
        NCollection_List<TopoDS_Shape> out;
        for (const TopoDS_Shape& piece : through(cut.get(), s))
            for (const TopoDS_Shape& last : through(fuse.get(), piece)) out.Append(last);
        // A node-based map: the reference stays valid when later answers are added.
        return images.emplace(s, std::move(out)).first->second;
    }
    bool removed(const TopoDS_Shape& s) { return imageOf(s).IsEmpty(); }
    const NCollection_List<TopoDS_Shape>& modified(const TopoDS_Shape& s) {
        const NCollection_List<TopoDS_Shape>& image = imageOf(s);
        // A part both booleans left alone is unchanged: no image (carryNames keeps it as it is).
        if (image.Size() == 1 && image.First().IsSame(s)) return none;
        return image;
    }
};

// A boolean with lists of arguments and tools, stoppable; nullptr with the error text when it failed.
template <class Op>
std::unique_ptr<Op> runBoolean(const std::vector<TopoDS_Shape>& arguments, const std::vector<TopoDS_Shape>& tools, kernel::Interrupt& interrupt,
                               const Params& p) {
    auto op = std::make_unique<Op>();
    op->SetArguments(listOf(arguments));
    op->SetTools(listOf(tools));
    op->SetRunParallel(false);
    op->Build(interrupt.range());
    interrupt.throwIfStopped(p.what);
    if (op->HasErrors() || !op->IsDone()) return nullptr;
    return op;
}

} // namespace

KernelStep replaceFaces(const ModifyInput& in, const Params& p) {
    const std::vector<const Named*>& named = in.parts.at(0);

    // Only planar faces are replaced in this version: a curved face has no single direction its column could run along.
    std::vector<std::string> curved;
    std::vector<TopoDS_Face> faces;
    for (const Named* n : named) {
        const TopoDS_Face face = model::detail::faceInSolid(in.body, *n);
        if (BRepAdaptor_Surface(face, false).GetType() != GeomAbs_Plane) curved.push_back(n->name);
        faces.push_back(face);
    }
    if (!curved.empty())
        return refusedStep(problemOf(protocol::problem::kReplaceFaceUnsupported, p, "only planar faces can be replaced; the other faces are curved.", curved));
    stopIfCancelled(p);

    kernel::Interrupt interrupt(p.cancelled);
    std::vector<TopoDS_Shape> cutters, insides;
    std::vector<std::string> misses;
    for (std::size_t i = 0; i < faces.size(); ++i) {
        const TopoDS_Face& face = faces[i];
        const gp_Pln own = BRepAdaptor_Surface(face, false).Plane();
        const gp_Dir n = model::detail::outwardNormal(face, own);
        // A point of the face's plane near its middle (the centre of area of a planar face lies in its plane).
        const gp_Pnt centre = model::detail::centreOf(face);
        // A planar target that is the face's own plane leaves the face as it is.
        if (p.target.plane && p.target.plane->Axis().Direction().IsParallel(n, 1e-9) && p.target.plane->Distance(centre) <= kSamePlane) continue;
        const double far = farOf(face, centre, n, p.target);
        const ColumnResult column = splitColumn(face, own, n, centre, far, p.target, interrupt, p);
        if (column.failed) return refusedStep(kernelProblem(p, "the target could not be laid through the column of face " + named[i]->name + "."));
        if (column.misses) {
            misses.push_back(named[i]->name);
            continue;
        }
        cutters.insert(cutters.end(), column.cutters.begin(), column.cutters.end());
        insides.insert(insides.end(), column.insides.begin(), column.insides.end());
    }
    if (!misses.empty())
        return refusedStep(problemOf(protocol::problem::kReplaceFaceMisses, p,
                                     "the target does not cover the faces seen along their normals, so it cannot close the body there.", misses));

    // The two booleans on the body: cut back, then grow. Either is left out when it has nothing to do.
    auto run = std::make_shared<ReplaceRun>();
    TopoDS_Shape shape = in.body.shape;
    if (!cutters.empty()) {
        run->cut = runBoolean<BRepAlgoAPI_Cut>({shape}, cutters, interrupt, p);
        if (!run->cut) return refusedStep(kernelProblem(p, "the body could not be cut back to the target."));
        shape = run->cut->Shape();
    }
    if (!insides.empty()) {
        run->fuse = runBoolean<BRepAlgoAPI_Fuse>({shape}, insides, interrupt, p);
        if (!run->fuse) return refusedStep(kernelProblem(p, "the body could not be extended up to the target."));
        shape = run->fuse->Shape();
    }
    const std::vector<TopoDS_Shape> solids = solidsOf(shape);
    if (solids.empty()) return refusedStep(kernelProblem(p, "nothing of the body would be left; the target cuts all of it away."));
    stopIfCancelled(p);

    // The faces on the target: a point inside each face of the result lies on the target surface, and the face is of the same kind.
    naming::RolePart target;
    target.name = p.step + ":target";
    const GeomAbs_SurfaceType kind = targetType(p.target);
    const occ::handle<IntTools_Context> context = new IntTools_Context();
    for (TopExp_Explorer ex(shape, TopAbs_FACE); ex.More(); ex.Next()) {
        const TopoDS_Face face = TopoDS::Face(ex.Current());
        if (BRepAdaptor_Surface(face, false).GetType() != kind) continue;
        gp_Pnt point;
        gp_Pnt2d uv;
        if (BOPTools_AlgoTools3D::PointInFace(face, point, uv, context) != 0) continue;
        if (distanceToTarget(p.target, point) > kOnTarget + BRep_Tool::Tolerance(face)) continue;
        target.shapes.Append(face);
        if (p.target.named) target.on.emplace_back(face, *p.target.named);
    }

    KernelStep k;
    k.shape = solids.size() == 1 ? solids.front() : TopoDS_Shape(compoundOf(solids));
    k.history = naming::ShapeHistory{[run](const TopoDS_Shape& s) { return run->removed(s); },
                                     [run](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return run->modified(s); }};
    if (!target.shapes.IsEmpty()) k.roles.push_back(std::move(target));
    k.expect.solidCount = static_cast<int>(solids.size());
    k.keep = run;
    return k;
}

StepOutcome buildReplaceStep(const Params& p, const std::vector<std::string>& faceNames, const StepContext& ctx) {
    Params params = p;
    if (!params.cancelled) params.cancelled = ctx.cancelled();
    ModifyParams mp;
    mp.step = params.step;
    mp.what = params.what;
    mp.bodyId = params.bodyId;
    PartList list;
    list.field = "faces";
    list.kind = naming::RefKind::Face;
    list.names = faceNames;
    mp.lists.push_back(std::move(list));
    // The walls of the column are parts no name of the body reaches: they are named after their place (<step>:face#k) until the merge
    // below joins them into the side faces they continue.
    mp.newParts = true;
    kernel::Expectation expect;
    ModifiedBody changed = modifyBodyShape(mp, ctx, [&](const ModifyInput& in) {
        KernelStep k = replaceFaces(in, params);
        expect = k.expect;
        return k;
    });
    if (!changed.ok()) return failedOutcome(std::move(*changed.problem), std::move(changed.check));

    // A wall of the column that lies on the surface of the side face it continues becomes one face with it, under the side face's name.
    // The merge only joins faces and edges; the result is checked again all the same.
    model::BodyShape merged;
    try {
        model::OpHistory history = changed.body->history;
        merged = naming::mergeSameDomain(*changed.body, params.step, history);
        merged.history = std::move(history);
    } catch (const naming::NamingLost& e) {
        return failedOutcome(kernelProblem(params, std::string("the faces of the result could not be merged (") + e.what() + ")."), changed.check);
    } catch (const Standard_Failure&) {
        return failedOutcome(kernelProblem(params, "the kernel failed while the faces were merged (" + model::detail::describeFailure() + ")."), changed.check);
    }
    stopIfCancelled(params);
    const ToolCheck checked = checkTool(merged, expect, params.what + " after merging faces", params.cancelled);
    if (checked.problem) return failedOutcome(*checked.problem, checked.check);

    StepOutcome out;
    out.status.state = "ok";
    out.status.check = checked.check;
    out.bodies.emplace_back(params.bodyId, std::move(merged));
    return out;
}

} // namespace hc::features::face_replace
