// What the mesh file readers share: the mesh they fill, the words of a text file, and the errors they end with.
#pragma once

#include "core/errors.hpp"
#include "mesh/mesh_data.hpp"
#include "mesh/mesh_reader.hpp"

#include <cstddef>
#include <cstdint>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace hc::mesh {

// EngineError(mesh_unreadable) with one of the reasons of the protocol: checksum, truncated, syntax, notFinite, badIndex, empty.
[[noreturn]] void unreadable(const char* reason, const std::string& message);
// EngineError(limit_exceeded, meshTriangles).
[[noreturn]] void tooManyTriangles(std::uint64_t count, const ReadLimits& limits);

// Words of a file in messages: at most 40 characters, everything but printable ASCII replaced by '?'.
std::string shown(std::string_view word);

// A number as mesh files write it ("1", "+2.5", "-3e-4"), independent of the language of the system. where: the place for messages
// ("line 12"). Anything else is reason syntax, "nan", "inf" and numbers no double can hold are notFinite.
double readNumber(std::string_view word, const std::string& where);

// The file while it is being read, for messages of a cancelled command.
inline constexpr const char* kReading = "Reading the mesh file";

// Collects triangles and joins their corners: a point at exactly the place of an earlier one is that point.
class MeshBuilder {
public:
    MeshBuilder();

    void reserveTriangles(std::size_t count) { mesh_.triangles.reserve(count); }
    // The number of the point. The coordinates must be finite.
    std::uint32_t point(Point p);
    void triangle(const Triangle& t) { mesh_.triangles.push_back(t); }
    std::size_t triangles() const { return mesh_.triangles.size(); }

    // The finished mesh, with its closed flag. A mesh without a triangle that has an area is reason empty.
    TriangleMesh finish(const CancelCheck& cancelled);

private:
    std::size_t slotOf(const Point& p) const;
    void grow();

    TriangleMesh mesh_;
    std::uint64_t seed_;
    // Open addressing: 0 is free, otherwise the number of the point plus 1. Its size is a power of two, at most half of it is used.
    std::vector<std::uint32_t> slots_;
};

// One reader per format, each in its own source file.
TriangleMesh readStl(std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled);
TriangleMesh readObj(std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled);
// 3MF: a mesh with parts (TriangleMesh::parts), one per build item, in mm, and the objects of the items that are put together from several
// (TriangleMesh::pieces); the unit the model named is in TriangleMesh::sourceUnit.
TriangleMesh read3mf(std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled);

// Bytes as text, without a UTF-8 byte order mark at the start.
std::string_view textOf(std::span<const std::uint8_t> file);

inline bool isBlank(char c) { return c == ' ' || c == '\t' || c == '\v' || c == '\f'; }
inline bool isLineEnd(char c) { return c == '\n' || c == '\r'; }

} // namespace hc::mesh
