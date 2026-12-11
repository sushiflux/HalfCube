#include "mesh/mesh_data.hpp"

#include <algorithm>

namespace hc::mesh {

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
