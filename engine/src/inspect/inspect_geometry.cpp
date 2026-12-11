#include "inspect/inspect_geometry.hpp"

#include "generated/protocol.hpp"
#include "inspect/surface_integral.hpp"
#include "kernel/curve_length.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAlgoAPI_Common.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepGProp.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>
#include <NCollection_List.hxx>
#include <Poly_Triangulation.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <gp_Ax3.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <numeric>
#include <utility>

namespace hc::inspect {

namespace {

// How far the volume found with the moments may be from kernel::measureVolume: two independent rules; when they disagree, the moments
// are not to be trusted and are left out.
constexpr double kVolumeAgreement = 1e-6;

gp_Pnt middleOfVertices(const TopoDS_Shape& shape) {
    gp_XYZ sum(0.0, 0.0, 0.0);
    int count = 0;
    for (TopExp_Explorer it(shape, TopAbs_VERTEX); it.More(); it.Next(), ++count) sum += BRep_Tool::Pnt(TopoDS::Vertex(it.Current())).XYZ();
    return count > 0 ? gp_Pnt(sum / static_cast<double>(count)) : gp_Pnt();
}

// The largest distance of a corner of the shape's box from the point.
double reachFrom(const TopoDS_Shape& shape, const gp_Pnt& from) {
    Bnd_Box box;
    BRepBndLib::Add(shape, box, false);
    if (box.IsVoid()) return 0.0;
    const gp_XYZ a = box.CornerMin().XYZ() - from.XYZ(), b = box.CornerMax().XYZ() - from.XYZ();
    return gp_XYZ(std::max(std::abs(a.X()), std::abs(b.X())), std::max(std::abs(a.Y()), std::abs(b.Y())), std::max(std::abs(a.Z()), std::abs(b.Z()))).Modulus();
}

bool finite(const gp_Mat& m) {
    for (int i = 1; i <= 3; ++i)
        for (int j = 1; j <= 3; ++j)
            if (!std::isfinite(m.Value(i, j))) return false;
    return true;
}

} // namespace

MassOfShape massOf(const TopoDS_Shape& shape) {
    MassOfShape out;
    // The moments are gathered about a point near the shape: about the world origin they would be differences of large numbers for a
    // small body far away. The volume does not depend on the point.
    const gp_Pnt from = middleOfVertices(shape);
    if (kernel::hasFreeForm(shape)) {
        // The volume is the one every step check uses; only centre and inertia come from the moments.
        out.volume = kernel::measureVolume(shape);
        if (!std::isfinite(out.volume) || out.volume == 0.0) return out;
        const std::optional<VolumeMoments> m = volumeMoments(shape, from, out.volume, reachFrom(shape, from));
        if (!m || !(std::abs((*m)[0] - out.volume) <= kVolumeAgreement * std::abs(out.volume))) return out;
        const double volume = (*m)[0];
        const gp_XYZ c((*m)[1] / volume, (*m)[2] / volume, (*m)[3] / volume);
        // The integrals about the centre (parallel axis theorem), then the tensor with its signs.
        const double xx = (*m)[4] - volume * c.X() * c.X(), yy = (*m)[5] - volume * c.Y() * c.Y(), zz = (*m)[6] - volume * c.Z() * c.Z();
        const double xy = (*m)[7] - volume * c.X() * c.Y(), xz = (*m)[8] - volume * c.X() * c.Z(), yz = (*m)[9] - volume * c.Y() * c.Z();
        out.moments = MassOfShape::Moments{gp_Pnt(from.XYZ() + c), gp_Mat(yy + zz, -xy, -xz, -xy, xx + zz, -yz, -xz, -yz, xx + yy)};
        return out;
    }
    GProp_GProps props(from);
    BRepGProp::VolumeProperties(shape, props);
    out.volume = props.Mass();
    if (!std::isfinite(props.Mass()) || props.Mass() == 0.0) return out;
    const MassOfShape::Moments m{props.CentreOfMass(), props.MatrixOfInertia()};
    if (!std::isfinite(m.center.X()) || !std::isfinite(m.center.Y()) || !std::isfinite(m.center.Z()) || !finite(m.inertia)) return out;
    out.moments = m;
    return out;
}

double lengthOf(const TopoDS_Edge& edge) {
    if (BRep_Tool::Degenerated(edge)) return 0.0;
    return kernel::curveLength(BRepAdaptor_Curve(edge));
}

AreaOfShape areaOf(const TopoDS_Shape& faces) {
    AreaOfShape out;
    const gp_Pnt from = middleOfVertices(faces);
    GProp_GProps props(from);
    BRepGProp::SurfaceProperties(faces, props);
    out.area = props.Mass();
    if (!(out.area > 0.0)) return out;
    out.center = props.CentreOfMass();
    // The fixed rule is exact without free-form geometry and up to a percent off with it: then it only sets the scale.
    if (!kernel::hasFreeForm(faces)) return out;
    if (const std::optional<AreaMoments> m = areaMoments(faces, from, out.area, reachFrom(faces, from)); m && (*m)[0] > 0.0) {
        out.area = (*m)[0];
        out.center = gp_Pnt(from.XYZ() + gp_XYZ((*m)[1], (*m)[2], (*m)[3]) / out.area);
    }
    return out;
}

std::optional<std::vector<TopoDS_Face>> capOf(const TopoDS_Shape& solid, const gp_Pln& plane, const CancelCheck& cancelled, const std::string& what) {
    kernel::Interrupt interrupt(cancelled);
    interrupt.throwIfStopped(what);
    // The cutting face covers the solid from every side and no more: a square around the middle of its box, moved onto the plane.
    Bnd_Box box;
    BRepBndLib::Add(solid, box, false);
    if (box.IsVoid()) return std::vector<TopoDS_Face>{};
    const gp_Pnt lo = box.CornerMin(), hi = box.CornerMax();
    const gp_XYZ middle = (lo.XYZ() + hi.XYZ()) * 0.5;
    const double radius = 0.5 * lo.Distance(hi);
    const gp_XYZ normal = plane.Axis().Direction().XYZ();
    const double off = (middle - plane.Location().XYZ()) * normal;
    if (std::abs(off) > radius) return std::vector<TopoDS_Face>{};
    const gp_Pln local(gp_Ax3(gp_Pnt(middle - normal * off), plane.Axis().Direction(), plane.XAxis().Direction()));
    const double half = 1.1 * radius + 1.0;
    try {
        NCollection_List<TopoDS_Shape> arguments, tools;
        arguments.Append(solid);
        tools.Append(BRepBuilderAPI_MakeFace(local, -half, half, -half, half).Face());
        BRepAlgoAPI_Common common;
        common.SetArguments(arguments);
        common.SetTools(tools);
        common.SetNonDestructive(true);  // the solid is a cached body: its tolerances stay as they are
        common.SetRunParallel(false);
        common.Build(interrupt.range());
        interrupt.throwIfStopped(what);
        if (!common.IsDone() || common.HasErrors()) return std::nullopt;
        std::vector<TopoDS_Face> out;
        for (TopExp_Explorer it(common.Shape(), TopAbs_FACE); it.More(); it.Next()) out.push_back(TopoDS::Face(it.Current()));
        return out;
    } catch (const Standard_Failure&) {
        interrupt.throwIfStopped(what);
        return std::nullopt;
    }
}

// ------------------------------------------------------------------------------------------------ rays against triangles

std::vector<gp_XYZ> trianglesOf(const TopoDS_Shape& meshed) {
    std::vector<gp_XYZ> out;
    for (TopExp_Explorer it(meshed, TopAbs_FACE); it.More(); it.Next()) {
        TopLoc_Location location;
        const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(TopoDS::Face(it.Current()), location);
        if (mesh.IsNull()) continue;
        const gp_Trsf place = location.Transformation();
        for (int k = 1; k <= mesh->NbTriangles(); ++k) {
            int a = 0, b = 0, c = 0;
            mesh->Triangle(k).Get(a, b, c);
            for (const int node : {a, b, c}) out.push_back(mesh->Node(node).Transformed(place).XYZ());
        }
    }
    return out;
}

std::vector<gp_XYZ> trianglesOf(const mesh::TriangleMesh& mesh) {
    std::vector<gp_XYZ> out;
    out.reserve(mesh.triangles.size() * 3);
    for (const mesh::Triangle& t : mesh.triangles)
        for (const std::uint32_t corner : t) {
            const mesh::Point& p = mesh.points[corner];
            out.emplace_back(p[0], p[1], p[2]);
        }
    return out;
}

namespace {

constexpr std::size_t kLeafTriangles = 4;
// The tree halves the number of triangles at each level, so 2^32 triangles need a depth of 32; the walk keeps one waiting node a level.
constexpr std::size_t kStackSize = 64;
// How far outside its edges (as a share of the triangle) a ray still meets it: without it, rounding lets a ray slip through between two
// triangles that share the edge.
constexpr double kEdgeSlack = 1e-12;

} // namespace

TriangleBvh::TriangleBvh(std::vector<gp_XYZ> corners, const CancelCheck& cancelled, const std::string& what) : corners_(std::move(corners)) {
    const std::size_t count = corners_.size() / 3;
    if (count >= std::numeric_limits<std::uint32_t>::max())
        throw EngineError(protocol::err::kInternal, "A ray test was asked for " + std::to_string(count) + " triangles, more than it can number.");
    order_.resize(count);
    std::iota(order_.begin(), order_.end(), 0u);
    if (count == 0) return;
    nodes_.reserve(2 * (count / (kLeafTriangles / 2) + 1));
    build(0, count, cancelled, what);
}

std::uint32_t TriangleBvh::build(std::size_t first, std::size_t count, const CancelCheck& cancelled, const std::string& what) {
    // Large parts only: the small ones are done faster than the check is worth.
    if (count > 10000) throwIfCancelled(cancelled, what);
    constexpr double kFar = std::numeric_limits<double>::infinity();
    Node node;
    node.lo = gp_XYZ(kFar, kFar, kFar);
    node.hi = gp_XYZ(-kFar, -kFar, -kFar);
    for (std::size_t i = first; i < first + count; ++i)
        for (std::size_t c = 0; c < 3; ++c) {
            const gp_XYZ& p = corners_[3 * static_cast<std::size_t>(order_[i]) + c];
            node.lo.SetCoord(std::min(node.lo.X(), p.X()), std::min(node.lo.Y(), p.Y()), std::min(node.lo.Z(), p.Z()));
            node.hi.SetCoord(std::max(node.hi.X(), p.X()), std::max(node.hi.Y(), p.Y()), std::max(node.hi.Z(), p.Z()));
        }
    const auto id = static_cast<std::uint32_t>(nodes_.size());
    if (count <= kLeafTriangles) {
        node.first = static_cast<std::uint32_t>(first);
        node.count = static_cast<std::uint32_t>(count);
        nodes_.push_back(node);
        return id;
    }
    nodes_.push_back(node);
    // Halved at the median along the longest side of the box, by the middles of the triangles.
    const gp_XYZ size = node.hi - node.lo;
    const int axis = size.X() > size.Y() ? (size.X() > size.Z() ? 1 : 3) : (size.Y() > size.Z() ? 2 : 3);
    const auto middle = [&](std::uint32_t t) {
        const std::size_t at = 3 * static_cast<std::size_t>(t);
        return corners_[at].Coord(axis) + corners_[at + 1].Coord(axis) + corners_[at + 2].Coord(axis);
    };
    const auto begin = order_.begin() + static_cast<std::ptrdiff_t>(first);
    const std::size_t half = count / 2;
    std::nth_element(begin, begin + static_cast<std::ptrdiff_t>(half), begin + static_cast<std::ptrdiff_t>(count),
                     [&](std::uint32_t a, std::uint32_t b) { return middle(a) < middle(b); });
    const std::uint32_t left = build(first, half, cancelled, what);
    const std::uint32_t right = build(first + half, count - half, cancelled, what);
    nodes_[id].left = left;
    nodes_[id].right = right;
    return id;
}

// Hands every triangle the ray meets between `from` and `to` to found(hit), which answers the new end of the search: a smaller `to`
// when only nearer triangles count, anything below `from` to stop.
template <class Found>
void TriangleBvh::walk(const gp_XYZ& origin, const gp_XYZ& direction, double from, double to, Found&& found) const {
    if (nodes_.empty()) return;
    const std::array<double, 3> o{origin.X(), origin.Y(), origin.Z()}, d{direction.X(), direction.Y(), direction.Z()};
    std::array<std::uint32_t, kStackSize> stack{};
    std::size_t waiting = 0;
    stack[waiting++] = 0;
    while (waiting > 0 && to >= from) {
        const Node& node = nodes_[stack[--waiting]];
        const std::array<double, 3> lo{node.lo.X(), node.lo.Y(), node.lo.Z()}, hi{node.hi.X(), node.hi.Y(), node.hi.Z()};
        double enter = from, leave = to;
        bool miss = false;
        for (std::size_t a = 0; a < 3 && !miss; ++a) {
            if (d[a] == 0.0) {
                miss = o[a] < lo[a] || o[a] > hi[a];
                continue;
            }
            const double t1 = (lo[a] - o[a]) / d[a], t2 = (hi[a] - o[a]) / d[a];
            enter = std::max(enter, std::min(t1, t2));
            leave = std::min(leave, std::max(t1, t2));
            // The slack keeps a ray that runs exactly along a side of the box.
            miss = enter > leave + 1e-12 * (std::abs(enter) + std::abs(leave));
        }
        if (miss) continue;
        if (node.count == 0) {
            stack[waiting++] = node.left;
            stack[waiting++] = node.right;
            continue;
        }
        for (std::uint32_t i = node.first; i < node.first + node.count; ++i) {
            const std::size_t at = 3 * static_cast<std::size_t>(order_[i]);
            const gp_XYZ p0 = corners_[at], e1 = corners_[at + 1] - p0, e2 = corners_[at + 2] - p0;
            const gp_XYZ pv = direction ^ e2;
            const double det = e1 * pv;
            // Parallel to the plane of the triangle, measured against the size of its edges; also a triangle without an area.
            if (std::abs(det) <= 1e-12 * e1.Modulus() * e2.Modulus() * direction.Modulus()) continue;
            const gp_XYZ to0 = origin - p0;
            const double u = (to0 * pv) / det;
            if (u < -kEdgeSlack || u > 1.0 + kEdgeSlack) continue;
            const gp_XYZ qv = to0 ^ e1;
            const double v = (direction * qv) / det;
            if (v < -kEdgeSlack || u + v > 1.0 + kEdgeSlack) continue;
            const double distance = (e2 * qv) / det;
            if (!(distance > from) || distance > to) continue;
            to = found(Hit{distance, static_cast<std::size_t>(order_[i])});
            if (to < from) return;
        }
    }
}

bool TriangleBvh::blocked(const gp_XYZ& origin, const gp_XYZ& direction, double from) const {
    bool any = false;
    walk(origin, direction, from, std::numeric_limits<double>::infinity(), [&](const Hit&) {
        any = true;
        return -std::numeric_limits<double>::infinity();
    });
    return any;
}

std::optional<TriangleBvh::Hit> TriangleBvh::nearest(const gp_XYZ& origin, const gp_XYZ& direction, double from) const {
    std::optional<Hit> best;
    walk(origin, direction, from, std::numeric_limits<double>::infinity(), [&](const Hit& hit) {
        best = hit;
        return hit.distance;
    });
    return best;
}

} // namespace hc::inspect
