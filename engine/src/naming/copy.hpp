// Names of transformed copies (patterns, mirrors): a copy of a body or a tool keeps every name of its source with "@<copy>"
// appended, so f3:side:l2 of copy 4 is f3:side:l2@4 and of a mirror image f3:side:l2@m. The copy word is the copy's own
// place in its layout (the pattern index, "m" for a mirror), never its position in a list: leaving out a copy (a skipped
// place of a pattern) does not rename the others, so references to them stay valid.
//
// Piece numbers of later cuts follow the copy word (f3:side:l2@4#1), so the three rules of naming/resolve.hpp work on
// copied names unchanged.
#pragma once

#include "model/geometry.hpp"

#include <gp_Trsf.hxx>

#include <string>

namespace hc::naming {

// "<name>@<copy>". copy must be non-empty and contain neither '@', '#' nor ':' (EngineError(internal) otherwise).
std::string copyName(const std::string& name, const std::string& copy);

// A transformed copy of a body: the shape moved, turned, mirrored or scaled by trsf (BRepBuilderAPI_Transform with its own
// geometry, so the copy shares nothing with the source and a mirror gives a proper solid), every face, edge and vertex
// named copyName(source name, copy). history.step = step, one entry per name: <source name> generated <copy name>.
// The copy is not checked here: the kind checks it like any tool body (features::checkTool). Throws EngineError(internal)
// when the kernel refuses the transformation or a named part has no image in the copy.
model::BodyShape transformedCopy(const model::BodyShape& source, const gp_Trsf& trsf, const std::string& copy, const std::string& step);

} // namespace hc::naming
