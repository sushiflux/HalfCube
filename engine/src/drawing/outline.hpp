// Outlines of straight lines in a flat picture, the last corner joined with the first: whether one crosses or touches itself, and whether two share a place. The
// application asks the first with the same steps (app/src/document/outline.ts), so both say the same of every outline.
#pragma once

#include "generated/protocol.hpp"

#include <vector>

namespace hc::drawing {

enum class OutlineIssue { None, Crosses, Flat };

// Of an outline of at least three corners. Flat: it encloses nothing.
OutlineIssue outlineIssue(const std::vector<protocol::DrawingViewPoint>& points);

// Whether two sound outlines overlap or touch each other.
bool outlinesMeet(const std::vector<protocol::DrawingViewPoint>& a, const std::vector<protocol::DrawingViewPoint>& b);

} // namespace hc::drawing
