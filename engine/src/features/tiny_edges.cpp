#include "features/tiny_edges.hpp"

#include "kernel/curve_length.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepTools_History.hxx>
#include <BRepTools_ReShape.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Vertex.hxx>

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <map>
#include <numeric>
#include <utility>
#include <vector>

namespace hc::features {

namespace {

using model::detail::AncestorMap;
using model::detail::ShapeMap;

// The volume may only change by what the widened vertices make of the integration, far below what any check of a step allows.
constexpr double kSameVolume = 1e-6;

int rootOf(std::vector<int>& parent, int i) {
    while (parent[static_cast<std::size_t>(i)] != i) i = parent[static_cast<std::size_t>(i)] = parent[static_cast<std::size_t>(parent[static_cast<std::size_t>(i)])];
    return i;
}

bool isTiny(const TopoDS_Edge& edge, const TopoDS_Vertex& a, const TopoDS_Vertex& b) {
    if (a.IsNull() || b.IsNull() || a.IsSame(b)) return false;
    // The ends first: the length costs an integral, and nearly every edge is settled without it.
    if (BRep_Tool::Pnt(a).Distance(BRep_Tool::Pnt(b)) > kTinyEdgeMm + BRep_Tool::Tolerance(a) + BRep_Tool::Tolerance(b)) return false;
    return kernel::curveLength(BRepAdaptor_Curve(edge)) <= kTinyEdgeMm;
}

} // namespace

std::optional<WithoutTinyEdges> withoutTinyEdges(const model::BodyShape& body, const std::string& step) {
    try {
        ShapeMap edges, vertices;
        TopExp::MapShapes(body.shape, TopAbs_EDGE, edges);
        TopExp::MapShapes(body.shape, TopAbs_VERTEX, vertices);
        std::vector<int> parent(static_cast<std::size_t>(vertices.Extent()) + 1);
        std::iota(parent.begin(), parent.end(), 0);
        std::vector<TopoDS_Edge> tiny;
        for (int i = 1; i <= edges.Extent(); ++i) {
            const TopoDS_Edge edge = TopoDS::Edge(edges(i));
            if (BRep_Tool::Degenerated(edge)) continue;
            TopoDS_Vertex a, b;
            TopExp::Vertices(edge, a, b);
            if (!isTiny(edge, a, b)) continue;
            tiny.push_back(edge);
            parent[static_cast<std::size_t>(rootOf(parent, vertices.FindIndex(a)))] = rootOf(parent, vertices.FindIndex(b));
        }
        if (tiny.empty()) return std::nullopt;

        // The vertices that become one.
        std::map<int, std::vector<int>> groups;
        for (int i = 1; i <= vertices.Extent(); ++i) groups[rootOf(parent, i)].push_back(i);
        AncestorMap edgesAt;
        TopExp::MapShapesAndAncestors(body.shape, TopAbs_VERTEX, TopAbs_EDGE, edgesAt);

        const occ::handle<BRepTools_ReShape> reshape = new BRepTools_ReShape;
        const BRep_Builder builder;
        for (const auto& [root, members] : groups) {
            if (members.size() < 2) continue;
            // The new vertex stands where the most edges end: there the body has its corner, the other end is the crossing that missed it.
            const int stays = *std::max_element(members.begin(), members.end(), [&](int x, int y) { return edgesAt.FindFromKey(vertices(x)).Extent() < edgesAt.FindFromKey(vertices(y)).Extent(); });
            const gp_Pnt at = BRep_Tool::Pnt(TopoDS::Vertex(vertices(stays)));
            double tolerance = 0.0;
            for (const int m : members) {
                const TopoDS_Vertex v = TopoDS::Vertex(vertices(m));
                const double away = at.Distance(BRep_Tool::Pnt(v));
                // A row of tiny edges that leads somewhere is a curve of the body, not a missed crossing.
                if (away > kTinyEdgeMm) return std::nullopt;
                tolerance = std::max(tolerance, away + BRep_Tool::Tolerance(v));
            }
            TopoDS_Vertex one;
            builder.MakeVertex(one, at, tolerance);
            for (const int m : members) reshape->Replace(vertices(m).Oriented(TopAbs_FORWARD), one);
        }
        // Every other edge keeps two ends: one whose ends became the same vertex would turn into a loop.
        for (int i = 1; i <= edges.Extent(); ++i) {
            const TopoDS_Edge edge = TopoDS::Edge(edges(i));
            if (BRep_Tool::Degenerated(edge) || std::any_of(tiny.begin(), tiny.end(), [&](const TopoDS_Edge& t) { return t.IsSame(edge); })) continue;
            TopoDS_Vertex a, b;
            TopExp::Vertices(edge, a, b);
            if (a.IsNull() || b.IsNull() || a.IsSame(b)) continue;
            if (rootOf(parent, vertices.FindIndex(a)) == rootOf(parent, vertices.FindIndex(b))) return std::nullopt;
        }
        for (const TopoDS_Edge& edge : tiny) reshape->Remove(edge.Oriented(TopAbs_FORWARD));
        const TopoDS_Shape shape = reshape->Apply(body.shape);
        if (shape.IsNull()) return std::nullopt;

        // Still the same body, only without those edges.
        const kernel::ShapeFacts facts = kernel::inspectShape(shape);
        ShapeMap edgesLeft, solids;
        TopExp::MapShapes(shape, TopAbs_EDGE, edgesLeft);
        TopExp::MapShapes(body.shape, TopAbs_SOLID, solids);
        const double before = kernel::measureVolume(body.shape);
        if (!facts.valid || facts.faceCount != static_cast<int>(body.faces.size()) || facts.solidCount != solids.Extent() ||
            edgesLeft.Extent() != edges.Extent() - static_cast<int>(tiny.size()) || !(std::abs(facts.volume - before) <= kSameVolume * std::abs(before)))
            return std::nullopt;

        WithoutTinyEdges out;
        const occ::handle<BRepTools_History> made = reshape->History();
        out.history = naming::ShapeHistory{[made](const TopoDS_Shape& s) { return made->IsRemoved(s); },
                                           [made](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& { return made->Modified(s); }};
        model::OpHistory names;
        names.step = step;
        out.body = naming::carryBody(shape, body, out.history, step, false, names);
        return out;
    } catch (const naming::NamingLost&) {
        return std::nullopt;
    } catch (const Standard_Failure&) {
        return std::nullopt;
    }
}

} // namespace hc::features
