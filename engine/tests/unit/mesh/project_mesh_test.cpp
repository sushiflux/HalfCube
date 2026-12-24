// The mesh files inside a project file: document.pack takes the ones the history names and refuses to lose one, document.unpack gives
// them back unchanged and checked, and neither touches project files without meshes.
#include "file/checksum.hpp"
#include "file/project_file.hpp"
#include "file/zip_reader.hpp"
#include "file/zip_writer.hpp"
#include "inspect/inspect_fixture.hpp"

#include <doctest/doctest.h>

#include <chrono>
#include <cstdint>
#include <cstring>
#include <functional>
#include <random>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using Bytes = std::vector<std::uint8_t>;

namespace {

Bytes bytes(const std::string& s) { return Bytes(s.begin(), s.end()); }

Json meshStep(const std::string& id, const std::string& checksum) {
    return Json{{"id", id}, {"type", "meshImport"}, {"name", id}, {"component", "root"}, {"checksum", checksum}, {"format", "stl"}, {"unit", "mm"},
                {"placement", {{"x", mm(0)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", "b" + id}};
}

Bytes historyWith(const Json& steps) {
    Json doc = document(steps, Json::array());
    doc["format"] = static_cast<int>(protocol::kDocumentFormatPlain);
    return bytes(doc.dump());
}

EngineError failure(const std::function<void()>& f) {
    try {
        f();
    } catch (const EngineError& e) {
        return e;
    }
    FAIL_CHECK("expected an EngineError");
    return EngineError("none", "none");
}

// The container with one entry replaced (data set) or left out (data null), everything else as it was.
Bytes rebuilt(const Bytes& container, const std::string& name, const Bytes* data) {
    const file::ZipReader zip(container);
    std::vector<Bytes> kept;
    kept.reserve(zip.entries().size());
    std::vector<file::ZipInput> entries;
    for (const file::ZipEntry& e : zip.entries()) {
        if (e.name == name && !data) continue;
        kept.push_back(e.name == name ? *data : zip.extract(e));
        entries.push_back(file::ZipInput{e.name, kept.back(), e.method == 0 ? file::ZipMethod::Stored : file::ZipMethod::Deflate, 6});
    }
    return file::writeZip(entries);
}

} // namespace

TEST_CASE("project meshes: SHA-256 as hex text") {
    CHECK(file::sha256Hex(bytes("abc")) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    CHECK(file::sha256Hex(Bytes{}) == "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    CHECK(file::isSha256Hex(std::string(64, 'f')));
    CHECK_FALSE(file::isSha256Hex(std::string(64, 'F')));
    CHECK_FALSE(file::isSha256Hex(std::string(63, 'a')));
    CHECK_FALSE(file::isSha256Hex(""));
}

TEST_CASE("project meshes: the meshes the history names are packed once each and come back unchanged; others stay out") {
    const Bytes first = bytes("first mesh"), second = bytes("second mesh, longer"), unused = bytes("no step names this");
    const std::string a = file::sha256Hex(first), b = file::sha256Hex(second);
    // The second mesh is named first, the first one twice.
    const Bytes history = historyWith(Json::array({meshStep("f1", b), meshStep("f2", a), meshStep("f3", a)}));
    const std::vector<file::MeshFile> given{{a, first}, {file::sha256Hex(unused), unused}, {b, second}};
    const file::PackedProject packed = file::packProject(history, std::nullopt, given);
    const file::ZipReader zip(packed.file);
    REQUIRE(zip.entries().size() == 4);
    CHECK(zip.entries()[0].name == "manifest.json");
    CHECK(zip.entries()[1].name == "history.json");
    CHECK(zip.entries()[2].name == "meshes/" + b + ".bin");
    CHECK(zip.entries()[3].name == "meshes/" + a + ".bin");
    CHECK(file::packProject(history, std::nullopt, given).file == packed.file);

    const file::UnpackedProject project = file::unpackProject(packed.file);
    CHECK(project.history == history);
    REQUIRE(project.meshes.size() == 2);
    CHECK(project.meshes[0] == std::pair{b, second});
    CHECK(project.meshes[1] == std::pair{a, first});

    // A project without meshes is written as before: no entry, the same bytes whatever is sent along.
    const Bytes plain = historyWith(Json::array());
    CHECK(file::packProject(plain, std::nullopt, given).file == file::packProject(plain, std::nullopt).file);
    CHECK(file::unpackProject(file::packProject(plain, std::nullopt).file).meshes.empty());
}

TEST_CASE("project meshes: what pack refuses") {
    const Bytes data = bytes("mesh");
    const std::string sum = file::sha256Hex(data);
    const Bytes history = historyWith(Json::array({meshStep("f1", sum)}));
    const auto pack = [&](const Bytes& h, const std::vector<file::MeshFile>& meshes) { return failure([&] { (void)file::packProject(h, std::nullopt, meshes); }); };
    // Without its mesh the file would be written without it for good.
    CHECK(pack(history, {}).code() == "bad_document");
    CHECK(std::string(pack(history, {}).what()).find(sum) != std::string::npos);
    CHECK(pack(history, {{sum, data}, {sum, data}}).code() == "bad_message");
    CHECK(pack(history, {{"nothing", data}}).code() == "bad_message");
    const Bytes other = bytes("other");
    CHECK(pack(history, {{sum, other}}).code() == "bad_message");
    CHECK(pack(historyWith(Json::array({meshStep("f1", "../../evil")})), {}).code() == "bad_document");
}

TEST_CASE("project meshes: a missing, changed or badly named mesh in the container is damage") {
    const Bytes data = bytes("mesh");
    const std::string sum = file::sha256Hex(data), entry = file::meshEntry(sum);
    const Bytes container = file::packProject(historyWith(Json::array({meshStep("f1", sum)})), std::nullopt, {{sum, data}}).file;
    REQUIRE(file::unpackProject(rebuilt(container, entry, &data)).meshes.size() == 1);
    CHECK(failure([&] { (void)file::unpackProject(rebuilt(container, entry, nullptr)); }).code() == "damaged_project_file");
    const Bytes changed = bytes("mash");
    CHECK(failure([&] { (void)file::unpackProject(rebuilt(container, entry, &changed)); }).code() == "damaged_project_file");
}

TEST_CASE("project meshes: data that deflates beyond the allowed ratio is stored, so the file can be read again") {
    const Bytes zeros(8u * 1024u * 1024u, 0);
    const std::string sum = file::sha256Hex(zeros);
    const Bytes container = file::packProject(historyWith(Json::array({meshStep("f1", sum)})), std::nullopt, {{sum, zeros}}).file;
    const file::UnpackedProject project = file::unpackProject(container);
    REQUIRE(project.meshes.size() == 1);
    CHECK(project.meshes[0].second == zeros);
}

TEST_CASE("project meshes: what packing and reading a large mesh costs") {
    // A binary STL of a height field, as a scanner or a slicer writes it: 400 000 triangles, 20 MB.
    const std::uint32_t n = 400000;
    Bytes stl(84u + 50u * static_cast<std::size_t>(n), 0);
    std::memcpy(stl.data() + 80, &n, 4);
    std::mt19937 random(3);
    std::uniform_real_distribution<float> noise(0.0f, 1.0f);
    for (std::size_t t = 0; t < n; ++t) {
        float v[12];
        for (std::size_t k = 0; k < 12; ++k) v[k] = k < 3 ? noise(random) : static_cast<float>((t + k) % 632) * 0.1f + 0.01f * noise(random);
        std::memcpy(stl.data() + 84 + 50 * t, v, sizeof v);
    }
    const std::string sum = file::sha256Hex(stl);
    const Bytes history = historyWith(Json::array({meshStep("f1", sum)}));
    auto t0 = std::chrono::steady_clock::now();
    const auto ms = [&] { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); };
    const Bytes container = file::packProject(history, std::nullopt, {{sum, stl}}).file;
    const double packMs = ms();
    t0 = std::chrono::steady_clock::now();
    const file::UnpackedProject project = file::unpackProject(container);
    const double unpackMs = ms();
    t0 = std::chrono::steady_clock::now();
    CHECK(file::sha256Hex(stl) == sum);
    MESSAGE(stl.size() << " bytes of STL: packed in " << packMs << " ms to " << container.size() << " bytes, read in " << unpackMs << " ms; the checksum alone " << ms() << " ms");
    REQUIRE(project.meshes.size() == 1);
    CHECK(project.meshes[0].second == stl);
}

TEST_CASE("project meshes: document.pack and document.unpack through the engine") {
    InspectClient c;
    const Bytes data = bytes("a mesh of sixteen and more bytes");
    const std::string sum = file::sha256Hex(data);
    const Bytes history = historyWith(Json::array({meshStep("f1", sum)}));
    Bytes payload = history;
    payload.resize((payload.size() + 15) / 16 * 16, 0);
    const std::size_t at = payload.size();
    payload.insert(payload.end(), data.begin(), data.end());
    Json command{{"type", "document.pack"},
                 {"history", {{"offset", 0}, {"byteLength", history.size()}}},
                 {"meshes", Json::array({{{"checksum", sum}, {"data", {{"offset", at}, {"byteLength", data.size()}}}}})}};
    const Reply packed = c.call(command, payload);
    REQUIRE_MESSAGE(packed.header["type"] == "documentPackResult", packed.header.dump());
    const auto part = [](const Reply& r, const Json& ref) {
        const auto offset = static_cast<std::ptrdiff_t>(ref["offset"].get<std::size_t>());
        return Bytes(r.payload.begin() + offset, r.payload.begin() + offset + static_cast<std::ptrdiff_t>(ref["byteLength"].get<std::size_t>()));
    };
    const Bytes container = part(packed, packed.header["file"]);

    const Reply unpacked = c.call(Json{{"type", "document.unpack"}, {"file", {{"offset", 0}, {"byteLength", container.size()}}}}, container);
    REQUIRE_MESSAGE(unpacked.header["type"] == "documentUnpackResult", unpacked.header.dump());
    REQUIRE(unpacked.header["meshes"].size() == 1);
    CHECK(unpacked.header["meshes"][0]["checksum"] == sum);
    CHECK(unpacked.header["meshes"][0]["data"]["offset"].get<std::int64_t>() % protocol::kPayloadAlignment == 0);
    CHECK(part(unpacked, unpacked.header["meshes"][0]["data"]) == data);

    // A buffer past the payload names its field.
    command["meshes"][0]["data"]["byteLength"] = data.size() + 1;
    const Reply past = c.call(command, payload);
    CHECK(past.header["code"] == "bad_message");
    CHECK(past.header["message"].get<std::string>().find("meshes[0].data") != std::string::npos);
}
