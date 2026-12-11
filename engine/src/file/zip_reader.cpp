#include "file/zip_reader.hpp"

#include "file/file_errors.hpp"
#include "file/zip_writer.hpp"

#include <boost/beast/zlib/inflate_stream.hpp>

#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <unordered_set>

namespace hc::file {

namespace zlib = boost::beast::zlib;

namespace {

constexpr std::uint32_t kLocalSignature = 0x04034B50u;
constexpr std::uint32_t kCentralSignature = 0x02014B50u;
constexpr std::uint32_t kEndSignature = 0x06054B50u;
constexpr std::uint32_t kZip64LocatorSignature = 0x07064B50u;
constexpr std::uint32_t kDescriptorSignature = 0x08074B50u;
constexpr std::size_t kEndBytes = 22;
constexpr std::size_t kCentralBytes = 46;
constexpr std::size_t kLocalBytes = 30;
constexpr std::size_t kMaxCommentBytes = 0xFFFF;

constexpr std::uint16_t kFlagEncrypted = 0x0001;
constexpr std::uint16_t kFlagDescriptor = 0x0008;
constexpr std::uint16_t kFlagPatched = 0x0020;
constexpr std::uint16_t kFlagStrongEncryption = 0x0040;
constexpr std::uint16_t kFlagMaskedDirectory = 0x2000;

constexpr std::uint16_t kExtraZip64 = 0x0001;
constexpr std::uint16_t kExtraAes = 0x9901;

std::uint16_t get16(std::span<const std::uint8_t> b, std::size_t at) {
    return static_cast<std::uint16_t>(b[at] | (b[at + 1] << 8));
}

std::uint32_t get32(std::span<const std::uint8_t> b, std::size_t at) {
    return static_cast<std::uint32_t>(b[at]) | (static_cast<std::uint32_t>(b[at + 1]) << 8) |
           (static_cast<std::uint32_t>(b[at + 2]) << 16) | (static_cast<std::uint32_t>(b[at + 3]) << 24);
}

// The name for a message: printable ASCII as is, every other byte as \xNN, so a hostile name cannot garble the text.
std::string shown(std::string_view name) {
    std::string s = "\"";
    for (const char ch : name) {
        const auto c = static_cast<unsigned char>(ch);
        if (c >= 0x20 && c < 0x7F && c != '"' && c != '\\') {
            s += ch;
        } else {
            char buf[8];
            std::snprintf(buf, sizeof buf, "\\x%02X", c);
            s += buf;
        }
    }
    return s + "\"";
}

std::string lowerAscii(std::string_view s) {
    std::string out(s);
    for (char& c : out)
        if (c >= 'A' && c <= 'Z') c = static_cast<char>(c - 'A' + 'a');
    return out;
}

// Walks the extra field records (id, size, data); ZIP64 and AES records are refused, a malformed list is damage.
void checkExtra(std::span<const std::uint8_t> extra, const std::string& entry, const char* where) {
    std::size_t at = 0;
    while (at < extra.size()) {
        if (extra.size() - at < 4) throwDamaged("The extra field of entry " + entry + " in the " + where + " is cut off.");
        const std::uint16_t id = get16(extra, at);
        const std::uint16_t size = get16(extra, at + 2);
        if (extra.size() - at - 4 < size) throwDamaged("The extra field of entry " + entry + " in the " + where + " is cut off.");
        if (id == kExtraZip64) throwRefused("Entry " + entry + " uses ZIP64 (" + where + "); project files never need it.");
        if (id == kExtraAes) throwRefused("Entry " + entry + " is encrypted (AES); project files are never encrypted.");
        at += 4u + size;
    }
}

struct Span {
    std::size_t begin = 0;
    std::size_t end = 0;
    std::size_t index = 0;
};

} // namespace

void checkEntryName(std::string_view name) {
    if (name.size() > protocol::kMaxEntryNameBytes)
        throwLimit("entryNameBytes", static_cast<double>(name.size()), protocol::kMaxEntryNameBytes,
                   "An entry name in the container is " + std::to_string(name.size()) + " bytes long; at most " +
                       std::to_string(protocol::kMaxEntryNameBytes) + " are allowed.");
    if (name.empty()) throwRefused("The container has an entry with an empty name.");
    const std::string label = shown(name);
    // UTF-8 per RFC 3629: no overlong forms, no surrogates, nothing above U+10FFFF. Code points below U+0020,
    // U+007F and the C1 controls U+0080..U+009F are refused as control characters.
    std::size_t i = 0;
    while (i < name.size()) {
        const auto c = static_cast<unsigned char>(name[i]);
        std::uint32_t cp = 0;
        std::size_t extra = 0;
        if (c < 0x80) {
            cp = c;
        } else if (c >= 0xC2 && c <= 0xDF) {
            cp = c & 0x1Fu;
            extra = 1;
        } else if (c >= 0xE0 && c <= 0xEF) {
            cp = c & 0x0Fu;
            extra = 2;
        } else if (c >= 0xF0 && c <= 0xF4) {
            cp = c & 0x07u;
            extra = 3;
        } else {
            throwRefused("The entry name " + label + " is not valid UTF-8.");
        }
        if (name.size() - i - 1 < extra) throwRefused("The entry name " + label + " is not valid UTF-8.");
        for (std::size_t k = 1; k <= extra; ++k) {
            const auto cc = static_cast<unsigned char>(name[i + k]);
            if ((cc & 0xC0u) != 0x80u) throwRefused("The entry name " + label + " is not valid UTF-8.");
            cp = (cp << 6) | (cc & 0x3Fu);
        }
        if ((extra == 2 && (cp < 0x800 || (cp >= 0xD800 && cp <= 0xDFFF))) || (extra == 3 && (cp < 0x10000 || cp > 0x10FFFF)))
            throwRefused("The entry name " + label + " is not valid UTF-8.");
        if (cp < 0x20 || cp == 0x7F || (cp >= 0x80 && cp <= 0x9F)) throwRefused("The entry name " + label + " contains a control character.");
        if (cp == '\\') throwRefused("The entry name " + label + " contains a backslash; ZIP names use forward slashes.");
        if (cp == ':') throwRefused("The entry name " + label + " contains a colon (drive letter or alternate data stream).");
        i += extra + 1;
    }
    if (name.front() == '/') throwRefused("The entry name " + label + " is an absolute path.");
    // Segments between slashes; a single trailing slash marks a folder entry.
    const std::string_view body = name.back() == '/' ? name.substr(0, name.size() - 1) : name;
    std::size_t start = 0;
    for (;;) {
        const std::size_t slash = body.find('/', start);
        const std::string_view segment = body.substr(start, slash == std::string_view::npos ? std::string_view::npos : slash - start);
        if (segment.empty()) throwRefused("The entry name " + label + " has an empty path segment.");
        if (segment == "." || segment == "..") throwRefused("The entry name " + label + " contains a \".\" or \"..\" segment (a path outside the container).");
        if (slash == std::string_view::npos) break;
        start = slash + 1;
    }
}

ZipReader::ZipReader(std::span<const std::uint8_t> bytes) : bytes_(bytes) {
    const std::size_t size = bytes.size();
    if (size > protocol::kMaxProjectFileBytes)
        throwLimit("fileBytes", static_cast<double>(size), protocol::kMaxProjectFileBytes,
                   "The file is " + std::to_string(size) + " bytes long; project files may have at most " +
                       std::to_string(protocol::kMaxProjectFileBytes) + " bytes.");

    // The end record sits in the last 22 bytes plus at most 65535 bytes of comment; nothing further back is searched.
    // The comment length must reach exactly to the end of the file.
    std::size_t endAt = SIZE_MAX;
    if (size >= kEndBytes) {
        const std::size_t lowest = size - kEndBytes > kMaxCommentBytes ? size - kEndBytes - kMaxCommentBytes : 0;
        for (std::size_t at = size - kEndBytes + 1; at-- > lowest;) {
            if (get32(bytes, at) == kEndSignature && at + kEndBytes + get16(bytes, at + 20) == size) {
                endAt = at;
                break;
            }
        }
    }
    if (endAt == SIZE_MAX) {
        if (size >= 4 && get32(bytes, 0) == kLocalSignature)
            throwDamaged("The file starts like a ZIP container but has no end record: it is truncated or damaged.");
        throwNotAProjectFile("The file is not a ZIP container (no end record found).");
    }
    if (endAt >= 20 && get32(bytes, endAt - 20) == kZip64LocatorSignature)
        throwRefused("The container is a ZIP64 archive; project files never need ZIP64.");

    const std::uint16_t disk = get16(bytes, endAt + 4);
    const std::uint16_t directoryDisk = get16(bytes, endAt + 6);
    const std::uint16_t entriesHere = get16(bytes, endAt + 8);
    const std::uint16_t entryCount = get16(bytes, endAt + 10);
    const std::uint32_t directorySize = get32(bytes, endAt + 12);
    const std::uint32_t directoryOffset = get32(bytes, endAt + 16);
    if (entryCount == 0xFFFF || directorySize == 0xFFFFFFFFu || directoryOffset == 0xFFFFFFFFu)
        throwRefused("The container's end record carries ZIP64 markers; project files never need ZIP64.");
    if (disk != 0 || directoryDisk != 0 || entriesHere != entryCount)
        throwRefused("The container is split over several volumes (disks); project files are one single file.");
    if (entryCount > protocol::kMaxProjectEntries)
        throwLimit("entries", entryCount, protocol::kMaxProjectEntries,
                   "The container has " + std::to_string(entryCount) + " entries; project files may have at most " +
                       std::to_string(protocol::kMaxProjectEntries) + ".");
    if (static_cast<std::uint64_t>(directoryOffset) + directorySize != endAt)
        throwDamaged("The central directory of the container does not end where its end record begins: the file is truncated or damaged.");

    entries_.reserve(entryCount);
    std::unordered_set<std::string> folded;
    std::vector<Span> spans;
    spans.reserve(entryCount);
    std::uint64_t unpackedTotal = 0;
    std::size_t at = directoryOffset;
    for (std::uint32_t n = 0; n < entryCount; ++n) {
        if (endAt - at < kCentralBytes || get32(bytes, at) != kCentralSignature)
            throwDamaged("Central directory record " + std::to_string(n + 1) + " of " + std::to_string(entryCount) + " is missing or damaged.");
        const std::uint16_t madeBy = get16(bytes, at + 4);
        ZipEntry e;
        e.flags = get16(bytes, at + 8);
        e.method = get16(bytes, at + 10);
        e.crc = get32(bytes, at + 16);
        e.packedSize = get32(bytes, at + 20);
        e.size = get32(bytes, at + 24);
        const std::uint16_t nameBytes = get16(bytes, at + 28);
        const std::uint16_t extraBytes = get16(bytes, at + 30);
        const std::uint16_t commentBytes = get16(bytes, at + 32);
        const std::uint16_t startDisk = get16(bytes, at + 34);
        const std::uint32_t external = get32(bytes, at + 38);
        const std::uint32_t localOffset = get32(bytes, at + 42);
        const std::size_t recordBytes = kCentralBytes + nameBytes + extraBytes + commentBytes;
        if (endAt - at < recordBytes)
            throwDamaged("Central directory record " + std::to_string(n + 1) + " runs past the end of the directory.");
        e.name.assign(reinterpret_cast<const char*>(bytes.data() + at + kCentralBytes), nameBytes);
        checkEntryName(e.name);
        const std::string label = shown(e.name);

        if (e.flags & (kFlagEncrypted | kFlagStrongEncryption | kFlagMaskedDirectory))
            throwRefused("Entry " + label + " is encrypted; project files are never encrypted.");
        if (e.flags & kFlagPatched) throwRefused("Entry " + label + " is stored as patch data, which this reader does not read.");
        if (e.method != static_cast<std::uint16_t>(ZipMethod::Stored) && e.method != static_cast<std::uint16_t>(ZipMethod::Deflate))
            throwRefused("Entry " + label + " uses compression method " + std::to_string(e.method) + "; only stored (0) and deflate (8) are read.");
        if (e.packedSize == 0xFFFFFFFFu || e.size == 0xFFFFFFFFu || localOffset == 0xFFFFFFFFu || startDisk == 0xFFFF)
            throwRefused("Entry " + label + " carries ZIP64 markers; project files never need ZIP64.");
        if (startDisk != 0) throwRefused("Entry " + label + " lies on another volume (disk); project files are one single file.");
        checkExtra(bytes.subspan(at + kCentralBytes + nameBytes, extraBytes), label, "central directory");
        // Made by Unix (host 3): the upper 16 bits are the file mode; only regular files and folders are read.
        if ((madeBy >> 8) == 3) {
            const std::uint32_t type = (external >> 16) & 0xF000u;
            if (type != 0 && type != 0x8000u && type != 0x4000u)
                throwRefused("Entry " + label + " is not a plain file (for example a symbolic link).");
        }
        e.directory = e.name.back() == '/';
        if (e.directory && (e.size != 0 || e.packedSize > 2))
            throwRefused("Entry " + label + " is a folder entry that holds data.");
        if (e.method == static_cast<std::uint16_t>(ZipMethod::Stored) && e.packedSize != e.size)
            throwDamaged("Entry " + label + " is stored uncompressed, but its packed size " + std::to_string(e.packedSize) +
                         " differs from its size " + std::to_string(e.size) + ".");
        if (e.method == static_cast<std::uint16_t>(ZipMethod::Deflate) && e.size > 0) {
            if (e.packedSize == 0) throwDamaged("Entry " + label + " claims " + std::to_string(e.size) + " bytes from no packed data.");
            if (static_cast<std::uint64_t>(e.size) > static_cast<std::uint64_t>(e.packedSize) * protocol::kMaxCompressionRatio)
                throwLimit("compressionRatio", static_cast<double>(e.size) / static_cast<double>(e.packedSize), protocol::kMaxCompressionRatio,
                           "Entry " + label + " unpacks " + std::to_string(e.packedSize) + " bytes to " + std::to_string(e.size) +
                               " bytes, a ratio above " + std::to_string(protocol::kMaxCompressionRatio) + " (treated as a decompression bomb).");
        }
        unpackedTotal += e.size;
        if (unpackedTotal > protocol::kMaxUnpackedBytes)
            throwLimit("unpackedBytes", static_cast<double>(unpackedTotal), protocol::kMaxUnpackedBytes,
                       "The entries of the container unpack to more than " + std::to_string(protocol::kMaxUnpackedBytes) + " bytes.");
        if (!folded.insert(lowerAscii(e.name)).second)
            throwRefused("The container has the entry name " + label + " twice (letter case ignored).");

        // The local header must repeat what the central directory says.
        if (localOffset >= directoryOffset || directoryOffset - localOffset < kLocalBytes || get32(bytes, localOffset) != kLocalSignature)
            throwDamaged("The local header of entry " + label + " is missing or damaged.");
        const std::uint16_t localFlags = get16(bytes, localOffset + 6);
        const std::uint16_t localMethod = get16(bytes, localOffset + 8);
        const std::uint32_t localCrc = get32(bytes, localOffset + 14);
        const std::uint32_t localPacked = get32(bytes, localOffset + 18);
        const std::uint32_t localSize = get32(bytes, localOffset + 22);
        const std::uint16_t localNameBytes = get16(bytes, localOffset + 26);
        const std::uint16_t localExtraBytes = get16(bytes, localOffset + 28);
        const std::size_t dataOffset = static_cast<std::size_t>(localOffset) + kLocalBytes + localNameBytes + localExtraBytes;
        if (dataOffset > directoryOffset) throwDamaged("The local header of entry " + label + " runs into the central directory.");
        if (localFlags != e.flags || localMethod != e.method)
            throwDamaged("The local header of entry " + label + " names other flags or another compression method than the central directory.");
        if (localNameBytes != nameBytes || std::memcmp(e.name.data(), bytes.data() + localOffset + kLocalBytes, nameBytes) != 0)
            throwDamaged("The local header of entry " + label + " names another entry than the central directory.");
        if (localPacked == 0xFFFFFFFFu || localSize == 0xFFFFFFFFu)
            throwRefused("Entry " + label + " carries ZIP64 markers in its local header; project files never need ZIP64.");
        checkExtra(bytes.subspan(localOffset + kLocalBytes + localNameBytes, localExtraBytes), label, "local header");
        const bool descriptor = (e.flags & kFlagDescriptor) != 0;
        const auto agrees = [&](std::uint32_t local, std::uint32_t central) { return local == central || (descriptor && local == 0); };
        if (!agrees(localCrc, e.crc) || !agrees(localPacked, e.packedSize) || !agrees(localSize, e.size))
            throwDamaged("The local header of entry " + label + " names another checksum or size than the central directory.");
        if (directoryOffset - dataOffset < e.packedSize) throwDamaged("The data of entry " + label + " is cut off.");
        std::size_t end = dataOffset + e.packedSize;
        if (descriptor) {
            // Data descriptor after the data: optional signature, then CRC-32, packed size, size.
            std::size_t d = end;
            if (directoryOffset - d >= 4 && get32(bytes, d) == kDescriptorSignature) d += 4;
            if (directoryOffset - d < 12) throwDamaged("The data descriptor of entry " + label + " is cut off.");
            if (get32(bytes, d) != e.crc || get32(bytes, d + 4) != e.packedSize || get32(bytes, d + 8) != e.size)
                throwDamaged("The data descriptor of entry " + label + " names another checksum or size than the central directory.");
            end = d + 12;
        }
        e.dataOffset = dataOffset;
        spans.push_back(Span{localOffset, end, entries_.size()});
        entries_.push_back(std::move(e));
        at += recordBytes;
    }
    if (at != endAt) throwDamaged("The central directory of the container holds more data than its records.");

    // Two entries sharing bytes is a known way to build decompression bombs; a real writer never does it.
    std::sort(spans.begin(), spans.end(), [](const Span& a, const Span& b) { return a.begin < b.begin; });
    for (std::size_t i = 1; i < spans.size(); ++i)
        if (spans[i].begin < spans[i - 1].end)
            throwRefused("The entries " + shown(entries_[spans[i - 1].index].name) + " and " + shown(entries_[spans[i].index].name) + " overlap in the file.");
}

const ZipEntry* ZipReader::find(std::string_view name) const {
    for (const ZipEntry& e : entries_)
        if (e.name == name) return &e;
    return nullptr;
}

std::vector<std::uint8_t> ZipReader::extract(const ZipEntry& entry) const {
    const std::string label = shown(entry.name);
    const std::span<const std::uint8_t> packed = bytes_.subspan(entry.dataOffset, entry.packedSize);
    std::vector<std::uint8_t> out;
    if (entry.method == static_cast<std::uint16_t>(ZipMethod::Stored)) {
        out.assign(packed.begin(), packed.end());
    } else {
        // Inflate into a buffer of exactly the declared size: a stream that wants to write more stops there.
        out.resize(entry.size);
        std::uint8_t none = 0;
        zlib::inflate_stream stream;
        stream.reset(15);
        zlib::z_params zs{};
        zs.next_in = packed.data();
        zs.avail_in = packed.size();
        zs.next_out = out.empty() ? &none : out.data();
        zs.avail_out = out.size();
        // Beast decodes a literal or length code only once it holds as many bits as its first table looks at (up to 15),
        // where the code itself can be shorter. If the last code of the stream (the end of its last block) and the
        // padding after it are shorter than that, the stream stops at the end of complete data as if it wanted more.
        // It then gets a few zero bytes after the data; whether it really ended inside the data is checked below from
        // the bits it took but left unused.
        static constexpr std::array<std::uint8_t, 4> kAfterData{};
        bool padded = false;
        bool finished = false;
        // With all input and all output space given at once every call either finishes or stops because one side
        // ran out; a few rounds are always enough.
        for (int round = 0; round < 8 && !finished; ++round) {
            boost::beast::error_code ec;
            stream.write(zs, zlib::Flush::sync, ec);
            if (ec == zlib::error::end_of_stream) {
                finished = true;
            } else if (ec == zlib::error::need_buffers) {
                if (zs.avail_in == 0 && !padded) {
                    zs.next_in = kAfterData.data();
                    zs.avail_in = kAfterData.size();
                    padded = true;
                    continue;
                }
                if (zs.avail_out == 0) throwDamaged("Entry " + label + " unpacks to more than its declared " + std::to_string(entry.size) + " bytes.");
                throwDamaged("The packed data of entry " + label + " ends before the deflate stream does.");
            } else if (ec) {
                throwDamaged("The packed data of entry " + label + " is not valid deflate data.", ec.message());
            }
        }
        if (!finished) throwDamaged("The packed data of entry " + label + " could not be unpacked.");
        if (zs.total_out != entry.size)
            throwDamaged("Entry " + label + " unpacks to " + std::to_string(zs.total_out) + " bytes instead of its declared " + std::to_string(entry.size) + ".");
        // At the end of the stream `data_type` holds the number of bits taken from the input but not used (whole bytes,
        // fewer than 64) plus 64 for the last block: the stream used exactly the bytes taken minus those.
        const std::size_t used = zs.total_in - static_cast<std::size_t>(zs.data_type % 64) / 8;
        if (used > packed.size()) throwDamaged("The packed data of entry " + label + " ends before the deflate stream does.");
        if (used < packed.size()) throwDamaged("The packed data of entry " + label + " continues after the end of its deflate stream.");
    }
    if (crc32(out) != entry.crc) throwDamaged("The checksum (CRC-32) of entry " + label + " does not match: its data is damaged.");
    return out;
}

} // namespace hc::file
