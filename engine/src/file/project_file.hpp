// The .hcube project file (format versions up to protocol::kDocumentFormat): a ZIP container with
//
//   manifest.json            stored, always the first entry; recognises the file (format = documentFormatId) and
//                            names its format version, the program that wrote it, the document id, the history digest
//                            and the thumbnail
//   history.json             deflated; the document text exactly as the program handed it over
//   thumbnails/preview.png   stored (PNG is already compressed); only when the program sent a thumbnail
//   meshes/<checksum>.bin    the mesh files the meshImport steps of the history name, unchanged, each once, named by the SHA-256 of
//                            its bytes; deflated
//   shapes/<checksum>.brep   the shape files the cadImport steps name (exchange/cad_import.hpp), the same way
//   textures/<checksum>.png  the pictures of surfaces the appearances name (.jpg for a JPEG), stored, each once
//   pictures/<checksum>.png  the rendered pictures, stored; manifest.json lists them in their order with what is known about each. They are no part
//                            of the history: its digest does not change with them
//
// cache/ (computed geometry) stays empty in this version: its format is not decided yet, and the history alone
// always suffices (with the mesh files it names). Packing is deterministic: the same input always gives the same bytes.
#pragma once

#include "generated/protocol.hpp"

#include <cstdint>
#include <optional>
#include <span>
#include <string>
#include <utility>
#include <vector>

namespace hc::file {

inline constexpr const char* kManifestEntry = "manifest.json";
inline constexpr const char* kHistoryEntry = "history.json";
inline constexpr const char* kThumbnailEntry = "thumbnails/preview.png";

// The entries of the files by their checksum.
std::string meshEntry(const std::string& checksum);
std::string shapeEntry(const std::string& checksum);
std::string pictureEntry(const std::string& checksum);
std::string textureEntry(const protocol::SurfacePicture& picture);
std::string surroundingsEntry(const std::string& checksum);

// A mesh file, a shape file, a picture of a surface or the one of the surroundings to be packed (the history says which it is). The bytes must stay alive as long as packProject runs.
struct MeshFile {
    std::string checksum;  // SHA-256 of the bytes, 64 lowercase hex characters
    std::span<const std::uint8_t> data;
    std::string entry{};   // set by packProject
};

// A rendered picture to be packed. The bytes must stay alive as long as packProject runs; facts.data is not looked at.
struct PictureFile {
    protocol::ProjectPicture facts;
    std::span<const std::uint8_t> data;
};

struct PackedProject {
    std::vector<std::uint8_t> file;
    std::string historyDigest;
    std::int64_t formatVersion = 0;  // the one written: the smallest that covers the document and the pictures
};

struct UnpackedProject {
    std::int64_t formatVersion = 0;
    std::optional<std::string> writtenBy;
    std::optional<std::string> savedAt;
    std::string historyDigest;
    std::vector<std::uint8_t> history;
    std::optional<std::vector<std::uint8_t>> thumbnail;
    // checksum and bytes of every file the history names: the mesh files and shape files in the order the timeline first names them, then the pictures of surfaces
    std::vector<std::pair<std::string, std::vector<std::uint8_t>>> meshes;
    // the pictures the manifest lists, in its order; facts.data is empty
    std::vector<std::pair<protocol::ProjectPicture, std::vector<std::uint8_t>>> pictures;
};

// SHA-256 over historyDigestContext, one zero byte and the exact history.json bytes, as 64 lowercase hex characters.
std::string historyDigest(std::span<const std::uint8_t> history);

// Builds the container. The history must be a JSON object of the current document format with a documentId; the
// thumbnail must be a PNG within the limits. Of the meshes those go into the container that a step or an appearance of the history names; one
// that is missing is bad_document, so no file is ever written that has lost its mesh or its picture. Errors: limit_exceeded, bad_document,
// unsupported_document, bad_message.
PackedProject packProject(std::span<const std::uint8_t> history, std::optional<std::span<const std::uint8_t>> thumbnail, const std::vector<MeshFile>& meshes = {},
                           const std::vector<PictureFile>& pictures = {});

// Reads and checks a container (structure and limits first, then manifest, history digest, thumbnail and mesh files).
// Errors: limit_exceeded, not_a_project_file, damaged_project_file, refused_structure, newer_format.
UnpackedProject unpackProject(std::span<const std::uint8_t> file);

// Strict JSON reading for project files: UTF-8 JSON text, nesting at most maxJsonDepth, no key twice in one object.
// Throws EngineError: limit_exceeded (jsonDepth) or, for every other problem, invalidCode with a message that names
// the file. Returns the parsed value.
protocol::Json parseStrictJson(std::span<const std::uint8_t> text, const std::string& fileName, const char* invalidCode);

// Width and height of a PNG from its IHDR chunk, or nullopt when the bytes do not start like a PNG.
struct PngSize {
    std::uint32_t width = 0;
    std::uint32_t height = 0;
};
std::optional<PngSize> pngSize(std::span<const std::uint8_t> png);

} // namespace hc::file
