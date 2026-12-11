// Triangle meshes that come from a file instead of the kernel: the data of one mesh, and the meshes the engine keeps. A mesh file is
// sent once (mesh.load) and kept under the checksum of its bytes; the meshImport steps name that checksum, so no model.sync carries it.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <map>
#include <memory>
#include <string>
#include <utility>
#include <vector>

namespace hc::mesh {

using Point = std::array<double, 3>;
using Triangle = std::array<std::uint32_t, 3>;

struct TriangleMesh {
    std::vector<Point> points;        // each place once (points at exactly the same place are joined)
    std::vector<Triangle> triangles;  // indices into points, counter-clockwise seen from outside
    // Every edge is used by exactly two triangles, once in each direction: the mesh bounds a volume.
    bool closed = false;

    std::size_t bytes() const { return points.size() * sizeof(Point) + triangles.size() * sizeof(Triangle); }
};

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
