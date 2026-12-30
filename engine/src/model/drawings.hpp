// The drawings of a document (protocol: HalfCubeDocument.drawings): checked here and otherwise not used. The lines, places and facts a sheet needs are asked for with
// commands of their own (drawing/commands.hpp).
#pragma once

#include "generated/protocol.hpp"

namespace hc::features {
class DocumentScan;
}

namespace hc::model {

// Claims the ids of the drawings, their sheets, views, dimensions, numbers, notes, centre lines, shapes, pictures, symbols, sketches and parts (each is used once in the whole document).
void claimDrawingIds(const protocol::HalfCubeDocument& doc, features::DocumentScan& scan);

// EngineError(bad_document) for a drawing that breaks a rule the reader of the messages cannot check: limits, numbers beyond the paper, texts, references inside the
// drawing. A reference to the model that finds nothing is no error. The same rules as drawingProblems in app/src/document/drawings.ts.
void checkDrawings(const protocol::HalfCubeDocument& doc);

} // namespace hc::model
