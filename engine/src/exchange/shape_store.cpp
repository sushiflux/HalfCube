// The store of the shape files the engine was given (cad.read, shape.load). Apart from their reader, because the model needs it in every
// build, also in one without the import and export of other formats (HALFCUBE_FILE_EXCHANGE=OFF).
#include "exchange/cad_import.hpp"

#include <algorithm>
#include <utility>

namespace hc::exchange {

std::shared_ptr<const ShapeFile> ShapeStore::find(const std::string& checksum) const {
    const auto it = files_.find(checksum);
    return it == files_.end() ? nullptr : it->second.file;
}

void ShapeStore::put(const std::string& checksum, std::shared_ptr<const ShapeFile> file) {
    Entry& kept = files_[checksum];
    kept.file = std::move(file);
    kept.age = ++lastAge_;
    // As mesh::MeshStore: what a built step holds stays; of the rest the youngest up to the limit.
    using Place = std::map<std::string, Entry>::iterator;
    std::vector<Place> unused;
    for (Place it = files_.begin(); it != files_.end(); ++it)
        if (it->first != checksum && it->second.file.use_count() == 1) unused.push_back(it);
    std::sort(unused.begin(), unused.end(), [](const Place& a, const Place& b) { return a->second.age > b->second.age; });
    std::size_t bytes = 0;
    for (const Place& it : unused) {
        bytes += it->second.file->bytes;
        if (bytes > keepUnusedBytes_) files_.erase(it);
    }
}

} // namespace hc::exchange
