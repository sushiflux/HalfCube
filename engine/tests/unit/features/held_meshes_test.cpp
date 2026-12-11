// model.sync.heldMeshes: a body whose mesh the application holds comes without its buffers, and only then. For a solid and a mesh body.
#include "file/checksum.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_files.hpp"

#include <doctest/doctest.h>

#include <cstdint>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::meshfiles;

namespace {

const char* const kBuffers[] = {"positions", "normals", "indices", "triangleFace", "edgePoints"};

// A box (b1) and a mesh body (b3) beside it.
struct TwoKinds {
    Bytes file = binaryStl(boxTriangles(20, 10, 5));
    Json document(double height = 10.0) const {
        const Json step{{"id", "f3"}, {"type", "meshImport"}, {"name", "f3"}, {"component", "root"}, {"checksum", file::sha256Hex(file)}, {"format", "stl"}, {"unit", "mm"},
                        {"placement", {{"x", mm(height)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", "b3"}};
        return boxDocument(Json::array({step}), Json::array({body("b3", "f3")}));
    }
    void load(InspectClient& c) const {
        REQUIRE(c.call(Json{{"type", "mesh.load"}, {"format", "stl"}, {"file", {{"offset", 0}, {"byteLength", file.size()}}}}, file).header["type"] == "meshLoadResult");
    }
};

Json held(const Reply& r, const char* id, std::int64_t revision) { return Json{{"meshKey", bodyResult(r, id)["meshKey"]}, {"revision", revision}}; }
Json named(Json list) { return Json{{"heldMeshes", std::move(list)}}; }
std::int64_t revisionOf(const Reply& r) { return r.header["revision"].get<std::int64_t>(); }

bool isHeld(const Reply& r, const char* id) {
    const Json b = bodyResult(r, id), mesh = b["mesh"];
    const bool is = mesh.contains("held");
    if (is) CHECK(mesh["held"] == true);
    for (const char* name : kBuffers) {
        CAPTURE(name);
        if (is) CHECK(mesh[name] == Json{{"offset", 0}, {"byteLength", 0}});
        CHECK(mesh[name]["offset"].get<std::size_t>() + mesh[name]["byteLength"].get<std::size_t>() <= r.payload.size());
    }
    if (!is) CHECK(mesh["positions"]["byteLength"] == 12 * mesh["vertexCount"].get<std::int64_t>());
    return is;
}

std::vector<std::uint8_t> bufferOf(const Reply& r, const char* id, const char* name) {
    const Json b = bodyResult(r, id), ref = b["mesh"][name];
    const auto from = r.payload.begin() + ref["offset"].get<std::ptrdiff_t>();
    return {from, from + ref["byteLength"].get<std::ptrdiff_t>()};
}

// The body without what the payload has to do with it.
Json withoutBuffers(const Reply& r, const char* id) {
    Json b = bodyResult(r, id);
    for (const char* name : kBuffers) b["mesh"].erase(name);
    b["mesh"].erase("held");
    return b;
}

} // namespace

TEST_CASE("held meshes: a body the application holds comes without its buffers, everything else of it as always") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply full = c.sync(two.document());
    REQUIRE_MESSAGE(full.header["outcome"] == "ok", full.header.dump());
    CHECK_FALSE(isHeld(full, "b1"));
    CHECK_FALSE(isHeld(full, "b3"));

    const Reply both = c.sync(two.document(), named(Json::array({held(full, "b1", 1), held(full, "b3", 1)})));
    CHECK(isHeld(both, "b1"));
    CHECK(isHeld(both, "b3"));
    CHECK(both.payload.empty());
    for (const char* id : {"b1", "b3"}) CHECK(withoutBuffers(both, id) == withoutBuffers(full, id));

    // Only one of them: the other one's buffers are whole, and stand where the answer says.
    for (const char* one : {"b1", "b3"}) {
        CAPTURE(one);
        const char* other = std::string(one) == "b1" ? "b3" : "b1";
        const Reply r = c.sync(two.document(), named(Json::array({held(full, one, 1)})));
        CHECK(isHeld(r, one));
        REQUIRE_FALSE(isHeld(r, other));
        for (const char* name : kBuffers) CHECK(bufferOf(r, other, name) == bufferOf(full, other, name));
    }
    // An answer that named the mesh as held is as good as the one that sent it.
    const Reply later = c.sync(two.document(), named(Json::array({held(both, "b1", revisionOf(both))})));
    CHECK(isHeld(later, "b1"));
    // Without the field everything comes, as before.
    const Reply plain = c.sync(two.document());
    CHECK(plain.payload == full.payload);
    CHECK(plain.header["bodies"] == full.header["bodies"]);
    CHECK(c.sync(two.document(), named(Json::array())).payload == full.payload);
}

TEST_CASE("held meshes: an entry that does not fit is no error and brings the mesh") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply first = c.sync(two.document());
    const auto comesInFull = [&](const Json& list) {
        const Reply r = c.sync(two.document(), named(list));
        REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
        return !isHeld(r, "b1") && r.payload == first.payload;
    };
    CHECK(comesInFull(Json::array({Json{{"meshKey", "0123456789abcdef"}, {"revision", 1}}, Json{{"meshKey", ""}, {"revision", 1}}})));
    // A revision that is still to come, or is this one.
    CHECK(comesInFull(Json::array({held(first, "b1", 1000)})));
    const std::int64_t next = revisionOf(c.sync(two.document())) + 1;
    CHECK(comesInFull(Json::array({held(first, "b1", next)})));
    // Twice, with the same revision and with another.
    CHECK(comesInFull(Json::array({held(first, "b1", 1), held(first, "b1", 1)})));
    CHECK(comesInFull(Json::array({held(first, "b1", 1), held(first, "b1", 2)})));
    // What is no entry at all is refused like every wrong field.
    CHECK(c.sync(two.document(), named(Json::array({Json{{"meshKey", "x"}}}))).header["code"] == "bad_message");
}

TEST_CASE("held meshes: a mesh that was made again is sent again, although its key is the same") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply first = c.sync(two.document());
    const Json holds = Json::array({held(first, "b1", 1), held(first, "b3", 1)});

    // Built from scratch.
    Json extra = named(holds);
    extra["noCache"] = true;
    const Reply fresh = c.sync(two.document(), extra);
    for (const char* id : {"b1", "b3"}) {
        CHECK(bodyResult(fresh, id)["meshKey"] == bodyResult(first, id)["meshKey"]);
        CHECK_FALSE(isHeld(fresh, id));
    }
    // The application that dropped that answer still names the old one; the one that kept it names the new one.
    CHECK_FALSE(isHeld(c.sync(two.document(), named(holds)), "b1"));
    CHECK(isHeld(c.sync(two.document(), named(Json::array({held(fresh, "b1", revisionOf(fresh))}))), "b1"));

    // Another engine, as after a restart: the application keeps counting its revisions.
    InspectClient second;
    two.load(second);
    Json restarted = named(holds);
    restarted["revision"] = 100;
    const Reply after = second.sync(two.document(), restarted);
    REQUIRE(after.header["type"] == "modelResult");
    CHECK_FALSE(isHeld(after, "b1"));
    CHECK_FALSE(isHeld(after, "b3"));
}

TEST_CASE("held meshes: another shape and another display accuracy have another key") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply first = c.sync(two.document());
    const Json holds = Json::array({held(first, "b1", 1), held(first, "b3", 1)});
    // Only the mesh body moves.
    const Reply moved = c.sync(two.document(25.0), named(holds));
    CHECK(isHeld(moved, "b1"));
    CHECK_FALSE(isHeld(moved, "b3"));
    Json fine = named(holds);
    fine["displayAccuracy"] = "fine";
    const Reply finer = c.sync(two.document(), fine);
    CHECK_FALSE(isHeld(finer, "b1"));
    CHECK_FALSE(isHeld(finer, "b3"));
    fine["heldMeshes"] = Json::array({held(finer, "b1", revisionOf(finer)), held(finer, "b3", revisionOf(finer))});
    const Reply same = c.sync(two.document(), fine);
    CHECK(isHeld(same, "b1"));
    CHECK(isHeld(same, "b3"));
    CHECK(same.payload.empty());
}
