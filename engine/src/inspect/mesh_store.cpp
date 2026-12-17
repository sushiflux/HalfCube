// mesh.load: reads a mesh file and keeps it for the steps that name its checksum.
#include "exchange/import_names.hpp"
#include "file/checksum.hpp"
#include "inspect/commands.hpp"
#include "mesh/mesh_builder.hpp"
#include "mesh/mesh_reader.hpp"

#include <algorithm>
#include <chrono>
#include <memory>
#include <utility>

namespace hc::inspect {

protocol::MeshLoadResult loadMesh(const protocol::MeshLoadCommand& command, std::span<const std::uint8_t> file, mesh::MeshStore& store, const CancelCheck& cancelled) {
    const auto t0 = std::chrono::steady_clock::now();
    throwIfCancelled(cancelled, mesh::kReading);
    const std::string checksum = file::sha256Hex(file);
    if (command.checksum && *command.checksum != checksum)
        mesh::unreadable("checksum", "The bytes of the mesh file do not belong to the checksum " + mesh::shown(*command.checksum) + "; theirs is " + checksum + ".");
    std::shared_ptr<const mesh::TriangleMesh> read = store.find(checksum, command.format);
    if (!read) read = std::make_shared<const mesh::TriangleMesh>(mesh::readMesh(command.format, file, mesh::ReadLimits::standard(), cancelled));
    store.put(checksum, command.format, read);

    protocol::MeshLoadResult out;
    out.checksum = checksum;
    out.format = command.format;
    // A file with parts (3MF) is described by the parts together.
    const std::shared_ptr<const mesh::TriangleMesh> whole = mesh::wholeOf(read);
    out.triangleCount = static_cast<std::int64_t>(whole->triangles.size());
    out.vertexCount = static_cast<std::int64_t>(whole->points.size());
    mesh::Point lo = whole->points.front(), hi = lo;
    for (const mesh::Point& p : whole->points)
        for (std::size_t i = 0; i < 3; ++i) {
            lo[i] = std::min(lo[i], p[i]);
            hi[i] = std::max(hi[i], p[i]);
        }
    out.bbox.min.x = lo[0];
    out.bbox.min.y = lo[1];
    out.bbox.min.z = lo[2];
    out.bbox.max.x = hi[0];
    out.bbox.max.y = hi[1];
    out.bbox.max.z = hi[2];
    out.closed = whole->closed;
    if (!read->parts.empty()) {
        std::vector<protocol::MeshPart> parts;
        for (const mesh::MeshPart& part : read->parts) {
            protocol::MeshPart p;
            p.name = part.name;
            if (part.color) p.color = exchange::colorText(*part.color);
            p.triangleCount = static_cast<std::int64_t>(part.mesh->triangles.size());
            p.closed = part.mesh->closed;
            parts.push_back(std::move(p));
        }
        out.parts = std::move(parts);
    }
    if (!read->pieces.empty()) {
        std::vector<protocol::MeshPiece> pieces;
        for (const mesh::MeshPiece& piece : read->pieces) {
            const mesh::MeshPart& part = read->partAt(piece.part);
            protocol::MeshPiece p;
            p.part = static_cast<std::int64_t>(piece.part);
            p.name = part.name;
            if (part.color) p.color = exchange::colorText(*part.color);
            p.triangleCount = static_cast<std::int64_t>(part.mesh->triangles.size());
            p.closed = part.mesh->closed;
            p.component = piece.component;
            pieces.push_back(std::move(p));
        }
        out.pieces = std::move(pieces);
        if (!read->components.empty()) out.components = read->components;
    }
    if (!read->sourceUnit.empty()) out.unitFromFile = read->sourceUnit;
    out.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    return out;
}

} // namespace hc::inspect
