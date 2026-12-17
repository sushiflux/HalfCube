#include "mesh/mesh_data.hpp"

#include <algorithm>

namespace hc::mesh {

std::size_t TriangleMesh::bytes() const {
    std::size_t sum = points.size() * sizeof(Point) + triangles.size() * sizeof(Triangle);
    for (const MeshPart& part : parts)
        if (part.mesh) sum += part.mesh->bytes();
    for (const MeshPart& part : split)
        if (part.mesh) sum += part.mesh->bytes();
    return sum;
}

std::shared_ptr<const TriangleMesh> wholeOf(const std::shared_ptr<const TriangleMesh>& mesh) {
    if (!mesh || mesh->parts.empty()) return mesh;
    auto whole = std::make_shared<TriangleMesh>();
    std::size_t points = 0, triangles = 0;
    for (const MeshPart& part : mesh->parts) {
        points += part.mesh->points.size();
        triangles += part.mesh->triangles.size();
    }
    whole->points.reserve(points);
    whole->triangles.reserve(triangles);
    bool closed = true;
    for (const MeshPart& part : mesh->parts) {
        const auto offset = static_cast<std::uint32_t>(whole->points.size());
        whole->points.insert(whole->points.end(), part.mesh->points.begin(), part.mesh->points.end());
        for (const Triangle& t : part.mesh->triangles) whole->triangles.push_back({t[0] + offset, t[1] + offset, t[2] + offset});
        closed = closed && part.mesh->closed;
    }
    // Separate closed parts bound separate volumes; together they are closed as well.
    whole->closed = closed;
    return whole;
}

std::shared_ptr<const TriangleMesh> MeshStore::find(const std::string& checksum, const std::string& format) const {
    const auto it = meshes_.find({checksum, format});
    return it == meshes_.end() ? nullptr : it->second.mesh;
}

void MeshStore::put(const std::string& checksum, const std::string& format, std::shared_ptr<const TriangleMesh> mesh) {
    const std::pair<std::string, std::string> key{checksum, format};
    Entry& kept = meshes_[key];
    kept.mesh = std::move(mesh);
    kept.age = ++lastAge_;

    // The caller may still hold the new one; it is never dropped here, whoever holds it, and does not count.
    using Place = std::map<std::pair<std::string, std::string>, Entry>::iterator;
    std::vector<Place> unused;
    for (Place it = meshes_.begin(); it != meshes_.end(); ++it)
        if (it->first != key && it->second.mesh.use_count() == 1) unused.push_back(it);
    std::sort(unused.begin(), unused.end(), [](const Place& a, const Place& b) { return a->second.age > b->second.age; });
    std::size_t bytes = 0;
    for (const Place& it : unused) {
        bytes += it->second.mesh->bytes();
        if (bytes > keepUnusedBytes_) meshes_.erase(it);
    }
}

} // namespace hc::mesh
