// The import of STEP and IGES: files written by the engine's own exporter are read back (volumes, names, colours, assemblies flattened),
// the unit of a file is converted to mm, the shape file keeps the bodies exactly, the commands cad.read and shape.load, the base step
// cadImport in model.sync (face names, shape_missing until the file is given), and the shape files inside a project file.
#include "exchange/cad_import.hpp"
#include "export/export.hpp"
#include "file/checksum.hpp"
#include "file/project_file.hpp"
#include "file/zip_reader.hpp"
#include "inspect/inspect_fixture.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <GProp_GProps.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <NCollection_IndexedMap.hxx>
#include <gp_Ax2.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <numbers>
#include <string>
#include <vector>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <aclapi.h>
#include <sddl.h>
#endif

using namespace hc;
using namespace hc::testing;
using Bytes = std::vector<std::uint8_t>;

namespace {

const CancelCheck kNever = [] { return false; };

constexpr double kBoxVolume = 60.0 * 40.0 * 10.0;
const double kRodVolume = std::numbers::pi * 10.0 * 10.0 * 20.0;

double volumeOf(const TopoDS_Shape& s) {
    GProp_GProps props;
    BRepGProp::VolumeProperties(s, props);
    return std::abs(props.Mass());
}

int countOf(const TopoDS_Shape& s, TopAbs_ShapeEnum kind) {
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> all;
    TopExp::MapShapes(s, kind, all);
    return all.Extent();
}

struct Model {
    TopoDS_Shape box = BRepPrimAPI_MakeBox(60.0, 40.0, 10.0).Shape();
    TopoDS_Shape rod = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(100, 0, 0), gp::DZ()), 10.0, 20.0).Shape();

    std::vector<exporting::CadBody> bodies(bool withComponent) const {
        exporting::CadBody a;
        a.name = "Gehäuse";
        a.color = std::array<std::uint8_t, 3>{255, 0, 0};
        a.shape = &box;
        exporting::CadBody b;
        b.name = "Welle";
        b.color = std::array<std::uint8_t, 3>{0, 128, 255};
        b.shape = &rod;
        if (withComponent) {
            a.component = b.component = std::string("Baugruppe");
            a.componentId = b.componentId = std::string("c1");
        }
        return {a, b};
    }
};

Bytes bytesOf(const std::string& s) { return Bytes(s.begin(), s.end()); }
std::string textOf(const Bytes& b) { return std::string(b.begin(), b.end()); }

EngineError failure(const std::function<void()>& f) {
    try {
        f();
    } catch (const EngineError& e) {
        return e;
    }
    FAIL_CHECK("expected an EngineError");
    return EngineError("none", "none");
}

const protocol::ImportedBody* bodyNamed(const protocol::CadReadResult& r, const std::string& name) {
    for (const auto& b : r.bodies)
        if (b.name == name) return &b;
    return nullptr;
}

Json cadStep(const std::string& id, const std::string& checksum, const std::vector<std::string>& bodies) {
    return Json{{"id", id}, {"type", "cadImport"}, {"name", "Import"}, {"component", "root"}, {"checksum", checksum}, {"source", "step"}, {"bodies", bodies}};
}

Json cadDocument(const std::string& checksum) {
    return document(Json::array({cadStep("f1", checksum, {"b1", "b2"})}), Json::array({body("b1", "f1"), body("b2", "f1")}));
}

Json fileRef(std::size_t bytes) { return Json{{"offset", 0}, {"byteLength", bytes}}; }

} // namespace

TEST_CASE("cad import: the kind of a file is found by its content, never by a name") {
    const Model m;
    const Bytes step = exporting::writeStep(m.bodies(false), std::string("T"), kNever);
    const Bytes iges = exporting::writeIges(m.bodies(false), kNever);
    CHECK(exchange::detectKind(step) == exchange::FileKind::Step);
    CHECK(exchange::detectKind(iges) == exchange::FileKind::Iges);
    CHECK(exchange::detectKind(bytesOf("solid x\n facet normal 0 0 1\n")) == exchange::FileKind::Stl);
    CHECK(exchange::detectKind(bytesOf("# comment\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n")) == exchange::FileKind::Obj);
    CHECK(exchange::detectKind(bytesOf("hello world")) == exchange::FileKind::Unknown);
    CHECK(exchange::detectKind(Bytes{}) == exchange::FileKind::Unknown);
    // A comment before the first record of a STEP file.
    CHECK(exchange::detectKind(bytesOf("/* written by hand */\nISO-10303-21;\nHEADER;\n")) == exchange::FileKind::Step);
    // A binary STL: 80 bytes header, a count of 1, one triangle of 50 bytes.
    Bytes stl(84 + 50, 0);
    stl[80] = 1;
    CHECK(exchange::detectKind(stl) == exchange::FileKind::Stl);
    exporting::ExportMesh mesh;
    mesh.name = "Teil";
    mesh.points = {{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    mesh.triangles = {{0, 2, 1}, {0, 1, 3}, {1, 2, 3}, {0, 3, 2}};
    CHECK(exchange::detectKind(exporting::write3mf({mesh}, std::nullopt, kNever)) == exchange::FileKind::ThreeMf);
}

TEST_CASE("cad import: STEP of the own exporter comes back with volumes, names and colours") {
    const Model m;
    const Bytes step = exporting::writeStep(m.bodies(false), std::string("Testteil"), kNever);
    const exchange::ImportedCad read = exchange::readCad(step, kNever);
    CHECK(read.facts.format == "step");
    REQUIRE(read.bodies.size() == 2);
    REQUIRE(read.facts.bodies.size() == 2);
    const auto* box = bodyNamed(read.facts, "Gehäuse");
    const auto* rod = bodyNamed(read.facts, "Welle");
    REQUIRE(box);
    REQUIRE(rod);
    CHECK(box->volume == doctest::Approx(kBoxVolume).epsilon(1e-6));
    CHECK(rod->volume == doctest::Approx(kRodVolume).epsilon(1e-6));
    CHECK(box->color == std::optional<std::string>("#ff0000"));
    CHECK(rod->color == std::optional<std::string>("#0080ff"));
    CHECK(box->faces == 6);
    CHECK(box->valid);
    CHECK(rod->valid);
    CHECK_FALSE(box->fromShell.has_value());
    CHECK_FALSE(box->sewn.has_value());
    CHECK(read.facts.skipped == 0);
    CHECK(read.facts.unitFromFile.has_value());
    CHECK(read.facts.schema.has_value());
    CHECK(read.facts.bbox.min.x == doctest::Approx(0.0).epsilon(1e-6));
    CHECK(read.facts.bbox.max.x == doctest::Approx(110.0).epsilon(1e-6));
    CHECK(read.facts.bbox.max.z == doctest::Approx(20.0).epsilon(1e-6));
}

TEST_CASE("cad import: assemblies are flattened into bodies placed where the file puts them") {
    const Model m;
    const Bytes step = exporting::writeStep(m.bodies(true), std::string("Testteil"), kNever);
    const exchange::ImportedCad read = exchange::readCad(step, kNever);
    CHECK(read.facts.assemblies >= 1);
    REQUIRE(read.facts.bodies.size() == 2);
    REQUIRE(bodyNamed(read.facts, "Welle"));
    CHECK(bodyNamed(read.facts, "Welle")->volume == doctest::Approx(kRodVolume).epsilon(1e-6));
    CHECK(read.facts.bbox.max.x == doctest::Approx(110.0).epsilon(1e-6));
}

TEST_CASE("cad import: the length unit of a STEP file is converted to mm") {
    const Model m;
    std::string text = textOf(exporting::writeStep(m.bodies(false), std::string("T"), kNever));
    // The exporter writes millimetres; the same numbers in metres are a thousand times as long.
    const std::string milli = "SI_UNIT(.MILLI.,.METRE.)";
    REQUIRE_MESSAGE(text.find(milli) != std::string::npos, "the STEP file names no millimetre unit");
    for (auto at = text.find(milli); at != std::string::npos; at = text.find(milli, at)) text.replace(at, milli.size(), "SI_UNIT($,.METRE.)");
    const exchange::ImportedCad read = exchange::readCad(bytesOf(text), kNever);
    REQUIRE(bodyNamed(read.facts, "Gehäuse"));
    CHECK(bodyNamed(read.facts, "Gehäuse")->volume == doctest::Approx(kBoxVolume * 1e9).epsilon(1e-6));
    CHECK(read.facts.bbox.max.x == doctest::Approx(110000.0).epsilon(1e-6));
}

TEST_CASE("cad import: IGES of the own exporter comes back as solids, its faces joined and reported") {
    const Model m;
    const Bytes iges = exporting::writeIges(m.bodies(false), kNever);
    const exchange::ImportedCad read = exchange::readCad(iges, kNever);
    CHECK(read.facts.format == "iges");
    REQUIRE(read.facts.bodies.size() == 2);
    double total = 0;
    for (const auto& b : read.facts.bodies) {
        total += b.volume;
        CHECK(b.valid);
        CHECK((b.sewn.has_value() || !b.fromShell.has_value()));
    }
    CHECK(total == doctest::Approx(kBoxVolume + kRodVolume).epsilon(1e-4));
    std::set<std::string> colors;
    for (const auto& b : read.facts.bodies)
        if (b.color) colors.insert(*b.color);
    CHECK(colors == std::set<std::string>{"#ff0000", "#0080ff"});
}

TEST_CASE("cad import: an IGES file whose records do not have the fixed columns is refused before the kernel reads it") {
    const Model m;
    const std::string good = textOf(exporting::writeIges(m.bodies(false), kNever));
    CHECK_NOTHROW(exchange::checkIgesStructure(bytesOf(good)));
    // Lines ending in CR LF are the same records.
    std::string crlf;
    for (const char c : good) {
        if (c == '\n') crlf += '\r';
        crlf += c;
    }
    CHECK_NOTHROW(exchange::checkIgesStructure(bytesOf(crlf)));
    const auto refused = [&](std::string text, const char* what) {
        INFO(what);
        const EngineError e = failure([&] { exchange::checkIgesStructure(bytesOf(text)); });
        CHECK(e.code() == std::string(protocol::err::kCadUnreadable));
        CHECK(std::string(e.what()).find("record") != std::string::npos);
        CHECK_THROWS_AS(exchange::readCad(bytesOf(text), kNever), EngineError);
    };
    const auto lineStart = [&](int n) {
        std::size_t at = 0;
        for (int i = 0; i < n; ++i) at = good.find('\n', at) + 1;
        return at;
    };
    std::string shorter = good;
    shorter.erase(lineStart(6) + 10, 3);
    refused(shorter, "a record of 77 characters");
    std::string longer = good;
    longer.insert(lineStart(6) + 10, "   ");
    refused(longer, "a record of 83 characters");
    std::string letter = good;
    letter[lineStart(6) + 72] = 'X';
    refused(letter, "no section letter");
    std::string control = good;
    control[lineStart(6) + 30] = '\x01';
    refused(control, "a control character");
    std::string field = good;
    int firstDirectory = 0;
    while (good[lineStart(firstDirectory) + 72] != 'D') ++firstDirectory;
    field[lineStart(firstDirectory) + 3] = 'x';
    refused(field, "a directory field that is no number");
    std::string sequence = good;
    sequence[lineStart(6) + 79] = sequence[lineStart(6) + 79] == '9' ? '1' : static_cast<char>(sequence[lineStart(6) + 79] + 1);
    refused(sequence, "a wrong sequence number");
    refused(good.substr(0, good.rfind('T') - 72), "no terminate section");
}

TEST_CASE("cad import: the IGES source survives a reader that stops early and many reads after each other") {
    const Bytes text = bytesOf(std::string(200000, 'x'));
    for (int i = 0; i < 20; ++i) {
        // Reads nothing and returns: the writer must not wait for ever.
        exchange::withIgesSource(text, [](const std::string& name) { CHECK_FALSE(name.empty()); });
    }
    // A throwing reader cleans up as well.
    CHECK_THROWS(exchange::withIgesSource(text, [](const std::string&) { throw std::runtime_error("reader gave up"); }));
}

#ifdef _WIN32
TEST_CASE("cad import (Windows): the IGES pipe lets only the engine's own user in, nobody else, and hands over every byte") {
    // The default rule of a named pipe also lets Everyone (WD) and Anonymous (AN) read: another local user could read the file. The pipe
    // has its own protected rule instead, naming only the user of the process (outside an AppContainer there is no container SID).
    std::string pattern(300000, '\0');
    for (std::size_t i = 0; i < pattern.size(); ++i) pattern[i] = static_cast<char>('A' + i % 26);
    const Bytes text = bytesOf(pattern);
    std::string rule;
    Bytes got;
    DWORD openError = 0;
    exchange::withIgesSource(text, [&](const std::string& name) {
        const std::wstring wide(name.begin(), name.end());
        HANDLE client = CreateFileW(wide.c_str(), GENERIC_READ, 0, nullptr, OPEN_EXISTING, 0, nullptr);
        if (client == INVALID_HANDLE_VALUE) {
            openError = GetLastError();
            return;
        }
        PSECURITY_DESCRIPTOR descriptor = nullptr;
        if (GetSecurityInfo(client, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, nullptr, nullptr, &descriptor) == ERROR_SUCCESS) {
            LPWSTR sddl = nullptr;
            if (ConvertSecurityDescriptorToStringSecurityDescriptorW(descriptor, SDDL_REVISION_1, DACL_SECURITY_INFORMATION, &sddl, nullptr)) {
                for (const wchar_t* c = sddl; *c; ++c) rule += static_cast<char>(*c);  // SDDL is ASCII
                LocalFree(sddl);
            }
            LocalFree(descriptor);
        }
        char buffer[65536];
        DWORD n = 0;
        while (ReadFile(client, buffer, sizeof buffer, &n, nullptr) && n > 0) got.insert(got.end(), buffer, buffer + n);
        CloseHandle(client);
    });
    REQUIRE(openError == 0);
    CHECK(got == text);

    HANDLE token = nullptr;
    REQUIRE(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token));
    DWORD size = 0;
    GetTokenInformation(token, TokenUser, nullptr, 0, &size);
    std::vector<std::uint64_t> user((size + 7) / 8);
    REQUIRE(GetTokenInformation(token, TokenUser, user.data(), static_cast<DWORD>(user.size() * 8), &size));
    CloseHandle(token);
    LPWSTR sid = nullptr;
    REQUIRE(ConvertSidToStringSidW(reinterpret_cast<const TOKEN_USER*>(user.data())->User.Sid, &sid));
    std::string userSid;
    for (const wchar_t* c = sid; *c; ++c) userSid += static_cast<char>(*c);
    LocalFree(sid);

    CAPTURE(rule);
    CHECK(rule == "D:P(A;;FA;;;" + userSid + ")");
    CHECK(rule.find(";WD)") == std::string::npos);
    CHECK(rule.find(";AN)") == std::string::npos);
}
#endif

TEST_CASE("cad import: files that are no STEP or IGES, damaged and empty ones are refused with a reason") {
    CHECK(failure([] { exchange::readCad(bytesOf("hello"), kNever); }).code() == std::string(protocol::err::kCadUnreadable));
    const EngineError empty = failure([] { exchange::readCad(bytesOf("ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n"), kNever); });
    CHECK(empty.code() == std::string(protocol::err::kCadUnreadable));
    const Model m;
    Bytes step = exporting::writeStep(m.bodies(false), std::string("T"), kNever);
    step.resize(step.size() / 3);
    const EngineError cut = failure([&] { exchange::readCad(step, kNever); });
    CHECK(cut.code() == std::string(protocol::err::kCadUnreadable));
    // Cancelled before the shapes are made.
    const EngineError stopped = failure([&] { exchange::readCad(exporting::writeStep(m.bodies(false), std::nullopt, kNever), [] { return true; }); });
    CHECK(stopped.code() == std::string(protocol::err::kCancelled));
}

TEST_CASE("cad import: a solid with a hole keeps its faces and volume through the shape file") {
    const TopoDS_Shape cut = BRepAlgoAPI_Cut(BRepPrimAPI_MakeBox(60.0, 40.0, 10.0).Shape(),
                                             BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(30, 20, -1), gp::DZ()), 5.0, 12.0).Shape())
                                 .Shape();
    TopoDS_Shape solid;
    for (TopExp_Explorer e(cut, TopAbs_SOLID); e.More(); e.Next()) solid = e.Current();
    REQUIRE_FALSE(solid.IsNull());
    const Bytes file = exchange::writeShapeFile({solid, BRepPrimAPI_MakeBox(1.0, 1.0, 1.0).Solid()});
    CHECK(exchange::writeShapeFile({solid, BRepPrimAPI_MakeBox(1.0, 1.0, 1.0).Solid()}).size() == file.size());
    const std::vector<TopoDS_Shape> back = exchange::readShapeFile(file);
    REQUIRE(back.size() == 2);
    CHECK(volumeOf(back[0]) == doctest::Approx(volumeOf(solid)).epsilon(1e-9));
    CHECK(countOf(back[0], TopAbs_FACE) == countOf(solid, TopAbs_FACE));
    CHECK(countOf(back[0], TopAbs_EDGE) == countOf(solid, TopAbs_EDGE));
    CHECK(volumeOf(back[1]) == doctest::Approx(1.0));

    // Damaged: no header, another layout, a count that does not match, cut bytes.
    CHECK(failure([] { exchange::readShapeFile(bytesOf("not a shape file at all")); }).code() == std::string(protocol::err::kCadUnreadable));
    Bytes layout = file;
    layout[8] = 2;
    CHECK(failure([&] { exchange::readShapeFile(layout); }).code() == std::string(protocol::err::kCadUnreadable));
    Bytes count = file;
    count[12] = 3;
    CHECK(failure([&] { exchange::readShapeFile(count); }).code() == std::string(protocol::err::kCadUnreadable));
    Bytes many = file;
    many[13] = 0x7f;
    CHECK(failure([&] { exchange::readShapeFile(many); }).code() == std::string(protocol::err::kLimitExceeded));
    Bytes cutBytes = file;
    cutBytes.resize(file.size() / 2);
    CHECK(failure([&] { exchange::readShapeFile(cutBytes); }).code() == std::string(protocol::err::kCadUnreadable));
}

TEST_CASE("cad import: cad.read answers the bodies and the shape file, the base step builds them with numbered names") {
    const Model m;
    const Bytes step = exporting::writeStep(m.bodies(false), std::string("Testteil"), kNever);
    InspectClient client;
    const Reply r = client.call(Json{{"type", "cad.read"}, {"file", fileRef(step.size())}}, step);
    REQUIRE_MESSAGE(r.header["type"] == "cadReadResult", r.header.dump());
    CHECK(r.header["format"] == "step");
    REQUIRE(r.header["bodies"].size() == 2);
    const std::string checksum = r.header["checksum"];
    const auto offset = r.header["file"]["offset"].get<std::size_t>();
    const auto length = r.header["file"]["byteLength"].get<std::size_t>();
    REQUIRE(offset + length <= r.payload.size());
    const Bytes shapeFile(r.payload.begin() + static_cast<std::ptrdiff_t>(offset), r.payload.begin() + static_cast<std::ptrdiff_t>(offset + length));
    CHECK(file::sha256Hex(shapeFile) == checksum);

    // The engine keeps the shapes: the step builds at once.
    const Reply synced = client.sync(cadDocument(checksum));
    REQUIRE_MESSAGE(synced.header["outcome"] == "ok", synced.header.dump());
    CHECK(stepResult(synced, "f1")["state"] == "ok");
    const Json& b1 = bodyResult(synced, "b1");
    CHECK(b1["volume"].get<double>() == doctest::Approx(kBoxVolume).epsilon(1e-6));
    const std::set<std::string> faces = names(b1["faces"]);
    CHECK(faces.size() == 6);
    CHECK(faces.count("f1:face:1") == 1);
    CHECK(faces.count("f1:face:6") == 1);

    // A new engine does not have the file: shape_missing until shape.load gives it.
    InspectClient fresh;
    const Reply missing = fresh.sync(cadDocument(checksum));
    CHECK(stepResult(missing, "f1")["state"] == "error");
    CHECK(stepResult(missing, "f1")["problem"]["code"] == "shape_missing");
    const Reply loaded = fresh.call(Json{{"type", "shape.load"}, {"checksum", checksum}, {"file", fileRef(shapeFile.size())}}, shapeFile);
    REQUIRE_MESSAGE(loaded.header["type"] == "shapeLoadResult", loaded.header.dump());
    CHECK(loaded.header["bodyCount"] == 2);
    const Reply again = fresh.sync(cadDocument(checksum));
    CHECK(stepResult(again, "f1")["state"] == "ok");
    CHECK(names(bodyResult(again, "b1")["faces"]) == faces);

    // A later step works on an imported body like on any other.
    Json doc = cadDocument(checksum);
    doc["timeline"].push_back(faceExtrude("f2", "b1", "f1:face:6", 5));
    const Reply extruded = client.sync(doc);
    CHECK(stepResult(extruded, "f2")["state"] != "error");

    // Wrong bytes for the checksum, a step that lists another number of bodies, a document that misses a body.
    const Reply wrong = fresh.call(Json{{"type", "shape.load"}, {"checksum", std::string(64, 'a')}, {"file", fileRef(shapeFile.size())}}, shapeFile);
    CHECK(wrong.header["type"] == "error");
    CHECK(wrong.header["code"] == "cad_unreadable");
    Json three = document(Json::array({cadStep("f1", checksum, {"b1", "b2", "b3"})}), Json::array({body("b1", "f1"), body("b2", "f1"), body("b3", "f1")}));
    CHECK(stepResult(client.sync(three), "f1")["problem"]["code"] == "kernel_failed");
    Json unlisted = document(Json::array({cadStep("f1", checksum, {"b1", "b2"})}), Json::array({body("b1", "f1")}));
    CHECK(client.sync(unlisted).header["type"] == "error");
}

TEST_CASE("cad import: cad.read refuses too large and unreadable files") {
    InspectClient client;
    const Reply big = client.call(Json{{"type", "cad.read"}, {"file", fileRef(protocol::kMaxCadFileBytes + 1)}}, Bytes(16, 0));
    CHECK(big.header["type"] == "error");
    CHECK(big.header["code"] == "limit_exceeded");
    const Bytes junk = bytesOf("this is no CAD file");
    const Reply bad = client.call(Json{{"type", "cad.read"}, {"file", fileRef(junk.size())}}, junk);
    CHECK(bad.header["code"] == "cad_unreadable");
}

TEST_CASE("cad import: the shape files of a history are packed into the project file and come back checked") {
    const Model m;
    const Bytes shapeFile = exchange::writeShapeFile({m.box, m.rod});
    const std::string checksum = file::sha256Hex(shapeFile);
    Json doc = cadDocument(checksum);
    doc["format"] = static_cast<int>(protocol::kDocumentFormat);
    const std::string historyText = doc.dump();
    const Bytes history(historyText.begin(), historyText.end());
    const file::PackedProject packed = file::packProject(history, std::nullopt, {file::MeshFile{checksum, shapeFile}});
    const file::ZipReader zip(packed.file);
    REQUIRE(zip.find(file::shapeEntry(checksum)));
    CHECK_FALSE(zip.find(file::meshEntry(checksum)));
    const file::UnpackedProject back = file::unpackProject(packed.file);
    REQUIRE(back.meshes.size() == 1);
    CHECK(back.meshes[0].first == checksum);
    CHECK(back.meshes[0].second == shapeFile);
    // Without the shape file the document would lose it.
    CHECK(failure([&] { file::packProject(history, std::nullopt, {}); }).code() == std::string(protocol::err::kBadDocument));
}
