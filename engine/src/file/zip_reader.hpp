// Reads a ZIP container from memory with the checks of the engine's project file limits. The constructor reads and
// checks the whole structure (end record, central directory, every local header) without decompressing anything;
// extract() then unpacks one entry. Every refusal is an EngineError: not_a_project_file (no ZIP at all),
// damaged_project_file (truncated or inconsistent), refused_structure (ZIP features this reader never accepts:
// ZIP64, encryption, several volumes, methods other than stored and deflate, unsafe entry names, duplicates, links,
// overlapping entries) or limit_exceeded.
#pragma once

#include <cstdint>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace hc::file {

struct ZipEntry {
    std::string name;
    std::uint16_t flags = 0;
    std::uint16_t method = 0;
    std::uint32_t crc = 0;
    std::uint32_t packedSize = 0;
    std::uint32_t size = 0;
    std::size_t dataOffset = 0;  // first byte of the packed data
    bool directory = false;      // the name ends with '/' and the entry holds no data
};

class ZipReader {
public:
    // bytes must stay alive as long as the reader is used.
    explicit ZipReader(std::span<const std::uint8_t> bytes);

    const std::vector<ZipEntry>& entries() const { return entries_; }

    // The entry with exactly this name, or nullptr.
    const ZipEntry* find(std::string_view name) const;

    // Unpacks the entry into exactly entry.size bytes (inflate stops there) and checks its CRC-32.
    std::vector<std::uint8_t> extract(const ZipEntry& entry) const;

private:
    std::span<const std::uint8_t> bytes_;
    std::vector<ZipEntry> entries_;
};

// Checks one entry name: UTF-8, at most maxEntryNameBytes, no backslash, no colon (drive letters, alternate
// streams), no control characters, no leading slash, no empty, "." or ".." segment. Throws like the reader.
void checkEntryName(std::string_view name);

} // namespace hc::file
