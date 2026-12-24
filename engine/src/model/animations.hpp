// The check of the animations of a document (HalfCubeDocument.animations): named lists of moves in time. The rebuild computes nothing from them; the application
// leaves them out of what it sends and works out the pictures itself. A document that has them is checked here like any other part of it.
#pragma once

#include "generated/protocol.hpp"

namespace hc::features {
class DocumentScan;
}

namespace hc::model {

// Claims the ids of the animations and of their moves: unique in the whole document, like every other id.
void claimAnimationIds(const protocol::HalfCubeDocument& doc, features::DocumentScan& scan);

// Throws EngineError(bad_document) for animations in a document of an older format, more animations or moves than allowed, an empty id, an empty or too long name or
// text, a move that ends too late, a value outside the bounds of its field, a turn that is none or a camera that cannot be set; EngineError(limit_exceeded) for a length beyond the model extent. What a
// move names is not checked: a target the document does not have is a lost target of the move, not a broken document, and so are moves that overlap and values
// beyond the limits of a joint. Nothing is done for a document without animations. The twin of the application's check (app/src/document/animations.ts); both are
// held against tests/fixtures/engine/animation-cases.json.
void checkAnimations(const protocol::HalfCubeDocument& doc);

} // namespace hc::model
