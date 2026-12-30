// The move and align steps of the timeline: bodies moved, turned or copied. What happens to a body is features/transform_ops.hpp
// (shared with scale and with what paste makes); this file reads the two steps, resolves the references they build on at this point of the timeline, and
// hands the one motion to it.
//
// Move: translate (a vector in mm), rotate (an angle about an axis), pointToPoint (the vector from one point to another, both as the steps before left
// them) or free (a rigid motion as a 3 x 4 matrix, as the move handles and paste write it). Align: one piece of geometry onto another of the same kind (a
// plane on a plane, an axis on an axis, a point on a point), by the smallest motion that does it (transform_ops.hpp).
//
// Without copy each object keeps its id and every name it had. With copy the objects stay as they are and each gets a moved copy: the bodies the
// components list as created by the step, one per object in the order of the objects, whose names are <name>@<step>. The motion is the same for all objects:
// they move together, as one rigid group.
#include "features/construction_data.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/modify_body.hpp"
#include "features/replicate.hpp"
#include "features/thread_copies.hpp"
#include "features/transform_ops.hpp"
#include "model/document.hpp"

#include <cmath>
#include <memory>
#include <optional>
#include <string>
#include <type_traits>
#include <variant>
#include <vector>

namespace hc::features {

namespace {

// What key() worked out and build() reuses: the motion of the step, or why there is none.
struct MotionResolved final : Resolved {
    std::optional<gp_Trsf> trsf;
    std::optional<protocol::Problem> problem;
    std::string key;  // the motion as exact text (or the problem), for the step key
};

// The bodies the components list as created by the step, in the order of the component lists.
std::vector<std::string> listedFor(const protocol::HalfCubeDocument& doc, const std::string& step) {
    std::vector<std::string> out;
    for (const protocol::Component& c : doc.components)
        for (const protocol::Body& b : c.bodies)
            if (b.createdBy == step) out.push_back(b.id);
    return out;
}

// A step with copy makes one body per object, named by the components; one without makes none (the generic check refuses a listed body that no step creates).
void checkCopies(const protocol::HalfCubeDocument& doc, DocumentScan& scan, const std::string& where, const std::string& step, const char* label,
                 const std::vector<std::string>& objects, bool copy) {
    if (!copy) return;
    createListedBodies(scan, where, step);
    const std::vector<std::string> listed = listedFor(doc, step);
    if (listed.size() != objects.size())
        scan.bad(where + " (" + step + "): " + label + " " + step + " copies " + std::to_string(objects.size()) + " bodies, but the components list " + std::to_string(listed.size()) +
                 " bodies created by it (" + joined(listed) + ").");
}

MotionResolved failedMotion(protocol::Problem problem) {
    MotionResolved r;
    r.key = "unresolved " + protocol::toJsonValue(problem).dump();
    r.problem = std::move(problem);
    return r;
}

// The type of an earlier step of the running rebuild by its id ("" when there is none).
std::string stepTypeOf(const protocol::HalfCubeDocument& doc, const std::string& id) {
    for (const protocol::Feature& f : doc.timeline)
        if (idOf(f) == id) return typeOf(f);
    return {};
}

// What a reference of an align step is: a plane, an axis or a point. Body edges and sketch curves count as axes (straight ones only; resolveGeom then refuses
// a curve that is no line), a construction step by its type. A 3D curve counts as an axis too, which it can never be (a 3D curve is a curve only), so the
// document check refuses it on either side with that reason; the document check of the app does the same (alignWant).
template <class IsStepOfType>
GeomWant alignWantOf(const protocol::GeomRef& ref, const IsStepOfType& isStepOfType) {
    return std::visit(
        [&](const auto& r) {
            using R = std::decay_t<decltype(r)>;
            if constexpr (std::is_same_v<R, protocol::OriginPlaneRef> || std::is_same_v<R, protocol::BodyFaceGeomRef>) return GeomWant::Plane;
            else if constexpr (std::is_same_v<R, protocol::OriginPointRef> || std::is_same_v<R, protocol::BodyVertexGeomRef> ||
                               std::is_same_v<R, protocol::SketchPointGeomRef>)
                return GeomWant::Point;
            else if constexpr (std::is_same_v<R, protocol::ConstructionGeomRef>) {
                if (isStepOfType(r.step, constructionStepType(DatumKind::Plane))) return GeomWant::Plane;
                if (isStepOfType(r.step, constructionStepType(DatumKind::Point))) return GeomWant::Point;
                return GeomWant::Axis;
            } else if constexpr (std::is_same_v<R, protocol::CoordinateSystemGeomRef>) {
                return coordinateSystemPartWant(r.part);
            } else return GeomWant::Axis;
        },
        ref);
}

MotionResolved motionOf(gp_Trsf trsf, std::string key) {
    MotionResolved r;
    r.trsf = trsf;
    r.key = std::move(key);
    return r;
}

// The moved copies of the bodies, with the cosmetic threads they have.
StepOutcome threadedCopies(const std::vector<std::string>& objects, const std::string& step, const gp_Trsf& trsf, const StepContext& ctx, const std::string& what) {
    const thread::ThreadsBefore threads = thread::threadsBefore("bodies", objects, {}, ctx);
    StepOutcome out = copyBodies(objects, listedFor(ctx.document(), step), trsf, ctx, step, what);
    thread::reportCopies(out, threads, {step}, ctx);
    return out;
}

// ------------------------------------------------------------------------------------------------ move

MotionResolved moveMotion(const protocol::MoveFeature& f, const StepContext& ctx) {
    const std::string what = "Move " + f.id;
    const auto resolved = [&](const protocol::GeomRef& ref, GeomWant want, const char* field) { return resolveGeom(ref, want, ctx, {what, f.id, field}); };
    const auto done = [](gp_Trsf trsf, std::string key) { return motionOf(trsf, std::move(key)); };
    return std::visit(
        [&](const auto& t) -> MotionResolved {
            using T = std::decay_t<decltype(t)>;
            if constexpr (std::is_same_v<T, protocol::MoveTranslate>) {
                return done(translationOf(t.vector.x.value, t.vector.y.value, t.vector.z.value),
                            "translate " + exactNumber(t.vector.x.value) + " " + exactNumber(t.vector.y.value) + " " + exactNumber(t.vector.z.value));
            } else if constexpr (std::is_same_v<T, protocol::MoveRotate>) {
                const ResolvedGeom axis = resolved(t.axis, GeomWant::Axis, "transform.axis");
                if (axis.problem) return failedMotion(*axis.problem);
                return done(rotationAbout(*axis.axis, t.angle.value), "rotate " + axis.key + " " + exactNumber(t.angle.value));
            } else if constexpr (std::is_same_v<T, protocol::MovePointToPoint>) {
                const ResolvedGeom from = resolved(t.from, GeomWant::Point, "transform.from");
                if (from.problem) return failedMotion(*from.problem);
                const ResolvedGeom to = resolved(t.to, GeomWant::Point, "transform.to");
                if (to.problem) return failedMotion(*to.problem);
                return done(pointToPoint(*from.point, *to.point), "pointToPoint " + from.key + " " + to.key);
            } else {
                std::string key = "free";
                for (const double v : t.matrix) key += " " + exactNumber(v);
                return done(trsfOfMatrix(t.matrix), std::move(key));
            }
        },
        f.transform);
}

class MoveKind final : public FeatureKind {
public:
    const char* type() const override { return "move"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::MoveFeature>(feature);
        checkBodyList(f.objects, scan, where + ".objects", f.id);
        const std::string at = where + ".transform";
        std::visit(
            [&](const auto& t) {
                using T = std::decay_t<decltype(t)>;
                if constexpr (std::is_same_v<T, protocol::MoveTranslate>) {
                    checkLength(t.vector.x, scan, at + ".vector.x", f.id);
                    checkLength(t.vector.y, scan, at + ".vector.y", f.id);
                    checkLength(t.vector.z, scan, at + ".vector.z", f.id);
                } else if constexpr (std::is_same_v<T, protocol::MoveRotate>) {
                    checkGeomRef(t.axis, GeomWant::Axis, scan, at + ".axis", f.id);
                    checkAngle(t.angle, scan, at + ".angle", f.id);
                } else if constexpr (std::is_same_v<T, protocol::MovePointToPoint>) {
                    checkGeomRef(t.from, GeomWant::Point, scan, at + ".from", f.id);
                    checkGeomRef(t.to, GeomWant::Point, scan, at + ".to", f.id);
                } else {
                    if (const std::string fault = rigidMatrixFault(t.matrix); !fault.empty()) scan.bad(at + ".matrix (" + f.id + ") " + fault);
                    for (std::size_t i = 0; i < t.matrix.size(); ++i) checkNumber(t.matrix[i], scan, at + ".matrix[" + std::to_string(i) + "]", f.id);
                    // The translation column is a length like any other: within the model extent.
                    for (const std::size_t i : {3u, 7u, 11u}) model::checkModelExtent(t.matrix[i], at + ".matrix[" + std::to_string(i) + "] (" + f.id + ")");
                }
            },
            f.transform);
        checkCopies(scan.document(), scan, where, f.id, "Move", f.objects, f.copy);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::MoveFeature>(feature);
        std::vector<std::string> out;
        addBodyNeeds(f.objects, ctx, out);
        std::visit(
            [&](const auto& t) {
                using T = std::decay_t<decltype(t)>;
                if constexpr (std::is_same_v<T, protocol::MoveRotate>) addGeomNeeds(t.axis, ctx, out);
                else if constexpr (std::is_same_v<T, protocol::MovePointToPoint>) {
                    addGeomNeeds(t.from, ctx, out);
                    addGeomNeeds(t.to, ctx, out);
                }
            },
            f.transform);
        return out;
    }

    // The key holds every resolved input: the objects as they are now (the states of their bodies), the motion as the numbers or the geometry the references
    // resolved to (or why not), the step id (it is in every name of a copy), and with copy the bodies the copies become.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::MoveFeature>(feature);
        auto resolved = std::make_unique<MotionResolved>(moveMotion(f, ctx));
        StepKey k;
        k.text = "move\n" + replicaSourcesKey("bodies", f.objects, ctx) + "\n" + resolved->key + "\ncopy " + (f.copy ? "yes" : "no") + "\n" + f.id;
        if (f.copy) {
            k.text += "\nbodies " + joined(listedFor(ctx.document(), f.id));
            k.reportOnly = thread::threadsBefore("bodies", f.objects, {}, ctx).key();
        }
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::MoveFeature>(feature);
        const std::string what = "Move " + f.id;
        const auto* given = dynamic_cast<const MotionResolved*>(resolvedIn);
        const MotionResolved motion = given ? *given : moveMotion(f, ctx);
        if (motion.problem) return failedOutcome(*motion.problem);
        if (!f.copy) return transformBodies(f.objects, *motion.trsf, ctx, f.id, what);
        return threadedCopies(f.objects, f.id, *motion.trsf, ctx, what);
    }
};

// ------------------------------------------------------------------------------------------------ align

MotionResolved alignMotion(const protocol::AlignFeature& f, const StepContext& ctx) {
    const std::string what = "Align " + f.id;
    const GeomWant want = alignWantOf(f.from, [&](const std::string& id, const char* type) { return stepTypeOf(ctx.document(), id) == type; });
    const ResolvedGeom from = resolveGeom(f.from, want, ctx, {what, f.id, "from"});
    if (from.problem) return failedMotion(*from.problem);
    const ResolvedGeom to = resolveGeom(f.to, want, ctx, {what, f.id, "to"});
    if (to.problem) return failedMotion(*to.problem);
    const std::string key = std::string("align ") + wantWord(want) + " " + from.key + " " + to.key + " flip " + (f.flip ? "yes" : "no");
    // from and to are of the kind that was asked for: one of the three is set on each. A motion that is not finite is no motion (the references
    // resolved to geometry the kernel cannot turn into one): the step says so by its own problem.
    gp_Trsf trsf;
    if (want == GeomWant::Plane && from.plane && to.plane) trsf = planeOntoPlane(*from.plane, *to.plane, f.flip);
    else if (want == GeomWant::Axis && from.axis && to.axis) trsf = axisOntoAxis(*from.axis, *to.axis, f.flip);
    else if (want == GeomWant::Point && from.point && to.point) trsf = pointToPoint(*from.point, *to.point);
    else return failedMotion(makeProblem(protocol::problem::kAlignDegenerate, what + ": from and to do not give " + wantWord(want) + " each at this point of the timeline.", {f.id}));
    for (const double v : matrixOfTrsf(trsf))
        if (!std::isfinite(v))
            return failedMotion(makeProblem(protocol::problem::kAlignDegenerate, what + ": from and to give no motion (the geometry they resolve to is degenerate).", {f.id}));
    return motionOf(trsf, key);
}

class AlignKind final : public FeatureKind {
public:
    const char* type() const override { return "align"; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::AlignFeature>(feature);
        checkBodyList(f.objects, scan, where + ".objects", f.id);
        // from and to are of the same kind: a plane goes onto a plane, an axis onto an axis, a point onto a point.
        const GeomWant want = alignWantOf(f.from, [&](const std::string& id, const char* type) { return scan.earlierStep(id, type); });
        checkGeomRef(f.from, want, scan, where + ".from", f.id);
        checkGeomRef(f.to, want, scan, where + ".to", f.id);
        checkCopies(scan.document(), scan, where, f.id, "Align", f.objects, f.copy);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::AlignFeature>(feature);
        std::vector<std::string> out;
        addBodyNeeds(f.objects, ctx, out);
        addGeomNeeds(f.from, ctx, out);
        addGeomNeeds(f.to, ctx, out);
        return out;
    }

    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::AlignFeature>(feature);
        auto resolved = std::make_unique<MotionResolved>(alignMotion(f, ctx));
        StepKey k;
        k.text = "align\n" + replicaSourcesKey("bodies", f.objects, ctx) + "\n" + resolved->key + "\ncopy " + (f.copy ? "yes" : "no") + "\n" + f.id;
        if (f.copy) {
            k.text += "\nbodies " + joined(listedFor(ctx.document(), f.id));
            k.reportOnly = thread::threadsBefore("bodies", f.objects, {}, ctx).key();
        }
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolvedIn) const override {
        const auto& f = as<protocol::AlignFeature>(feature);
        const std::string what = "Align " + f.id;
        const auto* given = dynamic_cast<const MotionResolved*>(resolvedIn);
        const MotionResolved motion = given ? *given : alignMotion(f, ctx);
        if (motion.problem) return failedOutcome(*motion.problem);
        if (!f.copy) return transformBodies(f.objects, *motion.trsf, ctx, f.id, what);
        return threadedCopies(f.objects, f.id, *motion.trsf, ctx, what);
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(move, hc::features::MoveKind)
HC_REGISTER_FEATURE(align, hc::features::AlignKind)
