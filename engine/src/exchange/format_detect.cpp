// What kind of file some bytes are, from their content alone. Each test looks only at a few kilobytes and at the ZIP directory, so it costs
// nothing beside the reading that follows; the reader of the kind it finds checks everything else.
#include "exchange/cad_import.hpp"

#include "file/zip_reader.hpp"

#include <algorithm>
#include <cstring>
#include <string_view>

namespace hc::exchange {

namespace {

std::string_view textOf(std::span<const std::uint8_t> bytes, std::size_t most) {
    std::string_view s(reinterpret_cast<const char*>(bytes.data()), std::min(bytes.size(), most));
    if (s.starts_with("\xEF\xBB\xBF")) s.remove_prefix(3);
    return s;
}

std::string_view skipSpace(std::string_view s) {
    while (!s.empty() && (s.front() == ' ' || s.front() == '\t' || s.front() == '\r' || s.front() == '\n')) s.remove_prefix(1);
    return s;
}

std::uint32_t le32(std::span<const std::uint8_t> b, std::size_t at) {
    return static_cast<std::uint32_t>(b[at]) | (static_cast<std::uint32_t>(b[at + 1]) << 8) | (static_cast<std::uint32_t>(b[at + 2]) << 16) |
           (static_cast<std::uint32_t>(b[at + 3]) << 24);
}

bool isStep(std::span<const std::uint8_t> bytes) {
    // ISO 10303-21: the exchange structure starts with this keyword (comments before it are allowed by the 2016 edition).
    std::string_view s = skipSpace(textOf(bytes, 4096));
    while (s.starts_with("/*")) {
        const std::size_t end = s.find("*/");
        if (end == std::string_view::npos) return false;
        s = skipSpace(s.substr(end + 2));
    }
    return s.starts_with("ISO-10303-21;");
}

bool isIges(std::span<const std::uint8_t> bytes) {
    // IGES 5.3 section 2: 80-column records; column 73 holds the section letter (S start, G global; F or C flag a compressed or binary
    // file, which are not read), columns 74 to 80 the sequence number. The first record is in the start section (some files begin with G).
    const std::string_view s = textOf(bytes, 4096);
    const std::size_t lineEnd = s.find_first_of("\r\n");
    const std::string_view first = s.substr(0, lineEnd);
    if (first.size() < 80) return false;
    const char section = first[72];
    if (section != 'S' && section != 'G') return false;
    for (std::size_t i = 73; i < 80; ++i)
        if (first[i] != ' ' && (first[i] < '0' || first[i] > '9')) return false;
    return first[79] >= '0' && first[79] <= '9';
}

FileKind zipKind(std::span<const std::uint8_t> bytes) {
    try {
        const file::ZipReader zip(bytes);
        const auto& entries = zip.entries();
        if (!entries.empty() && entries.front().name == "manifest.json") return FileKind::Project;
        for (const file::ZipEntry& e : entries) {
            std::string lower = e.name;
            for (char& c : lower)
                if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
            if (lower.starts_with("3d/") && lower.ends_with(".model")) return FileKind::ThreeMf;
        }
        return FileKind::Zip;
    } catch (const EngineError&) {
        // A ZIP the reader refuses (or is no ZIP after all): the 3MF reader would refuse it the same way.
        return FileKind::Zip;
    }
}

bool isBinaryStl(std::span<const std::uint8_t> bytes) {
    // 80 bytes header, u32 triangle count, 50 bytes per triangle; the count has to match the length exactly.
    if (bytes.size() < 84) return false;
    const std::uint64_t count = le32(bytes, 80);
    return count > 0 && 84 + count * 50 == bytes.size();
}

bool isTextStl(std::span<const std::uint8_t> bytes) {
    const std::string_view s = skipSpace(textOf(bytes, 4096));
    return s.starts_with("solid") && s.find("facet") != std::string_view::npos;
}

bool isObj(std::span<const std::uint8_t> bytes) {
    // A vertex line "v x y z" near the start, and no byte that is no text.
    const std::string_view s = textOf(bytes, 4096);
    for (const char c : s)
        if (static_cast<unsigned char>(c) < 0x09 || (static_cast<unsigned char>(c) > 0x0D && static_cast<unsigned char>(c) < 0x20)) return false;
    std::size_t at = 0;
    while (at < s.size()) {
        std::size_t end = s.find('\n', at);
        if (end == std::string_view::npos) end = s.size();
        const std::string_view line = skipSpace(s.substr(at, end - at));
        if (line.starts_with("v ") || line.starts_with("v\t")) return true;
        at = end + 1;
    }
    return false;
}

} // namespace

FileKind detectKind(std::span<const std::uint8_t> bytes) {
    if (bytes.size() >= 4 && bytes[0] == 'P' && bytes[1] == 'K' && bytes[2] == 3 && bytes[3] == 4) return zipKind(bytes);
    if (isStep(bytes)) return FileKind::Step;
    if (isIges(bytes)) return FileKind::Iges;
    // Binary STL first: its 80-byte header may start with "solid" as well.
    if (isBinaryStl(bytes)) return FileKind::Stl;
    if (isTextStl(bytes)) return FileKind::Stl;
    if (isObj(bytes)) return FileKind::Obj;
    return FileKind::Unknown;
}

const char* nameOf(FileKind kind) {
    switch (kind) {
    case FileKind::Step: return "step";
    case FileKind::Iges: return "iges";
    case FileKind::ThreeMf: return "3mf";
    case FileKind::Stl: return "stl";
    case FileKind::Obj: return "obj";
    case FileKind::Project: return "hcube";
    case FileKind::Zip: return "zip";
    case FileKind::Unknown: break;
    }
    return "unknown";
}

} // namespace hc::exchange
