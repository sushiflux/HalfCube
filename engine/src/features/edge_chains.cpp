#include "features/edge_chains.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRep_Tool.hxx>
#include <ChFi3d.hxx>
#include <Geom2d_Curve.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>

#include <map>
#include <numbers>
#include <numeric>
#include <optional>

namespace hc::features {

namespace {

using ShapeSet = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;
using AncestorMap = NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>;

enum class EdgeKind { Sharp, Smooth, Other };

// ChFi3d::IsTangentFaces (OCCT 8.0.2, ChFi3d.cxx) samples the edge from its first parameter on and fails at the first sample
// where LocalAnalysis_SurfaceContinuity is not G1, i.e. where the normals of the two faces differ by more than 0.1 rad (folded
// to at most 90 degrees). Twice that is clearly sharp, with room for the different ways the normal is computed.
constexpr double kClearlySharp = 0.2;
// The angular tolerance of BRepFilletAPI_MakeFillet (ChFi3d_FilBuilder, Ta = 1e-2), used where its contour walk uses it.
constexpr double kAngular = 1.0e-2;

// The angle between the normals of the two faces at the first parameter of the edge (as IsTangentFaces takes it, from the
// pcurve on the second face), folded to [0, pi/2] so face orientations do not matter; nothing where a normal is not defined.
std::optional<double> startAngle(const TopoDS_Edge& edge, const TopoDS_Face& f1, const TopoDS_Face& f2) {
    double first = 0.0, last = 0.0, first1 = 0.0, last1 = 0.0;
    const occ::handle<Geom2d_Curve> c1 = BRep_Tool::CurveOnSurface(edge, f1, first1, last1);
    const occ::handle<Geom2d_Curve> c2 = BRep_Tool::CurveOnSurface(edge, f2, first, last);
    if (c1.IsNull() || c2.IsNull()) return std::nullopt;
    const auto normal = [](const TopoDS_Face& face, const gp_Pnt2d& uv) -> std::optional<gp_Vec> {
        const BRepAdaptor_Surface s(face, false);
        gp_Pnt p;
        gp_Vec du, dv;
        s.D1(uv.X(), uv.Y(), p, du, dv);
        const gp_Vec n = du.Crossed(dv);
        if (n.Magnitude() < 1e-12) return std::nullopt;
        return n;
    };
    const auto n1 = normal(f1, c1->Value(first));
    const auto n2 = normal(f2, c2->Value(first));
    if (!n1 || !n2) return std::nullopt;
    const double angle = n1->Angle(*n2);
    return angle > std::numbers::pi / 2 ? std::numbers::pi - angle : angle;
}

// Sharp: between two different faces that are not tangent (G1) along it, so a fillet can round it. Smooth: between two tangent
// faces, or a seam (one face on both sides), or degenerate; a contour runs past such edges. Other: an edge with one face or
// more than two (open shells, non-manifold), where the fillet builder never continues.
EdgeKind kindOf(const TopoDS_Edge& edge, const NCollection_List<TopoDS_Shape>& faces) {
    if (BRep_Tool::Degenerated(edge)) return EdgeKind::Smooth;
    ShapeSet distinct;
    for (const TopoDS_Shape& f : faces) distinct.Add(f);
    if (distinct.Extent() == 1 && BRep_Tool::IsClosed(edge, TopoDS::Face(distinct(1)))) return EdgeKind::Smooth;
    if (distinct.Extent() != 2) return EdgeKind::Other;
    const TopoDS_Face f1 = TopoDS::Face(distinct(1)), f2 = TopoDS::Face(distinct(2));
    try {
        // The answer of ChFi3d::IsTangentFaces, cheaper where it is clear: a continuity the kernel stored is its first test, and
        // where the normals at the start of the edge (its first sample) differ by clearly more than its G1 tolerance it fails.
        if (BRep_Tool::Continuity(edge, f1, f2) != GeomAbs_C0) return EdgeKind::Smooth;
        if (const auto angle = startAngle(edge, f1, f2); angle && *angle > kClearlySharp) return EdgeKind::Sharp;
        return ChFi3d::IsTangentFaces(edge, f1, f2, GeomAbs_G1) ? EdgeKind::Smooth : EdgeKind::Sharp;
    } catch (const Standard_Failure&) {
        return EdgeKind::Other;
    }
}

// The unit tangent of the edge at its end at v, pointing from v into the edge; nothing for a closed edge (both ends at v) or
// where the curve has no tangent.
std::optional<gp_Vec> tangentAway(const TopoDS_Edge& edge, const TopoDS_Vertex& v) {
    TopoDS_Vertex a, b;
    TopExp::Vertices(edge, a, b);
    if (a.IsSame(b)) return std::nullopt;
    TopoDS_Edge forward = edge;
    forward.Orientation(TopAbs_FORWARD);
    const BRepAdaptor_Curve curve(forward);
    gp_Pnt p;
    gp_Vec d;
    curve.D1(BRep_Tool::Parameter(v, forward), p, d);
    if (d.Magnitude() < 1e-12) return std::nullopt;
    d.Normalize();
    // At the start of the curve the derivative points into the edge, at its end out of it.
    TopoDS_Vertex start, end;
    TopExp::Vertices(forward, start, end);
    return start.IsSame(v) ? d : -d;
}

// Whether the two faces of the edge are tangent at its end v (ChFi3d_Builder_1.cxx TangentExtremity: oriented normals within the
// angular tolerance). The contour walk then only continues in a straight line.
bool facesTangentAt(const TopoDS_Edge& edge, const TopoDS_Vertex& v, const NCollection_List<TopoDS_Shape>& faces) {
    ShapeSet distinct;
    for (const TopoDS_Shape& f : faces) distinct.Add(f);
    if (distinct.Extent() != 2) return false;
    gp_Vec n[2];
    for (int i = 0; i < 2; ++i) {
        TopoDS_Face face = TopoDS::Face(distinct(i + 1));
        const TopAbs_Orientation o = face.Orientation();
        face.Orientation(TopAbs_FORWARD);
        TopoDS_Edge e = edge;
        e.Orientation(TopAbs_FORWARD);
        double f = 0.0, l = 0.0;
        const occ::handle<Geom2d_Curve> pc = BRep_Tool::CurveOnSurface(e, face, f, l);
        if (pc.IsNull()) return false;
        const gp_Pnt2d uv = pc->Value(BRep_Tool::Parameter(v, e, face));
        const BRepAdaptor_Surface s(face);
        BRepLProp_SLProps props(s, uv.X(), uv.Y(), 1, 1e-9);
        if (!props.IsNormalDefined()) return false;
        n[i] = gp_Vec(props.Normal());
        if (o == TopAbs_REVERSED) n[i].Reverse();
    }
    return n[0].Angle(n[1]) < kAngular;
}

int findRoot(std::vector<int>& parent, int i) {
    while (parent[static_cast<std::size_t>(i)] != i) {
        parent[static_cast<std::size_t>(i)] = parent[static_cast<std::size_t>(parent[static_cast<std::size_t>(i)])];
        i = parent[static_cast<std::size_t>(i)];
    }
    return i;
}

// Chain numbers from a grouping of the edges of edgeFaces (index -> group, groups of one edge have no number).
std::vector<int> numbered(const model::BodyShape& body, const AncestorMap& edgeFaces, const std::function<int(int)>& groupOf, const std::function<int(int)>& sizeOf) {
    std::vector<int> out(body.edges.size(), 0);
    std::map<int, int> numbers;  // group -> chain number
    for (std::size_t i = 0; i < body.edges.size(); ++i) {
        const int k = edgeFaces.FindIndex(body.edges[i].shape);
        if (k <= 0) continue;
        const int group = groupOf(k);
        if (group <= 0 || sizeOf(group) < 2) continue;
        out[i] = numbers.try_emplace(group, static_cast<int>(numbers.size()) + 1).first->second;
    }
    return out;
}

} // namespace

std::vector<int> edgeChains(const model::BodyShape& body, const std::function<void()>& stop) {
    if (body.edges.size() < 2) return std::vector<int>(body.edges.size(), 0);

    AncestorMap edgeFaces, vertexEdges;
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_VERTEX, TopAbs_EDGE, vertexEdges);
    std::vector<EdgeKind> kinds(static_cast<std::size_t>(edgeFaces.Extent()) + 1, EdgeKind::Other);
    for (int i = 1; i <= edgeFaces.Extent(); ++i) {
        if (stop && i % 256 == 0) stop();
        kinds[static_cast<std::size_t>(i)] = kindOf(TopoDS::Edge(edgeFaces.FindKey(i)), edgeFaces(i));
    }

    // The contour walk of the fillet builder (ChFi3d_Builder::PerformElement with FaceTangency) joins two edges at a vertex
    // where exactly these two edges are sharp and every other edge is smooth (with two faces), unless the contour would turn
    // back there (the directions of travel more than 90 degrees apart) or, where the faces of one of them are tangent at that
    // vertex, would not go straight on. Joined pairs make the chains.
    std::vector<int> parent(kinds.size());
    std::iota(parent.begin(), parent.end(), 0);
    for (int v = 1; v <= vertexEdges.Extent(); ++v) {
        if (stop && v % 256 == 0) stop();
        ShapeSet edges;
        for (const TopoDS_Shape& e : vertexEdges(v))
            if (e.Orientation() != TopAbs_INTERNAL && e.Orientation() != TopAbs_EXTERNAL && !BRep_Tool::Degenerated(TopoDS::Edge(e))) edges.Add(e);
        int sharp[2] = {0, 0};
        int nSharp = 0;
        bool blocked = false;
        for (int k = 1; k <= edges.Extent() && !blocked; ++k) {
            const int i = edgeFaces.FindIndex(edges(k));
            const EdgeKind kind = i > 0 ? kinds[static_cast<std::size_t>(i)] : EdgeKind::Other;
            if (kind == EdgeKind::Other) blocked = true;
            if (kind == EdgeKind::Sharp) {
                if (nSharp == 2) blocked = true;
                else sharp[nSharp++] = i;
            }
        }
        if (blocked || nSharp != 2) continue;
        const TopoDS_Vertex vertex = TopoDS::Vertex(vertexEdges.FindKey(v));
        const TopoDS_Edge e0 = TopoDS::Edge(edgeFaces.FindKey(sharp[0])), e1 = TopoDS::Edge(edgeFaces.FindKey(sharp[1]));
        try {
            const auto t0 = tangentAway(e0, vertex), t1 = tangentAway(e1, vertex);
            if (!t0 || !t1) continue;
            // Travel arrives along -t0 and leaves along t1.
            const double turn = (-*t0).Angle(*t1);
            if (turn >= std::numbers::pi / 2) continue;
            if (turn >= kAngular && (facesTangentAt(e0, vertex, edgeFaces(sharp[0])) || facesTangentAt(e1, vertex, edgeFaces(sharp[1])))) continue;
        } catch (const Standard_Failure&) {
            continue;
        }
        parent[static_cast<std::size_t>(findRoot(parent, sharp[0]))] = findRoot(parent, sharp[1]);
    }
    std::vector<int> size(parent.size(), 0);
    for (int i = 1; i < static_cast<int>(parent.size()); ++i) ++size[static_cast<std::size_t>(findRoot(parent, i))];
    return numbered(
        body, edgeFaces, [&](int k) { return findRoot(parent, k); }, [&](int group) { return size[static_cast<std::size_t>(group)]; });
}

std::vector<int> edgeChainsOfBuilder(const model::BodyShape& body) {
    AncestorMap edgeFaces;
    TopExp::MapShapesAndAncestors(body.shape, TopAbs_EDGE, TopAbs_FACE, edgeFaces);
    BRepFilletAPI_MakeFillet builder(body.shape);
    for (int i = 1; i <= edgeFaces.Extent(); ++i) {
        const TopoDS_Edge edge = TopoDS::Edge(edgeFaces.FindKey(i));
        if (builder.Contour(edge) != 0) continue;
        try {
            builder.Add(edge);
        } catch (const Standard_Failure&) {
            // An edge the builder refuses (e.g. Standard_ConstructionError "only 2 faces") is in no chain.
        }
    }
    return numbered(
        body, edgeFaces, [&](int k) { return builder.Contour(TopoDS::Edge(edgeFaces.FindKey(k))); }, [&](int contour) { return builder.NbEdges(contour); });
}

} // namespace hc::features
