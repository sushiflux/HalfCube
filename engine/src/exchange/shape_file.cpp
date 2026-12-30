// The shape file of a cadImport step and the commands cad.read and shape.load (the store of the loaded files: shape_store.cpp).
//
// Layout of a shape file (all numbers little-endian):
//   8 bytes  "HCSHAPE1"
//   u32      layout version (1)
//   u32      number of bodies
//   ...      one compound of exactly those bodies in OCCT's binary BRep format (BinTools, current version, no triangles)
// The header lets a file that is no shape file be refused before the kernel's reader sees it, and tells how many bodies a step must list.
#include "exchange/cad_import.hpp"

#include "exchange/fault_guard.hpp"
#include "exchange/shape_bytes.hpp"
#include "file/checksum.hpp"
#include "model/payload.hpp"

#include <BRep_Builder.hxx>
#include <BinTools.hxx>
#include <Standard_Failure.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Iterator.hxx>

#include <algorithm>
#include <chrono>
#include <cstring>
#include <sstream>
#include <streambuf>
#include <tuple>
#include <utility>

namespace hc::exchange {

namespace {

constexpr char kMagic[8] = {'H', 'C', 'S', 'H', 'A', 'P', 'E', '1'};
constexpr std::uint32_t kLayout = 1;
constexpr std::size_t kHeaderBytes = 16;

void put32(std::string& out, std::uint32_t v) {
    for (int i = 0; i < 4; ++i) out.push_back(static_cast<char>((v >> (8 * i)) & 0xFF));
}

std::uint32_t get32(std::span<const std::uint8_t> b, std::size_t at) {
    return static_cast<std::uint32_t>(b[at]) | (static_cast<std::uint32_t>(b[at + 1]) << 8) | (static_cast<std::uint32_t>(b[at + 2]) << 16) |
           (static_cast<std::uint32_t>(b[at + 3]) << 24);
}

class SpanBuf : public std::streambuf {
public:
    explicit SpanBuf(std::span<const std::uint8_t> bytes) {
        char* begin = const_cast<char*>(reinterpret_cast<const char*>(bytes.data()));
        setg(begin, begin, begin + bytes.size());
    }

protected:
    pos_type seekoff(off_type off, std::ios_base::seekdir dir, std::ios_base::openmode which) override {
        if (!(which & std::ios_base::in)) return pos_type(off_type(-1));
        char* base = eback();
        char* at = dir == std::ios_base::beg ? base + off : dir == std::ios_base::cur ? gptr() + off : egptr() + off;
        if (at < base || at > egptr()) return pos_type(off_type(-1));
        setg(base, at, egptr());
        return pos_type(at - base);
    }
    pos_type seekpos(pos_type pos, std::ios_base::openmode which) override { return seekoff(off_type(pos), std::ios_base::beg, which); }
};

void checkShapeBytes(std::uint64_t bytes) {
    if (bytes > protocol::kMaxShapeBytes)
        throw EngineError(protocol::err::kLimitExceeded, "The shape file has " + std::to_string(bytes) + " bytes; at most " + std::to_string(protocol::kMaxShapeBytes) + " are allowed.")
            .withLimit(LimitInfo("shapeBytes", static_cast<double>(bytes), protocol::kMaxShapeBytes));
}

} // namespace

std::vector<std::uint8_t> writeShapeFile(const std::vector<TopoDS_Shape>& bodies) {
    BRep_Builder builder;
    TopoDS_Compound compound;
    builder.MakeCompound(compound);
    for (const TopoDS_Shape& b : bodies) builder.Add(compound, b);
    std::ostringstream stream(std::ios::binary);
    stream.write(kMagic, sizeof kMagic);
    std::string head;
    put32(head, kLayout);
    put32(head, static_cast<std::uint32_t>(bodies.size()));
    stream.write(head.data(), static_cast<std::streamsize>(head.size()));
    try {
        BinTools::Write(compound, stream, false, false, BinTools_FormatVersion_CURRENT);
    } catch (const Standard_Failure&) {
        throw EngineError(protocol::err::kInternal, "The shapes of the file could not be written as a shape file.", describeCurrentException());
    }
    const std::string s = stream.str();
    checkShapeBytes(s.size());
    return std::vector<std::uint8_t>(s.begin(), s.end());
}

std::vector<TopoDS_Shape> readShapeFile(std::span<const std::uint8_t> bytes) {
    checkShapeBytes(bytes.size());
    if (bytes.size() < kHeaderBytes || std::memcmp(bytes.data(), kMagic, sizeof kMagic) != 0)
        cadUnreadable("syntax", "The bytes are no shape file of this program (the header is missing).");
    const std::uint32_t layout = get32(bytes, 8);
    if (layout != kLayout) cadUnreadable("syntax", "The shape file has the layout version " + std::to_string(layout) + "; this engine reads version 1.");
    const std::uint32_t count = get32(bytes, 12);
    if (count == 0) cadUnreadable("empty", "The shape file holds no body.");
    if (count > protocol::kMaxImportBodies)
        throw EngineError(protocol::err::kLimitExceeded, "The shape file says it holds " + std::to_string(count) + " bodies; at most " +
                                                             std::to_string(protocol::kMaxImportBodies) + " are allowed.")
            .withLimit(LimitInfo("importBodies", count, protocol::kMaxImportBodies));
    TopoDS_Shape compound;
    try {
        bool fits = false;
        const bool read = runGuarded([&] {
            fits = shapeListsFit(bytes.subspan(kHeaderBytes));
            if (!fits) return;
            SpanBuf buffer(bytes.subspan(kHeaderBytes));
            std::istream stream(&buffer);
            BinTools::Read(compound, stream);
        });
        if (!read)
            cadUnreadable("syntax", "The shape file is damaged: the kernel's reader failed on its content. The engine starts anew after this answer.",
                          "memory fault in the kernel while reading the shape file");
        if (!fits) cadUnreadable("syntax", "The shape file is damaged: a list of its shapes is longer than the file.");
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        cadUnreadable("syntax", "The shape file is damaged: the kernel could not read its shapes.", describeCurrentException());
    } catch (const std::exception&) {
        cadUnreadable("syntax", "The shape file is damaged: the kernel could not read its shapes.", describeCurrentException());
    }
    if (compound.IsNull() || compound.ShapeType() != TopAbs_COMPOUND) cadUnreadable("syntax", "The shape file is damaged: it holds no compound of bodies.");
    std::vector<TopoDS_Shape> bodies;
    for (TopoDS_Iterator it(compound, true, true); it.More(); it.Next()) {
        if (it.Value().ShapeType() != TopAbs_SOLID) cadUnreadable("syntax", "The shape file is damaged: one of its bodies is no solid.");
        bodies.push_back(it.Value());
    }
    if (bodies.size() != count)
        cadUnreadable("syntax", "The shape file is damaged: its header names " + std::to_string(count) + " bodies, its shapes are " + std::to_string(bodies.size()) + ".");
    return bodies;
}

// ------------------------------------------------------------------------------------------------ the commands

model::Answer<protocol::CadReadResult> readCadCommand(std::span<const std::uint8_t> file, ShapeStore& store, const CancelCheck& cancelled, bool places) {
    const auto t0 = std::chrono::steady_clock::now();
    ImportedCad imported = readCad(file, cancelled, places);
    model::Answer<protocol::CadReadResult> answer;
    model::PayloadWriter payload;
    answer.message = std::move(imported.facts);
    const auto keep = [&](std::vector<TopoDS_Shape> bodies) {
        throwIfCancelled(cancelled, "Writing the shape file");
        const std::vector<std::uint8_t> shapeFile = writeShapeFile(bodies);
        const std::string checksum = file::sha256Hex(shapeFile);
        auto kept = std::make_shared<ShapeFile>();
        kept->bodies = std::move(bodies);
        kept->bytes = shapeFile.size();
        store.put(checksum, std::move(kept));
        return std::pair(checksum, payload.add(shapeFile));
    };
    if (imported.spaces.empty()) {
        std::tie(answer.message.checksum, answer.message.file) = keep(std::move(imported.bodies));
    } else {
        std::vector<protocol::ImportedSpace> spaces;
        auto next = imported.bodies.begin();
        for (const ImportedCad::Space& space : imported.spaces) {
            const auto end = next + static_cast<std::ptrdiff_t>(space.bodies);
            auto [checksum, bytes] = keep({next, end});
            spaces.push_back({space.component, std::move(checksum), bytes, static_cast<std::int64_t>(space.bodies)});
            next = end;
        }
        answer.message.checksum = spaces.front().checksum;
        answer.message.file = spaces.front().file;
        answer.message.spaces = std::move(spaces);
    }
    answer.message.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    answer.payload = payload.bytes();
    return answer;
}

protocol::ShapeLoadResult loadShapeCommand(const protocol::ShapeLoadCommand& command, std::span<const std::uint8_t> file, ShapeStore& store,
                                           const CancelCheck& cancelled) {
    const auto t0 = std::chrono::steady_clock::now();
    throwIfCancelled(cancelled, "Reading the shape file");
    checkShapeBytes(file.size());
    const std::string checksum = file::sha256Hex(file);
    if (command.checksum && *command.checksum != checksum)
        cadUnreadable("checksum", "The bytes of the shape file do not belong to the checksum " + command.checksum->substr(0, 64) + "; theirs is " + checksum + ".");
    std::shared_ptr<const ShapeFile> kept = store.find(checksum);
    if (!kept) {
        auto read = std::make_shared<ShapeFile>();
        read->bodies = readShapeFile(file);
        read->bytes = file.size();
        kept = std::move(read);
    }
    store.put(checksum, kept);
    protocol::ShapeLoadResult out;
    out.checksum = checksum;
    out.bodyCount = static_cast<std::int64_t>(kept->bodies.size());
    out.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    return out;
}

} // namespace hc::exchange
