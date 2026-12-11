// The readers of mesh files: what they make of good files, and that no file, however broken, ends in anything but a clear refusal.
#include "mesh/mesh_body.hpp"
#include "mesh/mesh_reader.hpp"
#include "mesh/mesh_files.hpp"

#include "core/errors.hpp"
#include "generated/protocol.hpp"

#include <doctest/doctest.h>

#include <chrono>
#include <clocale>
#include <limits>
#include <random>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing::meshfiles;

namespace {

mesh::TriangleMesh read(const std::string& format, const Bytes& file) { return mesh::readMesh(format, file, mesh::ReadLimits::standard(), {}); }
mesh::TriangleMesh readText(const std::string& format, const std::string& text) { return read(format, bytesOf(text)); }

// "reason: message", or "limit" for limit_exceeded, or "read" when the file was accepted.
std::string refusal(const std::string& format, const Bytes& file, std::uint64_t maxTriangles = protocol::kMaxMeshTriangles) {
    try {
        (void)mesh::readMesh(format, file, mesh::ReadLimits{maxTriangles}, {});
    } catch (const EngineError& e) {
        if (e.code() == "limit_exceeded") {
            CHECK(e.limit().has_value());
            return "limit: " + std::string(e.what());
        }
        CHECK(e.code() == "mesh_unreadable");
        return e.reason().value_or("no reason") + ": " + e.what();
    }
    return "read";
}
std::string refusalOfText(const std::string& format, const std::string& text) { return refusal(format, bytesOf(text)); }

bool has(const std::string& text, const std::string& part) { return text.find(part) != std::string::npos; }
bool begins(const std::string& text, const std::string& part) { return text.rfind(part, 0) == 0; }

std::string facet(const std::string& a, const std::string& b, const std::string& c, const std::string& normal = "0 0 1") {
    return "facet normal " + normal + "\nouter loop\nvertex " + a + "\nvertex " + b + "\nvertex " + c + "\nendloop\nendfacet\n";
}

} // namespace

TEST_CASE("mesh reader: one box as binary STL, as STL text and as OBJ is the same mesh") {
    const auto box = boxTriangles(20, 10, 5);
    for (const auto& [format, file] : {std::pair<std::string, Bytes>{"stl", binaryStl(box)}, {"stl", textStl(box)}, {"obj", obj(box)}}) {
        const mesh::TriangleMesh m = read(format, file);
        CHECK(m.points.size() == 8);
        REQUIRE(m.triangles.size() == 12);
        CHECK(m.closed);
        for (std::size_t k = 0; k < 12; ++k)
            for (std::size_t i = 0; i < 3; ++i) CHECK(m.points[m.triangles[k][i]] == box[k][i]);
        const auto mass = mesh::massOf(m);
        REQUIRE(mass);
        CHECK(mass->volume == doctest::Approx(1000.0));
        CHECK(mesh::areaOf(m) == doctest::Approx(700.0));
    }
}

TEST_CASE("mesh reader: open, doubled and turned triangles are not closed; a triangle folded onto its edge changes nothing") {
    auto box = boxTriangles(1, 1, 1);
    auto open = box;
    open.pop_back();
    CHECK_FALSE(read("stl", binaryStl(open)).closed);
    auto doubled = box;
    doubled.push_back(box[0]);
    CHECK_FALSE(read("stl", binaryStl(doubled)).closed);
    auto turned = box;
    std::swap(turned[3][0], turned[3][1]);
    CHECK_FALSE(read("stl", binaryStl(turned)).closed);
    auto folded = box;
    folded.push_back({box[0][0], box[0][1], box[0][1]});
    const mesh::TriangleMesh m = read("stl", binaryStl(folded));
    CHECK(m.closed);
    CHECK(m.triangles.size() == 13);
}

TEST_CASE("mesh reader: STL text in the ways programs write it") {
    // Capital letters, tabs, \r\n and \r, no name, names of any bytes, several solids, a byte order mark, normals that are no numbers.
    const std::string a = "\xEF\xBB\xBF\r\nSOLID \xFF\xFE endsolid\r\n\tFACET NORMAL nan 0 -nan(ind)\r\nOUTER LOOP\r\nVERTEX +1.5 0 0\r\nVERTEX 1e1 0 0\r\nVERTEX 0 -2.5E-1 .5\r\nENDLOOP\r\nENDFACET\r\nENDSOLID\r\n";
    const std::string b = "solid\r" + facet("0 0 0", "1 0 0", "0 1 0") + "endsolid";
    const mesh::TriangleMesh m = readText("stl", a + b);
    REQUIRE(m.triangles.size() == 2);
    CHECK(m.points[0] == mesh::Point{1.5, 0, 0});
    CHECK(m.points[1] == mesh::Point{10, 0, 0});
    CHECK(m.points[2] == mesh::Point{0, -0.25, 0.5});
    // -0 and 0 are one place, and a number below everything a double holds is 0.
    const mesh::TriangleMesh z = readText("stl", "solid\n" + facet("0 0 0", "1 0 0", "0 1 0") + facet("-0 1e-999 -0.0", "0 1 0", "-1 0 0") + "endsolid");
    CHECK(z.points.size() == 4);
}

TEST_CASE("mesh reader: a binary STL that begins with solid is binary") {
    CHECK(read("stl", binaryStl(boxTriangles(1, 2, 3), "solid made by a program")).triangles.size() == 12);
    CHECK(read("stl", binaryStl(boxTriangles(1, 2, 3), std::string(80, ' ').replace(0, 6, "solid "))).triangles.size() == 12);
    Bytes cut = binaryStl(boxTriangles(1, 2, 3), "solid made by a program");
    cut.resize(cut.size() - 7);
    CHECK(begins(refusal("stl", cut), "truncated: The STL file says that it has 12 triangles and must then be 684 bytes long; it is 677 bytes long."));
}

TEST_CASE("mesh reader: OBJ with slashes, negative numbers, points after the face, comments, continued lines and unused points") {
    const std::string square = "v 0 0 0 1.0\nv 1 0 0 0.5 0.5 0.5\nv 9 9 9\nvt 0 0\nvn 0 0 1\n";
    const mesh::TriangleMesh m = readText("obj", "mtllib C:\\folder\\\n" + square + "usemtl \xC4\xD6\nf 1/1/1 2//1 4/1 \\\n 5 # the last corner\nv 1 1 0\nv 0 1 0\nf -5 -4 -2\n");
    CHECK(m.points.size() == 4);  // the point 9 9 9 is not there
    REQUIRE(m.triangles.size() == 3);
    CHECK(m.points[m.triangles[1][2]] == mesh::Point{0, 1, 0});
    CHECK(m.points[m.triangles[2][2]] == mesh::Point{1, 1, 0});
    // Without a line end at the end, with \r.
    CHECK(readText("obj", "v 0 0 0\rv 1 0 0\rv 0 1 0\rf 1 2 3").triangles.size() == 1);
}

TEST_CASE("mesh reader: OBJ faces with inward corners are covered exactly, in every direction") {
    // An L, a comb with 40 teeth, and the L with corners in the middle of its sides; each also turned over and upright.
    using Outline = std::vector<std::array<double, 2>>;
    Outline l{{0, 0}, {4, 0}, {4, 1}, {1, 1}, {1, 4}, {0, 4}};
    Outline straight{{0, 0}, {2, 0}, {4, 0}, {4, 1}, {2, 1}, {1, 1}, {1, 2}, {1, 4}, {0, 4}, {0, 1}};
    Outline comb{{0, 0}, {80, 0}};
    double combArea = 80.0;
    for (int i = 39; i >= 0; --i) {
        comb.insert(comb.end(), {{2.0 * i + 1.5, 1.0}, {2.0 * i + 1.0, 5.0}, {2.0 * i + 0.5, 1.0}});
        combArea += 2.0;
    }
    comb.push_back({0, 1});
    comb.insert(comb.begin() + 2, {80, 1});
    for (const auto& [outline, area] : {std::pair<Outline, double>{l, 7.0}, {straight, 7.0}, {comb, combArea}})
        for (std::size_t start = 0; start < outline.size(); ++start)
            for (int pose = 0; pose < 3; ++pose) {
                std::string text;
                for (std::size_t i = 0; i < outline.size(); ++i) {
                    const auto& p = outline[(start + i) % outline.size()];
                    const mesh::Point at = pose == 0 ? mesh::Point{p[0], p[1], 3} : pose == 1 ? mesh::Point{p[1], p[0], 3} : mesh::Point{p[0], 3, p[1] + 0.5 * p[0]};
                    text += "v " + numbers(at) + "\n";
                }
                text += "f";
                for (std::size_t i = 0; i < outline.size(); ++i) text += " " + std::to_string(i + 1);
                const mesh::TriangleMesh m = readText("obj", text);
                REQUIRE(m.triangles.size() == outline.size() - 2);
                // Triangles that lay over each other would have more area together.
                CHECK(mesh::areaOf(m) == doctest::Approx(area).epsilon(1e-9));
            }
}

TEST_CASE("mesh reader: what is wrong with an STL file is said with the place") {
    CHECK(begins(refusal("stl", {}), "empty: "));
    CHECK(begins(refusal("stl", Bytes(84, 0)), "empty: "));
    CHECK(begins(refusal("stl", Bytes(40, 0)), "truncated: The file is 40 bytes long"));
    Bytes longer = binaryStl(boxTriangles(1, 1, 1));
    longer.push_back(0);
    CHECK(begins(refusal("stl", longer), "truncated: "));
    // A count that has nothing to do with the length: no memory is taken for it.
    Bytes lies = binaryStl(boxTriangles(1, 1, 1));
    const std::uint32_t huge = 0xFFFFFFFFu;
    std::memcpy(lies.data() + 80, &huge, 4);
    CHECK(has(refusal("stl", lies), "says that it has 4294967295 triangles"));
    for (const float bad : {std::numeric_limits<float>::quiet_NaN(), std::numeric_limits<float>::infinity(), -std::numeric_limits<float>::infinity()}) {
        Bytes file = binaryStl(boxTriangles(1, 1, 1));
        std::memcpy(file.data() + 84 + 50 * 4 + 12 + 12 + 8, &bad, 4);
        CHECK(begins(refusal("stl", file), "notFinite: Corner 2 of triangle 5 "));
        std::memcpy(file.data() + 84 + 50 * 4 + 12 + 12 + 8, "\0\0\0\0", 4);
        std::memcpy(file.data() + 84, &bad, 4);  // the stored normal does not matter
        CHECK(refusal("stl", file) == "read");
    }
    // No triangle with an area.
    CHECK(begins(refusal("stl", binaryStl({{mesh::Point{1, 1, 1}, {1, 1, 1}, {1, 1, 1}}})), "empty: None of the 1 triangles"));
    CHECK(begins(refusal("stl", binaryStl({{mesh::Point{0, 0, 0}, {1, 1, 1}, {2, 2, 2}}})), "empty: None of the 1 triangles"));

    const std::string good = facet("0 0 0", "1 0 0", "0 1 0");
    CHECK(begins(refusalOfText("stl", "solid x\nendsolid x\n"), "empty: "));
    CHECK(begins(refusalOfText("stl", "solid x\n" + good), "truncated: The STL file ends in line 9"));
    CHECK(has(refusalOfText("stl", "solid x\n" + good + "facet normal 0 0"), "after 1 complete triangles"));
    CHECK(begins(refusalOfText("stl", "solid x\n" + facet("0 0 0", "nan 0 0", "0 1 0") + "endsolid"), "notFinite: The mesh file has the coordinate \"nan\" in line 5"));
    CHECK(begins(refusalOfText("stl", "solid x\n" + facet("0 0 0", "1e999 0 0", "0 1 0") + "endsolid"), "notFinite: "));
    CHECK(begins(refusalOfText("stl", "solid x\n" + facet("0 0 0", "1.#QNAN 0 0", "0 1 0") + "endsolid"), "notFinite: "));
    CHECK(begins(refusalOfText("stl", "solid x\n" + facet("0 0 0", "1,5 0 0", "0 1 0") + "endsolid"), "syntax: The mesh file has \"1,5\" in line 5 where a number must stand."));
    CHECK(begins(refusalOfText("stl", "solid x\n" + facet("0 0 0", "1 0", "0 1 0") + "endsolid"), "syntax: The mesh file has \"vertex\" in line 6"));
    CHECK(has(refusalOfText("stl", "solid x\n" + facet("0 0 0", std::string(100000, '1') + " 0 0", "0 1 0") + "endsolid"), "\"1111111111111111111111111111111111111111...\""));
    CHECK(begins(refusalOfText("stl", "solid x\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 1 1 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid"),
                 "syntax: The STL file has \"vertex\" in line 7 where \"endloop\" must stand."));
    CHECK(has(refusalOfText("stl", "solid x\n\x01\xC3\x28 normal\n"), "has \"?\?(\" in line 2"));
    CHECK(begins(refusalOfText("stl", "v 0 0 0\n" + std::string(200, '#')), "syntax: The file is text but does not begin with \"solid\""));
}

TEST_CASE("mesh reader: what is wrong with an OBJ file is said with the place") {
    const std::string three = "v 0 0 0\nv 1 0 0\nv 0 1 0\n";
    CHECK(begins(refusalOfText("obj", "Hello\nworld\n"), "empty: The file has no points and no faces"));
    CHECK(begins(refusalOfText("obj", three), "empty: The OBJ file has 3 points but no faces"));
    CHECK(begins(refusalOfText("obj", three + "f 1 2 4\n"), "badIndex: The face in line 4 of the OBJ file names the point 4; the file has the points 1 to 3."));
    CHECK(begins(refusalOfText("obj", three + "f 1 2 0\n"), "badIndex: "));
    CHECK(has(refusalOfText("obj", three + "f 1 2 -4\n"), "names the point -4; before it there are 3 points."));
    CHECK(begins(refusalOfText("obj", three + "f 1 2 99999999999999999999999999\n"), "badIndex: "));
    CHECK(begins(refusalOfText("obj", three + "f 1 2 -9223372036854775808\n"), "badIndex: "));
    CHECK(begins(refusalOfText("obj", three + "f 1 2 /3\n"), "syntax: "));
    CHECK(begins(refusalOfText("obj", three + "f 1 2 x\n"), "syntax: The OBJ file has \"x\" in line 4 where the number of a point must stand."));
    CHECK(begins(refusalOfText("obj", three + "f 1 2\n"), "syntax: The face in line 4 of the OBJ file has 2 corners"));
    CHECK(begins(refusalOfText("obj", "v 0 0\n" + three + "f 1 2 3\n"), "syntax: The point in line 1 of the OBJ file has fewer than 3 coordinates."));
    CHECK(begins(refusalOfText("obj", three + "v inf 0 0\nf 1 2 3\n"), "notFinite: "));
    CHECK(begins(refusalOfText("obj", three + "f 1 1 1\n"), "empty: None of the 1 triangles"));
    CHECK(begins(refusal("obj", binaryStl(boxTriangles(1, 1, 1))), "syntax: The file has a zero byte at byte 7"));
}

TEST_CASE("mesh reader: the triangle limit, counted before anything is kept") {
    const auto box = boxTriangles(1, 1, 1);
    CHECK(refusal("stl", binaryStl(box), 12) == "read");
    CHECK(begins(refusal("stl", binaryStl(box), 11), "limit: The mesh file has 12 triangles or more; a mesh may have at most 11."));
    CHECK(refusal("stl", textStl(box), 12) == "read");
    CHECK(begins(refusal("stl", textStl(box), 11), "limit: "));
    CHECK(refusal("obj", obj(box), 12) == "read");
    CHECK(begins(refusal("obj", obj(box), 11), "limit: "));
    // Faces with many corners count as the triangles they become.
    std::string fan = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf";
    for (int i = 0; i < 20; ++i) fan += " 1 2 3";
    CHECK(refusal("obj", bytesOf(fan), 58) == "read");
    CHECK(begins(refusal("obj", bytesOf(fan), 57), "limit: "));
}

TEST_CASE("mesh reader: a cancelled command ends the reading") {
    for (const auto& [format, file] : {std::pair<std::string, Bytes>{"stl", binaryStl(boxTriangles(1, 1, 1))}, {"stl", textStl(boxTriangles(1, 1, 1))}, {"obj", obj(boxTriangles(1, 1, 1))}}) {
        try {
            (void)mesh::readMesh(format, file, mesh::ReadLimits::standard(), [] { return true; });
            FAIL_CHECK("expected cancelled");
        } catch (const EngineError& e) {
            CHECK(e.code() == "cancelled");
        }
    }
}

TEST_CASE("mesh reader: damaged files of every kind are refused or read, never anything else") {
    // Every change is drawn from a fixed seed, so a failure can be repeated: the message names the round.
    const auto shape = boxTriangles(20, 10, 5);
    const std::string concave = "v 0 0 0\nv 4 0 0\nv 4 1 0\nv 1 1 0\nv 1 4 0\nv 0 4 0\nf 1 2 3 4 5 6\nf -6/1/2 -5//3 \\\n-4\n";
    const std::vector<std::pair<std::string, Bytes>> seeds{{"stl", binaryStl(shape)}, {"stl", textStl(shape)}, {"obj", obj(shape)}, {"obj", bytesOf(concave)}};
    const std::vector<std::string> pieces{"solid", "endsolid", "facet", "vertex", "nan", "inf", "1e999", "-1e308", "f ", "v ", "\\\n", "\\", "#", "/", "-1", "0", "4294967296", "\r", "\n", " ",
                                          std::string(1, '\0'), "\xFF\xFE", "1e-320", "\xEF\xBB\xBF"};
    const std::set<std::string> reasons{"truncated", "syntax", "notFinite", "badIndex", "empty"};
    std::mt19937_64 random(20240607);
    const auto below = [&](std::size_t n) { return static_cast<std::size_t>(random() % n); };
    std::size_t accepted = 0, refused = 0;
    for (int round = 0; round < 40000; ++round) {
        const auto& [format, seed] = seeds[below(seeds.size())];
        Bytes file = seed;
        for (std::size_t changes = 1 + below(4); changes > 0 && !file.empty(); --changes) {
            const std::size_t at = below(file.size());
            const auto place = file.begin() + static_cast<std::ptrdiff_t>(at);
            switch (below(6)) {
                case 0: file[at] = static_cast<std::uint8_t>(random()); break;
                case 1: file[at] = static_cast<std::uint8_t>(file[at] ^ (1u << below(8))); break;
                case 2: file.resize(at); break;
                case 3: file.erase(place, place + static_cast<std::ptrdiff_t>(std::min<std::size_t>(1 + below(60), file.size() - at))); break;
                case 4: {
                    const std::string& piece = pieces[below(pieces.size())];
                    file.insert(place, piece.begin(), piece.end());
                    break;
                }
                default: {
                    const std::size_t from = below(file.size());
                    const Bytes part(file.begin() + static_cast<std::ptrdiff_t>(from), file.begin() + static_cast<std::ptrdiff_t>(std::min(file.size(), from + 1 + below(80))));
                    file.insert(file.begin() + static_cast<std::ptrdiff_t>(at), part.begin(), part.end());
                }
            }
        }
        INFO("round " << round);
        // The same bytes are also tried as the other format: a user can name a file as they like.
        const std::string as = below(8) == 0 ? (format == "stl" ? "obj" : "stl") : format;
        try {
            const mesh::TriangleMesh m = mesh::readMesh(as, file, mesh::ReadLimits{1000}, {});
            ++accepted;
            REQUIRE(!m.triangles.empty());
            REQUIRE(m.triangles.size() <= 1000);
            for (const mesh::Triangle& t : m.triangles)
                for (const std::uint32_t corner : t) REQUIRE(corner < m.points.size());
            for (const mesh::Point& p : m.points)
                for (const double v : p) REQUIRE(std::isfinite(v));
        } catch (const EngineError& e) {
            ++refused;
            REQUIRE(e.code() == "mesh_unreadable");
            REQUIRE(reasons.count(e.reason().value_or("")) == 1);
            // Messages go out as JSON: whatever stands in the file, they are plain text.
            for (const char c : std::string(e.what())) REQUIRE((c >= ' ' && c <= '~'));
        }
    }
    MESSAGE("fuzz: " << accepted << " read, " << refused << " refused");
    CHECK(accepted > 1000);
    CHECK(refused > 1000);
    // Bytes without any plan.
    for (int round = 0; round < 5000; ++round) {
        Bytes file(below(400));
        for (auto& b : file) b = static_cast<std::uint8_t>(random());
        if (below(2) == 0) std::copy_n("solid", std::min<std::size_t>(5, file.size()), file.begin());
        (void)refusal(below(2) == 0 ? "stl" : "obj", file);
    }
}

TEST_CASE("mesh reader: files made to be slow end in a short time") {
    const auto seconds = [](const std::string& format, const std::string& text) {
        const auto t0 = std::chrono::steady_clock::now();
        const std::string result = refusalOfText(format, text);
        const double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
        MESSAGE(result.substr(0, 60) << " after " << s << " s");
        return s;
    };
    // Faces whose outline no corner can be cut off from, or only with much searching.
    std::string zigzag;
    std::string face = "f";
    for (int i = 0; i < 1000; ++i) {
        zigzag += "v " + std::to_string(i) + " " + std::to_string(i % 2 == 0 ? 0 : 1000 - i) + " 0\n";
        face += " " + std::to_string(i + 1);
    }
    for (int i = 1000; i < 2000; ++i) {
        zigzag += "v " + std::to_string(2000 - i) + " " + std::to_string(i % 2 == 0 ? 1 : 3000 - i) + " 0\n";
        face += " " + std::to_string(i + 1);
    }
    for (int i = 0; i < 400; ++i) zigzag += face + "\n";
    CHECK(seconds("obj", zigzag) < 60.0);
    // One endless line, one endless number, nothing but points.
    CHECK(seconds("obj", "v 1 2 3 " + std::string(20'000'000, ' ')) < 60.0);
    CHECK(seconds("obj", "v " + std::string(20'000'000, '1')) < 60.0);
    CHECK(seconds("stl", "solid " + std::string(20'000'000, 'x')) < 60.0);
    std::string points = "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n";
    for (int i = 0; i < 2'000'000; ++i) points += "v 1 1 1\n";
    CHECK(seconds("obj", points) < 60.0);
}

TEST_CASE("mesh reader: what reading a large mesh costs") {
    const auto sphere = sphereTriangles(500, 50.0);  // about 1 million triangles
    for (const auto& [name, format, file] : {std::tuple<const char*, std::string, Bytes>{"binary STL", "stl", binaryStl(sphere)}, {"STL text", "stl", textStl(sphere)}, {"OBJ", "obj", obj(sphere)}}) {
        const auto t0 = std::chrono::steady_clock::now();
        const mesh::TriangleMesh m = read(format, file);
        MESSAGE(name << ", " << m.triangles.size() << " triangles, " << file.size() / 1000000 << " MB: " << std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count() << " ms");
        CHECK(m.triangles.size() == sphere.size());
        CHECK(m.closed);
        CHECK(m.points.size() == sphere.size() / 2 + 2);
    }
}
