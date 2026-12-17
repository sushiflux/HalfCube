// 3MF: files of the engine's own exporter and hand-written packages are read as meshes with one part per build item (names, colours of
// the base materials, transforms, units converted to mm), the meshImport step takes one part, and what the reader refuses (DOCTYPE,
// nesting, unknown required extensions, bad indices, zip bombs) is refused with a reason. Plus the strict XML scanner on its own.
#include "export/export.hpp"
#include "file/zip_writer.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_reader.hpp"
#include "mesh/xml_scan.hpp"

#include <doctest/doctest.h>

#include <chrono>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using Bytes = std::vector<std::uint8_t>;

namespace {

const CancelCheck kNever = [] { return false; };

Bytes bytesOf(const std::string& s) { return Bytes(s.begin(), s.end()); }

// A tetrahedron with its corner at (x, 0, 0) and edges of `size`.
exporting::ExportMesh tetra(const std::string& name, double x, double size, std::optional<std::array<std::uint8_t, 3>> color) {
    exporting::ExportMesh m;
    m.name = name;
    m.color = color;
    m.points = {{x, 0, 0}, {x + size, 0, 0}, {x, size, 0}, {x, 0, size}};
    m.triangles = {{0, 2, 1}, {0, 1, 3}, {1, 2, 3}, {0, 3, 2}};
    return m;
}

const char* kRels =
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
    "<Relationship Target=\"/3D/3dmodel.model\" Id=\"rel0\" Type=\"http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel\"/></Relationships>";

const char* kTetraObject =
    "<object id=\"1\" type=\"model\" name=\"Spitze\"><mesh><vertices>"
    "<vertex x=\"0\" y=\"0\" z=\"0\"/><vertex x=\"1\" y=\"0\" z=\"0\"/><vertex x=\"0\" y=\"1\" z=\"0\"/><vertex x=\"0\" y=\"0\" z=\"1\"/>"
    "</vertices><triangles><triangle v1=\"0\" v2=\"2\" v3=\"1\"/><triangle v1=\"0\" v2=\"1\" v3=\"3\"/><triangle v1=\"1\" v2=\"2\" v3=\"3\"/>"
    "<triangle v1=\"0\" v2=\"3\" v3=\"2\"/></triangles></mesh></object>";

// A package with the given model text.
Bytes package(const std::string& model) {
    const Bytes rels = bytesOf(kRels), text = bytesOf(model);
    return file::writeZip({{"_rels/.rels", rels}, {"3D/3dmodel.model", text}});
}

std::string modelText(const std::string& unit, const std::string& resources, const std::string& build, const std::string& rootExtra = "") {
    return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<model unit=\"" + unit + "\" xmlns=\"http://schemas.microsoft.com/3dmanufacturing/core/2015/02\"" + rootExtra +
           "><resources>" + resources + "</resources><build>" + build + "</build></model>";
}

mesh::TriangleMesh read(const Bytes& file) { return mesh::readMesh("3mf", file, mesh::ReadLimits::standard(), kNever); }

EngineError failure(const std::function<void()>& f) {
    try {
        f();
    } catch (const EngineError& e) {
        return e;
    }
    FAIL_CHECK("expected an EngineError");
    return EngineError("none", "none");
}

std::array<double, 6> boxOf(const mesh::TriangleMesh& m) {
    std::array<double, 6> b{1e300, 1e300, 1e300, -1e300, -1e300, -1e300};
    for (const auto& p : m.points)
        for (int k = 0; k < 3; ++k) {
            b[static_cast<std::size_t>(k)] = std::min(b[static_cast<std::size_t>(k)], p[static_cast<std::size_t>(k)]);
            b[static_cast<std::size_t>(k + 3)] = std::max(b[static_cast<std::size_t>(k + 3)], p[static_cast<std::size_t>(k)]);
        }
    return b;
}

} // namespace

TEST_CASE("3mf: the own exporter's file comes back with one part per body, names and colours") {
    const Bytes file = exporting::write3mf({tetra("Erster", 0, 10, std::array<std::uint8_t, 3>{255, 0, 0}), tetra("Zweiter", 50, 5, std::nullopt)},
                                           std::string("Titel"), kNever);
    const mesh::TriangleMesh m = read(file);
    REQUIRE(m.parts.size() == 2);
    CHECK(m.sourceUnit == "millimeter");
    CHECK(m.parts[0].name == "Erster");
    CHECK(m.parts[1].name == "Zweiter");
    CHECK(m.parts[0].color == std::optional<std::array<std::uint8_t, 3>>(std::array<std::uint8_t, 3>{255, 0, 0}));
    CHECK_FALSE(m.parts[1].color.has_value());
    CHECK(m.parts[0].mesh->triangles.size() == 4);
    CHECK(m.parts[0].mesh->closed);
    const auto whole = mesh::wholeOf(std::make_shared<const mesh::TriangleMesh>(m));
    CHECK(whole->triangles.size() == 8);
    const auto box = boxOf(*m.parts[1].mesh);
    CHECK(box[0] == doctest::Approx(50.0));
    CHECK(box[3] == doctest::Approx(55.0));
}

TEST_CASE("3mf: units are converted to mm, transforms of build items and components are applied") {
    const mesh::TriangleMesh inch = read(package(modelText("inch", kTetraObject, "<item objectid=\"1\"/>")));
    REQUIRE(inch.parts.size() == 1);
    CHECK(inch.sourceUnit == "inch");
    CHECK(boxOf(*inch.parts[0].mesh)[3] == doctest::Approx(25.4));

    // Moved by 10 in x through the build item, the component of a second object moves it another 5.
    const std::string resources = std::string(kTetraObject) +
                                  "<object id=\"2\" type=\"model\" name=\"Gruppe\"><components><component objectid=\"1\" transform=\"1 0 0 0 1 0 0 0 1 5 0 0\"/></components></object>";
    const mesh::TriangleMesh moved = read(package(modelText("millimeter", resources, "<item objectid=\"2\" transform=\"1 0 0 0 1 0 0 0 1 10 0 0\"/>")));
    REQUIRE(moved.parts.size() == 1);
    CHECK(moved.parts[0].name == "Gruppe");
    CHECK(boxOf(*moved.parts[0].mesh)[0] == doctest::Approx(15.0));
    CHECK(boxOf(*moved.parts[0].mesh)[3] == doctest::Approx(16.0));

    // A mirroring transform keeps the triangles facing outwards: the mesh stays closed.
    const mesh::TriangleMesh mirrored = read(package(modelText("millimeter", kTetraObject, "<item objectid=\"1\" transform=\"-1 0 0 0 1 0 0 0 1 0 0 0\"/>")));
    CHECK(mirrored.parts[0].mesh->closed);
}

TEST_CASE("3mf: what the reader refuses is refused with a reason") {
    // A DOCTYPE (entity expansion) is never read.
    const std::string doctype = "<?xml version=\"1.0\"?><!DOCTYPE model [<!ENTITY a \"aaaa\">]>" + modelText("millimeter", kTetraObject, "<item objectid=\"1\"/>").substr(39);
    CHECK(failure([&] { read(package(doctype)); }).code() == std::string(protocol::err::kMeshUnreadable));
    // A required extension the reader does not know.
    const std::string slices = modelText("millimeter", kTetraObject, "<item objectid=\"1\"/>", " xmlns:s=\"http://schemas.microsoft.com/3dmanufacturing/slice/2015/07\" requiredextensions=\"s\"");
    const EngineError unsupported = failure([&] { read(package(slices)); });
    CHECK(unsupported.code() == std::string(protocol::err::kMeshUnreadable));
    CHECK(unsupported.reason() == "unsupported");
    // A triangle with an index past the vertices.
    std::string badIndex = modelText("millimeter", kTetraObject, "<item objectid=\"1\"/>");
    badIndex.replace(badIndex.find("v3=\"3\""), 6, "v3=\"9\"");
    CHECK(failure([&] { read(package(badIndex)); }).code() == std::string(protocol::err::kMeshUnreadable));
    // Nested deeper than the XML limit.
    std::string deep;
    for (std::size_t i = 0; i < protocol::kMaxXmlDepth + 5; ++i) deep += "<a>";
    CHECK(failure([&] { read(package(modelText("millimeter", deep, ""))); }).code() == std::string(protocol::err::kMeshUnreadable));
    // A build item for an object that does not exist, a package without a model.
    CHECK(failure([&] { read(package(modelText("millimeter", kTetraObject, "<item objectid=\"7\"/>"))); }).code() == std::string(protocol::err::kMeshUnreadable));
    const Bytes rels = bytesOf(kRels);
    CHECK(failure([&] { read(file::writeZip({{"_rels/.rels", rels}})); }).code() == std::string(protocol::err::kMeshUnreadable));
    // A component that contains itself.
    const std::string loop = "<object id=\"3\" type=\"model\"><components><component objectid=\"3\"/></components></object>";
    CHECK_THROWS_AS(read(package(modelText("millimeter", loop, "<item objectid=\"3\"/>"))), EngineError);
}

TEST_CASE("3mf: instancing cannot multiply triangles past the limit") {
    // Object 2 uses object 1 sixteen times, object 3 uses object 2 sixteen times, ...: 4 * 16^5 triangles from a few hundred bytes.
    std::string resources = kTetraObject;
    for (int level = 2; level <= 6; ++level) {
        resources += "<object id=\"" + std::to_string(level) + "\" type=\"model\"><components>";
        for (int i = 0; i < 16; ++i) resources += "<component objectid=\"" + std::to_string(level - 1) + "\"/>";
        resources += "</components></object>";
    }
    const EngineError e = failure([&] { mesh::readMesh("3mf", package(modelText("millimeter", resources, "<item objectid=\"6\"/>")), mesh::ReadLimits{100000}, kNever); });
    CHECK(e.code() == std::string(protocol::err::kLimitExceeded));
}

TEST_CASE("3mf: instancing objects without triangles cannot multiply the work past the limit") {
    // Object 1 has a mesh without triangles, object 2 uses it sixteen times, object 3 uses object 2 sixteen times, ... up to the deepest nesting
    // allowed: no triangle at all, but 16^32 placed objects from a few kilobytes. It must be refused before it is walked, not spin until cancelled.
    std::string resources = "<object id=\"1\" type=\"model\"><mesh><vertices><vertex x=\"0\" y=\"0\" z=\"0\"/></vertices><triangles/></mesh></object>";
    for (std::size_t level = 2; level <= protocol::kMaxImportAssemblyDepth + 1; ++level) {
        resources += "<object id=\"" + std::to_string(level) + "\" type=\"model\"><components>";
        for (int i = 0; i < 16; ++i) resources += "<component objectid=\"" + std::to_string(level - 1) + "\"/>";
        resources += "</components></object>";
    }
    resources += kTetraObject;
    std::string build = "<item objectid=\"" + std::to_string(protocol::kMaxImportAssemblyDepth + 1) + "\"/>";
    std::string text = modelText("millimeter", resources, build);
    // kTetraObject has id 1 as well: give it a free id.
    const std::string tetraStart = "<object id=\"1\" type=\"model\" name=\"Spitze\"";
    text.replace(text.find(tetraStart), tetraStart.size(), "<object id=\"999\" type=\"model\" name=\"Spitze\"");
    text.replace(text.find("</build>"), 8, "<item objectid=\"999\"/></build>");
    const auto start = std::chrono::steady_clock::now();
    const CancelCheck deadline = [&] { return std::chrono::steady_clock::now() - start > std::chrono::seconds(5); };
    const EngineError e = failure([&] { mesh::readMesh("3mf", package(text), mesh::ReadLimits::standard(), deadline); });
    CHECK(e.code() == std::string(protocol::err::kLimitExceeded));
}

TEST_CASE("3mf: mesh.load tells the parts, the meshImport step takes one of them") {
    const Bytes file = exporting::write3mf({tetra("Erster", 0, 10, std::array<std::uint8_t, 3>{0, 255, 0}), tetra("Zweiter", 50, 5, std::nullopt)}, std::nullopt, kNever);
    InspectClient client;
    const Reply r = client.call(Json{{"type", "mesh.load"}, {"format", "3mf"}, {"file", {{"offset", 0}, {"byteLength", file.size()}}}}, file);
    REQUIRE_MESSAGE(r.header["type"] == "meshLoadResult", r.header.dump());
    REQUIRE(r.header["parts"].size() == 2);
    CHECK(r.header["parts"][0]["name"] == "Erster");
    CHECK(r.header["parts"][0]["color"] == "#00ff00");
    CHECK(r.header["parts"][1]["triangleCount"] == 4);
    CHECK(r.header["unitFromFile"] == "millimeter");
    const std::string checksum = r.header["checksum"];
    const auto step = [&](const std::string& id, std::optional<int> part, const std::string& bodyId) {
        Json s{{"id", id}, {"type", "meshImport"}, {"name", id}, {"component", "root"}, {"checksum", checksum}, {"format", "3mf"}, {"unit", "mm"},
               {"placement", {{"x", mm(0)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", bodyId}};
        if (part) s["part"] = *part;
        return s;
    };
    const Reply synced = client.sync(document(Json::array({step("f1", 0, "b1"), step("f2", 1, "b2")}), Json::array({body("b1", "f1"), body("b2", "f2")})));
    CHECK(stepResult(synced, "f1")["state"] == "ok");
    CHECK(stepResult(synced, "f2")["state"] == "ok");
    const Reply bad = client.sync(document(Json::array({step("f1", 5, "b1")}), Json::array({body("b1", "f1")})));
    CHECK(stepResult(bad, "f1")["problem"]["code"] == "kernel_failed");
}

TEST_CASE("3mf: components around the bodies go out as objects put together from others and come back nested") {
    exporting::ExportTree tree;
    tree.nodes = {{"Träger", std::nullopt}, {"Füße", 0}, {"Einzeln", std::nullopt}, {"Leer", std::nullopt}};
    std::vector<exporting::ExportMesh> meshes{tetra("Oben", 0, 10, std::nullopt), tetra("Träger", 50, 5, std::array<std::uint8_t, 3>{1, 2, 3}), tetra("Fuß links", 100, 5, std::nullopt),
                                              tetra("Fuß rechts", 150, 5, std::nullopt), tetra("Allein", 200, 5, std::nullopt)};
    meshes[1].node = 0;
    meshes[2].node = 1;
    meshes[3].node = 1;
    meshes[4].node = 2;
    const mesh::TriangleMesh m = read(exporting::write3mf(meshes, std::string("T"), kNever, tree));
    // What the parts and their numbers were is unchanged: one per build item.
    REQUIRE(m.parts.size() == 3);
    CHECK(m.parts[1].name == "Träger");
    CHECK(m.parts[1].mesh->triangles.size() == 12);
    REQUIRE(m.components.size() == 3);
    CHECK(m.components[0].name == "Träger");
    CHECK(m.components[1].name == "Füße");
    CHECK(m.components[1].parent == std::optional<std::int64_t>(0));
    // A component around a single body stays one in a file of this program.
    CHECK(m.components[2].name == "Einzeln");
    std::vector<std::string> pieces;
    for (const auto& p : m.pieces) pieces.push_back(m.partAt(p.part).name + " in " + (p.component ? m.components[static_cast<std::size_t>(*p.component)].name : std::string("-")));
    CHECK(pieces == std::vector<std::string>{"Oben in -", "Träger in Träger", "Fuß links in Füße", "Fuß rechts in Füße", "Allein in Einzeln"});
    CHECK(m.partAt(m.pieces[1].part).color == std::optional<std::array<std::uint8_t, 3>>(std::array<std::uint8_t, 3>{1, 2, 3}));
    for (const auto& p : m.pieces) {
        CHECK(m.partAt(p.part).mesh->triangles.size() == 4);
        CHECK(m.partAt(p.part).mesh->closed);
    }
    CHECK(boxOf(*m.partAt(m.pieces[3].part).mesh)[0] == doctest::Approx(150.0));
}

TEST_CASE("3mf: objects of another program: a wrapper around one mesh is no component, several objects are, with their transforms and repeated places") {
    const std::string wrapper = std::string(kTetraObject) + "<object id=\"2\" type=\"model\"><components><component objectid=\"1\" transform=\"1 0 0 0 1 0 0 0 1 5 0 0\"/></components></object>";
    const mesh::TriangleMesh plain = read(package(modelText("millimeter", wrapper, "<item objectid=\"2\"/><item objectid=\"1\"/>")));
    CHECK(plain.parts.size() == 2);
    CHECK(plain.pieces.empty());
    CHECK(plain.components.empty());

    const std::string group = wrapper + "<object id=\"3\" type=\"model\" name=\"Paar\"><components><component objectid=\"2\"/><component objectid=\"1\" transform=\"1 0 0 0 1 0 0 0 1 20 0 0\"/></components></object>";
    const Bytes file = package(modelText("millimeter", group, "<item objectid=\"3\"/><item objectid=\"3\" transform=\"1 0 0 0 1 0 0 0 1 100 0 0\"/>"));
    const mesh::TriangleMesh m = read(file);
    REQUIRE(m.pieces.size() == 4);
    REQUIRE(m.components.size() == 2);
    CHECK_FALSE(m.components[0].repeated.has_value());
    CHECK(m.components[1].repeated.has_value());
    CHECK(m.partAt(m.pieces[0].part).name == "Spitze");
    const double at[] = {5, 20, 105, 120};
    for (std::size_t i = 0; i < 4; ++i) CHECK(boxOf(*m.partAt(m.pieces[i].part).mesh)[0] == doctest::Approx(at[i]));

    // The answer of the engine names them, and a step takes one by its number.
    InspectClient client;
    const Reply r = client.call(Json{{"type", "mesh.load"}, {"format", "3mf"}, {"file", {{"offset", 0}, {"byteLength", file.size()}}}}, file);
    REQUIRE_MESSAGE(r.header["type"] == "meshLoadResult", r.header.dump());
    CHECK(r.header["parts"].size() == 2);
    REQUIRE(r.header["pieces"].size() == 4);
    CHECK(r.header["pieces"][3]["component"] == 1);
    CHECK(r.header["components"][1]["name"] == "Paar");
    const Json step{{"id", "f1"}, {"type", "meshImport"}, {"name", "f1"}, {"component", "root"}, {"checksum", r.header["checksum"]}, {"format", "3mf"}, {"unit", "mm"},
                    {"placement", {{"x", mm(0)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", "b1"}, {"part", r.header["pieces"][3]["part"]}};
    CHECK(stepResult(client.sync(document(Json::array({step}), Json::array({body("b1", "f1")}))), "f1")["state"] == "ok");
}

TEST_CASE("3mf: more objects than can become bodies leave the parts as they are") {
    std::string resources = kTetraObject;
    resources += "<object id=\"2\" type=\"model\"><components>";
    for (int i = 0; i < 100; ++i) resources += "<component objectid=\"1\"/>";
    resources += "</components></object><object id=\"3\" type=\"model\"><components>";
    for (int i = 0; i < 100; ++i) resources += "<component objectid=\"2\"/>";
    resources += "</components></object>";
    const mesh::TriangleMesh m = read(package(modelText("millimeter", resources, "<item objectid=\"3\"/>")));
    CHECK(m.parts.size() == 1);
    CHECK(m.pieces.empty());
}

TEST_CASE("xml scan: namespaces, entities and character references are resolved, broken documents refused") {
    std::vector<std::string> seen;
    mesh::xml::Handler h;
    h.start = [&](const mesh::xml::Element& e, std::size_t depth) {
        seen.push_back(std::to_string(depth) + " " + e.ns + " " + e.local);
        if (const auto* v = e.attribute("v")) seen.push_back("v=" + *v);
        if (const auto* w = e.attribute("urn:x", "w")) seen.push_back("w=" + *w);
    };
    mesh::xml::scan("<?xml version=\"1.0\"?><!-- c --><r xmlns=\"urn:a\" xmlns:x=\"urn:x\"><x:e v=\"&lt;&amp;&#65;&#x42;\" x:w=\"1\"/><![CDATA[<no>]]></r>", "t", 8, h, kNever);
    REQUIRE(seen.size() == 4);
    CHECK(seen[0] == "1 urn:a r");
    CHECK(seen[1] == "2 urn:x e");
    CHECK(seen[2] == "v=<&AB");
    CHECK(seen[3] == "w=1");
    for (const char* broken : {"<r>", "<r></s>", "<r a=\"1\" a=\"2\"/>", "<r>&unknown;</r>", "<r/><r/>", "<p:r/>", "<r a=1/>", "<!DOCTYPE r><r/>"})
        CHECK_MESSAGE(failure([&] { mesh::xml::scan(broken, "t", 8, h, kNever); }).code() == std::string(protocol::err::kMeshUnreadable), broken);
    CHECK(failure([&] { mesh::xml::scan("<a><a><a></a></a></a>", "t", 2, h, kNever); }).code() == std::string(protocol::err::kMeshUnreadable));
}

TEST_CASE("xml scan: an element with a crafted number of attributes or namespace declarations is refused, not compared each with each") {
    mesh::xml::Handler h;
    // 60000 different attributes in one element: the duplicate check alone would compare 1.8 billion pairs without a look at the cancel check.
    std::string many = "<r";
    for (int i = 0; i < 60000; ++i) many += " a" + std::to_string(i) + "=\"\"";
    many += "/>";
    const auto start = std::chrono::steady_clock::now();
    CHECK(failure([&] { mesh::xml::scan(many, "t", 8, h, kNever); }).code() == std::string(protocol::err::kMeshUnreadable));
    CHECK(std::chrono::steady_clock::now() - start < std::chrono::seconds(1));
    // Namespace declarations spread over nested elements stay in scope together and are searched for every prefix.
    std::string nested;
    for (int level = 0; level < 8; ++level) {
        nested += "<e";
        for (int i = 0; i < 40; ++i) nested += " xmlns:p" + std::to_string(level) + "_" + std::to_string(i) + "=\"urn:x\"";
        nested += ">";
    }
    for (int level = 0; level < 8; ++level) nested += "</e>";
    CHECK(failure([&] { mesh::xml::scan(nested, "t", 16, h, kNever); }).code() == std::string(protocol::err::kMeshUnreadable));
    // Ordinary elements stay readable: a few attributes, a few declarations.
    CHECK_NOTHROW(mesh::xml::scan("<r xmlns=\"urn:a\" xmlns:b=\"urn:b\" a=\"1\" b:c=\"2\"><e d=\"3\"/></r>", "t", 8, h, kNever));
}
