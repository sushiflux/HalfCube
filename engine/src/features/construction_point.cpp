// The construction point step: a point at a corner of a body. It makes no body; it publishes its point
// as ConstructionStepData (features/construction_data.hpp, StepStatus.datum), which later steps read through a ConstructionGeomRef
// (a point of an axis or a plane through points). The corner is found by its persistent name at every rebuild (features/geom_ref.hpp,
// never guessed): reference_lost when it is gone, reference_ambiguous when its name now fits several corners.
#include "features/construction_data.hpp"
#include "features/construction_ops.hpp"
#include "features/kind_stub.hpp"

namespace hc::features {

namespace {

// What key() resolved: the corner as a point.
struct PointResolved final : Resolved {
    ResolvedGeom vertex;
};

class ConstructionPointKind final : public FeatureKind {
public:
    const char* type() const override { return "constructionPoint"; }
    // A datum, no body: its key does not depend on the display accuracy.
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<protocol::ConstructionPointFeature>(feature);
        const auto& d = std::get<protocol::PointAtVertexDefinition>(f.definition);
        checkBodyPart(d.vertex.body, d.vertex.vertex, scan, where + ".definition.vertex", f.id);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ConstructionPointFeature>(feature);
        std::vector<std::string> out;
        const auto& d = std::get<protocol::PointAtVertexDefinition>(f.definition);
        addPartNeeds(d.vertex.body, d.vertex.vertex, ctx, out);
        return out;
    }

    // The definition as stored and the place the corner has at this point of the rebuild. Name, eye and component are not in it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<protocol::ConstructionPointFeature>(feature);
        auto resolved = resolve(f, ctx);
        StepKey k;
        k.text = "constructionPoint\n" + protocol::toJsonValue(f.definition).dump() + "\n" + resolved->vertex.key;
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<protocol::ConstructionPointFeature>(feature);
        std::unique_ptr<PointResolved> own;
        const auto* found = dynamic_cast<const PointResolved*>(resolved);
        if (!found) {
            own = resolve(f, ctx);
            found = own.get();
        }
        if (found->vertex.problem) return construction::failedStep(*found->vertex.problem);
        return construction::stepOutcome(construction::pointDatum(*found->vertex.point), "Construction point " + f.id, f.id);
    }

private:
    static std::unique_ptr<PointResolved> resolve(const protocol::ConstructionPointFeature& f, const StepContext& ctx) {
        auto out = std::make_unique<PointResolved>();
        const auto& d = std::get<protocol::PointAtVertexDefinition>(f.definition);
        protocol::BodyVertexGeomRef ref;
        ref.kind = "bodyVertex";
        ref.vertex = d.vertex;
        out->vertex = resolveGeom(protocol::GeomRef{ref}, GeomWant::Point, ctx, {"Construction point " + f.id, f.id, "definition.vertex"});
        return out;
    }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(constructionPoint, hc::features::ConstructionPointKind)
