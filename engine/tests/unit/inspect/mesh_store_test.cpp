// mesh.load: reads a mesh file and keeps it for the steps that name its checksum.
#include "file/checksum.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_data.hpp"
#include "mesh/mesh_files.hpp"

#include <doctest/doctest.h>

#include <memory>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::meshfiles;

namespace {

Json load(const std::string& format, std::size_t bytes) { return Json{{"type", "mesh.load"}, {"format", format}, {"file", {{"offset", 0}, {"byteLength", bytes}}}}; }

std::shared_ptr<const mesh::TriangleMesh> meshOf(std::size_t triangles) {
    auto m = std::make_shared<mesh::TriangleMesh>();
    m->points.resize(3);
    m->triangles.resize(triangles, mesh::Triangle{0, 1, 2});
    return m;
}

} // namespace

TEST_CASE("mesh store: a file is read once and described; the same file again is answered from the store") {
    InspectClient c;
    auto triangles = boxTriangles(20, 10, 5);
    for (auto& t : triangles)
        for (auto& p : t) p[0] -= 4;
    const Bytes file = binaryStl(triangles);
    for (int round = 0; round < 2; ++round) {
        const Reply r = c.call(load("stl", file.size()), file);
        INFO(r.header.dump());
        REQUIRE(r.header["type"] == "meshLoadResult");
        CHECK(r.header["checksum"] == file::sha256Hex(file));
        CHECK(r.header["format"] == "stl");
        CHECK(r.header["triangleCount"] == 12);
        CHECK(r.header["vertexCount"] == 8);
        CHECK(r.header["closed"] == true);
        CHECK(r.header["bbox"]["min"] == Json{{"x", -4.0}, {"y", 0.0}, {"z", 0.0}});
        CHECK(r.header["bbox"]["max"] == Json{{"x", 16.0}, {"y", 10.0}, {"z", 5.0}});
    }
    Json named = load("stl", file.size());
    named["checksum"] = file::sha256Hex(file);
    CHECK(c.call(named, file).header["type"] == "meshLoadResult");
}

TEST_CASE("mesh store: a file that cannot be read is refused with its reason, and the engine keeps running") {
    InspectClient c;
    const Bytes file = binaryStl(boxTriangles(1, 1, 1));
    const auto refused = [&](const Json& message, const Bytes& data, const std::string& reason) {
        const Reply r = c.call(message, data);
        INFO(r.header.dump());
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "mesh_unreadable");
        CHECK(r.header["reason"] == reason);
    };
    Json named = load("stl", file.size());
    named["checksum"] = std::string(64, '0');
    refused(named, file, "checksum");
    named["checksum"] = "\xC3\xA4 no checksum";
    refused(named, file, "checksum");
    refused(load("stl", file.size() - 1), file, "truncated");
    refused(load("obj", file.size()), file, "syntax");
    refused(load("stl", 0), file, "empty");
    CHECK(c.call(load("stl", file.size()), file).header["type"] == "meshLoadResult");
}

TEST_CASE("mesh store: a file beyond the size limit is refused before anything of it is read") {
    InspectClient c;
    const Reply r = c.call(Json{{"type", "mesh.load"}, {"format", "stl"}, {"file", {{"offset", 0}, {"byteLength", std::int64_t{protocol::kMaxMeshBytes} + 1}}}},
                           std::vector<std::uint8_t>(16, 0));
    CHECK(r.header["code"] == "limit_exceeded");
    CHECK(r.header["limit"]["what"] == "meshBytes");
    CHECK(r.header["limit"]["allowed"] == protocol::kMaxMeshBytes);
    // Bytes past the payload name the field.
    const Reply past = c.call(Json{{"type", "mesh.load"}, {"format", "stl"}, {"file", {{"offset", 0}, {"byteLength", 17}}}}, std::vector<std::uint8_t>(16, 0));
    CHECK(past.header["code"] == "bad_message");
}

TEST_CASE("mesh store: a binary file with one triangle too many is refused by its count") {
    // 250 MB whose triangles are all zeros: the count and the length decide, not one triangle is read.
    const std::uint32_t count = protocol::kMaxMeshTriangles + 1;
    Bytes file(84 + std::size_t{50} * count, 0);
    std::memcpy(file.data() + 80, &count, 4);
    REQUIRE(file.size() <= protocol::kMaxMeshBytes);
    InspectClient c;
    const Json message = load("stl", file.size());
    const Reply r = c.call(message, std::move(file));
    CHECK(r.header["code"] == "limit_exceeded");
    CHECK(r.header["limit"]["what"] == "meshTriangles");
    CHECK(r.header["limit"]["actual"] == count);
    CHECK(r.header["limit"]["allowed"] == protocol::kMaxMeshTriangles);
}

TEST_CASE("mesh store: meshes nobody holds are dropped beyond the limit, oldest first; held ones and the new one stay") {
    const std::size_t each = meshOf(1000)->bytes();
    mesh::MeshStore store(2 * each);
    const auto has = [&](const std::string& name) { return store.find(name, "stl") != nullptr; };
    const auto held = meshOf(1000);
    store.put("held", "stl", held);
    store.put("a", "stl", meshOf(1000));
    store.put("b", "stl", meshOf(1000));
    store.put("c", "stl", meshOf(1000));
    CHECK((has("held") && has("a") && has("b") && has("c")));
    // a is asked for again and is then younger than b.
    store.put("a", "stl", store.find("a", "stl"));
    store.put("d", "stl", meshOf(1000));
    CHECK((has("held") && has("a") && !has("b") && has("c") && has("d")));
    // One that alone is beyond the limit is kept until the next one comes.
    store.put("large", "stl", meshOf(100000));
    CHECK(has("large"));
    store.put("e", "stl", meshOf(1000));
    CHECK((has("held") && !has("large") && has("e")));
    for (int i = 0; i < 500; ++i) store.put("many" + std::to_string(i), "stl", meshOf(1000));
    CHECK(store.size() <= 4);
    CHECK(has("held"));
    // The same bytes as another format are another mesh.
    CHECK(store.find("held", "obj") == nullptr);
}
