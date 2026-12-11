// SHA-256 as the project file and the mesh files use it.
#pragma once

#include <cstdint>
#include <span>
#include <string>
#include <string_view>

namespace hc::file {

// SHA-256 of the bytes, as 64 lowercase hex characters.
std::string sha256Hex(std::span<const std::uint8_t> bytes);
// The same over context, one zero byte and the bytes: digests of different purposes never agree by accident.
std::string sha256Hex(std::string_view context, std::span<const std::uint8_t> bytes);

// Whether the text has the form of such a checksum.
bool isSha256Hex(std::string_view text);

} // namespace hc::file
