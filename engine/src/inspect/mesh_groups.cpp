// analysis.meshFaceGroups: the triangles of a mesh body grouped at its creases.
#include "inspect/commands.hpp"
#include "mesh/mesh_body.hpp"
#include "mesh/mesh_edges.hpp"
#include "model/local_points.hpp"
#include "model/payload.hpp"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <limits>
#include <numbers>
#include <numeric>
#include <set>
#include <span>
#include <string>
#include <utility>
#include <vector>

namespace hc::inspect {

namespace {

using mesh::EdgeUse;
using mesh::Point;

// Mesh files hold rounded coordinates: two triangles of one flat face differ by a little, and a fold of exactly the chosen angle is as
// often a little above it as below.
constexpr double kAngleToleranceDeg = 0.001;

// Sets of triangles that are joined pair by pair.
class Sets {
public:
    explicit Sets(std::size_t count) : parent_(count) { std::iota(parent_.begin(), parent_.end(), 0u); }

    std::uint32_t root(std::uint32_t t) {
        while (parent_[t] != t) {
            parent_[t] = parent_[parent_[t]];
            t = parent_[t];
        }
        return t;
    }
    // The set keeps the lower number, so the root is its first triangle.
    void join(std::uint32_t a, std::uint32_t b) {
        a = root(a);
        b = root(b);
        if (a < b) parent_[b] = a;
        else parent_[a] = b;
    }

private:
    std::vector<std::uint32_t> parent_;
};

double dot(const std::array<double, 3>& a, const std::array<double, 3>& b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

// The unit normal and the area of a triangle; both 0 when it has none.
std::pair<Point, double> normalOf(const mesh::TriangleMesh& m, const mesh::Triangle& t) {
    if (mesh::hasRepeatedCorner(t)) return {Point{}, 0.0};
    const Point &a = m.points[t[0]], &b = m.points[t[1]], &c = m.points[t[2]];
    const Point u{b[0] - a[0], b[1] - a[1], b[2] - a[2]}, v{c[0] - a[0], c[1] - a[1], c[2] - a[2]};
    const Point n{u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]};
    const double length = std::sqrt(dot(n, n));
    if (!(length > 0.0)) return {Point{}, 0.0};
    return {Point{n[0] / length, n[1] / length, n[2] / length}, 0.5 * length};
}

double angleDeg(const Point& a, const Point& b) {
    const Point x{a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]};
    return std::atan2(std::sqrt(dot(x, x)), dot(a, b)) * 180.0 / std::numbers::pi;
}

// Where a triangle with an area lies at a piece of triangles without one.
struct PieceSide {
    std::uint32_t piece = 0;     // the set of the piece
    std::uint32_t triangle = 0;
    std::uint32_t from = 0, to = 0;  // the two points of the side
};

// Triangles without an area that hang together lie on one line. Two triangles that meet along that line, one on each side of the piece,
// are neighbours as if the line were an edge of both: visit(a, b) for each such pair. A stretch of the line with another number of
// triangles at it has none, as an edge of three triangles has none. `sides` are those of one piece.
template <class Visit>
void acrossPiece(const mesh::TriangleMesh& m, std::span<const PieceSide> sides, Visit&& visit) {
    if (sides.size() < 2) return;
    const Point origin = m.points[sides.front().from], end = m.points[sides.front().to];
    const Point along{end[0] - origin[0], end[1] - origin[1], end[2] - origin[2]};
    const auto place = [&](std::uint32_t point) {
        const Point& p = m.points[point];
        return dot(Point{p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]}, along);
    };
    std::vector<std::pair<double, std::size_t>> marks;  // both ends of every side along the line
    marks.reserve(2 * sides.size());
    for (std::size_t i = 0; i < sides.size(); ++i) {
        marks.emplace_back(place(sides[i].from), i);
        marks.emplace_back(place(sides[i].to), i);
    }
    std::sort(marks.begin(), marks.end());
    std::set<std::size_t> here;
    for (std::size_t k = 0; k < marks.size();) {
        const double at = marks[k].first;
        for (; k < marks.size() && marks[k].first == at; ++k)
            if (!here.insert(marks[k].second).second) here.erase(marks[k].second);
        if (here.size() == 2) visit(sides[*here.begin()].triangle, sides[*here.rbegin()].triangle);
    }
}

} // namespace

model::Answer<protocol::MeshFaceGroupsResult> meshFaceGroups(const protocol::AnalysisMeshFaceGroupsCommand& command, const InspectContext& context) {
    const auto t0 = std::chrono::steady_clock::now();
    if (!(command.creaseDeg >= 0.0 && command.creaseDeg <= 180.0))
        throw EngineError(protocol::err::kBadMessage, "analysis.meshFaceGroups: creaseDeg is " + std::to_string(command.creaseDeg) + "; it must be an angle from 0 to 180 degrees.");
    const BuiltBody& body = context.meshBody(command.body);
    const mesh::TriangleMesh& m = *body.shape->mesh;
    const std::size_t count = m.triangles.size();
    context.stopIfCancelled();

    // Normals are worked out where they are needed: kept for all triangles they would take more memory than the mesh.
    std::vector<bool> flat(count, false);  // no area
    bool anyFlat = false;
    for (std::size_t k = 0; k < count; ++k) {
        if (k % mesh::kCancelEvery == 0) context.stopIfCancelled();
        flat[k] = !(normalOf(m, m.triangles[k]).second > 0.0);
        anyFlat = anyFlat || flat[k];
    }

    Sets sets(count);
    const auto joinUnlessCreased = [&](std::uint32_t a, std::uint32_t b) {
        if (angleDeg(normalOf(m, m.triangles[a]).first, normalOf(m, m.triangles[b]).first) <= command.creaseDeg + kAngleToleranceDeg) sets.join(a, b);
    };
    mesh::forEachEdge(m, context.cancelled(), context.what(), [&](std::span<const EdgeUse> uses) {
        // A triangle that lies on the edge there and back does not count as one that uses it.
        std::array<std::uint32_t, 2> pair{};
        std::size_t users = 0;
        for (const EdgeUse& use : uses) {
            if (mesh::hasRepeatedCorner(m.triangles[use.triangle()])) continue;
            if (users < 2) pair[users] = use.triangle();
            ++users;
        }
        if (users != 2 || flat[pair[0]] || flat[pair[1]]) return;
        joinUnlessCreased(pair[0], pair[1]);
    });

    // Triangles without an area close the gaps where the sides of two faces are divided at different points. Those that hang together are
    // one piece. What lies on both sides of a piece is joined by the same angle as across an edge; the piece itself has no normal and goes
    // to one neighbour, so it connects nothing on its own.
    if (anyFlat) {
        mesh::forEachEdge(m, context.cancelled(), context.what(), [&](std::span<const EdgeUse> uses) {
            const EdgeUse* first = nullptr;
            for (const EdgeUse& use : uses) {
                if (!flat[use.triangle()]) continue;
                if (first) sets.join(first->triangle(), use.triangle());
                else first = &use;
            }
        });
        std::vector<PieceSide> sides;
        mesh::forEachEdge(m, context.cancelled(), context.what(), [&](std::span<const EdgeUse> uses) {
            const EdgeUse* without = nullptr;
            for (const EdgeUse& use : uses)
                if (flat[use.triangle()]) without = &use;
            if (!without) return;
            const std::uint32_t piece = sets.root(without->triangle());
            for (const EdgeUse& use : uses) {
                if (flat[use.triangle()]) continue;
                const mesh::Triangle& t = m.triangles[use.triangle()];
                sides.push_back({piece, use.triangle(), t[use.side % 3], t[(use.side % 3 + 1) % 3]});
            }
        });
        // The sides of a piece stay in the order of the edges, so the neighbour it goes to does not depend on the sorting.
        std::stable_sort(sides.begin(), sides.end(), [](const PieceSide& a, const PieceSide& b) { return a.piece < b.piece; });
        for (std::size_t from = 0, piece = 0; from < sides.size(); ++piece) {
            if (piece % mesh::kCancelEvery == 0) context.stopIfCancelled();
            std::size_t end = from + 1;
            while (end < sides.size() && sides[end].piece == sides[from].piece) ++end;
            acrossPiece(m, std::span<const PieceSide>(sides).subspan(from, end - from), joinUnlessCreased);
            sets.join(sides[from].piece, sides[from].triangle);
            from = end;
        }
    }

    constexpr std::uint32_t kNone = std::numeric_limits<std::uint32_t>::max();
    std::vector<std::uint32_t> groups(count, kNone);
    std::vector<double> areas, largest;
    std::vector<std::uint32_t> largestTriangle;
    for (std::size_t k = 0; k < count; ++k) {
        if (k % mesh::kCancelEvery == 0) context.stopIfCancelled();
        const std::uint32_t root = sets.root(static_cast<std::uint32_t>(k));
        // The root is the first triangle of its group, so it has its number before the others ask for it.
        if (root == k) {
            groups[k] = static_cast<std::uint32_t>(areas.size());
            areas.push_back(0.0);
            largest.push_back(-1.0);
            largestTriangle.push_back(root);
        } else {
            groups[k] = groups[root];
        }
        const std::size_t g = groups[k];
        const double area = normalOf(m, m.triangles[k]).second;
        areas[g] += area;
        if (area > largest[g]) {
            largest[g] = area;
            largestTriangle[g] = static_cast<std::uint32_t>(k);
        }
    }

    const double outwards = mesh::facesInwards(m) ? -1.0 : 1.0;
    std::vector<float> areaOut, normalOut;
    model::LocalPoints pointOut;  // relative to labelOrigin at the end
    areaOut.reserve(areas.size());
    pointOut.reserve(areas.size());
    normalOut.reserve(areas.size() * 3);
    for (std::size_t g = 0; g < areas.size(); ++g) {
        const mesh::Triangle& t = m.triangles[largestTriangle[g]];
        const Point normal = normalOf(m, t).first;
        areaOut.push_back(static_cast<float>(areas[g]));
        const auto middle = [&](std::size_t i) { return (m.points[t[0]][i] + m.points[t[1]][i] + m.points[t[2]][i]) / 3.0; };
        pointOut.add(middle(0), middle(1), middle(2));
        for (std::size_t i = 0; i < 3; ++i) normalOut.push_back(static_cast<float>(outwards * normal[i] + 0.0));
    }

    model::Answer<protocol::MeshFaceGroupsResult> out;
    protocol::MeshFaceGroupsResult& r = out.message;
    r.body = command.body;
    r.meshKey = body.meshKey();
    r.revision = context.revision();
    r.groupCount = static_cast<std::int64_t>(areas.size());
    r.triangleCount = static_cast<std::int64_t>(count);
    model::PayloadWriter w;
    r.groups = w.add(groups);
    r.areas = w.add(areaOut);
    r.labelOrigin = pointOut.origin();
    r.labelPoints = w.add(pointOut.relativeTo(r.labelOrigin));
    r.labelNormals = w.add(normalOut);
    out.payload = std::move(w.bytes());
    r.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    return out;
}

} // namespace hc::inspect
