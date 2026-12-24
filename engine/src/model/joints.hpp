// The check of the joints of a document (HalfCubeDocument.joints): two parts of an assembly connected so that one moves on the other. The rebuild computes
// nothing from them; the application leaves them out of what it sends and works out the places of the parts itself (assembly.solve for loops). A document
// that has them is checked here like any other part of it.
#pragma once

#include "generated/protocol.hpp"

namespace hc::model {

// Throws EngineError(bad_document) for joints that name a component or an occurrence the document does not have, a way to a part that leaves the spaces the
// occurrences make, both sides on one part, a count of values that does not fit the kind, an offset or angle beside asBuilt, a turn that is none or a direction
// X that is none; EngineError(limit_exceeded) for a length beyond the model extent. What the geometry of a side names is not checked: a reference the model
// cannot find is a lost reference of the joint, not a broken document. Nothing is done for a document without joints. Call it after checkOccurrences: the
// components and occurrences are right then. The twin of the application's check (app/src/document/joint-rules.ts); both are held against
// tests/fixtures/engine/joint-cases.json.
void checkJoints(const protocol::HalfCubeDocument& doc);

} // namespace hc::model
