// The pictures of surfaces: what is read from their headers, the limits a document keeps, and their way through a project file.
#include "core/errors.hpp"
#include "file/checksum.hpp"
#include "file/project_file.hpp"
#include "file/surface_pictures.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <functional>
#include <string>
#include <vector>

using namespace hc;
using Bytes = std::vector<std::uint8_t>;

namespace {

Bytes bytes(const std::string& s) { return Bytes(s.begin(), s.end()); }

Bytes png(std::uint32_t width, std::uint32_t height) {
    Bytes b = {0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 'I', 'H', 'D', 'R'};
    for (const std::uint32_t v : {width, height})
        for (int shift = 24; shift >= 0; shift -= 8) b.push_back(static_cast<std::uint8_t>((v >> shift) & 0xFFu));
    b.insert(b.end(), {8, 2, 0, 0, 0, 1, 2, 3, 4});
    return b;
}

// The start of a JPEG file: a comment, then the frame header with this marker.
Bytes jpeg(std::uint16_t width, std::uint16_t height, std::uint8_t marker = 0xC0, std::uint8_t bits = 8, std::uint8_t parts = 3) {
    Bytes b = {0xFF, 0xD8, 0xFF, 0xFE, 0, 4, 'h', 'i', 0xFF, 0xFF, marker, 0, static_cast<std::uint8_t>(8 + 3 * parts), bits};
    for (const std::uint16_t v : {height, width}) {
        b.push_back(static_cast<std::uint8_t>(v >> 8));
        b.push_back(static_cast<std::uint8_t>(v & 0xFF));
    }
    b.push_back(parts);
    b.resize(b.size() + 3u * parts, 1);
    b.insert(b.end(), {0xFF, 0xDA, 0, 2});
    return b;
}

protocol::SurfacePicture factsOf(const Bytes& file, const std::string& type, int width, int height) {
    protocol::SurfacePicture p;
    p.checksum = file::sha256Hex(file);
    p.type = type;
    p.width = width;
    p.height = height;
    p.bytes = static_cast<std::int64_t>(file.size());
    return p;
}

std::string json(const protocol::SurfacePicture& p) {
    return "{\"checksum\":\"" + p.checksum + "\",\"type\":\"" + p.type + "\",\"width\":" + std::to_string(p.width) + ",\"height\":" + std::to_string(p.height) +
           ",\"bytes\":" + std::to_string(p.bytes) + "}";
}

std::string historyWith(const std::string& appearances, int format = 11) {
    return "{\"format\":" + std::to_string(format) + ",\"documentId\":\"doc-1\",\"settings\":{\"lengthUnit\":\"mm\"},\"nextId\":1,\"parameters\":[],\"components\":[],\"timeline\":[],\"appearances\":[" +
           appearances + "]}";
}

std::string textured(const std::string& pictures) {
    return "{\"id\":\"y1\",\"name\":\"Holz\",\"baseColor\":\"#aabbcc\",\"metalness\":0,\"roughness\":0.5,\"source\":\"custom\",\"texture\":{" + pictures +
           ",\"tileWidth\":100,\"tileHeight\":50,\"rotation\":0}}";
}

std::string codeOf(const std::function<void()>& f) {
    try {
        f();
    } catch (const EngineError& e) {
        return e.code();
    }
    return "";
}

const char* limitOf(const std::vector<protocol::SurfacePicture>& list) {
    std::vector<const protocol::SurfacePicture*> at;
    for (const auto& p : list) at.push_back(&p);
    const auto issue = file::checkSurfacePictures(at);
    if (!issue) return "";
    return issue->limit ? issue->limit : "wrong";
}

protocol::SurfacePicture made(int n, int side, std::int64_t length) {
    protocol::SurfacePicture p = factsOf(bytes(std::to_string(n)), "png", side, side);
    p.bytes = length;
    return p;
}

} // namespace

TEST_CASE("type and size of a picture come from its header; what no common decoder shows is no picture") {
    const auto a = file::pictureHeader(png(640, 480));
    REQUIRE(a);
    CHECK(a->type == "png");
    CHECK(a->width == 640);
    CHECK(a->height == 480);
    for (const std::uint8_t marker : {std::uint8_t{0xC0}, std::uint8_t{0xC1}, std::uint8_t{0xC2}}) {
        const auto b = file::pictureHeader(jpeg(1200, 300, marker));
        REQUIRE(b);
        CHECK(b->type == "jpeg");
        CHECK(b->width == 1200);
        CHECK(b->height == 300);
    }
    CHECK(file::pictureHeader(jpeg(5, 6, 0xC0, 8, 1)));
    for (const Bytes& no : {jpeg(10, 10, 0xC3), jpeg(10, 10, 0xC9), jpeg(10, 10, 0xC4), jpeg(10, 10, 0xC0, 12), jpeg(10, 10, 0xC0, 8, 2), jpeg(0, 10), png(0, 10), bytes("GIF89a"),
                            bytes("RIFF....WEBP"), bytes("<svg/>"), Bytes{}})
        CHECK_FALSE(file::pictureHeader(no));
    // Cut anywhere before the size, it is refused and nothing past the end is read.
    const Bytes whole = jpeg(1200, 300);
    for (std::size_t n = 0; n < 19; ++n) CHECK_FALSE(file::pictureHeader(std::span(whole).first(n)));
}

TEST_CASE("the limits of the pictures of a document count every picture once") {
    CHECK(limitOf({made(1, 4096, 1000), made(1, 4096, 1000)}) == std::string());
    CHECK(limitOf({made(1, 4097, 1000)}) == std::string("surfacePictureSide"));
    CHECK(limitOf({made(1, 10, protocol::kMaxSurfacePictureBytes + 1ll)}) == std::string("surfacePictureBytes"));
    CHECK(limitOf({made(1, 10, 1000), made(1, 11, 1000)}) == std::string("wrong"));
    CHECK(limitOf({made(1, 0, 1000)}) == std::string("wrong"));
    std::vector<protocol::SurfacePicture> many;
    for (int i = 0; i < 256; ++i) many.push_back(made(i, 16, 100));
    CHECK(limitOf(many) == std::string());
    many.push_back(made(256, 16, 100));
    CHECK(limitOf(many) == std::string("surfacePictures"));
    many.clear();
    for (int i = 0; i < 8; ++i) many.push_back(made(i, 4096, 16777216));
    CHECK(limitOf(many) == std::string());
    many.push_back(made(8, 1, 1));
    CHECK(limitOf(many) == std::string("surfacePicturesBytes"));
    for (auto& p : many) p.bytes = 100;
    CHECK(limitOf(many) == std::string("surfacePixels"));
}

TEST_CASE("the pictures of the appearances go through a project file, each once, and only the ones that are named") {
    const Bytes a = png(64, 32), b = jpeg(20, 30), unused = png(5, 5);
    const auto fa = factsOf(a, "png", 64, 32), fb = factsOf(b, "jpeg", 20, 30);
    const std::string history = historyWith(textured("\"color\":" + json(fa) + ",\"roughness\":" + json(fb)) + "," + textured("\"color\":" + json(fb)));
    const std::vector<file::MeshFile> files = {{factsOf(unused, "png", 5, 5).checksum, unused}, {fb.checksum, b}, {fa.checksum, a}};
    const auto packed = file::packProject(bytes(history), std::nullopt, files);
    CHECK(packed.formatVersion == 11);
    const auto read = file::unpackProject(packed.file);
    REQUIRE(read.meshes.size() == 2);
    CHECK(read.meshes[0] == std::pair(fa.checksum, a));
    CHECK(read.meshes[1] == std::pair(fb.checksum, b));
    const std::string all(packed.file.begin(), packed.file.end());
    CHECK(all.find("textures/" + fa.checksum + ".png") != std::string::npos);
    CHECK(all.find("textures/" + fb.checksum + ".jpg") != std::string::npos);

    // A picture that is changed in the file is damage.
    Bytes changed = packed.file;
    const auto at = std::search(changed.begin(), changed.end(), a.begin(), a.end());
    REQUIRE(at != changed.end());
    at[20] ^= 1;
    CHECK(codeOf([&] { file::unpackProject(changed); }) == "damaged_project_file");
}

TEST_CASE("a project file is not written when a picture is missing or not what the document says") {
    const Bytes a = png(64, 32);
    const auto good = factsOf(a, "png", 64, 32);
    const auto pack = [&](const protocol::SurfacePicture& facts, const std::vector<file::MeshFile>& files, int format = 11) {
        return codeOf([&] { file::packProject(bytes(historyWith(textured("\"height\":" + json(facts)), format)), std::nullopt, files); });
    };
    const std::vector<file::MeshFile> files = {{good.checksum, a}};
    CHECK(pack(good, files) == "");
    CHECK(pack(good, {}) == "bad_document");
    CHECK(pack(good, files, 4) == "bad_document");
    auto wrong = good;
    wrong.width = 65;
    CHECK(pack(wrong, files) == "bad_message");
    wrong = good;
    wrong.type = "jpeg";
    CHECK(pack(wrong, files) == "bad_message");
    wrong = good;
    wrong.bytes += 1;
    CHECK(pack(wrong, files) == "bad_message");
    wrong = good;
    wrong.width = 5000;
    CHECK(pack(wrong, files) == "limit_exceeded");
    wrong = good;
    wrong.checksum = "../../etc/passwd";
    CHECK(pack(wrong, files) == "bad_document");
    CHECK(codeOf([&] { file::packProject(bytes(historyWith("{\"id\":\"y1\",\"texture\":7}")), std::nullopt); }) == "bad_document");
    // A clear coat or a glow alone needs the version too.
    CHECK(codeOf([&] { file::packProject(bytes(historyWith("{\"id\":\"y1\",\"clearcoat\":1}")), std::nullopt); }) == "");
    CHECK(codeOf([&] { file::packProject(bytes(historyWith("{\"id\":\"y1\",\"glow\":{}}", 4)), std::nullopt); }) == "bad_document");
}

namespace {

Bytes surroundings(int width, int height, const std::string& rows = "rows") {
    return bytes("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y " + std::to_string(height) + " +X " + std::to_string(width) + "\n" + rows);
}

std::string historyLitBy(const std::string& checksum, int width, int height, std::size_t length, int format = 11) {
    return "{\"format\":" + std::to_string(format) +
           ",\"documentId\":\"doc-1\",\"settings\":{\"lengthUnit\":\"mm\"},\"nextId\":1,\"parameters\":[],\"components\":[],\"timeline\":[],\"render\":{\"mood\":\"studio\",\"surroundings\":{\"name\":\"Hof\",\"checksum\":\"" +
           checksum + "\",\"width\":" + std::to_string(width) + ",\"height\":" + std::to_string(height) + ",\"bytes\":" + std::to_string(length) + "}}}";
}

} // namespace

TEST_CASE("the picture of the surroundings goes through a project file, and only as the document describes it") {
    const Bytes a = surroundings(64, 32);
    const std::string checksum = file::sha256Hex(a);
    const std::vector<file::MeshFile> files = {{checksum, a}};
    const auto packed = file::packProject(bytes(historyLitBy(checksum, 64, 32, a.size())), std::nullopt, files);
    CHECK(packed.formatVersion == 11);
    const std::string all(packed.file.begin(), packed.file.end());
    CHECK(all.find("surroundings/" + checksum + ".hdr") != std::string::npos);
    const auto read = file::unpackProject(packed.file);
    REQUIRE(read.meshes.size() == 1);
    CHECK(read.meshes[0] == std::pair(checksum, a));

    Bytes changed = packed.file;
    const auto at = std::search(changed.begin(), changed.end(), a.begin(), a.end());
    REQUIRE(at != changed.end());
    at[45] ^= 1;
    CHECK(codeOf([&] { file::unpackProject(changed); }) == "damaged_project_file");

    const auto pack = [&](const std::string& history, const std::vector<file::MeshFile>& given) { return codeOf([&] { file::packProject(bytes(history), std::nullopt, given); }); };
    CHECK(pack(historyLitBy(checksum, 64, 32, a.size()), {}) == "bad_document");
    CHECK(pack(historyLitBy(checksum, 64, 32, a.size(), 10), files) == "bad_document");
    CHECK(pack(historyLitBy(checksum, 65, 32, a.size()), files) == "bad_message");
    CHECK(pack(historyLitBy(checksum, 64, 32, a.size() + 1), files) == "bad_message");
    CHECK(pack(historyLitBy(checksum, 5000, 2500, a.size()), files) == "bad_document");
    CHECK(pack(historyLitBy("../../etc/passwd", 64, 32, a.size()), files) == "bad_document");
    // Something else that only has the right length and checksum.
    const Bytes other = bytes(std::string(a.size(), 'x'));
    CHECK(pack(historyLitBy(file::sha256Hex(other), 64, 32, other.size()), {{file::sha256Hex(other), other}}) == "bad_message");
}

namespace {

std::string logoOf(const Bytes& png, int width, int height, std::size_t length) {
    return "{\"checksum\":\"" + file::sha256Hex(png) + "\",\"type\":\"png\",\"width\":" + std::to_string(width) + ",\"height\":" + std::to_string(height) + ",\"bytes\":" + std::to_string(length) + "}";
}

std::string historyDrawnWith(const std::vector<std::string>& logos, int format = 11, const std::string& more = "") {
    std::string drawings;
    for (std::size_t i = 0; i < logos.size(); ++i)
        drawings += std::string(i ? "," : "") + "{\"id\":\"z" + std::to_string(10 * i) + "\",\"name\":\"Blatt\",\"target\":{\"kind\":\"component\",\"component\":\"root\"},\"way\":\"base\",\"sheets\":[{\"id\":\"z" + std::to_string(10 * i + 1) +
                    "\",\"paper\":\"A3\",\"landscape\":true,\"views\":[],\"dimensions\":[],\"title\":{\"logo\":" + logos[i] + "},\"notes\":[]}]}";
    return "{\"format\":" + std::to_string(format) + ",\"documentId\":\"doc-1\",\"settings\":{\"lengthUnit\":\"mm\"},\"nextId\":100,\"parameters\":[],\"components\":[],\"timeline\":[]" + more + ",\"drawings\":[" + drawings + "]}";
}

} // namespace

TEST_CASE("the logo of a drawing goes through a project file once, and only as the document describes it") {
    const Bytes a = png(40, 10);
    const std::string checksum = file::sha256Hex(a), logo = logoOf(a, 40, 10, a.size());
    const std::vector<file::MeshFile> files = {{checksum, a}};
    const auto packed = file::packProject(bytes(historyDrawnWith({logo, logo})), std::nullopt, files);
    CHECK(packed.formatVersion == 11);
    const auto read = file::unpackProject(packed.file);
    REQUIRE(read.meshes.size() == 1);
    CHECK(read.meshes[0] == std::pair(checksum, a));
    // The same picture on a surface: still one file.
    const std::string shared = ",\"appearances\":[{\"id\":\"y1\",\"texture\":{\"color\":" + logo + ",\"tileWidth\":10,\"tileHeight\":10,\"rotation\":0}}]";
    CHECK(file::unpackProject(file::packProject(bytes(historyDrawnWith({logo}, 11, shared)), std::nullopt, files).file).meshes.size() == 1);

    const auto pack = [&](const std::string& history, const std::vector<file::MeshFile>& given) { return codeOf([&] { file::packProject(bytes(history), std::nullopt, given); }); };
    CHECK(pack(historyDrawnWith({logo}), {}) == "bad_document");
    CHECK(pack(historyDrawnWith({logo}, 10), files) == "bad_document");
    CHECK(pack(historyDrawnWith({}, 10), {}) == "bad_document");
    CHECK(pack(historyDrawnWith({logoOf(a, 41, 10, a.size())}), files) == "bad_message");
    CHECK(pack(historyDrawnWith({logo, logoOf(a, 41, 10, a.size())}), files) == "bad_document");
    CHECK(pack(historyDrawnWith({logoOf(a, 4001, 10, a.size())}), files) == "bad_document");
    CHECK(pack(historyDrawnWith({logoOf(a, 40, 10, 5000000)}), files) == "bad_document");
    CHECK(pack(historyDrawnWith({"{\"checksum\":\"../../x\",\"type\":\"png\",\"width\":1,\"height\":1,\"bytes\":1}"}), files) == "bad_document");
    CHECK(pack(historyDrawnWith({"7"}), files) == "bad_document");
    CHECK(pack(historyDrawnWith(std::vector<std::string>(101, logo)), files) == "bad_document");
}

TEST_CASE("the pictures on the sheets of a drawing go through a project file once each, and only as the document describes them") {
    const Bytes a = png(40, 10), b = png(20, 30);
    const std::string first = logoOf(a, 40, 10, a.size()), second = logoOf(b, 20, 30, b.size());
    const std::vector<file::MeshFile> files = {{file::sha256Hex(a), a}, {file::sha256Hex(b), b}};
    // A drawing with a logo and these pictures on its sheet.
    const auto history = [&](const std::vector<std::string>& pictures) {
        std::string list;
        for (std::size_t i = 0; i < pictures.size(); ++i)
            list += std::string(i ? "," : "") + "{\"id\":\"z" + std::to_string(50 + i) + "\",\"picture\":" + pictures[i] + ",\"at\":{\"x\":20,\"y\":20},\"width\":30}";
        std::string text = historyDrawnWith({first});
        return text.insert(text.rfind(",\"notes\""), ",\"pictures\":[" + list + "]");
    };
    const auto read = file::unpackProject(file::packProject(bytes(history({second, first, second})), std::nullopt, files).file);
    REQUIRE(read.meshes.size() == 2);
    CHECK(read.meshes[0].second == a);
    CHECK(read.meshes[1].second == b);

    const auto pack = [&](const std::string& text, const std::vector<file::MeshFile>& given) { return codeOf([&] { file::packProject(bytes(text), std::nullopt, given); }); };
    CHECK(pack(history(std::vector<std::string>(20, second)), files) == "");
    CHECK(pack(history(std::vector<std::string>(21, second)), files) == "bad_document");
    CHECK(pack(history({second}), {files[0]}) == "bad_document");
    CHECK(pack(history({second, logoOf(b, 21, 30, b.size())}), files) == "bad_document");
    CHECK(pack(history({logoOf(b, 20, 4001, b.size())}), files) == "bad_document");
    CHECK(pack(history({logoOf(b, 20, 30, 5000000)}), files) == "bad_document");
    CHECK(pack(history({"{\"checksum\":\"../../x\",\"type\":\"png\",\"width\":1,\"height\":1,\"bytes\":1}"}), files) == "bad_document");
    CHECK(pack(history({"7"}), files) == "bad_document");
}
