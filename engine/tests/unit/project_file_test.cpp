// The .hcube container: packing, reading, and every refusal of a hostile or broken file. Hand-built ZIP bytes stand in
// for files from other programs; the fixtures folder holds containers packed by tar.exe and Compress-Archive.
#include "core/engine.hpp"
#include "core/errors.hpp"
#include "file/checksum.hpp"
#include "file/project_file.hpp"
#include "file/zip_reader.hpp"
#include "file/zip_writer.hpp"
#include "halfcube/build_info.hpp"

#include <boost/beast/zlib/inflate_stream.hpp>
#include <doctest/doctest.h>

#include <cstdint>
#include <cstring>
#include <fstream>
#include <functional>
#include <iterator>
#include <optional>
#include <string>
#include <vector>

using namespace hc;
using Bytes = std::vector<std::uint8_t>;

namespace {

Bytes bytes(const std::string& s) { return Bytes(s.begin(), s.end()); }
std::string text(const Bytes& b) { return std::string(b.begin(), b.end()); }

// The newest format version, and the one a document without occurrences is written with: what the tests put into history.json and manifest.json.
constexpr int kNewest = static_cast<int>(protocol::kDocumentFormat);
constexpr int kFormat = static_cast<int>(protocol::kDocumentFormatPlain);

std::string historyText(const std::string& documentId = "doc-1", int format = kFormat) {
    return "{\"format\":" + std::to_string(format) + ",\"documentId\":\"" + documentId +
           "\",\"settings\":{\"lengthUnit\":\"mm\"},\"nextId\":1,\"parameters\":[],\"components\":[],\"timeline\":[]}";
}

// A valid PNG header (signature plus IHDR) of the given size; the rest of a real PNG is not looked at.
Bytes png(std::uint32_t width, std::uint32_t height) {
    Bytes b = {0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 'I', 'H', 'D', 'R'};
    for (const std::uint32_t v : {width, height})
        for (int shift = 24; shift >= 0; shift -= 8) b.push_back(static_cast<std::uint8_t>((v >> shift) & 0xFFu));
    const std::uint8_t tail[] = {8, 6, 0, 0, 0, 0x11, 0x22, 0x33, 0x44};  // bit depth ... interlace, then a CRC
    b.insert(b.end(), std::begin(tail), std::end(tail));
    b.insert(b.end(), {0, 0, 0, 0, 'I', 'E', 'N', 'D', 0xAE, 0x42, 0x60, 0x82});
    return b;
}

// Runs f and returns the EngineError it throws (fails the test when it throws nothing).
EngineError failure(const std::function<void()>& f) {
    try {
        f();
    } catch (const EngineError& e) {
        return e;
    }
    FAIL_CHECK("expected an EngineError");
    return EngineError("none", "none");
}

EngineError unpackFailure(const Bytes& file) {
    return failure([&] { file::unpackProject(file); });
}

bool contains(const std::string& haystack, const std::string& needle) { return haystack.find(needle) != std::string::npos; }

// ------------------------------------------------------------------ hand-built ZIP containers

struct RawEntry {
    std::string name;
    Bytes data;  // as stored in the file (already deflated for method 8)
    std::uint16_t method = 0;
    std::uint16_t flags = 0;
    std::uint32_t crc = 0;
    std::uint32_t size = 0;  // declared unpacked size
    std::uint16_t madeBy = 20;
    std::uint32_t external = 0;
    Bytes extra;
    std::optional<std::uint32_t> centralOnlyAt;  // no local header of its own; the central record points here
};

RawEntry stored(const std::string& name, const Bytes& data) {
    RawEntry e;
    e.name = name;
    e.data = data;
    e.crc = file::crc32(data);
    e.size = static_cast<std::uint32_t>(data.size());
    return e;
}

RawEntry deflated(const std::string& name, const Bytes& data) {
    RawEntry e = stored(name, data);
    e.data = file::deflateRaw(data);
    e.method = 8;
    return e;
}

void put16(Bytes& out, std::uint32_t v) {
    out.push_back(static_cast<std::uint8_t>(v & 0xFFu));
    out.push_back(static_cast<std::uint8_t>((v >> 8) & 0xFFu));
}
void put32(Bytes& out, std::uint32_t v) {
    put16(out, v & 0xFFFFu);
    put16(out, v >> 16);
}

// Same layout as the writer, but every field is whatever the test sets.
Bytes buildZip(const std::vector<RawEntry>& entries) {
    Bytes out;
    std::vector<std::uint32_t> offsets;
    for (const RawEntry& e : entries) {
        offsets.push_back(e.centralOnlyAt.value_or(static_cast<std::uint32_t>(out.size())));
        if (e.centralOnlyAt) continue;
        put32(out, 0x04034B50u);
        put16(out, 20);
        put16(out, e.flags);
        put16(out, e.method);
        put16(out, 0);
        put16(out, 0x21);
        put32(out, e.crc);
        put32(out, static_cast<std::uint32_t>(e.data.size()));
        put32(out, e.size);
        put16(out, static_cast<std::uint32_t>(e.name.size()));
        put16(out, static_cast<std::uint32_t>(e.extra.size()));
        out.insert(out.end(), e.name.begin(), e.name.end());
        out.insert(out.end(), e.extra.begin(), e.extra.end());
        out.insert(out.end(), e.data.begin(), e.data.end());
    }
    const auto directory = static_cast<std::uint32_t>(out.size());
    for (std::size_t i = 0; i < entries.size(); ++i) {
        const RawEntry& e = entries[i];
        put32(out, 0x02014B50u);
        put16(out, e.madeBy);
        put16(out, 20);
        put16(out, e.flags);
        put16(out, e.method);
        put16(out, 0);
        put16(out, 0x21);
        put32(out, e.crc);
        put32(out, static_cast<std::uint32_t>(e.data.size()));
        put32(out, e.size);
        put16(out, static_cast<std::uint32_t>(e.name.size()));
        put16(out, static_cast<std::uint32_t>(e.extra.size()));
        put16(out, 0);
        put16(out, 0);
        put16(out, 0);
        put32(out, e.external);
        put32(out, offsets[i]);
        out.insert(out.end(), e.name.begin(), e.name.end());
        out.insert(out.end(), e.extra.begin(), e.extra.end());
    }
    const auto directorySize = static_cast<std::uint32_t>(out.size() - directory);
    put32(out, 0x06054B50u);
    put16(out, 0);
    put16(out, 0);
    put16(out, static_cast<std::uint32_t>(entries.size()));
    put16(out, static_cast<std::uint32_t>(entries.size()));
    put32(out, directorySize);
    put32(out, directory);
    put16(out, 0);
    return out;
}

std::string manifestFor(const std::string& history, const std::string& format = std::string(protocol::kDocumentFormatId), int formatVersion = kFormat,
                        const std::string& extra = "") {
    return "{\"format\":\"" + format + "\",\"formatVersion\":" + std::to_string(formatVersion) + ",\"documentId\":\"doc-1\",\"historyDigest\":\"" +
           file::historyDigest(bytes(history)) + "\"" + extra + "}";
}

// manifest.json and history.json of a valid project, plus whatever the test adds.
std::vector<RawEntry> projectEntries(const std::string& history = historyText()) {
    return {stored("manifest.json", bytes(manifestFor(history))), deflated("history.json", bytes(history))};
}

// Bytes that do not compress (deflate keeps them about as large).
Bytes noise(std::size_t n) {
    Bytes b(n);
    std::uint32_t x = 2463534242u;
    for (auto& v : b) {
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        v = static_cast<std::uint8_t>(x & 0xFFu);
    }
    return b;
}

Bytes readFixture(const std::string& name) {
    std::ifstream in(std::string(HC_TEST_FIXTURES_DIR) + "/" + name, std::ios::binary);
    REQUIRE(in.good());
    return Bytes(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
}

} // namespace

// ------------------------------------------------------------------ packing and reading

TEST_CASE("pack and unpack round trip: manifest first and stored, history deflated, thumbnail stored") {
    const std::string history = historyText();
    const Bytes thumb = png(64, 48);
    const auto packed = file::packProject(bytes(history), std::span<const std::uint8_t>(thumb));
    CHECK(packed.historyDigest.size() == 64);
    CHECK(packed.historyDigest == file::historyDigest(bytes(history)));

    const file::ZipReader zip(packed.file);
    REQUIRE(zip.entries().size() == 3);
    CHECK(zip.entries()[0].name == "manifest.json");
    CHECK(zip.entries()[0].method == 0);
    CHECK(zip.entries()[1].name == "history.json");
    CHECK(zip.entries()[1].method == 8);
    CHECK(zip.entries()[2].name == "thumbnails/preview.png");
    CHECK(zip.entries()[2].method == 0);

    // Fixed key order, two-space indentation, final newline.
    const std::string manifest = text(zip.extract(zip.entries()[0]));
    const char* keys[] = {"\"format\"", "\"formatVersion\"", "\"generator\"", "\"name\"", "\"version\"", "\"documentId\"", "\"historyDigest\"", "\"thumbnail\""};
    std::size_t last = 0;
    for (const char* k : keys) {
        const std::size_t at = manifest.find(k);
        REQUIRE(at != std::string::npos);
        CHECK(at > last);
        last = at;
    }
    CHECK(manifest.rfind("{\n  \"format\": ", 0) == 0);
    CHECK(manifest.back() == '\n');
    CHECK(contains(manifest, "\"documentId\": \"doc-1\""));
    CHECK(contains(manifest, "\"thumbnail\": \"thumbnails/preview.png\""));

    const auto project = file::unpackProject(packed.file);
    CHECK(project.formatVersion == kFormat);
    CHECK(text(project.history) == history);
    REQUIRE(project.thumbnail);
    CHECK(*project.thumbnail == thumb);
    CHECK(project.historyDigest == packed.historyDigest);
    REQUIRE(project.writtenBy);
    CHECK(*project.writtenBy == build::kVersionFull);
    CHECK_FALSE(project.savedAt);

    // Without a thumbnail there is no thumbnail entry and no manifest field.
    const auto bare = file::packProject(bytes(history), std::nullopt);
    const file::ZipReader bareZip(bare.file);
    CHECK(bareZip.entries().size() == 2);
    CHECK_FALSE(contains(text(bareZip.extract(bareZip.entries()[0])), "thumbnail"));
    CHECK_FALSE(file::unpackProject(bare.file).thumbnail);
}

TEST_CASE("the same history gives the same bytes") {
    const Bytes thumb = png(8, 8);
    const auto a = file::packProject(bytes(historyText()), std::span<const std::uint8_t>(thumb));
    const auto b = file::packProject(bytes(historyText()), std::span<const std::uint8_t>(thumb));
    CHECK(a.file == b.file);
    const auto c = file::packProject(bytes(historyText("doc-2")), std::span<const std::uint8_t>(thumb));
    CHECK(c.file != a.file);
}

TEST_CASE("pack refuses what it cannot write as a valid project file") {
    CHECK(failure([] { file::packProject(bytes("{\"format\":1,"), std::nullopt); }).code() == "bad_document");
    CHECK(failure([] { file::packProject(bytes("[1,2]"), std::nullopt); }).code() == "bad_document");
    CHECK(failure([] { file::packProject(bytes("{\"format\":1}"), std::nullopt); }).code() == "bad_document");
    CHECK(failure([] { file::packProject(bytes("{\"format\":1,\"documentId\":\"a\",\"documentId\":\"b\"}"), std::nullopt); }).code() == "bad_document");
    CHECK(failure([] { file::packProject(bytes(historyText("doc-1", kNewest + 1)), std::nullopt); }).code() == "unsupported_document");
    // An older document is upgraded by the program before it is saved: files are written with the current version only.
    CHECK(failure([] { file::packProject(bytes(historyText("doc-1", kFormat - 1)), std::nullopt); }).code() == "bad_document");

    const Bytes notPng = bytes("GIF89a this is no png at all, not even close");
    CHECK(failure([&] { file::packProject(bytes(historyText()), std::span<const std::uint8_t>(notPng)); }).code() == "bad_message");
    const Bytes huge = png(2000, 10);
    const EngineError pixels = failure([&] { file::packProject(bytes(historyText()), std::span<const std::uint8_t>(huge)); });
    CHECK(pixels.code() == "limit_exceeded");
    REQUIRE(pixels.limit());
    CHECK(pixels.limit()->what == "thumbnailPixels");
    CHECK(pixels.limit()->actual == 2000);
    CHECK(pixels.limit()->allowed == protocol::kMaxThumbnailPixels);

    std::string big = historyText();
    big.insert(big.size() - 1, ",\"pad\":\"" + std::string(protocol::kMaxHistoryBytes, 'x') + "\"");
    const EngineError tooBig = failure([&] { file::packProject(bytes(big), std::nullopt); });
    CHECK(tooBig.code() == "limit_exceeded");
    CHECK(tooBig.limit()->what == "historyBytes");

    std::string deep = "{\"format\":1,\"documentId\":\"d\",\"x\":" + std::string(80, '[') + std::string(80, ']') + "}";
    const EngineError depth = failure([&] { file::packProject(bytes(deep), std::nullopt); });
    CHECK(depth.code() == "limit_exceeded");
    CHECK(depth.limit()->what == "jsonDepth");
    CHECK(depth.limit()->actual == protocol::kMaxJsonDepth + 1);
}

// ------------------------------------------------------------------ manifest, format id, digest, version

TEST_CASE("a container without our format id is not a project file") {
    const std::string history = historyText();
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(history, "0000000000000000"))), deflated("history.json", bytes(history))})).code() ==
          "not_a_project_file");
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes("{\"formatVersion\":1}")), deflated("history.json", bytes(history))})).code() ==
          "not_a_project_file");
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes("{\"format\":17}"))})).code() == "not_a_project_file");
    CHECK(unpackFailure(buildZip({deflated("history.json", bytes(history))})).code() == "not_a_project_file");
    CHECK(unpackFailure(buildZip({})).code() == "not_a_project_file");
    CHECK(unpackFailure(bytes("this is a text file, not a ZIP container at all")).code() == "not_a_project_file");
    CHECK(unpackFailure(Bytes{}).code() == "not_a_project_file");
    // A manifest that is no JSON at all is a damaged project file (the protocol's reading).
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes("{\"format\": nope"))})).code() == "damaged_project_file");
}

TEST_CASE("a history that does not match its digest is damaged") {
    const std::string history = historyText();
    std::string changed = history;
    changed.replace(changed.find("\"mm\""), 4, "\"cm\"");
    const EngineError e = unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(history))), deflated("history.json", bytes(changed))}));
    CHECK(e.code() == "damaged_project_file");
    CHECK(contains(e.what(), "history digest"));

    // Digest field missing or malformed, documentId or format disagreeing with the history.
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes("{\"format\":\"" + std::string(protocol::kDocumentFormatId) +
                                                                 "\",\"formatVersion\":1,\"documentId\":\"doc-1\",\"historyDigest\":\"ABC\"}")),
                                  deflated("history.json", bytes(history))}))
              .code() == "damaged_project_file");
    const std::string other = historyText("doc-9");
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(other))), deflated("history.json", bytes(other))})).code() ==
          "damaged_project_file");
    // Unknown manifest fields are ignored.
    CHECK(file::unpackProject(buildZip({stored("manifest.json", bytes(manifestFor(history, std::string(protocol::kDocumentFormatId), kFormat,
                                                                                  ",\"futureField\":{\"a\":[1,2]},\"savedAt\":\"2026-11-27T10:00:00Z\""))),
                                        deflated("history.json", bytes(history))}))
              .savedAt == std::optional<std::string>("2026-11-27T10:00:00Z"));
    // history.json is checked strictly: a key twice is damage, not silently one of the two values.
    const std::string twice = "{\"format\":1,\"documentId\":\"doc-1\",\"nextId\":1,\"nextId\":2}";
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(twice))), deflated("history.json", bytes(twice))})).code() ==
          "damaged_project_file");
}

TEST_CASE("the smallest format version is written: 4 without occurrences, 5 with them, 6 with joints, 7 with an offset of the exploded view, 8 with animations, 9 with links, 10 with the setup of its pictures, the same in manifest.json and history.json") {
    const std::string plain = historyText();
    std::string placed = historyText("doc-1", 5);
    placed.insert(placed.find("\"timeline\""), "\"occurrences\":[{\"id\":\"i1\",\"component\":\"h1\",\"in\":\"root\"}],");
    std::string joined = historyText("doc-1", 6);
    joined.insert(joined.find("\"timeline\""), "\"occurrences\":[{\"id\":\"i1\",\"component\":\"h1\",\"in\":\"root\"}],\"joints\":[],");
    std::string draggedPart = historyText("doc-1", 7);
    draggedPart.insert(draggedPart.find("\"timeline\""), "\"occurrences\":[{\"id\":\"i1\",\"component\":\"h1\",\"in\":\"root\",\"explode\":{\"x\":0,\"y\":0,\"z\":5}}],\"joints\":[],");
    std::string draggedBody = historyText("doc-1", 7);
    draggedBody.replace(draggedBody.find("\"components\":[]"), 15, "\"components\":[{\"id\":\"root\",\"bodies\":[{\"id\":\"b1\",\"explode\":{\"x\":0,\"y\":0,\"z\":5}}]}]");
    std::string animated = historyText("doc-1", 8);
    animated.insert(animated.find("\"timeline\""), "\"animations\":[{\"id\":\"z1\",\"name\":\"Aufbau\",\"moves\":[]}],");
    // Links decide the version, whatever else there is.
    std::string linked = historyText("doc-1", 9);
    linked.insert(linked.find("\"timeline\""), "\"occurrences\":[{\"id\":\"i1\",\"component\":\"h1\",\"in\":\"root\"}],\"animations\":[{\"id\":\"z1\",\"name\":\"Aufbau\",\"moves\":[]}],\"links\":[{\"component\":\"h1\"}],");
    std::string lit = historyText("doc-1", 10);
    lit.insert(lit.find("\"timeline\""), "\"links\":[{\"component\":\"h1\"}],\"render\":{\"mood\":\"studio\"},");
    for (const auto& [history, version] :
         {std::pair{plain, 4}, std::pair{placed, 5}, std::pair{joined, 6}, std::pair{draggedPart, 7}, std::pair{draggedBody, 7}, std::pair{animated, 8}, std::pair{linked, 9}, std::pair{lit, 10}}) {
        CAPTURE(version);
        const auto packed = file::packProject(bytes(history), std::nullopt);
        CHECK(packed.formatVersion == version);
        CHECK(contains(text(packed.file), "\"formatVersion\": " + std::to_string(version)));
        const auto read = file::unpackProject(packed.file);
        CHECK(read.formatVersion == version);
        CHECK(text(read.history) == history);
    }
    // Neither a higher number than needed nor a lower one than the content has is written.
    const auto withFormat = [](std::string history, int from, int to) {
        return history.replace(history.find("\"format\":" + std::to_string(from)), 10, "\"format\":" + std::to_string(to));
    };
    CHECK(failure([&] { file::packProject(bytes(withFormat(plain, 4, 5)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(placed, 5, 4)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(placed, 5, 6)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(joined, 6, 5)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(plain, 4, 9)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(animated, 8, 9)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(linked, 9, 8)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(plain, 4, 8)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(draggedPart, 7, 8)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(animated, 8, 7)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(joined, 6, 7)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(draggedPart, 7, 6)), std::nullopt); }).code() == "bad_document");
    CHECK(failure([&] { file::packProject(bytes(withFormat(draggedBody, 7, 4)), std::nullopt); }).code() == "bad_document");
    // A file that says 4 and has occurrences, or 5 and has joints, is damaged: no program wrote it.
    const std::string lying = withFormat(placed, 5, 4);
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(lying))), deflated("history.json", bytes(lying))})).code() == "damaged_project_file");
    const std::string lyingJoints = withFormat(joined, 6, 5);
    const EngineError e =
        unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(lyingJoints, std::string(protocol::kDocumentFormatId), 5))), deflated("history.json", bytes(lyingJoints))}));
    CHECK(e.code() == "damaged_project_file");
    CHECK(contains(e.what(), "history.json has joints"));
    const std::string lyingOffset = withFormat(draggedBody, 7, 6);
    const EngineError o =
        unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(lyingOffset, std::string(protocol::kDocumentFormatId), 6))), deflated("history.json", bytes(lyingOffset))}));
    CHECK(o.code() == "damaged_project_file");
    CHECK(contains(o.what(), "history.json has offsets of the exploded view"));
    const std::string lyingAnimations = withFormat(animated, 8, 7);
    const EngineError a =
        unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(lyingAnimations, std::string(protocol::kDocumentFormatId), 7))), deflated("history.json", bytes(lyingAnimations))}));
    CHECK(a.code() == "damaged_project_file");
    CHECK(contains(a.what(), "history.json has animations"));
    const std::string lyingLinks = withFormat(linked, 9, 8);
    const EngineError l =
        unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(lyingLinks, std::string(protocol::kDocumentFormatId), 8))), deflated("history.json", bytes(lyingLinks))}));
    CHECK(l.code() == "damaged_project_file");
    CHECK(contains(l.what(), "history.json has links"));
    std::string lyingSetup = lit;
    lyingSetup.replace(lyingSetup.find("\"format\":10"), 11, "\"format\":9");
    const EngineError s =
        unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(lyingSetup, std::string(protocol::kDocumentFormatId), 9))), deflated("history.json", bytes(lyingSetup))}));
    CHECK(s.code() == "damaged_project_file");
    CHECK(contains(s.what(), "history.json has a setup of its pictures"));
}

namespace {

protocol::ProjectPicture pictureFacts(const Bytes& data, int width, int height) {
    protocol::ProjectPicture p;
    p.checksum = file::sha256Hex(data);
    p.width = width;
    p.height = height;
    p.createdAt = "2026-12-23T10:00:00Z";
    p.mood = "studio";
    p.quality = "standard";
    p.samples = 256;
    p.transparent = false;
    p.stopped = true;
    return p;
}

// A project file whose manifest lists these pictures, laid out by hand.
Bytes fileWithPictures(const std::string& list, int formatVersion, const std::vector<RawEntry>& more = {}) {
    const std::string history = historyText();
    std::vector<RawEntry> entries = {stored("manifest.json", bytes(manifestFor(history, std::string(protocol::kDocumentFormatId), formatVersion, ",\"pictures\":" + list))),
                                     deflated("history.json", bytes(history))};
    entries.insert(entries.end(), more.begin(), more.end());
    return buildZip(entries);
}

std::string pictureJson(const std::string& checksum, int width, int height, const std::string& mood = "studio") {
    return "{\"checksum\":\"" + checksum + "\",\"width\":" + std::to_string(width) + ",\"height\":" + std::to_string(height) +
           ",\"createdAt\":\"2026-12-23T10:00:00Z\",\"mood\":\"" + mood + "\",\"quality\":\"standard\",\"samples\":1,\"transparent\":false,\"stopped\":false}";
}

}  // namespace

TEST_CASE("rendered pictures go through a file in their order, and the history and its digest are the same with and without them") {
    const std::string history = historyText();
    const Bytes a = png(1920, 1080), b = png(864, 1080);
    const auto bare = file::packProject(bytes(history), std::nullopt);
    const auto packed = file::packProject(bytes(history), std::nullopt, {}, {{pictureFacts(b, 864, 1080), b}, {pictureFacts(a, 1920, 1080), a}});
    CHECK(packed.formatVersion == 10);
    CHECK(packed.historyDigest == bare.historyDigest);
    const auto read = file::unpackProject(packed.file);
    CHECK(read.formatVersion == 10);
    CHECK(text(read.history) == history);
    REQUIRE(read.pictures.size() == 2);
    CHECK(read.pictures[0].second == b);
    CHECK(read.pictures[1].second == a);
    CHECK(read.pictures[0].first.width == 864);
    CHECK(read.pictures[0].first.createdAt == "2026-12-23T10:00:00Z");
    CHECK(read.pictures[0].first.samples == 256);
    CHECK(read.pictures[0].first.stopped);
    CHECK(file::unpackProject(bare.file).pictures.empty());
}

TEST_CASE("pack refuses pictures that are not what is said, are sent twice or are beyond the limits") {
    const std::string history = historyText();
    const auto code = [&](const std::vector<file::PictureFile>& pictures) { return failure([&] { file::packProject(bytes(history), std::nullopt, {}, pictures); }).code(); };
    const Bytes a = png(64, 48);
    CHECK(code({{pictureFacts(a, 64, 48), a}, {pictureFacts(a, 64, 48), a}}) == "bad_message");
    CHECK(code({{pictureFacts(a, 64, 49), a}}) == "bad_message");
    auto wrong = pictureFacts(a, 64, 48);
    wrong.checksum = std::string(64, '0');
    CHECK(code({{wrong, a}}) == "bad_message");
    wrong.checksum = "../../evil";
    CHECK(code({{wrong, a}}) == "bad_message");
    const Bytes no = bytes("not a png");
    CHECK(code({{pictureFacts(no, 1, 1), no}}) == "bad_message");
    const Bytes wide = png(9000, 10);
    CHECK(code({{pictureFacts(wide, 9000, 10), wide}}) == "limit_exceeded");
    CHECK(code(std::vector<file::PictureFile>(101, {pictureFacts(a, 64, 48), a})) == "limit_exceeded");
    // One too large, and several that are too much together.
    const Bytes large(std::size_t{protocol::kMaxPictureBytes} + 1);
    CHECK(code({{pictureFacts(a, 64, 48), large}}) == "limit_exceeded");
}

TEST_CASE("a file whose list of pictures does not hold is damaged") {
    const Bytes a = png(64, 48);
    const std::string sum = file::sha256Hex(a);
    const RawEntry entry = stored("pictures/" + sum + ".png", a);
    CHECK(file::unpackProject(fileWithPictures("[" + pictureJson(sum, 64, 48) + "]", 10, {entry})).pictures.size() == 1);
    const auto code = [&](const std::string& list, int version, const std::vector<RawEntry>& more) { return unpackFailure(fileWithPictures(list, version, more)).code(); };
    CHECK(code("[" + pictureJson(sum, 64, 48) + "]", 4, {entry}) == "damaged_project_file");
    CHECK(code("[" + pictureJson(sum, 64, 48) + "]", 10, {}) == "damaged_project_file");
    CHECK(code("[" + pictureJson(sum, 65, 48) + "]", 10, {entry}) == "damaged_project_file");
    CHECK(code("[" + pictureJson(sum, 64, 48, "candle") + "]", 10, {entry}) == "damaged_project_file");
    CHECK(code("[" + pictureJson(sum, 64, 48) + "," + pictureJson(sum, 64, 48) + "]", 10, {entry}) == "damaged_project_file");
    CHECK(code("[" + pictureJson(sum, 64, 48) + "]", 10, {stored("pictures/" + sum + ".png", png(64, 48 + 1))}) == "damaged_project_file");
    CHECK(code("{}", 10, {entry}) == "damaged_project_file");
    CHECK(code("[1]", 10, {entry}) == "damaged_project_file");
    CHECK(code("[{\"checksum\":\"../x\"}]", 10, {entry}) == "damaged_project_file");
}

TEST_CASE("format 4 is written, files of format 1 (the first Nightly), 2 and 3 are still read") {
    // Format 2 brought sketches on body faces, format 3 everything stored after it (formulas, suppressed steps, the rollback
    // marker, the new curve, step and analysis kinds, materials and appearances), format 4 the tree of components and
    // the places of the bodies of a step. A program that reads an older format only
    // refuses a newer file as written by a newer version (it compares the manifest's formatVersion with its documentFormat).
    CHECK(protocol::kDocumentFormatPlain == 4u);
    CHECK(file::unpackProject(file::packProject(bytes(historyText()), std::nullopt).file).formatVersion == 4);
    for (const int older : {1, 2, 3}) {
        CAPTURE(older);
        const std::string old = historyText("doc-1", older);
        const auto project = file::unpackProject(buildZip({stored("manifest.json", bytes(manifestFor(old, std::string(protocol::kDocumentFormatId), older))),
                                                           deflated("history.json", bytes(old))}));
        CHECK(project.formatVersion == older);
        CHECK(text(project.history) == old);
        // Files are written with the current version only: the program sets an opened document to it before it saves.
        CHECK(failure([&] { file::packProject(bytes(old), std::nullopt); }).code() == "bad_document");
    }
}

TEST_CASE("the kept project files of every format version: 1, 2 and 3 open, 11 is refused as newer") {
    // tests/fixtures/files (written by tests/fixtures/files/make-files.ts): format 1 as the first Nightly stored it, format 2
    // and 3 packed by engines that wrote these formats (a sketch on a body face; a pattern that makes bodies, a formula and a group of
    // steps), format 11 from a version that does not exist yet.
    const auto readFile = [](const std::string& name) {
        std::ifstream in(std::string(HC_FILE_FIXTURES_DIR) + "/" + name, std::ios::binary);
        REQUIRE(in.good());
        return Bytes(std::istreambuf_iterator<char>(in), std::istreambuf_iterator<char>());
    };
    const auto one = file::unpackProject(readFile("format-1-box.hcube"));
    CHECK(one.formatVersion == 1);
    CHECK(contains(text(one.history), "\"format\":1,"));
    CHECK(contains(text(one.history), "fixture-format-1"));

    const auto two = file::unpackProject(readFile("format-2-face-sketch.hcube"));
    CHECK(two.formatVersion == 2);
    CHECK(contains(text(two.history), "\"format\":2,"));
    CHECK(contains(text(two.history), "\"kind\":\"bodyFace\""));

    const auto three = file::unpackProject(readFile("format-3-pattern.hcube"));
    CHECK(three.formatVersion == 3);
    CHECK(contains(text(three.history), "\"format\":3,"));
    CHECK(contains(text(three.history), "\"stepGroups\""));

    const EngineError newer = unpackFailure(readFile("format-11-newer.hcube"));
    CHECK(newer.code() == "newer_format");
    REQUIRE(newer.fileFormat());
    CHECK(*newer.fileFormat() == 11);
    CHECK(contains(newer.what(), "reads up to version 10"));
    CHECK(contains(newer.what(), "v2099.1.1"));
}

TEST_CASE("a file of a newer format version is refused with that version (HC-FILE-005)") {
    const std::string history = historyText("doc-1", kNewest + 1);
    const EngineError e = unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(history, std::string(protocol::kDocumentFormatId), kNewest + 1,
                                                                                            ",\"generator\":{\"name\":\"HalfCube\",\"version\":\"v2099.1.1\"}"))),
                                                  deflated("history.json", bytes(history))}));
    CHECK(e.code() == "newer_format");
    REQUIRE(e.fileFormat());
    CHECK(*e.fileFormat() == kNewest + 1);
    CHECK(contains(e.what(), "v2099.1.1"));
    // Refused before the rest is read: no history at all is still newer_format.
    const EngineError bare = unpackFailure(buildZip({stored("manifest.json", bytes("{\"format\":\"" + std::string(protocol::kDocumentFormatId) +
                                                                                    "\",\"formatVersion\":18446744073709551615}"))}));
    CHECK(bare.code() == "newer_format");
    CHECK(*bare.fileFormat() == 9007199254740991);
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(historyText(), std::string(protocol::kDocumentFormatId), 0))),
                                  deflated("history.json", bytes(historyText()))}))
              .code() == "damaged_project_file");
}

// ------------------------------------------------------------------ damaged containers

TEST_CASE("a CRC mismatch, a truncated file and broken deflate data are damage") {
    const auto packed = file::packProject(bytes(historyText()), std::nullopt);
    // The manifest is stored, so one byte of its data can be changed without breaking the deflate stream.
    Bytes flipped = packed.file;
    const std::size_t manifestData = 30 + std::strlen("manifest.json");
    flipped[manifestData + 5] ^= 0x01;
    const EngineError crc = unpackFailure(flipped);
    CHECK(crc.code() == "damaged_project_file");
    CHECK(contains(crc.what(), "CRC-32"));

    for (const std::size_t cut : {std::size_t{1}, std::size_t{10}, std::size_t{30}, packed.file.size() / 2, packed.file.size() - 4}) {
        Bytes truncated(packed.file.begin(), packed.file.end() - static_cast<std::ptrdiff_t>(cut));
        CAPTURE(cut);
        CHECK(unpackFailure(truncated).code() == "damaged_project_file");
    }

    RawEntry garbage = stored("history.json", bytes(historyText()));
    garbage.method = 8;
    garbage.data = bytes("\xFF\xFF\xFF\xFF not deflate");
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(historyText()))), garbage})).code() == "damaged_project_file");

    // An entry that inflates to more than it declares stops at the declared size.
    RawEntry lying = deflated("history.json", bytes(historyText()));
    lying.size = 20;
    const EngineError more = unpackFailure(buildZip({stored("manifest.json", bytes(manifestFor(historyText()))), lying}));
    CHECK(more.code() == "damaged_project_file");
    CHECK(contains(more.what(), "more than its declared 20 bytes"));

    // Local header and central directory must agree.
    Bytes mismatch = packed.file;
    mismatch[14] ^= 0x01;  // CRC-32 in the first local header
    CHECK(unpackFailure(mismatch).code() == "damaged_project_file");
}

namespace {

// Whether Beast, given the whole stream and exactly the unpacked size, stops before the end of the stream although nothing
// is missing: it then reports that it needs more input or output space while it has taken all of the input.
bool stopsShort(const Bytes& packed, std::size_t size) {
    namespace zlib = boost::beast::zlib;
    Bytes out(size);
    std::uint8_t none = 0;
    zlib::inflate_stream stream;
    stream.reset(15);
    zlib::z_params zs{};
    zs.next_in = packed.data();
    zs.avail_in = packed.size();
    zs.next_out = out.empty() ? &none : out.data();
    zs.avail_out = out.size();
    for (int round = 0; round < 8; ++round) {
        boost::beast::error_code ec;
        stream.write(zs, zlib::Flush::sync, ec);
        if (ec == zlib::error::end_of_stream) return false;
        if (ec == zlib::error::need_buffers) return zs.avail_in == 0;
        if (ec) return false;
    }
    return false;
}

// Text of the given length from a small alphabet; its own generator (xorshift), so the bytes do not depend on the
// standard library.
Bytes randomText(std::uint64_t& state, std::size_t length) {
    const auto next = [&] {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        return state;
    };
    const std::uint64_t letters = 4 + next() % 40;
    Bytes b(length);
    for (std::uint8_t& c : b) c = static_cast<std::uint8_t>('a' + next() % letters);
    return b;
}

Bytes extractOnly(const Bytes& zip) {
    const file::ZipReader reader(zip);
    const file::ZipEntry* entry = reader.find("history.json");
    REQUIRE(entry != nullptr);
    return reader.extract(*entry);
}

} // namespace

TEST_CASE("a deflate stream whose last code ends in fewer bits than the decoder looks at is read whole") {
    // Beast looks at up to 15 bits before it decodes a code; when the last code of a stream and its padding are shorter
    // than that, it stops at the end of the data as if more were to come. About one stream in a few hundred ends so;
    // the search collects such streams of several sizes and checks that each is read, and that a byte less or a byte
    // more is still refused.
    std::uint64_t state = 0x9E3779B97F4A7C15ull;
    int found = 0;
    int tried = 0;
    for (; tried < 20000 && found < 6; ++tried) {
        const std::size_t length = static_cast<std::size_t>(1 + (static_cast<std::uint64_t>(tried) * 7919u) % 4000u);
        const Bytes data = randomText(state, length);
        RawEntry entry = deflated("history.json", data);
        if (!stopsShort(entry.data, data.size())) continue;
        ++found;
        CAPTURE(tried);
        CAPTURE(length);
        CHECK(extractOnly(buildZip({entry})) == data);

        RawEntry shorter = entry;
        shorter.data.pop_back();
        CHECK(failure([&] { (void)extractOnly(buildZip({shorter})); }).code() == "damaged_project_file");

        RawEntry longer = entry;
        longer.data.push_back(0);
        const EngineError after = failure([&] { (void)extractOnly(buildZip({longer})); });
        CHECK(after.code() == "damaged_project_file");
        CHECK(contains(after.what(), "continues after the end of its deflate stream"));
    }
    MESSAGE("streams that end short: " << found << " of " << tried);
    CHECK(found == 6);
}

// ------------------------------------------------------------------ refused structures

TEST_CASE("entry names that leave the container or hide something are refused (zip slip)") {
    for (const std::string name : {"../evil.json", "assets/../../evil", "/etc/passwd", "C:/Windows/evil.dll", "C:evil", "assets\\evil.bin",
                                   "assets//evil.bin", "./manifest.json", "assets/./x", "evil\x01.bin", "\xC0\xAF.bin", "bad\xED\xA0\x80.bin",
                                   "manifest.json:stream", "assets/\xC2\x85next"}) {
        CAPTURE(name);
        auto entries = projectEntries();
        entries.push_back(stored(name, bytes("x")));
        const EngineError e = unpackFailure(buildZip(entries));
        CHECK(e.code() == "refused_structure");
    }
    auto longName = projectEntries();
    longName.push_back(stored("assets/" + std::string(protocol::kMaxEntryNameBytes, 'a'), bytes("x")));
    const EngineError e = unpackFailure(buildZip(longName));
    CHECK(e.code() == "limit_exceeded");
    CHECK(e.limit()->what == "entryNameBytes");

    // Unknown entries with ordinary (also non-ASCII) names are ignored.
    auto fine = projectEntries();
    fine.push_back(stored("assets/Vorschau \xC3\xA4.txt", bytes("ok")));
    fine.push_back(stored("cache/", Bytes{}));
    CHECK(text(file::unpackProject(buildZip(fine)).history) == historyText());
}

TEST_CASE("encryption, ZIP64, several volumes, unknown methods, links and overlaps are refused") {
    auto encrypted = projectEntries();
    encrypted[1].flags = 0x0001;
    CHECK(unpackFailure(buildZip(encrypted)).code() == "refused_structure");
    auto strong = projectEntries();
    strong[1].flags = 0x0040;
    CHECK(unpackFailure(buildZip(strong)).code() == "refused_structure");

    auto method = projectEntries();
    method[1].method = 14;  // LZMA
    const EngineError m = unpackFailure(buildZip(method));
    CHECK(m.code() == "refused_structure");
    CHECK(contains(m.what(), "compression method 14"));

    // ZIP64: an extra field record, 0xFFFFFFFF sizes, the end record markers and the ZIP64 locator.
    auto extra = projectEntries();
    extra[1].extra = {0x01, 0x00, 0x08, 0x00, 0, 0, 0, 0, 0, 0, 0, 0};
    CHECK(unpackFailure(buildZip(extra)).code() == "refused_structure");
    auto sizes = projectEntries();
    sizes[1].size = 0xFFFFFFFFu;
    CHECK(unpackFailure(buildZip(sizes)).code() == "refused_structure");
    Bytes markers = buildZip(projectEntries());
    markers[markers.size() - 22 + 10] = 0xFF;
    markers[markers.size() - 22 + 11] = 0xFF;
    CHECK(unpackFailure(markers).code() == "refused_structure");
    Bytes locator = buildZip(projectEntries());
    {
        // Insert a ZIP64 end locator (20 bytes) right before the end record; the directory offset stays valid.
        const std::size_t end = locator.size() - 22;
        Bytes loc;
        put32(loc, 0x07064B50u);
        loc.resize(20, 0);
        locator.insert(locator.begin() + static_cast<std::ptrdiff_t>(end), loc.begin(), loc.end());
    }
    CHECK(unpackFailure(locator).code() == "refused_structure");

    Bytes volumes = buildZip(projectEntries());
    volumes[volumes.size() - 22 + 4] = 1;  // this disk = 1
    CHECK(unpackFailure(volumes).code() == "refused_structure");

    auto link = projectEntries();
    RawEntry symlink = stored("assets/link", bytes("../../etc/passwd"));
    symlink.madeBy = (3 << 8) | 20;
    symlink.external = 0xA1FFu << 16;
    link.push_back(symlink);
    CHECK(unpackFailure(buildZip(link)).code() == "refused_structure");

    // Overlapping entries: the data of "assets/a" holds a complete local entry "assets/b", and a second central
    // record points into it. Local header and names agree, only the byte ranges overlap.
    RawEntry inner = stored("assets/b", bytes("hello"));
    const Bytes innerZip = buildZip({inner});
    const Bytes innerLocal(innerZip.begin(), innerZip.begin() + static_cast<std::ptrdiff_t>(30 + inner.name.size() + inner.data.size()));
    auto overlap = projectEntries();
    overlap.push_back(stored("assets/a", innerLocal));
    const std::uint32_t outerAt = static_cast<std::uint32_t>(30 + overlap[0].name.size() + overlap[0].data.size() + 30 + overlap[1].name.size() + overlap[1].data.size());
    inner.centralOnlyAt = outerAt + 30 + static_cast<std::uint32_t>(std::strlen("assets/a"));
    overlap.push_back(inner);
    const EngineError o = unpackFailure(buildZip(overlap));
    CHECK(o.code() == "refused_structure");
    CHECK(contains(o.what(), "overlap"));

    // A central record that points at another entry's local header (names disagree) is damage.
    auto alias = projectEntries();
    RawEntry other = stored("assets/alias", bytes("x"));
    other.centralOnlyAt = static_cast<std::uint32_t>(30 + alias[0].name.size() + alias[0].data.size());
    alias.push_back(other);
    CHECK(unpackFailure(buildZip(alias)).code() == "damaged_project_file");
}

TEST_CASE("duplicate entry names are refused, also when only the letter case differs") {
    auto twice = projectEntries();
    twice.push_back(stored("history.json", bytes(historyText())));
    CHECK(unpackFailure(buildZip(twice)).code() == "refused_structure");
    auto caseOnly = projectEntries();
    caseOnly.push_back(stored("History.JSON", bytes(historyText())));
    const EngineError e = unpackFailure(buildZip(caseOnly));
    CHECK(e.code() == "refused_structure");
    CHECK(contains(e.what(), "twice"));
}

// ------------------------------------------------------------------ limits

TEST_CASE("decompression bombs are refused by ratio before anything is unpacked") {
    // 20 MiB of zeros deflate to about 20 KiB: a ratio above 1000.
    auto bomb = projectEntries();
    bomb.push_back(deflated("assets/zeros.bin", Bytes(20u << 20, 0)));
    const EngineError e = unpackFailure(buildZip(bomb));
    CHECK(e.code() == "limit_exceeded");
    REQUIRE(e.limit());
    CHECK(e.limit()->what == "compressionRatio");
    CHECK(e.limit()->actual > protocol::kMaxCompressionRatio);

    // A declared size just above the ratio limit.
    auto lie = projectEntries();
    RawEntry fake = deflated("assets/fake.bin", bytes("abc"));
    fake.size = static_cast<std::uint32_t>(fake.data.size()) * 1001u;
    lie.push_back(fake);
    CHECK(unpackFailure(buildZip(lie)).limit()->what == "compressionRatio");

    // The total of all declared sizes.
    auto total = projectEntries();
    for (int i = 0; i < 3; ++i) {
        RawEntry big = stored("assets/big" + std::to_string(i), Bytes(210u << 10, 7));
        big.method = 8;
        big.size = 200u << 20;  // ratio below 1000: only the total is too large
        total.push_back(big);
    }
    const EngineError t = unpackFailure(buildZip(total));
    CHECK(t.code() == "limit_exceeded");
    CHECK(t.limit()->what == "unpackedBytes");
}

TEST_CASE("too many entries, too large files and too large entries are refused") {
    auto many = projectEntries();
    for (std::uint32_t i = 0; i < protocol::kMaxProjectEntries; ++i) many.push_back(stored("assets/e" + std::to_string(i), Bytes{}));
    const EngineError e = unpackFailure(buildZip(many));
    CHECK(e.code() == "limit_exceeded");
    CHECK(e.limit()->what == "entries");
    CHECK(e.limit()->actual == protocol::kMaxProjectEntries + 2);

    Bytes huge(static_cast<std::size_t>(protocol::kMaxProjectFileBytes) + 1, 0);
    const EngineError f = unpackFailure(huge);
    CHECK(f.code() == "limit_exceeded");
    CHECK(f.limit()->what == "fileBytes");

    // manifest.json above 64 KiB, history.json above 12 MiB (declared sizes; nothing is unpacked).
    RawEntry manifest = stored("manifest.json", bytes(manifestFor(historyText(), std::string(protocol::kDocumentFormatId), kFormat,
                                                                  ",\"pad\":\"" + std::string(protocol::kMaxManifestBytes, ' ') + "\"")));
    CHECK(unpackFailure(buildZip({manifest})).limit()->what == "manifestBytes");
    auto history = projectEntries();
    history[1] = deflated("history.json", noise(64u << 10));
    history[1].size = protocol::kMaxHistoryBytes + 1;
    CHECK(unpackFailure(buildZip(history)).limit()->what == "historyBytes");

    // JSON nested deeper than allowed inside the manifest.
    const std::string deep = manifestFor(historyText(), std::string(protocol::kDocumentFormatId), kFormat, ",\"x\":" + std::string(70, '[') + std::string(70, ']'));
    auto nested = projectEntries();
    nested[0] = stored("manifest.json", bytes(deep));
    CHECK(unpackFailure(buildZip(nested)).limit()->what == "jsonDepth");
}

TEST_CASE("the thumbnail named by the manifest must exist, be a PNG and stay within its limits") {
    const std::string history = historyText();
    const std::string withThumb = manifestFor(history, std::string(protocol::kDocumentFormatId), kFormat, ",\"thumbnail\":\"thumbnails/preview.png\"");
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes(withThumb)), deflated("history.json", bytes(history))})).code() == "damaged_project_file");
    CHECK(unpackFailure(buildZip({stored("manifest.json", bytes(withThumb)), deflated("history.json", bytes(history)),
                                  stored("thumbnails/preview.png", bytes("not a png"))}))
              .code() == "damaged_project_file");
    const EngineError e = unpackFailure(
        buildZip({stored("manifest.json", bytes(withThumb)), deflated("history.json", bytes(history)), stored("thumbnails/preview.png", png(16, 4096))}));
    CHECK(e.limit()->what == "thumbnailPixels");
    CHECK(e.limit()->actual == 4096);
}

TEST_CASE("a data descriptor after the data is read") {
    auto entries = projectEntries();
    RawEntry& h = entries[1];
    h.flags = 0x0008;
    // The local header keeps zeros; the descriptor follows the data, with signature.
    Bytes zip;
    {
        Bytes descriptor;
        put32(descriptor, 0x08074B50u);
        put32(descriptor, h.crc);
        put32(descriptor, static_cast<std::uint32_t>(h.data.size()));
        put32(descriptor, h.size);
        // Build normally, then patch: local CRC and sizes to 0 and the descriptor inserted after the data.
        zip = buildZip(entries);
        const std::size_t local1 = 30 + entries[0].name.size() + entries[0].data.size();
        for (std::size_t k = 14; k < 26; ++k) zip[local1 + k] = 0;
        const std::size_t dataEnd = local1 + 30 + h.name.size() + h.data.size();
        zip.insert(zip.begin() + static_cast<std::ptrdiff_t>(dataEnd), descriptor.begin(), descriptor.end());
        // Shift the central directory offset in the end record by the inserted 16 bytes.
        const std::size_t end = zip.size() - 22;
        std::uint32_t directory = static_cast<std::uint32_t>(zip[end + 16] | (zip[end + 17] << 8) | (zip[end + 18] << 16) | (zip[end + 19] << 24));
        directory += 16;
        for (int k = 0; k < 4; ++k) zip[end + 16 + static_cast<std::size_t>(k)] = static_cast<std::uint8_t>((directory >> (8 * k)) & 0xFFu);
    }
    CHECK(text(file::unpackProject(zip).history) == historyText());
}

// ------------------------------------------------------------------ containers packed by other tools

TEST_CASE("containers repacked by tar.exe and Compress-Archive open") {
    // Made by engine/tests/fixtures/make-fixtures.mjs; the digest there comes from Node's SHA-256, so this also
    // checks our digest against an independent implementation.
    const auto tar = file::unpackProject(readFixture("repacked-tar.hcube"));
    CHECK(contains(text(tar.history), "fixture-repacked"));
    REQUIRE(tar.thumbnail);
    CHECK(file::pngSize(*tar.thumbnail)->width == 2);
    CHECK(*tar.writtenBy == "make-fixtures");

    const auto archive = file::unpackProject(readFixture("repacked-compress-archive.hcube"));
    CHECK(text(archive.history) == text(tar.history));
    CHECK_FALSE(archive.thumbnail);

    // Windows PowerShell 5.1 writes "thumbnails\preview.png": a backslash, refused like any other.
    const EngineError e = unpackFailure(readFixture("repacked-compress-archive-subfolder.hcube"));
    CHECK(e.code() == "refused_structure");
    CHECK(contains(e.what(), "backslash"));
}

// ------------------------------------------------------------------ through the engine

namespace {

struct Reply {
    Json header;
    Bytes payload;
};

class CaptureOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>* payload) override {
        replies.push_back({Json::parse(header), payload ? *payload : Bytes{}});
    }
    std::vector<Reply> replies;
};

void run(Engine& e, const Json& j, Bytes payload = {}) {
    e.receive(j.dump(), std::move(payload));
    while (e.runNext(false)) {
    }
}

Bytes slice(const Reply& r, const char* field) {
    const auto offset = r.header[field]["offset"].get<std::size_t>();
    const auto length = r.header[field]["byteLength"].get<std::size_t>();
    REQUIRE(offset + length <= r.payload.size());
    return Bytes(r.payload.begin() + static_cast<std::ptrdiff_t>(offset), r.payload.begin() + static_cast<std::ptrdiff_t>(offset + length));
}

} // namespace

TEST_CASE("document.pack and document.unpack through the engine, with the error fields limit and fileFormat") {
    CaptureOutput out;
    Engine e(out, EngineOptions{});
    run(e, Json{{"type", "hello"}, {"id", 1}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}});

    const std::string history = historyText();
    const Bytes thumb = png(32, 32);
    Bytes payload = bytes(history);
    payload.resize((payload.size() + 15) / 16 * 16, 0);
    const auto thumbOffset = static_cast<std::int64_t>(payload.size());
    payload.insert(payload.end(), thumb.begin(), thumb.end());
    run(e,
        Json{{"type", "document.pack"},
             {"id", 2},
             {"history", {{"offset", 0}, {"byteLength", history.size()}}},
             {"thumbnail", {{"offset", thumbOffset}, {"byteLength", thumb.size()}}}},
        payload);
    const Reply packed = out.replies.back();
    REQUIRE(packed.header["type"] == "documentPackResult");
    CHECK(packed.header["replyTo"] == 2);
    CHECK(packed.header["formatVersion"] == kFormat);
    CHECK(packed.header["historyDigest"] == file::historyDigest(bytes(history)));
    const Bytes container = slice(packed, "file");

    run(e, Json{{"type", "document.unpack"}, {"id", 3}, {"file", {{"offset", 0}, {"byteLength", container.size()}}}}, container);
    const Reply unpacked = out.replies.back();
    REQUIRE(unpacked.header["type"] == "documentUnpackResult");
    CHECK(unpacked.header["formatVersion"] == kFormat);
    CHECK(unpacked.header["writtenBy"] == build::kVersionFull);
    CHECK_FALSE(unpacked.header.contains("savedAt"));
    CHECK(text(slice(unpacked, "history")) == history);
    CHECK(slice(unpacked, "thumbnail") == thumb);
    CHECK(unpacked.header["history"]["offset"].get<std::int64_t>() % protocol::kPayloadAlignment == 0);
    CHECK(unpacked.header["thumbnail"]["offset"].get<std::int64_t>() % protocol::kPayloadAlignment == 0);

    // A buffer reference past the payload or off the alignment is a bad_message that names the field.
    run(e, Json{{"type", "document.unpack"}, {"id", 4}, {"file", {{"offset", 0}, {"byteLength", container.size() + 1}}}}, container);
    CHECK(out.replies.back().header["code"] == "bad_message");
    CHECK(contains(out.replies.back().header["message"].get<std::string>(), "field \"file\""));
    run(e, Json{{"type", "document.unpack"}, {"id", 5}, {"file", {{"offset", 3}, {"byteLength", 4}}}}, container);
    CHECK(out.replies.back().header["code"] == "bad_message");

    // limit_exceeded carries the limit, newer_format the file's version.
    run(e, Json{{"type", "document.unpack"}, {"id", 6}, {"file", {{"offset", 0}, {"byteLength", std::int64_t{protocol::kMaxProjectFileBytes} + 1}}}}, container);
    const Json limit = out.replies.back().header;
    CHECK(limit["code"] == "limit_exceeded");
    CHECK(limit["command"] == "document.unpack");
    CHECK(limit["limit"]["what"] == "fileBytes");
    CHECK(limit["limit"]["allowed"] == protocol::kMaxProjectFileBytes);

    const std::string newer = historyText("doc-1", kNewest + 1);
    const Bytes newerFile = buildZip({stored("manifest.json", bytes(manifestFor(newer, std::string(protocol::kDocumentFormatId), kNewest + 1))),
                                      deflated("history.json", bytes(newer))});
    run(e, Json{{"type", "document.unpack"}, {"id", 7}, {"file", {{"offset", 0}, {"byteLength", newerFile.size()}}}}, newerFile);
    CHECK(out.replies.back().header["code"] == "newer_format");
    CHECK(out.replies.back().header["fileFormat"] == kNewest + 1);
    CHECK_FALSE(out.replies.back().header.contains("limit"));

    run(e, Json{{"type", "document.unpack"}, {"id", 8}, {"file", {{"offset", 0}, {"byteLength", 4}}}}, bytes("nope"));
    CHECK(out.replies.back().header["code"] == "not_a_project_file");
}
