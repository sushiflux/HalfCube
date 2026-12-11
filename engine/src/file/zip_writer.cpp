#include "file/zip_writer.hpp"

#include "generated/protocol.hpp"

#include <boost/beast/zlib/deflate_stream.hpp>
#include <boost/crc.hpp>

#include <limits>
#include <stdexcept>

namespace hc::file {

namespace zlib = boost::beast::zlib;

namespace {

// Version 2.0 of the format (deflate), "made by" MS-DOS: attributes then mean DOS attributes, and 0 is a plain file.
constexpr std::uint16_t kVersion = 20;

void put16(std::vector<std::uint8_t>& out, std::uint16_t v) {
    out.push_back(static_cast<std::uint8_t>(v & 0xFFu));
    out.push_back(static_cast<std::uint8_t>(v >> 8));
}

void put32(std::vector<std::uint8_t>& out, std::uint32_t v) {
    for (int shift = 0; shift < 32; shift += 8) out.push_back(static_cast<std::uint8_t>((v >> shift) & 0xFFu));
}

void putBytes(std::vector<std::uint8_t>& out, std::span<const std::uint8_t> bytes) { out.insert(out.end(), bytes.begin(), bytes.end()); }

std::uint32_t to32(std::size_t n, const char* what) {
    if (n > std::numeric_limits<std::uint32_t>::max() - 1u)
        throw std::length_error(std::string("ZIP container: ") + what + " needs ZIP64, which this writer does not produce.");
    return static_cast<std::uint32_t>(n);
}

struct Written {
    ZipMethod method = ZipMethod::Stored;
    std::uint32_t crc = 0;
    std::uint32_t packedSize = 0;
    std::uint32_t size = 0;
    std::uint32_t localOffset = 0;
};

} // namespace

std::vector<std::uint8_t> deflateRaw(std::span<const std::uint8_t> data, int level) {
    zlib::deflate_stream stream;
    stream.reset(level, 15, 8, zlib::Strategy::normal);
    std::vector<std::uint8_t> out(stream.upper_bound(data.size()) + 16);
    zlib::z_params zs{};
    zs.next_in = data.data();
    zs.avail_in = data.size();
    zs.next_out = out.data();
    zs.avail_out = out.size();
    boost::beast::error_code ec;
    stream.write(zs, zlib::Flush::finish, ec);
    // Beast reports the finished stream as end_of_stream; the buffer from upper_bound always holds all of it.
    if (ec != zlib::error::end_of_stream || zs.avail_in != 0)
        throw std::runtime_error("deflate did not finish in one pass (" + ec.message() + ")");
    out.resize(zs.total_out);
    return out;
}

std::uint32_t crc32(std::span<const std::uint8_t> data) {
    boost::crc_32_type crc;
    crc.process_bytes(data.data(), data.size());
    return static_cast<std::uint32_t>(crc.checksum());
}

std::vector<std::uint8_t> writeZip(const std::vector<ZipInput>& entries) {
    if (entries.size() > 0xFFFFu) throw std::length_error("ZIP container: more than 65535 entries need ZIP64, which this writer does not produce.");
    std::vector<std::uint8_t> out;
    std::vector<Written> written;
    written.reserve(entries.size());

    for (const ZipInput& e : entries) {
        if (e.name.empty() || e.name.size() > 0xFFFFu) throw std::length_error("ZIP container: entry name length out of range.");
        Written w;
        w.method = e.method;
        w.crc = crc32(e.data);
        w.size = to32(e.data.size(), "an entry of 4 GiB or more");
        std::vector<std::uint8_t> packed;
        std::span<const std::uint8_t> body = e.data;
        if (e.method == ZipMethod::Deflate) {
            packed = deflateRaw(e.data, e.level);
            // The reader takes an entry beyond the allowed ratio for a decompression bomb; such data (long runs of one byte) is stored as it is.
            if (packed.size() >= e.data.size() || static_cast<std::uint64_t>(e.data.size()) > static_cast<std::uint64_t>(packed.size()) * protocol::kMaxCompressionRatio)
                w.method = ZipMethod::Stored;
            else
                body = packed;
        }
        w.packedSize = to32(body.size(), "an entry of 4 GiB or more");
        w.localOffset = to32(out.size(), "a container of 4 GiB or more");

        put32(out, 0x04034B50u);
        put16(out, kVersion);
        put16(out, 0);  // flags: no encryption, sizes in the header, ASCII name
        put16(out, static_cast<std::uint16_t>(w.method));
        put16(out, kZipFixedDosTime);
        put16(out, kZipFixedDosDate);
        put32(out, w.crc);
        put32(out, w.packedSize);
        put32(out, w.size);
        put16(out, static_cast<std::uint16_t>(e.name.size()));
        put16(out, 0);  // no extra field
        out.insert(out.end(), e.name.begin(), e.name.end());
        putBytes(out, body);
        written.push_back(w);
    }

    const std::uint32_t directoryOffset = to32(out.size(), "a container of 4 GiB or more");
    for (std::size_t i = 0; i < entries.size(); ++i) {
        const ZipInput& e = entries[i];
        const Written& w = written[i];
        put32(out, 0x02014B50u);
        put16(out, kVersion);  // made by: version 2.0, MS-DOS
        put16(out, kVersion);  // needed to extract
        put16(out, 0);
        put16(out, static_cast<std::uint16_t>(w.method));
        put16(out, kZipFixedDosTime);
        put16(out, kZipFixedDosDate);
        put32(out, w.crc);
        put32(out, w.packedSize);
        put32(out, w.size);
        put16(out, static_cast<std::uint16_t>(e.name.size()));
        put16(out, 0);  // extra field
        put16(out, 0);  // comment
        put16(out, 0);  // disk number
        put16(out, 0);  // internal attributes
        put32(out, 0);  // external attributes: plain file
        put32(out, w.localOffset);
        out.insert(out.end(), e.name.begin(), e.name.end());
    }
    const std::uint32_t directorySize = to32(out.size() - directoryOffset, "a container of 4 GiB or more");

    put32(out, 0x06054B50u);
    put16(out, 0);  // this disk
    put16(out, 0);  // disk with the central directory
    put16(out, static_cast<std::uint16_t>(entries.size()));
    put16(out, static_cast<std::uint16_t>(entries.size()));
    put32(out, directorySize);
    put32(out, directoryOffset);
    put16(out, 0);  // no comment
    to32(out.size(), "a container of 4 GiB or more");
    return out;
}

} // namespace hc::file
