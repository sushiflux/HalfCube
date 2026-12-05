// The primitive steps of the timeline: a box, cylinder, sphere or torus that stands on a plane the
// user chose, at a centre in that plane's coordinates, with sizes of its own. They make no sketch and derive no sketch plane
// of their own (patent rule; Einschätzung, keine Rechtsberatung): the plane is only where the solid stands. What happens with
// the solid, a new body or a join, cut or intersect with existing ones, is the step's BodyOperation (features/body_operation.hpp).
//
// The plane is an origin plane, a planar face of a body an earlier step makes (found by its persistent name, never guessed) or
// the plane of an earlier construction step, with the frame rule of a sketch on it (model/sketch_plane.hpp): the stored up
// direction fixes v, so the centre means the same thing as the centre of a sketch element would. The kernel side is
// features/primitive_ops.hpp.
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "features/primitive_ops.hpp"
#include "features/sketch.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "model/sketch_plane.hpp"
#include "naming/resolve.hpp"

#include <cmath>
#include <memory>
#include <string>
#include <vector>

namespace hc::features {

namespace {

// The noun of a primitive in the face_not_planar message of resolvePlane ("... a primitive stands on a plane or a planar face.").
constexpr const char* kPlaneNoun = "a primitive";

// The frame of the plane of a primitive: as a sketch on it would have it (features/geom_ref.hpp resolvePlane, shared with every
// kind placed on a PlaneRef). what names the step in messages ("Box f5"), id is its id.
std::unique_ptr<ResolvedPlane> resolvePlacement(const protocol::PlaneRef& plane, const StepContext& ctx, const std::string& what, const std::string& id) {
    return std::make_unique<ResolvedPlane>(resolvePlane(plane, ctx, GeomSite{what, id, "plane"}, kPlaneNoun));
}

// One size of a primitive: its field, its value and whether it may be negative (a height goes against the normal then; every other
// size is greater than 0).
struct SizeRule {
    const char* field;
    const protocol::Quantity* quantity;
    bool signedSize;
};

// What differs between the four kinds; the rest is PrimitiveKind. A Traits type gives: type(), label() ("Box"), plural(), the
// sizes of a step (rules), extra checks of the sizes together (checkSizes), and the kernel call (make).
// Fields beyond placement and sizes that change the solid (only the box has one: symmetric).
inline std::string extraKey(const protocol::BoxFeature& f) { return f.symmetric.value_or(false) ? "\nsymmetric" : ""; }
template <class F> std::string extraKey(const F&) { return {}; }

template <class F, class Traits>
class PrimitiveKind final : public FeatureKind {
public:
    const char* type() const override { return Traits::type(); }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<F>(feature);
        checkPlaneRef(f.plane, scan, where + ".plane", f.id);
        model::checkModelExtent(f.center.x, where + ".center.x (" + f.id + ")");
        model::checkModelExtent(f.center.y, where + ".center.y (" + f.id + ")");
        for (const SizeRule& rule : Traits::rules(f)) checkSize(rule, f.id, where, scan);
        Traits::checkSizes(f, where, scan);
        checkBodyOperation(bodyOperationOf(f), scan, where, f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<F>(feature);
        std::vector<std::string> out;
        addPlaneNeeds(f.plane, ctx, out);
        for (std::string& s : bodyOperationNeeds(bodyOperationOf(f), ctx)) out.push_back(std::move(s));
        return out;
    }

    // The key: the placement as it resolved (exact numbers, or why it did not), the centre, the sizes and the operation with the
    // states of its targets. The id is in it because every name of the solid starts with it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<F>(feature);
        auto placement = resolvePlacement(f.plane, ctx, std::string(Traits::label()) + " " + f.id, f.id);
        StepKey k;
        k.text = std::string("primitive ") + Traits::type() + "\n" + f.id + "\n" + protocol::toJsonValue(f.plane).dump();
        // "frame\n<frame JSON>" or "unresolved\n<problem JSON>", the same text the primitive's own resolver wrote before.
        k.text += "\n" + placement->key;
        k.text += "\ncenter " + exactNumber(f.center.x) + " " + exactNumber(f.center.y);
        for (const SizeRule& rule : Traits::rules(f)) k.text += std::string("\n") + rule.field + " " + exactNumber(rule.quantity->value);
        k.text += extraKey(f);
        k.text += "\n" + bodyOperationKey(bodyOperationOf(f), ctx);
        k.resolved = std::move(placement);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<F>(feature);
        const std::string what = std::string(Traits::label()) + " " + f.id;
        std::unique_ptr<ResolvedPlane> own;
        const auto* placement = dynamic_cast<const ResolvedPlane*>(resolved);
        if (!placement) {
            own = resolvePlacement(f.plane, ctx, what, f.id);
            placement = own.get();
        }
        StepOutcome out;
        out.status.state = "error";
        if (placement->problem) {
            out.status.problem = placement->problem;
            return out;
        }
        PrimitiveResult made = Traits::make(f, placement->frame, what, ctx.cancelled());
        if (!made.body) {
            out.status.problem = std::move(made.problem);
            out.status.check = std::move(made.check);
            return out;
        }
        BodyOperationParams params;
        params.step = f.id;
        params.what = what;
        params.toolWhat = std::string("the ") + Traits::noun();
        out = applyBodyOperation(std::move(*made.body), bodyOperationOf(f), ctx, params);
        // A new body has no combine check of its own: the check of the solid is the step's.
        if (out.status.state == "ok" && !out.status.check) out.status.check = std::move(made.check);
        return out;
    }

private:
    // A size is a length in mm, finite and within the model extent (checkModelExtent); a height is not 0, every other size is
    // greater than 0, and none is below what the kernel can tell from 0. The app's own rules (document/kinds/<type>.ts) say the same.
    static void checkSize(const SizeRule& rule, const std::string& id, const std::string& where, DocumentScan& scan) {
        const std::string at = where + "." + rule.field + " (" + id + ")";
        const double v = model::lengthValue(*rule.quantity, at);
        model::checkModelExtent(v, at);
        const double least = kMinPrimitiveSizeMm;
        if (rule.signedSize ? std::abs(v) < least : !(v >= least))
            scan.bad(at + " is " + exactNumber(v) + " mm; " + (rule.signedSize ? "it must not be 0" : "it must be greater than 0") + " (at least " + exactNumber(least) +
                     " mm, the precision of the kernel).");
    }
};

struct BoxTraits {
    static const char* type() { return "box"; }
    static const char* label() { return "Box"; }
    static const char* plural() { return "boxes"; }
    static const char* noun() { return "box"; }
    static std::vector<SizeRule> rules(const protocol::BoxFeature& f) {
        return {{"width", &f.width, false}, {"depth", &f.depth, false}, {"height", &f.height, true}};
    }
    static void checkSizes(const protocol::BoxFeature&, const std::string&, DocumentScan&) {}
    static PrimitiveResult make(const protocol::BoxFeature& f, const model::Frame& frame, const std::string& what, const CancelCheck& cancelled) {
        return buildBox(frame, f.center.x, f.center.y, f.width.value, f.depth.value, f.height.value, f.symmetric.value_or(false), f.id, what, cancelled);
    }
};

struct CylinderTraits {
    static const char* type() { return "cylinder"; }
    static const char* label() { return "Cylinder"; }
    static const char* plural() { return "cylinders"; }
    static const char* noun() { return "cylinder"; }
    static std::vector<SizeRule> rules(const protocol::CylinderFeature& f) { return {{"diameter", &f.diameter, false}, {"height", &f.height, true}}; }
    static void checkSizes(const protocol::CylinderFeature&, const std::string&, DocumentScan&) {}
    static PrimitiveResult make(const protocol::CylinderFeature& f, const model::Frame& frame, const std::string& what, const CancelCheck& cancelled) {
        return buildCylinder(frame, f.center.x, f.center.y, f.diameter.value, f.height.value, f.id, what, cancelled);
    }
};

struct SphereTraits {
    static const char* type() { return "sphere"; }
    static const char* label() { return "Sphere"; }
    static const char* plural() { return "spheres"; }
    static const char* noun() { return "sphere"; }
    static std::vector<SizeRule> rules(const protocol::SphereFeature& f) { return {{"diameter", &f.diameter, false}}; }
    static void checkSizes(const protocol::SphereFeature&, const std::string&, DocumentScan&) {}
    static PrimitiveResult make(const protocol::SphereFeature& f, const model::Frame& frame, const std::string& what, const CancelCheck& cancelled) {
        return buildSphere(frame, f.center.x, f.center.y, f.diameter.value, f.id, what, cancelled);
    }
};

struct TorusTraits {
    static const char* type() { return "torus"; }
    static const char* label() { return "Torus"; }
    static const char* plural() { return "tori"; }
    static const char* noun() { return "torus"; }
    static std::vector<SizeRule> rules(const protocol::TorusFeature& f) { return {{"majorDiameter", &f.majorDiameter, false}, {"minorDiameter", &f.minorDiameter, false}}; }
    // A tube as wide as the ring (or wider) closes the hole of the ring or crosses itself: no solid torus.
    static void checkSizes(const protocol::TorusFeature& f, const std::string& where, DocumentScan& scan) {
        if (!(f.minorDiameter.value < f.majorDiameter.value))
            scan.bad(where + ".minorDiameter (" + f.id + ") is " + exactNumber(f.minorDiameter.value) + " mm, not smaller than the major diameter " +
                     exactNumber(f.majorDiameter.value) + " mm; the tube of a torus must be thinner than its ring.");
    }
    static PrimitiveResult make(const protocol::TorusFeature& f, const model::Frame& frame, const std::string& what, const CancelCheck& cancelled) {
        return buildTorus(frame, f.center.x, f.center.y, f.majorDiameter.value, f.minorDiameter.value, f.id, what, cancelled);
    }
};

using BoxKind = PrimitiveKind<protocol::BoxFeature, BoxTraits>;
using CylinderKind = PrimitiveKind<protocol::CylinderFeature, CylinderTraits>;
using SphereKind = PrimitiveKind<protocol::SphereFeature, SphereTraits>;
using TorusKind = PrimitiveKind<protocol::TorusFeature, TorusTraits>;

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(box, hc::features::BoxKind)
HC_REGISTER_FEATURE(cylinder, hc::features::CylinderKind)
HC_REGISTER_FEATURE(sphere, hc::features::SphereKind)
HC_REGISTER_FEATURE(torus, hc::features::TorusKind)
