// The construction axis step: the axis of a round face (cylinder, cone, torus, surface of
// revolution), the line of a straight edge, or the line through two points. It makes no body; it publishes its axis as
// ConstructionStepData (features/construction_data.hpp, StepStatus.datum), which later steps read through a ConstructionGeomRef (a
// revolution's axis, a pattern direction, an angled plane). The face, edge or points are found by their persistent names at every
// rebuild (features/geom_ref.hpp, never guessed): a face that is not round or an edge that is not straight fails with
// reference_unsuitable, two points in one place with datum_degenerate.
#include "features/construction_data.hpp"
#include "features/construction_ops.hpp"
#include "features/kind_stub.hpp"

#include <type_traits>
#include <variant>

namespace hc::features {

namespace {

// What key() resolved: the face or the edge as an axis (one reference), or the two points in the order of the definition.
struct AxisResolved final : Resolved {
    std::vector<ResolvedGeom> refs;
};

class ConstructionAxisKind final : public FeatureKind {
public:
    const char* type() const override { return "constructionAxis"; }
    // A datum, no body: its key does not depend on the display accuracy.
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ConstructionAxisFeature>(feature);
        const std::string at = where + ".definition";
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::AxisThroughFaceDefinition>) {
                    checkBodyPart(d.face.body, d.face.face, scan, at + ".face", f.id);
                } else if constexpr (std::is_same_v<D, protocol::AxisAlongEdgeDefinition>) {
                    checkBodyPart(d.edge.body, d.edge.edge, scan, at + ".edge", f.id);
                } else {
                    checkGeomRef(d.point1, GeomWant::Point, scan, at + ".point1", f.id);
                    checkGeomRef(d.point2, GeomWant::Point, scan, at + ".point2", f.id);
                }
            },
            f.definition);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ConstructionAxisFeature>(feature);
        std::vector<std::string> out;
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::AxisThroughFaceDefinition>) {
                    addPartNeeds(d.face.body, d.face.face, ctx, out);
                } else if constexpr (std::is_same_v<D, protocol::AxisAlongEdgeDefinition>) {
                    addPartNeeds(d.edge.body, d.edge.edge, ctx, out);
                } else {
                    addGeomNeeds(d.point1, ctx, out);
                    addGeomNeeds(d.point2, ctx, out);
                }
            },
            f.definition);
        return out;
    }

    // The definition as stored and what each reference resolved to at this point of the rebuild (the axis a face or edge gives, the
    // places of the points), so a change before the step that moves a corner it uses rebuilds it, and nothing else does. Name, eye and
    // component are not in it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ConstructionAxisFeature>(feature);
        auto resolved = resolve(f, ctx);
        StepKey k;
        k.text = "constructionAxis\n" + protocol::toJsonValue(f.definition).dump();
        for (const ResolvedGeom& r : resolved->refs) k.text += "\n" + r.key;
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<protocol::ConstructionAxisFeature>(feature);
        std::unique_ptr<AxisResolved> own;
        const auto* found = dynamic_cast<const AxisResolved*>(resolved);
        if (!found) {
            own = resolve(f, ctx);
            found = own.get();
        }
        const std::string what = "Construction axis " + f.id;
        for (const ResolvedGeom& r : found->refs)
            if (r.problem) return construction::failedStep(*r.problem);
        if (std::holds_alternative<protocol::AxisTwoPointsDefinition>(f.definition))
            return construction::stepOutcome(construction::twoPointAxis(*found->refs[0].point, *found->refs[1].point), what, f.id);
        return construction::stepOutcome(construction::axisDatum(*found->refs[0].axis), what, f.id);
    }

private:
    // The face or the edge as a GeomRef, resolved as an axis with the naming rules of geom_ref (reference_lost, reference_ambiguous,
    // upstream_failed, reference_unsuitable for a face that is not round or an edge that is not straight); two points resolved as points.
    static std::unique_ptr<AxisResolved> resolve(const protocol::ConstructionAxisFeature& f, const StepContext& ctx) {
        auto out = std::make_unique<AxisResolved>();
        const std::string what = "Construction axis " + f.id;
        std::visit(
            [&](const auto& d) {
                using D = std::decay_t<decltype(d)>;
                if constexpr (std::is_same_v<D, protocol::AxisThroughFaceDefinition>) {
                    protocol::BodyFaceGeomRef ref;
                    ref.kind = "bodyFace";
                    ref.face = d.face;
                    out->refs.push_back(resolveGeom(protocol::GeomRef{ref}, GeomWant::Axis, ctx, {what, f.id, "definition.face"}));
                } else if constexpr (std::is_same_v<D, protocol::AxisAlongEdgeDefinition>) {
                    protocol::BodyEdgeGeomRef ref;
                    ref.kind = "bodyEdge";
                    ref.edge = d.edge;
                    out->refs.push_back(resolveGeom(protocol::GeomRef{ref}, GeomWant::Axis, ctx, {what, f.id, "definition.edge"}));
                } else {
                    out->refs.push_back(resolveGeom(d.point1, GeomWant::Point, ctx, {what, f.id, "definition.point1"}));
                    out->refs.push_back(resolveGeom(d.point2, GeomWant::Point, ctx, {what, f.id, "definition.point2"}));
                }
            },
            f.definition);
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(constructionAxis, hc::features::ConstructionAxisKind)
