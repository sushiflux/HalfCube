// model.maxValue: the largest value of one number of one step that still builds (roadmap 3.4). The step is built again and again with
// other values on the bodies the last model.sync left before it (Model::probe), exactly as model.sync builds it, so "builds" means what it
// means there: the kind reports no error, its own checks of the result (BRepCheck_Analyzer, plausibility) included. Nothing of it is kept.
//
// The search halves the interval between a magnitude that builds and one that fails (bisection), starting from what the caller knows and
// from the upper end the geometry gives (the diagonal of the bodies for a length, just under 90 degrees for an angle). A failing try that
// names a limit of its own shortens the way: offset_face_through tells the largest distance it checks as safe (values.allowed), and
// shell_too_thick the smallest radius of curvature a wall must stay below (values.radius). A problem that has nothing to do with the
// value (a lost reference, a step before that failed) ends the search at once with state none.
//
// The search must never hold up the preview: `yield` answers true as soon as a newer command waits, and then the search stops at the next
// break point of the kernel and answers interrupted with what it knows, so the caller can go on later from there (knownValid and
// knownInvalid). The time limit stops it the same way. A cancel throws EngineError(cancelled) as for every command.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"

namespace hc::model {

// stepJson: the step as the command's document has it (the raw JSON of document.timeline[i]), so the value can be set at any path.
protocol::MaxValueResult maxValue(Model& model, const protocol::ModelMaxValueCommand& command, const protocol::Json& stepJson, const CancelCheck& cancelled,
                                  const CancelCheck& yield);

// The JSON value at a path of field names and 0-based indexes ("sets[0].variable.end"), or null when the path does not lead to one.
// Throws EngineError(bad_message) for a path that is not written that way.
protocol::Json* jsonAtPath(protocol::Json& root, const std::string& path, const char* what);

} // namespace hc::model
