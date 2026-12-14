// Names and colours read from exchange files, cleaned the same way for every reader: a name from a foreign file is shown in the browser,
// stored in the document and written into later exports, so it is cut to the length a document name may have and loses every control
// character; a colour becomes the #rrggbb text the document stores.
#pragma once

#include <array>
#include <cstdint>
#include <cstdio>
#include <string>
#include <string_view>

namespace hc::exchange {

// The longest name an imported body or part keeps, in characters (Unicode code points).
inline constexpr std::size_t kMostNameChars = 200;

// Valid UTF-8 without control characters, at most kMostNameChars code points, no space at either end. Bytes that are no valid UTF-8 are
// dropped (names of old files are often Latin-1; such a letter is lost rather than shown as garbage).
inline std::string cleanName(std::string_view raw) {
    std::string out;
    std::size_t chars = 0;
    for (std::size_t i = 0; i < raw.size() && chars < kMostNameChars;) {
        const auto c = static_cast<unsigned char>(raw[i]);
        std::size_t len = c < 0x80 ? 1 : (c >> 5) == 0x6 ? 2 : (c >> 4) == 0xE ? 3 : (c >> 3) == 0x1E ? 4 : 0;
        bool ok = len > 0 && i + len <= raw.size();
        for (std::size_t k = 1; ok && k < len; ++k) ok = (static_cast<unsigned char>(raw[i + k]) & 0xC0) == 0x80;
        if (!ok) {
            ++i;
            continue;
        }
        if (len == 1 && (c < 0x20 || c == 0x7F)) {
            // A tab or a line break inside a name reads as a space.
            if (c == '\t' || c == '\n' || c == '\r') out.push_back(' ');
        } else if (!(len == 2 && c == 0xC2 && static_cast<unsigned char>(raw[i + 1]) < 0xA0)) {  // C1 control characters
            out.append(raw.substr(i, len));
        }
        i += len;
        ++chars;
    }
    const std::size_t first = out.find_first_not_of(' ');
    if (first == std::string::npos) return {};
    const std::size_t last = out.find_last_not_of(' ');
    return out.substr(first, last - first + 1);
}

inline std::string colorText(const std::array<std::uint8_t, 3>& rgb) {
    char buf[8];
    std::snprintf(buf, sizeof buf, "#%02x%02x%02x", rgb[0], rgb[1], rgb[2]);
    return buf;
}

} // namespace hc::exchange
