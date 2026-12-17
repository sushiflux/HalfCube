#include "model/mesh_bodies.hpp"

#include "core/crash_note.hpp"
#include "core/workers.hpp"
#include "mesh/mesh_body.hpp"
#include "model/shape_tools.hpp"

#include <BRep_CurveRepresentation.hxx>
#include <BRep_TEdge.hxx>
#include <BRep_TFace.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp.hxx>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <exception>
#include <numeric>
#include <optional>
#include <unordered_map>
#include <utility>

namespace hc::model {

using detail::ShapeMap;

namespace {

using Clock = std::chrono::steady_clock;

// Below this many faces in all the threads cost more than they save.
constexpr int kParallelFaces = 64;

// Bodies that share something the mesher writes to.
struct Group {
    std::vector<std::size_t> bodies;  // in their order
    int faces = 0;
};

std::vector<Group> groupsOf(const std::vector<BodyToMesh>& bodies) {
    std::vector<std::size_t> parent(bodies.size());
    std::iota(parent.begin(), parent.end(), std::size_t{0});
    const auto rootOf = [&](std::size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    std::unordered_map<const void*, std::size_t> owner;
    std::vector<int> faceCounts(bodies.size(), 0);
    for (std::size_t i = 0; i < bodies.size(); ++i) {
        if (bodies[i].body->mesh) continue;
        // The group of the lowest body is the one of both.
        const auto uses = [&](const void* part) {
            if (!part) return;
            const auto [it, isNew] = owner.emplace(part, i);
            if (isNew) return;
            const std::size_t a = rootOf(it->second), b = rootOf(i);
            parent[std::max(a, b)] = std::min(a, b);
        };
        ShapeMap parts;
        TopExp::MapShapes(bodies[i].body->shape, TopAbs_FACE, parts);
        faceCounts[i] = parts.Extent();
        for (int k = 1; k <= parts.Extent(); ++k) {
            const occ::handle<BRep_TFace> face = occ::down_cast<BRep_TFace>(parts(k).TShape());
            uses(parts(k).TShape().get());
            if (face.IsNull()) continue;
            for (const occ::handle<Poly_Triangulation>& triangles : face->Triangulations()) uses(triangles.get());
        }
        parts.Clear();
        TopExp::MapShapes(bodies[i].body->shape, TopAbs_EDGE, parts);
        for (int k = 1; k <= parts.Extent(); ++k) {
            const occ::handle<BRep_TEdge> edge = occ::down_cast<BRep_TEdge>(parts(k).TShape());
            uses(parts(k).TShape().get());
            if (edge.IsNull()) continue;
            for (const occ::handle<BRep_CurveRepresentation>& curve : edge->Curves()) uses(curve.get());
        }
    }
    std::vector<Group> groups;
    std::vector<std::size_t> groupAt(bodies.size(), 0);
    for (std::size_t i = 0; i < bodies.size(); ++i) {
        const std::size_t root = rootOf(i);
        if (root == i) {
            groupAt[i] = groups.size();
            groups.emplace_back();
        }
        Group& group = groups[groupAt[root]];
        group.bodies.push_back(i);
        group.faces += std::max(1, faceCounts[i]);
    }
    return groups;
}

MeshedBody meshOne(const BodyToMesh& b, DisplayAccuracy accuracy, const CancelCheck& cancelled) {
    return b.body->mesh ? mesh::describeMeshBody(*b.body->mesh, b.bodyId, b.stepId, b.meshKey, cancelled)
                        : meshBody(*b.body, b.bodyId, b.stepId, b.meshKey, accuracy, cancelled);
}

std::string noteOf(const BodyToMesh& b) { return "meshing body " + b.bodyId; }

} // namespace

MeshTimes meshBodies(const std::vector<BodyToMesh>& bodies, DisplayAccuracy accuracy, const CancelCheck& cancelled,
                     const std::function<void(std::size_t i, MeshedBody mesh)>& store, const std::function<void(std::size_t done)>& starting) {
    MeshTimes times;
    if (bodies.empty()) return times;
    std::vector<Group> groups = groupsOf(bodies);
    const int faces = std::accumulate(groups.begin(), groups.end(), 0, [](int sum, const Group& g) { return sum + g.faces; });
    const std::size_t threads = faces < kParallelFaces ? 1 : workersFor(groups.size());
    if (threads < 2) {
        for (std::size_t i = 0; i < bodies.size(); ++i) {
            starting(i);
            const crash_note::Scope note(bodies[i].stepId, noteOf(bodies[i]));
            MeshedBody mesh = meshOne(bodies[i], accuracy, cancelled);
            times.meshMs += mesh.meshMs;
            times.encodeMs += mesh.encodeMs;
            store(i, std::move(mesh));
        }
        return times;
    }

    const auto t0 = Clock::now();
    // The large ones first, so no thread starts on one when the others are done.
    std::stable_sort(groups.begin(), groups.end(), [](const Group& a, const Group& b) { return a.faces > b.faces; });
    std::vector<std::optional<MeshedBody>> meshes(bodies.size());
    std::vector<std::exception_ptr> failures(bodies.size());
    std::atomic<bool> stop{false};
    std::atomic<std::size_t> finished{0};
    const CancelCheck stopped = [&stop] { return stop.load(std::memory_order_relaxed); };
    const auto work = [&](std::size_t g) {
        for (const std::size_t i : groups[g].bodies) {
            try {
                const crash_note::ThreadScope note(bodies[i].stepId, noteOf(bodies[i]));
                meshes[i] = meshOne(bodies[i], accuracy, stopped);
                finished.fetch_add(1, std::memory_order_relaxed);
            } catch (...) {
                failures[i] = std::current_exception();
                return;
            }
        }
    };
    std::size_t told = 0;
    starting(0);
    runOnWorkers(groups.size(), threads, work, [&] {
        if (!stop.load(std::memory_order_relaxed) && cancelled && cancelled()) stop.store(true, std::memory_order_relaxed);
        const std::size_t now = finished.load(std::memory_order_relaxed);
        if (now == told || now >= bodies.size()) return;
        told = now;
        starting(now);
    });

    double meshShare = 0.0, encodeShare = 0.0;
    for (std::size_t i = 0; i < bodies.size(); ++i) {
        if (!meshes[i]) continue;
        meshShare += meshes[i]->meshMs;
        encodeShare += meshes[i]->encodeMs;
        store(i, std::move(*meshes[i]));
    }
    for (const std::exception_ptr& failure : failures)
        if (failure) std::rethrow_exception(failure);
    const double spent = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    const double all = meshShare + encodeShare;
    times.meshMs = all > 0.0 ? spent * meshShare / all : spent;
    times.encodeMs = spent - times.meshMs;
    return times;
}

} // namespace hc::model
