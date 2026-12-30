// The check of the links of a document (HalfCubeDocument.links): components that stay the part of another project file. The rebuild computes nothing from them;
// the application leaves them out of what it sends. A document that has them is checked here like any other part of it.
#pragma once

#include "generated/protocol.hpp"

#include <string>

namespace hc::model {

// Throws EngineError(bad_document) for links in a document of an older format, more of them than allowed, a component that cannot be linked or is linked twice, a
// digest, a project id, a file name or a folder that is none, and for a linked part that is mixed with the rest of the document: everything that carries the mark of
// a linked component in its id lies in that part, and nothing else does. A file name that could lead anywhere but to one file in one folder is refused, because the
// application looks for the file by it. The same project may be linked by several components. Nothing is done for a document without links. After the check of the
// occurrences, which it builds on. The twin of the application's check (app/src/document/links.ts); both are held against tests/fixtures/engine/link-cases.json.
void checkLinks(const protocol::HalfCubeDocument& doc);

// Whether a UTF-8 text has a line break, another control character or one that turns the direction of writing: it would show as another text than it is.
bool hasHiddenCharacter(const std::string& text);

} // namespace hc::model
