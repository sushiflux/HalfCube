// The sketches on the sheets of a drawing (protocol: DrawingSheetSketch): checked here, solved by sketch.solve like any other sketch.
#pragma once

#include "generated/protocol.hpp"

#include <string>

namespace hc::model {

// EngineError(bad_document) for a sketch on a sheet that breaks a rule the reader of the messages cannot check. What passes is a sketch sketch.solve never refuses as
// damaged or as too large. That its view is there is checked with the sheet. The same rules as sheetSketchProblems in app/src/document/drawing-sketch.ts.
void checkSheetSketch(const protocol::DrawingSheetSketch& sketch, const std::string& path);

} // namespace hc::model
