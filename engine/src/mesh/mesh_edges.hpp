// The edges of a triangle mesh with the triangles that use them.
#pragma once

#include "core/errors.hpp"
#include "mesh/mesh_data.hpp"

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <span>
#include <string>
#include <vector>

namespace hc::mesh {

// Work on many triangles looks at the cancel check after this many of them.
inline constexpr std::size_t kCancelEvery = 65536;

// One triangle at an edge.
struct EdgeUse {
    std::uint32_t to = 0;    // the corner with the higher number
    std::uint32_t side = 0;  // 3 * triangle + 0, 1 or 2: the side from that corner to the next

    std::uint32_t triangle() const { return side / 3; }
};

// Whether two corners of the triangle are the same point. Such a triangle has no area and only one edge, there and back.
inline bool hasRepeatedCorner(const Triangle& t) { return t[0] == t[1] || t[1] == t[2] || t[2] == t[0]; }

// Whether the triangle runs along its side from the lower to the higher numbered corner.
inline bool runsUp(const TriangleMesh& mesh, const EdgeUse& use) {
    const Triangle& t = mesh.triangles[use.triangle()];
    return t[use.side % 3] < t[(use.side % 3 + 1) % 3];
}

// Calls visit(std::span<const EdgeUse>) for every edge, with all the sides that lie on it, in the order of the triangles. Sides from a
// point to itself are no edges. The triangles of the mesh must be at most 2^32 / 3.
template <class Visit>
void forEachEdge(const TriangleMesh& mesh, const CancelCheck& cancelled, const std::string& what, Visit&& visit) {
    // The sides sorted by their lower corner (counted first, then put in place), and those of one corner by the other one.
    std::vector<std::uint32_t> start(mesh.points.size() + 1, 0);
    const auto eachSide = [&](auto&& side) {
        for (std::size_t k = 0; k < mesh.triangles.size(); ++k) {
            if (k % kCancelEvery == 0) throwIfCancelled(cancelled, what);
            const Triangle& t = mesh.triangles[k];
            for (std::size_t i = 0; i < 3; ++i) {
                const std::uint32_t a = t[i], b = t[(i + 1) % 3];
                if (a != b) side(std::min(a, b), EdgeUse{std::max(a, b), static_cast<std::uint32_t>(3 * k + i)});
            }
        }
    };
    eachSide([&](std::uint32_t low, const EdgeUse&) { ++start[low + std::size_t{1}]; });
    for (std::size_t i = 1; i < start.size(); ++i) start[i] += start[i - 1];
    std::vector<EdgeUse> uses(start.back());
    std::vector<std::uint32_t> next(start.begin(), start.end() - 1);
    eachSide([&](std::uint32_t low, const EdgeUse& use) { uses[next[low]++] = use; });

    for (std::size_t p = 0; p < mesh.points.size(); ++p) {
        if (p % kCancelEvery == 0) throwIfCancelled(cancelled, what);
        const std::span<EdgeUse> here(uses.data() + start[p], start[p + 1] - start[p]);
        std::sort(here.begin(), here.end(), [](const EdgeUse& a, const EdgeUse& b) { return a.to != b.to ? a.to < b.to : a.side < b.side; });
        for (std::size_t from = 0; from < here.size();) {
            std::size_t end = from + 1;
            while (end < here.size() && here[end].to == here[from].to) ++end;
            visit(std::span<const EdgeUse>(here.subspan(from, end - from)));
            from = end;
        }
    }
}

} // namespace hc::mesh
