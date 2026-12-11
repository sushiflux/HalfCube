// The mesh step of the timeline: what the document check accepts and refuses, the body it leaves, and what it says when the engine does not
// have the mesh or cannot place it.
#include "file/checksum.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_files.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::meshfiles;

namespace {

Json meshStep(const std::string& checksum = std::string(64, 'a'), const std::string& id = "f3", const std::string& body = "b3") {
    return Json{{"id", id}, {"type", "meshImport"}, {"name", id}, {"component", "root"}, {"checksum", checksum}, {"format", "stl"}, {"unit", "mm"},
                {"placement", {{"x", mm(0)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", body}};
}

std::string load(InspectClient& c, const std::vector<Corners>& triangles) {
    const Bytes file = binaryStl(triangles);
    const Reply r = c.call(Json{{"type", "mesh.load"}, {"format", "stl"}, {"file", {{"offset", 0}, {"byteLength", file.size()}}}}, file);
    REQUIRE_MESSAGE(r.header["type"] == "meshLoadResult", r.header.dump());
    return r.header["checksum"].get<std::string>();
}

Json withMesh(const Json& step) { return boxDocument(Json::array({step}), Json::array({body("b3", "f3")})); }

} // namespace

TEST_CASE("mesh import: the step places the mesh by its unit and its vector") {
    InspectClient c;
    const std::string box = load(c, boxTriangles(20, 10, 5));
    const Reply plain = c.sync(withMesh(meshStep(box)));
    REQUIRE_MESSAGE(plain.header["outcome"] == "ok", plain.header.dump());
    const Json b = bodyResult(plain, "b3");
    CHECK(b["kind"] == "mesh");
    CHECK(b["volume"].get<double>() == doctest::Approx(1000.0));
    CHECK(b["mesh"]["triangleCount"] == 12);
    CHECK(b["bbox"]["max"] == Json{{"x", 20.0}, {"y", 10.0}, {"z", 5.0}});

    for (const auto& [unit, factor] : {std::pair<const char*, double>{"cm", 10.0}, {"m", 1000.0}, {"in", 25.4}, {"ft", 304.8}}) {
        Json step = meshStep(box);
        step["unit"] = unit;
        step["placement"] = {{"x", mm(1)}, {"y", mm(-2)}, {"z", mm(3.5)}};
        const Reply r = c.sync(withMesh(step));
        INFO(unit << " " << r.header["steps"].dump());
        REQUIRE(r.header["outcome"] == "ok");
        const Json& box3 = bodyResult(r, "b3")["bbox"];
        CHECK(box3["min"] == Json{{"x", 1.0}, {"y", -2.0}, {"z", 3.5}});
        CHECK(box3["max"]["x"].get<double>() == doctest::Approx(1 + 20 * factor));
        CHECK(bodyResult(r, "b3")["volume"].get<double>() == doctest::Approx(1000 * factor * factor * factor));
        CHECK(meshKeyOf(r, "b3") != meshKeyOf(plain, "b3"));
    }
    // Back to where it was: the same mesh key, so the application keeps what it has.
    const Reply again = c.sync(withMesh(meshStep(box)));
    CHECK(meshKeyOf(again, "b3") == meshKeyOf(plain, "b3"));
    CHECK(stepResult(c.sync(withMesh(meshStep(box))), "f3")["cached"] == true);
}

TEST_CASE("mesh import: without its mesh the step fails by name until the mesh is sent, and only steps that need its body with it") {
    InspectClient c;
    const Bytes file = binaryStl(boxTriangles(20, 10, 5));
    const std::string sum = file::sha256Hex(file);
    const Json scale{{"id", "f4"}, {"type", "scale"}, {"name", "f4"}, {"component", "root"}, {"bodies", {"b3"}}, {"point", {{"kind", "originPoint"}}}, {"factor", {{"value", 2.0}}}};
    const Json doc = boxDocument(Json::array({meshStep(sum), scale}), Json::array({body("b3", "f3")}));
    const Reply r = c.sync(doc);
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
    CHECK(stateOf(r, "f2") == "ok");
    CHECK(problemOf(r, "f3") == "mesh_missing");
    CHECK(stepResult(r, "f3")["problem"]["refs"] == Json::array({"f3", sum}));
    CHECK(problemOf(r, "f4") == "upstream_failed");
    CHECK_FALSE(hasBody(r, "b3"));

    load(c, boxTriangles(20, 10, 5));
    const Reply there = c.sync(doc);
    CHECK(stateOf(there, "f3") == "ok");
    CHECK(hasBody(there, "b3"));
    // A mesh body has nothing a step could scale.
    CHECK(problemOf(there, "f4") == "reference_unsuitable");
}

TEST_CASE("mesh import: the same bytes read as another format are another mesh") {
    InspectClient c;
    Json step = meshStep(load(c, boxTriangles(1, 1, 1)));
    step["format"] = "obj";
    CHECK(problemOf(c.sync(withMesh(step)), "f3") == "mesh_missing");
}

TEST_CASE("mesh import: a mesh that reaches beyond the model is refused with how far it reaches") {
    InspectClient c;
    Json step = meshStep(load(c, boxTriangles(2000, 10, 5)));
    step["unit"] = "m";
    const Reply r = c.sync(withMesh(step));
    CHECK(problemOf(r, "f3") == "extent_exceeded");
    CHECK(stepResult(r, "f3")["problem"]["values"]["extent"] == 2000000.0);
    step["unit"] = "cm";
    CHECK(stateOf(c.sync(withMesh(step)), "f3") == "ok");
    // Numbers near the end of what a file can hold.
    Json huge = meshStep();
    const std::string text = "v 1e308 0 0\nv 0 1e308 0\nv 0 0 -1e308\nf 1 2 3\n";
    const Reply loaded = c.call(Json{{"type", "mesh.load"}, {"format", "obj"}, {"file", {{"offset", 0}, {"byteLength", text.size()}}}}, bytesOf(text));
    REQUIRE_MESSAGE(loaded.header["type"] == "meshLoadResult", loaded.header.dump());
    huge["checksum"] = loaded.header["checksum"];
    huge["format"] = "obj";
    huge["unit"] = "ft";
    CHECK(problemOf(c.sync(withMesh(huge)), "f3") == "extent_exceeded");
}

TEST_CASE("mesh import: a document that inserts a large mesh again and again fails at the step that is too much, not as a whole") {
    InspectClient c;
    // 2 million triangles, so four of them are allowed; the document has seven.
    const auto sphere = sphereTriangles(708, 5.0);
    REQUIRE(sphere.size() > 2000000);
    const std::string sum = load(c, sphere);
    Json steps = Json::array(), bodies = Json::array();
    for (int i = 0; i < 7; ++i) {
        const std::string id = "f" + std::to_string(10 + i), bodyId = "b" + std::to_string(10 + i);
        steps.push_back(meshStep(sum, id, bodyId));
        bodies.push_back(body(bodyId, id));
    }
    const Reply r = c.sync(boxDocument(steps, bodies));
    REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump().substr(0, 500));
    for (int i = 0; i < 4; ++i) CHECK(stateOf(r, "f" + std::to_string(10 + i)) == "ok");
    for (int i = 4; i < 7; ++i) {
        const Json step = stepResult(r, "f" + std::to_string(10 + i));
        CHECK(step["problem"]["code"] == "kernel_failed");
        CHECK(step["problem"]["values"]["meshTriangles"].get<double>() == doctest::Approx(5.0 * static_cast<double>(sphere.size())));
        CHECK(step["problem"]["values"]["allowed"] == 2.0 * protocol::kMaxMeshTriangles);
    }
    MESSAGE("4 bodies of " << sphere.size() << " triangles: answer of " << r.payload.size() / 1000000 << " MB in " << r.header["timings"]["totalMs"].dump() << " ms");
    // With one of them suppressed the next one fits.
    steps[1]["suppressed"] = true;
    CHECK(stateOf(c.sync(boxDocument(steps, bodies)), "f14") == "ok");
}

TEST_CASE("mesh import: structural errors are refused with the path") {
    Client c;
    const auto refused = [&](const Json& step, const Json& bodies, const std::string& text) {
        const Reply r = c.sync(boxDocument(Json::array({step}), bodies));
        INFO(r.header.dump());
        CHECK(r.header["type"] == "error");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
        return r.header.value("code", "");
    };
    const Json listed = Json::array({body("b3", "f3")});
    Json wrong = meshStep();
    wrong["checksum"] = "../mesh";
    CHECK(refused(wrong, listed, "document.timeline[2].checksum (f3)") == "bad_document");
    wrong = meshStep();
    wrong["placement"]["y"] = mm(1e7);
    CHECK(refused(wrong, listed, "document.timeline[2].placement.y") == "limit_exceeded");
    CHECK(refused(meshStep(), Json::array(), "which no component lists") == "bad_document");
    CHECK(refused(meshStep(), Json::array({body("b3", "f2")}), "is listed as created by") == "bad_document");
}
