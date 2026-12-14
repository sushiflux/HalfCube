// The mesh step of the timeline: a body made of the triangles of a mesh file. What it leaves is a body without a kernel shape
// (model::BodyShape::mesh), in model coordinates.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/modify_body.hpp"
#include "file/checksum.hpp"
#include "mesh/mesh_data.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <utility>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

// The triangles all mesh steps of a document may have together. Every answer of a rebuild carries the bodies with 88 bytes per triangle, and
// no answer may be longer than maxPayloadBytes; without a limit of its own a document that inserts one file many times would end every rebuild.
constexpr std::uint64_t kMostTrianglesTogether = 2 * static_cast<std::uint64_t>(protocol::kMaxMeshTriangles);

double millimetresPer(const std::string& unit) {
    if (unit == "cm") return 10.0;
    if (unit == "m") return 1000.0;
    if (unit == "in") return 25.4;
    if (unit == "ft") return 304.8;
    return 1.0;
}

// Keeps the mesh as it was read: the engine's store drops what nobody holds, and the step is built from it again when its unit or its
// place changes.
struct MeshStepData final : StepData {
    std::shared_ptr<const mesh::TriangleMesh> source;  // what the body is made of
    std::shared_ptr<const mesh::TriangleMesh> file;    // the file it comes from (the same for STL and OBJ), so the store keeps it
};

// What key() found and build() reuses.
struct MeshResolved final : Resolved {
    std::shared_ptr<const mesh::TriangleMesh> source;  // the file as the engine keeps it
    bool badPart = false;        // the step names a part the file does not have
    std::uint64_t triangles = 0;  // of what the step makes a body of: its part, or the whole file
    std::uint64_t together = 0;  // the triangles of this step and of the mesh steps before it that were built
};

// The triangles of the step's choice: one part of a file with parts, else the whole file.
std::uint64_t trianglesOf(const mesh::TriangleMesh& file, const std::optional<std::int64_t>& part) {
    if (part) return file.parts[static_cast<std::size_t>(*part)].mesh->triangles.size();
    if (file.parts.empty()) return file.triangles.size();
    std::uint64_t sum = 0;
    for (const mesh::MeshPart& p : file.parts) sum += p.mesh->triangles.size();
    return sum;
}

std::uint64_t trianglesBefore(const std::string& id, const StepContext& ctx) {
    std::uint64_t sum = 0;
    for (const protocol::Feature& f : ctx.document().timeline) {
        if (idOf(f) == id) break;
        if (!std::holds_alternative<protocol::MeshImportFeature>(f)) continue;
        if (const auto* data = ctx.data<MeshStepData>(idOf(f))) sum += data->source->triangles.size();
    }
    return sum;
}

StepOutcome failedWith(protocol::Problem problem) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    return out;
}

class MeshImportKind final : public FeatureKind {
public:
    const char* type() const override { return "meshImport"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::MeshImportFeature>(feature);
        if (!file::isSha256Hex(f.checksum))
            scan.bad(where + ".checksum (" + f.id + ") is no checksum of a mesh file (64 lowercase hex characters).");
        checkLength(f.placement.x, scan, where + ".placement.x", f.id);
        checkLength(f.placement.y, scan, where + ".placement.y", f.id);
        checkLength(f.placement.z, scan, where + ".placement.z", f.id);
        if (f.part && f.format != "3mf") scan.bad(where + ".part (" + f.id + ") is only for 3MF files; a " + f.format + " file has no parts.");
        const std::string operation = "newBody";
        const std::optional<std::vector<std::string>> noTargets;
        checkBodyOperation({operation, f.body, noTargets}, scan, where, f.id);
    }

    // The mesh comes from a file: no earlier step is needed.
    std::vector<std::string> needs(const protocol::Feature&, const StepContext&) const override { return {}; }

    // The checksum stands for the triangles. Whether the engine has them and whether they still fit belong to it: a step that failed for
    // one of these reasons is built as soon as it can be.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::MeshImportFeature>(feature);
        auto resolved = std::make_unique<MeshResolved>();
        resolved->source = ctx.loadedMesh(f.checksum, f.format);
        StepKey key;
        key.text = "meshImport\n" + f.id + "\n" + f.body + "\n" + f.checksum + " " + f.format + " " + f.unit + "\nat " + exactNumber(f.placement.x.value) + " " +
                   exactNumber(f.placement.y.value) + " " + exactNumber(f.placement.z.value);
        // Only steps with a part get it in their key, so the keys (and mesh keys) of every earlier step stay as they were.
        if (f.part) key.text += "\npart " + std::to_string(*f.part);
        if (resolved->source && f.part && static_cast<std::uint64_t>(*f.part) >= resolved->source->parts.size()) resolved->badPart = true;
        if (!resolved->source) {
            key.text += "\nmissing";
        } else if (resolved->badPart) {
            key.text += "\nno such part";
        } else {
            resolved->triangles = trianglesOf(*resolved->source, f.part);
            resolved->together = trianglesBefore(f.id, ctx) + resolved->triangles;
            if (resolved->together > kMostTrianglesTogether) key.text += "\ntoo many " + std::to_string(resolved->together);
        }
        key.resolved = std::move(resolved);
        return key;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<protocol::MeshImportFeature>(feature);
        const auto* found = dynamic_cast<const MeshResolved*>(resolved);
        if (!found) throw EngineError(protocol::err::kInternal, "The mesh step " + f.id + " was built without its key.");
        const std::string what = "Mesh " + f.id;
        if (!found->source)
            return failedWith(makeProblem(protocol::problem::kMeshMissing, what + " names the mesh file " + f.checksum + " (" + f.format + "), which the engine was not given. Send it with mesh.load.",
                                          {f.id, f.checksum}));
        if (found->badPart)
            return failedWith(makeProblem(protocol::problem::kKernelFailed,
                                          what + " names part " + std::to_string(*f.part) + " of its 3MF file, which has " + std::to_string(found->source->parts.size()) +
                                              " parts (counted from 0).",
                                          {f.id}));
        if (found->together > kMostTrianglesTogether) {
            auto p = makeProblem(protocol::problem::kKernelFailed,
                                 what + " is not built: with it, the inserted meshes have " + std::to_string(found->together) + " triangles together; " +
                                     std::to_string(kMostTrianglesTogether) + " are allowed. Remove or suppress another mesh, or insert a coarser one.",
                                 {f.id});
            p.values = std::map<std::string, double>{{"meshTriangles", static_cast<double>(found->together)}, {"allowed", static_cast<double>(kMostTrianglesTogether)}};
            return failedWith(std::move(p));
        }

        throwIfCancelled(ctx.cancelled(), "Building the mesh step " + f.id);
        // The mesh of the step's choice: a part of a file with parts, or every part together.
        const std::shared_ptr<const mesh::TriangleMesh> chosen =
            f.part ? found->source->parts[static_cast<std::size_t>(*f.part)].mesh : mesh::wholeOf(found->source);
        const mesh::TriangleMesh& source = *chosen;
        const double scale = millimetresPer(f.unit);
        const mesh::Point to{f.placement.x.value, f.placement.y.value, f.placement.z.value};
        double reach = 0.0;
        for (const mesh::Point& p : source.points)
            for (std::size_t i = 0; i < 3; ++i) reach = std::max(reach, std::abs(p[i] * scale + to[i]));
        // The product may be infinite for a file with huge numbers; that is too far as well, but no number a message could hold.
        if (!(reach <= static_cast<double>(protocol::kMaxModelExtentMm))) return failedWith(extentProblem(what, f.id, std::min(reach, 1e300)));

        StepOutcome out;
        out.status.state = "ok";
        auto data = std::make_shared<MeshStepData>();
        data->source = chosen;
        data->file = found->source;
        out.data = std::move(data);
        model::BodyShape shape;
        if (scale == 1.0 && to == mesh::Point{}) {
            shape.mesh = chosen;
        } else {
            throwIfCancelled(ctx.cancelled(), "Building the mesh step " + f.id);
            auto placed = std::make_shared<mesh::TriangleMesh>(source);
            for (mesh::Point& p : placed->points)
                for (std::size_t i = 0; i < 3; ++i) p[i] = p[i] * scale + to[i];
            shape.mesh = std::move(placed);
        }
        out.bodies.emplace_back(f.body, std::move(shape));
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(meshImport, hc::features::MeshImportKind)
