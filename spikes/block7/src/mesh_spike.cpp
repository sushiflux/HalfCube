// 7h Mesh bodies: reading a binary STL with OCCT's RWStl (TKDESTL) against a small reader of our own with vertex welding, and mesh face
// groups by region growing over shared edges with a crease angle (our own code). The test meshes are written by this program into
// ./_build (meshes of B-rep bodies made here, and a synthetic height field of about a million triangles for the time).
#include "common.hpp"

#include <BRepBuilderAPI_Copy.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <Poly_Triangulation.hxx>
#include <RWStl.hxx>

#include <cstdint>
#include <cstring>
#include <fstream>
#include <unordered_map>

using namespace b7;

namespace {

struct Soup {
    std::vector<float> xyz;  // 9 floats per triangle
};

Soup soupOf(const TopoDS_Shape& s, double deflection, double angleDeg) {
    const TopoDS_Shape copy = BRepBuilderAPI_Copy(s, false, false).Shape();
    BRepMesh_IncrementalMesh m(copy, deflection, false, angleDeg * kPi / 180.0, false);
    Soup out;
    for (TopExp_Explorer e(copy, TopAbs_FACE); e.More(); e.Next()) {
        const TopoDS_Face f = TopoDS::Face(e.Current());
        TopLoc_Location loc;
        const auto t = BRep_Tool::Triangulation(f, loc);
        if (t.IsNull()) continue;
        const bool rev = f.Orientation() == TopAbs_REVERSED;
        for (int k = 1; k <= t->NbTriangles(); ++k) {
            int a, b, c;
            t->Triangle(k).Get(a, b, c);
            if (rev) std::swap(b, c);
            for (int idx : {a, b, c}) {
                const gp_Pnt p = t->Node(idx).Transformed(loc.Transformation());
                out.xyz.insert(out.xyz.end(), {float(p.X()), float(p.Y()), float(p.Z())});
            }
        }
    }
    return out;
}

// A wavy height field over n x n cells, two triangles per cell (an open sheet; enough for timing).
Soup heightField(int n) {
    Soup out;
    out.xyz.reserve(static_cast<std::size_t>(n) * n * 18);
    const auto z = [](double x, double y) { return 3.0 * std::sin(x / 9.0) * std::cos(y / 7.0); };
    for (int i = 0; i < n; ++i)
        for (int j = 0; j < n; ++j) {
            const double x0 = i * 0.5, x1 = x0 + 0.5, y0 = j * 0.5, y1 = y0 + 0.5;
            const double q[4][3] = {{x0, y0, z(x0, y0)}, {x1, y0, z(x1, y0)}, {x1, y1, z(x1, y1)}, {x0, y1, z(x0, y1)}};
            for (int idx : {0, 1, 2, 0, 2, 3})
                for (int c = 0; c < 3; ++c) out.xyz.push_back(float(q[idx][c]));
        }
    return out;
}

void writeBinaryStl(const std::string& path, const Soup& s) {
    std::ofstream f(path, std::ios::binary);
    char header[80] = {};
    std::memcpy(header, "halfcube block7 spike", 21);
    f.write(header, 80);
    const std::uint32_t n = static_cast<std::uint32_t>(s.xyz.size() / 9);
    f.write(reinterpret_cast<const char*>(&n), 4);
    const float normal[3] = {0, 0, 0};
    const std::uint16_t attr = 0;
    for (std::uint32_t t = 0; t < n; ++t) {
        f.write(reinterpret_cast<const char*>(normal), 12);
        f.write(reinterpret_cast<const char*>(&s.xyz[9 * t]), 36);
        f.write(reinterpret_cast<const char*>(&attr), 2);
    }
}

struct Indexed {
    std::vector<float> pts;
    std::vector<std::uint32_t> tri;
};

// Our own binary STL reader: size checks first (header, count, file length must match), then vertices welded by their exact bits.
bool readBinaryStl(const std::string& path, Indexed& out, std::string& why) {
    std::ifstream f(path, std::ios::binary | std::ios::ate);
    if (!f) return why = "cannot open", false;
    const std::uint64_t size = static_cast<std::uint64_t>(f.tellg());
    if (size < 84) return why = "shorter than the header", false;
    std::vector<char> data(size);
    f.seekg(0);
    f.read(data.data(), static_cast<std::streamsize>(size));
    std::uint32_t n = 0;
    std::memcpy(&n, data.data() + 80, 4);
    if (84 + 50ull * n != size) return why = "triangle count does not match the length", false;
    struct Key {
        std::uint32_t x, y, z;
        bool operator==(const Key& o) const { return x == o.x && y == o.y && z == o.z; }
    };
    struct Hash {
        std::size_t operator()(const Key& k) const {
            // splitmix64 over the three bit patterns (a plain xor of multiplied floats collided badly on regular grids)
            std::uint64_t h = (std::uint64_t(k.x) << 32 | k.y) ^ (std::uint64_t(k.z) * 0x9E3779B97F4A7C15ull);
            h ^= h >> 30;
            h *= 0xBF58476D1CE4E5B9ull;
            h ^= h >> 27;
            h *= 0x94D049BB133111EBull;
            return static_cast<std::size_t>(h ^ (h >> 31));
        }
    };
    std::unordered_map<Key, std::uint32_t, Hash> index;
    index.reserve(n);
    out.tri.reserve(3ull * n);
    for (std::uint32_t t = 0; t < n; ++t) {
        const char* rec = data.data() + 84 + 50ull * t + 12;
        for (int c = 0; c < 3; ++c) {
            Key k;
            std::memcpy(&k, rec + 12 * c, 12);
            float v[3];
            std::memcpy(v, rec + 12 * c, 12);
            if (!std::isfinite(v[0]) || !std::isfinite(v[1]) || !std::isfinite(v[2])) return why = "a coordinate is not finite", false;
            const auto [it, fresh] = index.try_emplace(k, static_cast<std::uint32_t>(out.pts.size() / 3));
            if (fresh) out.pts.insert(out.pts.end(), {v[0], v[1], v[2]});
            out.tri.push_back(it->second);
        }
    }
    return true;
}

// Face groups: triangles joined across an edge they share when their normals differ by at most the crease angle; an edge with more than
// two triangles (non-manifold) or a degenerate triangle never joins. Returns the group of each triangle.
std::vector<int> faceGroups(const Indexed& m, double creaseDeg, int& groups) {
    const std::size_t nt = m.tri.size() / 3;
    std::vector<gp_XYZ> nrm(nt);
    for (std::size_t t = 0; t < nt; ++t) {
        gp_XYZ p[3];
        for (int c = 0; c < 3; ++c) {
            const std::uint32_t v = m.tri[3 * t + c];
            p[c] = gp_XYZ(m.pts[3 * v], m.pts[3 * v + 1], m.pts[3 * v + 2]);
        }
        const gp_XYZ n = (p[1] - p[0]) ^ (p[2] - p[0]);
        const double l = n.Modulus();
        nrm[t] = l > 0 ? n / l : gp_XYZ(0, 0, 0);
    }
    std::unordered_map<std::uint64_t, std::vector<std::uint32_t>> edges;
    edges.reserve(nt * 2);
    for (std::size_t t = 0; t < nt; ++t)
        for (int c = 0; c < 3; ++c) {
            std::uint64_t a = m.tri[3 * t + c], b = m.tri[3 * t + (c + 1) % 3];
            if (a > b) std::swap(a, b);
            edges[(a << 32) | b].push_back(static_cast<std::uint32_t>(t));
        }
    std::vector<int> parent(nt);
    for (std::size_t i = 0; i < nt; ++i) parent[i] = static_cast<int>(i);
    std::function<int(int)> find = [&](int x) {
        while (parent[static_cast<std::size_t>(x)] != x) x = parent[static_cast<std::size_t>(x)] = parent[static_cast<std::size_t>(parent[static_cast<std::size_t>(x)])];
        return x;
    };
    const double cosLimit = std::cos(creaseDeg * kPi / 180.0);
    for (const auto& [key, ts] : edges) {
        if (ts.size() != 2) continue;
        const gp_XYZ &a = nrm[ts[0]], &b = nrm[ts[1]];
        if (a.SquareModulus() == 0 || b.SquareModulus() == 0 || a * b < cosLimit) continue;
        parent[static_cast<std::size_t>(find(static_cast<int>(ts[0])))] = find(static_cast<int>(ts[1]));
    }
    std::unordered_map<int, int> id;
    std::vector<int> out(nt);
    for (std::size_t t = 0; t < nt; ++t) out[t] = id.try_emplace(find(static_cast<int>(t)), static_cast<int>(id.size())).first->second;
    groups = static_cast<int>(id.size());
    int degenerate = 0;
    for (const gp_XYZ& n : nrm) degenerate += n.SquareModulus() == 0 ? 1 : 0;
    if (degenerate) std::printf("    (%d degenerate triangles, each its own group)\n", degenerate);
    return out;
}

void meshCase(const char* name, const Soup& s, int wantGroups) {
    const std::string path = std::string("b7_") + std::to_string(std::hash<std::string>{}(name) % 100000) + ".stl";
    writeBinaryStl(path, s);
    auto t0 = Clock::now();
    const occ::handle<Poly_Triangulation> occ = RWStl::ReadFile(path.c_str());
    const double occMs = msSince(t0);
    t0 = Clock::now();
    Indexed own;
    std::string why;
    const bool ok = readBinaryStl(path, own, why);
    const double ownMs = msSince(t0);
    int groups = 0;
    t0 = Clock::now();
    if (ok) faceGroups(own, 30.0, groups);
    const double grpMs = msSince(t0);
    std::printf("  %-34s %8zu tris | RWStl %8d nodes %8.1f ms | own %8zu nodes %8.1f ms | groups (30 deg) %5d%s %8.1f ms\n", name, s.xyz.size() / 9,
                occ.IsNull() ? -1 : occ->NbNodes(), occMs, own.pts.size() / 3, ownMs, groups, wantGroups < 0 ? "" : (groups == wantGroups ? " (as expected)" : " (UNEXPECTED)"),
                grpMs);
    std::remove(path.c_str());
}

} // namespace

int main() {
    std::printf("== 7h reading binary STL and growing face groups\n");
    meshCase("box", soupOf(box(60, 40, 20), 0.05, 20), 6);
    meshCase("cylinder r10 h40", soupOf(BRepPrimAPI_MakeCylinder(10, 40).Shape(), 0.05, 20), 3);
    meshCase("sphere r50 normal", soupOf(BRepPrimAPI_MakeSphere(50).Shape(), 0.05, 20), 1);
    meshCase("box, 4 vertical edges r5 (tangent)", soupOf(roundedBox(60, 40, 20, 5), 0.05, 20), -1);
    meshCase("plate 400 holes normal", soupOf(holedPlate(20, 20, 20, 4, 10), 0.05, 20), 406);
    meshCase("height field 700 x 700", heightField(700), 1);
    return 0;
}
