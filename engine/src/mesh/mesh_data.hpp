// Triangle meshes that come from a file instead of the kernel: the data of one mesh, and the meshes the engine keeps. A mesh file is
// sent once (mesh.load) and kept under the checksum of its bytes; the meshImport steps name that checksum, so no model.sync carries it.
#pragma once

#include "generated/protocol.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace hc::mesh {

using Point = std::array<double, 3>;
using Triangle = std::array<std::uint32_t, 3>;

struct TriangleMesh;

// One part of a file that holds several objects (a build item of a 3MF file): its own triangles, already placed and in mm.
struct MeshPart {
    std::string name;                                   // may be empty
    std::optional<std::array<std::uint8_t, 3>> color;   // sRGB of its base material
    std::shared_ptr<const TriangleMesh> mesh;
};

// One object of such a file a body can be made of (MeshPiece of the protocol): which part it is for partAt, and the component it lies in.
struct MeshPiece {
    std::size_t part = 0;
    std::optional<std::int64_t> component;  // its place in TriangleMesh::components
};

struct TriangleMesh {
    std::vector<Point> points;        // each place once (points at exactly the same place are joined)
    std::vector<Triangle> triangles;  // indices into points, counter-clockwise seen from outside
    // Every edge is used by exactly two triangles, once in each direction: the mesh bounds a volume.
    bool closed = false;
    // Files with several objects (3MF): the parts, each with its own mesh; points and triangles above then stay empty, and the whole file is the
    // parts together (wholeOf). Empty for STL and OBJ.
    std::vector<MeshPart> parts;
    // Where a part is put together from several objects: those objects as parts of their own. They are no further triangles of the file but the ones of
    // `parts` again, each object apart, so nothing that adds up the parts counts them. A step names one by its place behind the parts (partAt), so the
    // numbers of the parts themselves are what they always were.
    std::vector<MeshPart> split;
    std::vector<MeshPiece> pieces;                         // every object once, in the order of the build; empty when no part is split
    std::vector<protocol::ImportedComponent> components;   // with pieces: the objects put together from others
    // 3MF: the unit its model named (micron, millimeter, centimeter, inch, foot, meter); the points are in mm already. Empty for STL and OBJ.
    std::string sourceUnit;

    std::size_t bytes() const;
    // What MeshImportFeature.part counts: the parts, then the split ones. partAt: part < partCount().
    std::size_t partCount() const { return parts.size() + split.size(); }
    const MeshPart& partAt(std::size_t part) const { return part < parts.size() ? parts[part] : split[part - parts.size()]; }
};

// The triangles of all parts in one mesh, in the order of the parts (points of different parts are not joined); the mesh itself when it has no parts.
std::shared_ptr<const TriangleMesh> wholeOf(const std::shared_ptr<const TriangleMesh>& mesh);

// The meshes the engine was given, by the SHA-256 of their file (64 lowercase hex characters), in the units and the place of the file.
// A mesh is never changed once it is here; steps and bodies share it. The same bytes read as another format are another mesh, so the
// format is part of the key.
//
// A mesh someone else holds (the cache entry of a step that shows it) stays. Of the others, the store keeps the youngest ones up to
// keepUnusedBytes, so a file that was tried out, or a step that was undone and comes back, needs no second reading, and a long session
// with many replaced files does not grow without end. A step that asks for a mesh that was dropped gets mesh_missing, and the
// application sends the file again.
class MeshStore {
public:
    static constexpr std::size_t kKeepUnusedBytes = std::size_t{256} * 1024 * 1024;

    explicit MeshStore(std::size_t keepUnusedBytes = kKeepUnusedBytes) : keepUnusedBytes_(keepUnusedBytes) {}

    // Null when the engine does not have the mesh.
    std::shared_ptr<const TriangleMesh> find(const std::string& checksum, const std::string& format) const;
    // Keeps the mesh, also when it alone is beyond the limit, and drops older ones nobody holds. A mesh that is here already only
    // becomes the youngest.
    void put(const std::string& checksum, const std::string& format, std::shared_ptr<const TriangleMesh> mesh);
    std::size_t size() const { return meshes_.size(); }

private:
    struct Entry {
        std::shared_ptr<const TriangleMesh> mesh;
        std::uint64_t age = 0;  // the higher, the younger
    };
    std::size_t keepUnusedBytes_;
    std::uint64_t lastAge_ = 0;
    std::map<std::pair<std::string, std::string>, Entry> meshes_;
};

} // namespace hc::mesh
