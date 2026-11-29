// The .hcube project file (format version protocol::kDocumentFormat): a ZIP container with
//
//   manifest.json            stored, always the first entry; recognises the file (format = documentFormatId) and
//                            names its format version, the program that wrote it, the document id, the history digest
//                            and the thumbnail
//   history.json             deflated; the document text exactly as the program handed it over
//   thumbnails/preview.png   stored (PNG is already compressed); only when the program sent a thumbnail
//
// cache/ (computed geometry) stays empty in this version: its format is not decided yet, and the history alone
// always suffices. Packing is deterministic: the same history and thumbnail always give the same bytes.
#pragma once

#include "generated/protocol.hpp"

#include <cstdint>
#include <optional>
#include <span>
#include <string>
#include <vector>

namespace hc::file {

inline constexpr const char* kManifestEntry = "manifest.json";
inline constexpr const char* kHistoryEntry = "history.json";
inline constexpr const char* kThumbnailEntry = "thumbnails/preview.png";

struct PackedProject {
    std::vector<std::uint8_t> file;
    std::string historyDigest;
};

struct UnpackedProject {
    std::int64_t formatVersion = 0;
    std::optional<std::string> writtenBy;
    std::optional<std::string> savedAt;
    std::string historyDigest;
    std::vector<std::uint8_t> history;
    std::optional<std::vector<std::uint8_t>> thumbnail;
};

// SHA-256 over historyDigestContext, one zero byte and the exact history.json bytes, as 64 lowercase hex characters.
std::string historyDigest(std::span<const std::uint8_t> history);

// Builds the container. The history must be a JSON object of the current document format with a documentId; the
// thumbnail must be a PNG within the limits. Errors: limit_exceeded, bad_document, unsupported_document, bad_message.
PackedProject packProject(std::span<const std::uint8_t> history, std::optional<std::span<const std::uint8_t>> thumbnail);

// Reads and checks a container (structure and limits first, then manifest, history digest and thumbnail).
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
