// The commands behind the drawings of a document (protocol/parts/inspect/drawing.json). Each is one function in one source file of its own. Like the inspecting
// commands (inspect/commands.hpp) they only look at the bodies of the last model.sync; no body, name or display mesh is changed.
//
// What all of them promise: a body, a line or a reference that cannot be answered for is named in the answer, never left out silently, and nothing is taken for
// something else because it looks alike.
#pragma once

#include "generated/protocol.hpp"
#include "inspect/inspect_context.hpp"
#include "model/answer.hpp"

namespace hc::drawing {

model::Answer<protocol::DrawingViewsResult> views(const protocol::DrawingViewsCommand& command, const inspect::InspectContext& context);        // views.cpp
model::Answer<protocol::DrawingAnchorsResult> anchors(const protocol::DrawingAnchorsCommand& command, const inspect::InspectContext& context);  // anchors.cpp
model::Answer<protocol::DrawingFactsResult> facts(const protocol::DrawingFactsCommand& command, const inspect::InspectContext& context);        // facts.cpp
model::Answer<protocol::DrawingSectionResult> section(const protocol::DrawingSectionCommand& command, const inspect::InspectContext& context);  // section.cpp
model::Answer<protocol::DrawingPartsResult> parts(const protocol::DrawingPartsCommand& command, const inspect::InspectContext& context);        // parts.cpp
model::Answer<protocol::DrawingSpotsResult> spots(const protocol::DrawingSpotsCommand& command, const inspect::InspectContext& context);        // spots.cpp
model::Answer<protocol::DrawingThicknessResult> thickness(const protocol::DrawingThicknessCommand& command, const inspect::InspectContext& context);  // thickness.cpp

} // namespace hc::drawing
