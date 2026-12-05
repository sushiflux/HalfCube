// The construction plane step: a plane at an offset from a plane, a plane through an axis at an angle
// to a plane, the plane midway between two planes, or the plane through three points. It makes no body; it publishes its plane as
// ConstructionStepData (features/construction_data.hpp, StepStatus.datum), which later steps read through a ConstructionGeomRef and
// sketches through a ConstructionPlaneRef. The references are resolved with features/geom_ref.hpp at every rebuild (body faces and
// corners by their persistent names, never guessed); the geometry is in features/construction_ops.hpp.
#include "features/construction_data.hpp"
#include "features/construction_ops.hpp"
#include "features/kind_stub.hpp"
#include "model/document.hpp"

#include <cmath>
#include <type_traits>
#include <variant>

namespace hc::features {

namespace {

// What key() resolved: the references of the definition in the order of its fields.
struct PlaneResolved final : Resolved {
    std::vector<ResolvedGeom> refs;
};

class ConstructionPlaneKind final : public FeatureKind {
public:
    const char* type() const override { return "constructionPlane"; }
    // A datum, no body: its key does not depend on the display accuracy.
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ConstructionPlaneFeature>(feature);
        const std::string at = where + ".definition";
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::PlaneOffsetDefinition>) {
                    checkGeomRef(d.plane, GeomWant::Plane, scan, at + ".plane", f.id);
                    model::checkModelExtent(model::lengthValue(d.distance, at + ".distance (" + f.id + ")"), at + ".distance (" + f.id + ")");
                } else if constexpr (std::is_same_v<D, protocol::PlaneAngleDefinition>) {
                    checkGeomRef(d.axis, GeomWant::Axis, scan, at + ".axis", f.id);
                    checkGeomRef(d.plane, GeomWant::Plane, scan, at + ".plane", f.id);
                    if (d.angle.unit != "deg") scan.bad(at + ".angle (" + f.id + ") is an angle and needs the unit deg, got " + d.angle.unit + ".");
                    if (!std::isfinite(d.angle.value)) scan.bad(at + ".angle (" + f.id + ") is not a finite number.");
                } else if constexpr (std::is_same_v<D, protocol::PlaneMidDefinition>) {
                    checkGeomRef(d.plane1, GeomWant::Plane, scan, at + ".plane1", f.id);
                    checkGeomRef(d.plane2, GeomWant::Plane, scan, at + ".plane2", f.id);
                } else {
                    if (d.points.size() != 3) scan.bad(at + ".points (" + f.id + ") has " + std::to_string(d.points.size()) + " points; a plane through points needs 3.");
                    checkGeomRefs(d.points, GeomWant::Point, scan, at + ".points", f.id, 3);
                }
            },
            f.definition);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ConstructionPlaneFeature>(feature);
        std::vector<std::string> out;
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::PlaneOffsetDefinition>) {
                    addGeomNeeds(d.plane, ctx, out);
                } else if constexpr (std::is_same_v<D, protocol::PlaneAngleDefinition>) {
                    addGeomNeeds(d.axis, ctx, out);
                    addGeomNeeds(d.plane, ctx, out);
                } else if constexpr (std::is_same_v<D, protocol::PlaneMidDefinition>) {
                    addGeomNeeds(d.plane1, ctx, out);
                    addGeomNeeds(d.plane2, ctx, out);
                } else {
                    addGeomNeeds(d.points, ctx, out);
                }
            },
            f.definition);
        return out;
    }

    // The definition as stored (its values and references) and what each reference resolved to at this point of the rebuild, so
    // a change before the step that moves a face it uses rebuilds it, and nothing else does. Name, eye and component are not in it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ConstructionPlaneFeature>(feature);
        auto resolved = resolve(f, ctx);
        StepKey k;
        k.text = "constructionPlane\n" + protocol::toJsonValue(f.definition).dump();
        for (const ResolvedGeom& r : resolved->refs) k.text += "\n" + r.key;
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<protocol::ConstructionPlaneFeature>(feature);
        std::unique_ptr<PlaneResolved> own;
        const auto* refs = dynamic_cast<const PlaneResolved*>(resolved);
        if (!refs) {
            own = resolve(f, ctx);
            refs = own.get();
        }
        const std::string what = "Construction plane " + f.id;
        for (const ResolvedGeom& r : refs->refs)
            if (r.problem) return construction::failedStep(*r.problem);
        const construction::Outcome outcome = std::visit(
            [&](const auto& d) -> construction::Outcome {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::PlaneOffsetDefinition>) {
                    return construction::offsetPlane(*refs->refs[0].plane, d.distance.value);
                } else if constexpr (std::is_same_v<D, protocol::PlaneAngleDefinition>) {
                    return construction::anglePlane(*refs->refs[0].axis, *refs->refs[1].plane, d.angle.value);
                } else if constexpr (std::is_same_v<D, protocol::PlaneMidDefinition>) {
                    return construction::midPlane(*refs->refs[0].plane, *refs->refs[1].plane);
                } else {
                    (void)d;
                    return construction::threePointPlane(*refs->refs[0].point, *refs->refs[1].point, *refs->refs[2].point);
                }
            },
            f.definition);
        return construction::stepOutcome(outcome, what, f.id);
    }

private:
    static std::unique_ptr<PlaneResolved> resolve(const protocol::ConstructionPlaneFeature& f, const StepContext& ctx) {
        auto out = std::make_unique<PlaneResolved>();
        const std::string what = "Construction plane " + f.id;
        const auto add = [&](const protocol::GeomRef& ref, GeomWant want, const char* field) {
            out->refs.push_back(resolveGeom(ref, want, ctx, {what, f.id, field}));
        };
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::PlaneOffsetDefinition>) {
                    add(d.plane, GeomWant::Plane, "definition.plane");
                } else if constexpr (std::is_same_v<D, protocol::PlaneAngleDefinition>) {
                    add(d.axis, GeomWant::Axis, "definition.axis");
                    add(d.plane, GeomWant::Plane, "definition.plane");
                } else if constexpr (std::is_same_v<D, protocol::PlaneMidDefinition>) {
                    add(d.plane1, GeomWant::Plane, "definition.plane1");
                    add(d.plane2, GeomWant::Plane, "definition.plane2");
                } else {
                    if (d.points.size() != 3) throw EngineError(protocol::err::kInternal, what + ": a plane through points has " + std::to_string(d.points.size()) + " points.");
                    for (std::size_t i = 0; i < 3; ++i) add(d.points[i], GeomWant::Point, ("definition.points[" + std::to_string(i) + "]").c_str());
                }
            },
            f.definition);
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(constructionPlane, hc::features::ConstructionPlaneKind)
