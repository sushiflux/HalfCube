#include "features/imported_bodies.hpp"

#include <variant>

namespace hc::features {

bool importedBodyLocked(const protocol::HalfCubeDocument& doc, const std::string& creatorStep) {
    if constexpr (kLaterStepsWorkOnImportedBodies) {
        (void)doc;
        (void)creatorStep;
        return false;
    } else {
        for (const auto& step : doc.timeline)
            if (std::visit([&](const auto& s) { return s.id == creatorStep && s.type == protocol::CadImportFeature{}.type; }, step)) return true;
        return false;
    }
}

} // namespace hc::features
