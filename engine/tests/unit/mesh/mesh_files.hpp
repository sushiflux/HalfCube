// Mesh files for the tests, made in memory: the same triangles as binary STL, STL text and OBJ.
#pragma once

#include "mesh/mesh_data.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <numbers>
#include <string>
#include <vector>

namespace hc::testing::meshfiles {

using Bytes = std::vector<std::uint8_t>;
using Corners = std::array<mesh::Point, 3>;

inline Bytes bytesOf(const std::string& s) { return Bytes(s.begin(), s.end()); }

// The 12 triangles of a box from 0 to the size, facing outwards; the first two are the bottom (z = 0).
inline std::vector<Corners> boxTriangles(double x, double y, double z) {
    const auto at = [&](int i) { return mesh::Point{(i & 1) != 0 ? x : 0.0, (i & 2) != 0 ? y : 0.0, (i & 4) != 0 ? z : 0.0}; };
    const int faces[6][4] = {{0, 2, 3, 1}, {4, 5, 7, 6}, {0, 1, 5, 4}, {2, 6, 7, 3}, {0, 4, 6, 2}, {1, 3, 7, 5}};
    std::vector<Corners> out;
    for (const auto& f : faces) {
        out.push_back({at(f[0]), at(f[1]), at(f[2])});
        out.push_back({at(f[0]), at(f[2]), at(f[3])});
    }
    return out;
}

// A sphere of rings times 2 * rings quads without the halves that would have no area at the poles.
inline std::vector<Corners> sphereTriangles(int rings, double radius) {
    const int around = 2 * rings;
    const auto at = [&](int ring, int k) {
        if (ring == 0) return mesh::Point{0, 0, radius};
        if (ring == rings) return mesh::Point{0, 0, -radius};
        const double polar = std::numbers::pi * ring / rings, turn = 2.0 * std::numbers::pi * (k % around) / around;
        return mesh::Point{radius * std::sin(polar) * std::cos(turn), radius * std::sin(polar) * std::sin(turn), radius * std::cos(polar)};
    };
    std::vector<Corners> out;
    for (int ring = 0; ring < rings; ++ring)
        for (int k = 0; k < around; ++k) {
            if (ring + 1 < rings) out.push_back({at(ring, k), at(ring + 1, k), at(ring + 1, k + 1)});
            if (ring > 0) out.push_back({at(ring, k), at(ring + 1, k + 1), at(ring, k + 1)});
        }
    return out;
}

inline Bytes binaryStl(const std::vector<Corners>& triangles, const std::string& header = "a mesh") {
    Bytes out(84 + 50 * triangles.size(), 0);
    std::memcpy(out.data(), header.data(), std::min<std::size_t>(header.size(), 80));
    const auto count = static_cast<std::uint32_t>(triangles.size());
    std::memcpy(out.data() + 80, &count, 4);
    for (std::size_t k = 0; k < triangles.size(); ++k) {
        std::array<float, 9> v{};
        for (std::size_t i = 0; i < 9; ++i) v[i] = static_cast<float>(triangles[k][i / 3][i % 3]);
        std::memcpy(out.data() + 84 + 50 * k + 12, v.data(), sizeof v);
    }
    return out;
}

inline std::string numbers(const mesh::Point& p) {
    char text[100];
    std::snprintf(text, sizeof text, "%.9g %.9g %.9g", p[0], p[1], p[2]);
    return text;
}

inline Bytes textStl(const std::vector<Corners>& triangles) {
    std::string s = "solid a mesh\n";
    for (const Corners& t : triangles) {
        s += "  facet normal 0 0 0\n    outer loop\n";
        for (const mesh::Point& p : t) s += "      vertex " + numbers(p) + "\n";
        s += "    endloop\n  endfacet\n";
    }
    return bytesOf(s + "endsolid a mesh\n");
}

inline Bytes obj(const std::vector<Corners>& triangles) {
    std::string s = "# a mesh\no thing\n";
    for (const Corners& t : triangles)
        for (const mesh::Point& p : t) s += "v " + numbers(p) + "\n";
    for (std::size_t k = 0; k < triangles.size(); ++k) s += "f " + std::to_string(3 * k + 1) + " " + std::to_string(3 * k + 2) + " " + std::to_string(3 * k + 3) + "\n";
    return bytesOf(s);
}

} // namespace hc::testing::meshfiles
