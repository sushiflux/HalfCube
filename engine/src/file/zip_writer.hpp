// Writes a plain ZIP container (PKWARE APPNOTE 6.3.x, the subset every ZIP tool reads): local headers, central
// directory, end record. Only "stored" and "deflate", no ZIP64, no encryption, no extra fields, no comments, a fixed
// DOS time stamp and fixed attributes, so the same entries always give the same bytes.
#pragma once

#include <cstdint>
#include <span>
#include <string>
#include <vector>

namespace hc::file {

enum class ZipMethod : std::uint16_t { Stored = 0, Deflate = 8 };

struct ZipInput {
    std::string name;  // ASCII path with forward slashes, no leading slash
    std::span<const std::uint8_t> data;
    ZipMethod method = ZipMethod::Deflate;
};

// The DOS date and time written for every entry: 1980-01-01 00:00:00, the earliest value the format can hold.
// A real time would make two saves of the same document differ.
inline constexpr std::uint16_t kZipFixedDosDate = (0u << 9) | (1u << 5) | 1u;
inline constexpr std::uint16_t kZipFixedDosTime = 0;

// Raw deflate (RFC 1951) of data, level 6, through Boost.Beast's port of zlib. Throws std::runtime_error on failure.
std::vector<std::uint8_t> deflateRaw(std::span<const std::uint8_t> data);

// CRC-32 (ISO-HDLC, as ZIP uses it).
std::uint32_t crc32(std::span<const std::uint8_t> data);

// Builds the container with the entries in the given order. Throws std::length_error when the result would need
// ZIP64 (more than 65535 entries or 4 GiB); the engine's limits keep far below both.
std::vector<std::uint8_t> writeZip(const std::vector<ZipInput>& entries);

} // namespace hc::file
