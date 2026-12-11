// analysis.meshFaceGroups: the triangles of a mesh body grouped at its creases.
#include "inspect/inspect_fixture.hpp"
#include "file/checksum.hpp"
#include "mesh/mesh_files.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <set>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::meshfiles;

namespace {

struct Groups {
    Json header;
    std::vector<std::uint32_t> of;  // per triangle
    std::vector<float> areas, points, normals;
    std::size_t count() const { return areas.size(); }
};

template <class T>
std::vector<T> part(const Reply& r, const char* name) {
    const Json& ref = r.header[name];
    std::vector<T> out(ref["byteLength"].get<std::size_t>() / sizeof(T));
    if (!out.empty()) std::memcpy(out.data(), r.payload.data() + ref["offset"].get<std::size_t>(), out.size() * sizeof(T));
    return out;
}

// The mesh body b3 made of the triangles.
class MeshClient {
public:
    explicit MeshClient(const std::vector<Corners>& triangles) {
        const Bytes file = binaryStl(triangles);
        REQUIRE(client.call(Json{{"type", "mesh.load"}, {"format", "stl"}, {"file", {{"offset", 0}, {"byteLength", file.size()}}}}, file).header["type"] == "meshLoadResult");
        const Json step{{"id", "f3"}, {"type", "meshImport"}, {"name", "f3"}, {"component", "root"}, {"checksum", file::sha256Hex(file)}, {"format", "stl"}, {"unit", "mm"},
                        {"placement", {{"x", mm(0)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", "b3"}};
        model = client.sync(boxDocument(Json::array({step}), Json::array({body("b3", "f3")})));
        REQUIRE_MESSAGE(model.header["outcome"] == "ok", model.header.dump());
    }
    Reply ask(const std::string& id, double creaseDeg) { return client.call(Json{{"type", "analysis.meshFaceGroups"}, {"body", id}, {"creaseDeg", creaseDeg}}); }
    Groups groups(double creaseDeg) {
        const Reply r = ask("b3", creaseDeg);
        REQUIRE_MESSAGE(r.header["type"] == "meshFaceGroupsResult", r.header.dump());
        Groups g{r.header, part<std::uint32_t>(r, "groups"), part<float>(r, "areas"), part<float>(r, "labelPoints"), part<float>(r, "labelNormals")};
        CHECK(r.header["groupCount"] == g.areas.size());
        CHECK(r.header["triangleCount"] == g.of.size());
        CHECK(g.points.size() == 3 * g.areas.size());
        CHECK(g.normals.size() == 3 * g.areas.size());
        return g;
    }

    InspectClient client;
    Reply model;
};

// A prism of n sides around z without its ends.
std::vector<Corners> tube(int n) {
    const auto at = [&](int k, double z) {
        const double a = 2.0 * std::numbers::pi * (k % n) / n;
        return mesh::Point{10 * std::cos(a), 10 * std::sin(a), z};
    };
    std::vector<Corners> out;
    for (int k = 0; k < n; ++k) {
        out.push_back({at(k, 0), at(k + 1, 0), at(k + 1, 5)});
        out.push_back({at(k, 0), at(k + 1, 5), at(k, 5)});
    }
    return out;
}

} // namespace

TEST_CASE("mesh groups: a box has six, numbered by their first triangle, with areas and a place for the number") {
    MeshClient c(boxTriangles(20, 10, 5));
    const Groups g = c.groups(30);
    REQUIRE(g.count() == 6);
    CHECK(g.of == std::vector<std::uint32_t>{0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5});
    CHECK(g.areas == std::vector<float>{200, 200, 100, 100, 50, 50});
    CHECK(g.header["body"] == "b3");
    CHECK(g.header["meshKey"] == bodyResult(c.model, "b3")["meshKey"]);
    CHECK(g.header["revision"] == c.model.header["revision"]);
    // The bottom: its largest triangle lies at z = 0 and looks down.
    CHECK(g.points[2] == 0.0f);
    CHECK(std::vector<float>(g.normals.begin(), g.normals.begin() + 6) == std::vector<float>{0, 0, -1, 0, 0, 1});
    // At 90 degrees everything is one group, also exactly at the limit.
    CHECK(c.groups(90).count() == 1);
    CHECK(c.groups(89.9).count() == 6);
    CHECK(c.groups(0).count() == 6);
    CHECK(c.groups(180).count() == 1);
}

TEST_CASE("mesh groups: folds at the limit, round faces and smooth transitions") {
    // The sides of a tube with 12 sides meet at exactly 30 degrees.
    MeshClient twelve(tube(12));
    CHECK(twelve.groups(30).count() == 1);
    CHECK(twelve.groups(29.9).count() == 12);
    MeshClient sphere(sphereTriangles(24, 30));
    const Groups g = sphere.groups(30);
    REQUIRE(g.count() == 1);
    CHECK(g.areas[0] == doctest::Approx(4 * std::numbers::pi * 900).epsilon(0.02));
}

TEST_CASE("mesh groups: label normals of a mesh that faces inwards point outwards all the same") {
    auto box = boxTriangles(20, 10, 5);
    for (auto& t : box) std::swap(t[1], t[2]);
    const Groups g = MeshClient(box).groups(30);
    REQUIRE(g.count() == 6);
    CHECK(g.normals[2] == -1.0f);
    CHECK(g.normals[5] == 1.0f);
}

TEST_CASE("mesh groups: an edge of three triangles separates, and so does a corner") {
    const mesh::Point a{0, 0, 0}, b{10, 0, 0}, l{5, 10, 0}, r{5, -10, 0}, up{5, 0, 10}, far{20, 5, 0};
    CHECK(MeshClient({{a, b, l}, {b, a, r}}).groups(30).count() == 1);
    CHECK(MeshClient({{a, b, l}, {b, a, r}, {a, b, up}}).groups(30).count() == 3);
    CHECK(MeshClient({{a, b, l}, {b, far, mesh::Point{20, 10, 0}}}).groups(180).count() == 2);
}

TEST_CASE("mesh groups: triangles without an area join one neighbour and connect no groups") {
    // A roof of two slopes; between them along the ridge two needles without an area, and one that hangs on nothing.
    const mesh::Point a{0, 0, 0}, b{10, 0, 0}, m{5, 0, 0}, l{5, 10, -10}, r{5, -10, -10};
    MeshClient c({{a, m, m}, {a, b, l}, {a, m, b}, {m, a, r}, {b, m, r}, {mesh::Point{50, 0, 0}, {50, 0, 0}, {51, 0, 0}}});
    const Groups g = c.groups(30);
    INFO(g.header.dump());
    REQUIRE(g.of.size() == 6);
    // The slopes: one triangle on the left, two on the right that share the edge m r.
    CHECK(g.of[3] == g.of[4]);
    CHECK(g.of[1] != g.of[3]);
    // Both needles belong to one of them.
    CHECK((g.of[0] == g.of[1] || g.of[0] == g.of[3]));
    CHECK((g.of[2] == g.of[1] || g.of[2] == g.of[3]));
    CHECK(g.count() == 3);
    const std::size_t alone = g.of[5];
    CHECK(g.areas[alone] == 0.0f);
    CHECK(std::vector<float>(g.normals.begin() + static_cast<std::ptrdiff_t>(3 * alone), g.normals.begin() + static_cast<std::ptrdiff_t>(3 * alone + 3)) == std::vector<float>{0, 0, 0});
}

TEST_CASE("mesh groups: a filler without an area connects what lies on both sides of it, by the same angle as a shared edge") {
    // A long edge a b on one side, the same line in two pieces a m, m b on the other, and a filler (a, m, b) that closes the gap.
    const mesh::Point a{0, 0, 0}, b{10, 0, 0}, m{4, 0, 0}, l{5, 10, 0}, r{5, -10, 0}, down{5, -10, -10}, up{5, 0, 10}, left{1, -10, 0}, right{9, -10, 0};
    const Corners filler{a, m, b};
    // Flat on both sides: one face.
    CHECK(MeshClient({{a, b, l}, filler, {m, a, r}, {b, m, r}}).groups(0).count() == 1);
    CHECK(MeshClient({{a, b, l}, filler, {m, a, left}, {b, m, right}}).groups(0).count() == 1);
    // Folded by 45 degrees: the limit decides as it does without the filler.
    MeshClient folded({{a, b, l}, filler, {m, a, down}, {b, m, down}});
    CHECK(folded.groups(44.9).count() == 2);
    CHECK(folded.groups(45).count() == 1);
    // Three sheets at the line: none of them continues another.
    CHECK(MeshClient({{a, b, l}, filler, {m, a, left}, {b, m, right}, {a, b, up}}).groups(30).count() == 4);
    // Two triangles on the same side of the filler meet in the point m only.
    CHECK(MeshClient({filler, {m, a, left}, {b, m, right}}).groups(30).count() == 2);
    // Several fillers along the line, and the pieces of the two sides end at different places.
    const mesh::Point p{7, 0, 0};
    CHECK(MeshClient({{a, p, l}, {p, b, l}, {a, m, p}, {m, b, p}, {m, a, r}, {b, m, r}}).groups(0).count() == 1);
}

TEST_CASE("mesh groups: another body, an unknown one and a wrong angle are refused") {
    MeshClient c(boxTriangles(1, 1, 1));
    CHECK(c.ask("b1", 30).header["code"] == "unsuitable_body");
    CHECK(c.ask("b9", 30).header["code"] == "unknown_body");
    CHECK(c.ask("b3", 181).header["code"] == "bad_message");
    CHECK(c.ask("b3", -1).header["code"] == "bad_message");
}

TEST_CASE("mesh groups: what a large mesh costs") {
    const auto sphere = sphereTriangles(500, 50.0);
    MeshClient c(sphere);
    const Groups smooth = c.groups(30), every = c.groups(0);
    CHECK(smooth.count() == 1);
    CHECK(every.count() > sphere.size() / 4);
    MESSAGE(sphere.size() << " triangles: " << smooth.header["timeMs"].dump() << " ms in one group, " << every.header["timeMs"].dump() << " ms in " << every.count());
}
