// The one place that decides whether later steps of the timeline may work on the bodies of a base step (cadImport): read them, change
// them, use their faces, edges and vertices as references. Every step reads bodies through features::StepContext::body, which asks
// importedBodyLocked; when it says yes, the body is not handed out and the step reports it with missingBodyProblem, which asks again for
// its message. Switching kLaterStepsWorkOnImportedBodies off is the whole change: the base step itself still builds and shows its
// bodies, they can still be exported, measured and inspected.
#pragma once

#include "generated/protocol.hpp"

#include <string>

namespace hc::features {

inline constexpr bool kLaterStepsWorkOnImportedBodies = true;

// Whether the body made by `creatorStep` (Body.createdBy) is a body of a base step that later steps may not work on.
bool importedBodyLocked(const protocol::HalfCubeDocument& doc, const std::string& creatorStep);

} // namespace hc::features
