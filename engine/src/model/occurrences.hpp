// The check of the occurrences of a document: one component at several places (HalfCubeDocument.occurrences), and the spaces this makes. The rebuild
// computes nothing from them; the application leaves them out of what it sends, and a document that has them is checked here like any other part of it.
#pragma once

#include "generated/protocol.hpp"

namespace hc::features {
class Registry;
}

namespace hc::model {

// Throws EngineError(bad_document) for occurrences that name nothing, a turn that is none, a circle, more levels or places than allowed, and for a step
// that works in two spaces; EngineError(limit_exceeded) for a place beyond the model extent. Nothing is done for a document without occurrences. Call it
// last in checkDocument: ids, the tree of components and the references of the steps are right then. The twin of the application's check
// (app/src/document/occurrence-rules.ts); both are held against tests/fixtures/engine/occurrence-cases.json.
void checkOccurrences(const protocol::HalfCubeDocument& doc, const features::Registry& registry);

} // namespace hc::model
