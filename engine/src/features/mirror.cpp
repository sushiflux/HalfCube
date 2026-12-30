// The mirror step of the timeline: mirror images of bodies (source "bodies") or of the tool bodies of earlier steps
// (source "steps": what an extrusion, a revolution ... made before it was joined or cut) at a plane, combined by the step's operation
// (features/body_operation.hpp): newBody makes one body per object, join fuses the images into a body, cut and intersect use them all.
// Where the image goes is features/mirror_ops.hpp; the images themselves, their names (<source name>@<step>.m) and checks, and the
// operation are the shared copy helper features/replicate.hpp.
//
// The plane is anything a GeomRef can be as a plane: an origin plane, a construction plane, a planar face of a body. A face's plane is
// read as the steps before this one left it, so the image follows the face when a value before it changes.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/mirror_ops.hpp"
#include "features/replicate.hpp"
#include "features/thread_copies.hpp"

#include <algorithm>
#include <memory>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// What key() resolved and build() reuses: the plane as the steps before left it.
struct MirrorResolved final : Resolved {
    ResolvedGeom plane;
    thread::ThreadsBefore threads;
};

StepOutcome failed(protocol::Problem problem, std::optional<protocol::StepCheck> check = std::nullopt) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    out.status.check = std::move(check);
    return out;
}

// The bodies the components list as created by the step, in the order of the component lists.
std::vector<std::string> listedFor(const protocol::HalfCubeDocument& doc, const std::string& step) {
    std::vector<std::string> out;
    for (const protocol::Component& c : doc.components)
        for (const protocol::Body& b : c.bodies)
            if (b.createdBy == step) out.push_back(b.id);
    return out;
}

class MirrorKind final : public FeatureKind {
public:
    const char* type() const override { return "mirror"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::MirrorFeature>(feature);
        checkObjects(f.source, f.objects, scan, where + ".objects", f.id);
        checkGeomRef(f.plane, GeomWant::Plane, scan, where + ".plane", f.id);
        // A mirror into new bodies makes one body per object: every body the components list as created by it.
        checkBodyOperation(bodyOperationOf(f), scan, where, f.id, true);
        // (An empty list of objects is already said by checkObjects; no second message about the bodies then.)
        if (f.operation == "newBody" && !f.objects.empty()) {
            const std::vector<std::string> listed = listedFor(scan.document(), f.id);
            if (listed.size() != f.objects.size())
                scan.bad(where + " (" + f.id + "): Mirror " + f.id + " makes " + std::to_string(f.objects.size()) + " new bodies, but the components list " +
                         std::to_string(listed.size()) + " bodies created by it (" + joined(listed) + ").");
        }
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::MirrorFeature>(feature);
        std::vector<std::string> out;
        addObjectNeeds(f.source, f.objects, ctx, out);
        addGeomNeeds(f.plane, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key holds every resolved input: the objects as they are now (body states or the keys of their steps), the plane as the geometry it
    // resolved to (or why not), the step id (it is in every name of an image), and the operation with its targets or, for new bodies, the
    // bodies the images become.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::MirrorFeature>(feature);
        auto resolved = std::make_unique<MirrorResolved>();
        resolved->plane = mirrorPlane(f, ctx);
        resolved->threads = threadsOf(f, ctx);
        StepKey k;
        k.text = "mirror\n" + replicaSourcesKey(f.source, f.objects, ctx) + "\nplane " + resolved->plane.key + "\n" + f.id + "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        if (f.operation == "newBody") k.text += "\nbodies " + joined(createdBodies(bodyOperationOf(f), ctx, f.id));
        k.reportOnly = resolved->threads.key();
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::MirrorFeature>(feature);
        const std::string what = "Mirror " + f.id;

        const auto* given = dynamic_cast<const MirrorResolved*>(resolvedIn);
        const ResolvedGeom plane = given ? given->plane : mirrorPlane(f, ctx);
        if (plane.problem) return failed(*plane.problem);

        ReplicaSources sources = gatherReplicaSources(f.source, f.objects, ctx, what);
        if (sources.problem) return failed(std::move(*sources.problem));
        const std::vector<ReplicaPlace> places{mirrorPlace(f.id, *plane.plane)};
        // The same limit as a pattern's, counted in solids: objects that are steps can hold many (all the copies of a pattern), and
        // mirrors of mirrors of them would otherwise double past it.
        if (auto tooMany = replicaCountProblem(sources.sources, places.size(), what, f.id, "mirror images")) return failed(std::move(*tooMany));
        Replicas replicas = makeReplicas(sources.sources, places, f.id, what, ctx.cancelled());
        if (!replicas.ok()) return failed(std::move(*replicas.problem), std::move(replicas.check));

        const BodyOperationFields op = bodyOperationOf(f);
        // applyReplicas looks for the image that touches nothing (firstDetachedCopy) once and hands its source index here: with one place
        // the index of the copy is the index of the object.
        const DetachedSourceProblem detached = [&](const ReplicaPlace&, std::size_t source, const protocol::Problem& join) {
            const std::string object = source < f.objects.size() ? f.objects[source] : f.objects.front();
            auto p = makeProblem(protocol::problem::kMirrorOverlapNone,
                                 what + ": the mirror image of " + object + " touches neither body " + op.body + " nor an image before it, so the join would leave separate solids.",
                                 {object});
            p.values = join.values;
            return p;
        };
        StepOutcome out = applyReplicas(std::move(replicas), sources.sources.size(), places, op, ctx, {f.id, what, "the mirror images"}, detached);
        thread::reportCopies(out, given ? given->threads : threadsOf(f, ctx), {places.front().word}, ctx);
        return out;
    }

private:
    static thread::ThreadsBefore threadsOf(const protocol::MirrorFeature& f, const StepContext& ctx) {
        return thread::threadsBefore(f.source, f.objects, thread::targetsOf(f), ctx);
    }
    // The mirror plane is a GeomRef (any plane, no up direction), so it goes through resolveGeom, not resolvePlane (geom_ref.hpp),
    // which places a step on a PlaneRef with a sketch frame.
    static ResolvedGeom mirrorPlane(const protocol::MirrorFeature& f, const StepContext& ctx) {
        return resolveGeom(f.plane, GeomWant::Plane, ctx, {"Mirror " + f.id, f.id, "plane"});
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(mirror, hc::features::MirrorKind)
