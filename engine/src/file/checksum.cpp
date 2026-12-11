#include "file/checksum.hpp"

#include <boost/hash2/sha2.hpp>

#include <algorithm>

namespace hc::file {

namespace {

std::string hexOf(boost::hash2::sha2_256& hash) {
    static constexpr char kHex[] = "0123456789abcdef";
    const auto digest = hash.result();
    std::string out;
    out.reserve(64);
    for (const auto b : digest) {
        out += kHex[(b >> 4) & 0x0F];
        out += kHex[b & 0x0F];
    }
    return out;
}

} // namespace

std::string sha256Hex(std::span<const std::uint8_t> bytes) {
    boost::hash2::sha2_256 hash;
    hash.update(bytes.data(), bytes.size());
    return hexOf(hash);
}

std::string sha256Hex(std::string_view context, std::span<const std::uint8_t> bytes) {
    boost::hash2::sha2_256 hash;
    hash.update(context.data(), context.size());
    const std::uint8_t zero = 0;
    hash.update(&zero, 1);
    hash.update(bytes.data(), bytes.size());
    return hexOf(hash);
}

bool isSha256Hex(std::string_view text) {
    return text.size() == 64 && std::all_of(text.begin(), text.end(), [](char c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'); });
}

} // namespace hc::file
