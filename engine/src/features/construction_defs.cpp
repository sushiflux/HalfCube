// The shared pieces of the construction definitions (features/construction_defs.hpp).
#include "features/construction_defs.hpp"

#include "model/document.hpp"

#include <cmath>
#include <type_traits>
#include <utility>
#include <variant>

namespace hc::features::construction {

void addGeom(GeomsResolved& into, const protocol::GeomRef& ref, GeomWant want, const StepContext& ctx, const DefinitionSite& site,
             const std::string& field) {
    ResolvedGeom r = resolveGeom(ref, want, ctx, {site.what, site.step, field});
    into.key += "\n" + r.key;
    if (r.problem && !into.problem) into.problem = r.problem;
    into.refs.push_back(std::move(r));
}

const GeomsResolved& geomsOf(const DefinitionResolved& resolved) {
    const auto* g = dynamic_cast<const GeomsResolved*>(&resolved);
    if (!g) throw EngineError(protocol::err::kInternal, "A construction definition was built from what another one resolved.");
    return *g;
}

void checkAngle(const protocol::Quantity& angle, DocumentScan& scan, const std::string& where, const std::string& step) {
    if (angle.unit != "deg") scan.bad(where + " (" + step + ") is an angle and needs the unit deg, got " + angle.unit + ".");
    if (!std::isfinite(angle.value)) scan.bad(where + " (" + step + ") is not a finite number.");
}

void checkPathPosition(const protocol::PathPosition& position, DocumentScan& scan, const std::string& where, const std::string& step) {
    std::visit(
        [&](const auto& p) {
            using P = std::decay_t<decltype(p)>;
            if constexpr (std::is_same_v<P, protocol::PathFractionPosition>) {
                if (!std::isfinite(p.fraction.value)) scan.bad(where + ".fraction (" + step + ") is not a finite number.");
            } else {
                const std::string at = where + ".distance (" + step + ")";
                model::checkModelExtent(model::lengthValue(p.distance, at), at);
            }
        },
        position);
}

std::unique_ptr<DefinitionResolved> nothingResolved() { return std::make_unique<GeomsResolved>(); }

StepOutcome notBuiltYet(const DefinitionSite& site, const char* way) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem =
        makeProblem(protocol::problem::kUnsupportedFeature, site.what + " is not built: this engine does not build " + way + " yet.", {site.step});
    return out;
}

} // namespace hc::features::construction
