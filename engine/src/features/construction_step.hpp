// The construction step kinds (constructionPlane, constructionAxis, constructionPoint) as one template: a step makes no body; it
// hands its stored definition to the functions of that definition's own file (features/construction_defs.hpp), chosen by the
// definition's protocol type, and publishes what the definition builds as ConstructionStepData (StepStatus.datum). The step files
// only name the protocol type, the step type and how messages name the step.
#pragma once

#include "features/construction_defs.hpp"

#include <memory>
#include <string>
#include <variant>
#include <vector>

namespace hc::features::construction {

template <class StepFeature>
class ConstructionStepKind : public FeatureKind {
public:
    // A datum, no body: its key does not depend on the display accuracy.
    bool buildsBodies() const override { return false; }

    void check(const protocol::Feature& feature, DocumentScan& scan, const std::string& where) const override {
        const auto& f = as<StepFeature>(feature);
        std::visit([&](const auto& d) { checkDefinition(d, scan, where + ".definition", f.id); }, f.definition);
    }

    std::vector<std::string> needs(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<StepFeature>(feature);
        std::vector<std::string> out;
        std::visit([&](const auto& d) { addDefinitionNeeds(d, ctx, out); }, f.definition);
        return out;
    }

    // The definition as stored (its values and references) and what it read at this point of the rebuild, so a change before the
    // step that moves something it uses rebuilds it, and nothing else does. Name, eye and component are not in it.
    StepKey key(const protocol::Feature& feature, const StepContext& ctx) const override {
        const auto& f = as<StepFeature>(feature);
        auto resolved = resolve(f, ctx);
        StepKey k;
        k.text = std::string(type()) + "\n" + protocol::toJsonValue(f.definition).dump() + resolved->definition->key;
        k.resolved = std::move(resolved);
        return k;
    }

    StepOutcome build(const protocol::Feature& feature, const StepContext& ctx, const Resolved* resolved) const override {
        const auto& f = as<StepFeature>(feature);
        std::unique_ptr<StepResolved> own;
        const auto* found = dynamic_cast<const StepResolved*>(resolved);
        if (!found) {
            own = resolve(f, ctx);
            found = own.get();
        }
        if (found->definition->problem) return failedStep(*found->definition->problem);
        const DefinitionSite site = siteOf(f);
        return std::visit([&](const auto& d) { return buildDefinition(d, *found->definition, ctx, site); }, f.definition);
    }

protected:
    // How messages name a step of the kind: "Construction plane".
    virtual const char* label() const = 0;

private:
    // What key() resolved, handed to build().
    struct StepResolved final : Resolved {
        std::unique_ptr<DefinitionResolved> definition;
    };

    DefinitionSite siteOf(const StepFeature& f) const { return {std::string(label()) + " " + f.id, f.id}; }

    std::unique_ptr<StepResolved> resolve(const StepFeature& f, const StepContext& ctx) const {
        auto out = std::make_unique<StepResolved>();
        const DefinitionSite site = siteOf(f);
        out->definition = std::visit([&](const auto& d) { return resolveDefinition(d, ctx, site); }, f.definition);
        return out;
    }
};

} // namespace hc::features::construction
