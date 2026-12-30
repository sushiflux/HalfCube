// The true size of a part as it is cut from stock, however it lies in the model.
//
//   round   length and diameter: the body reaches equally far all around an axis, and more than half of the way around it something round reaches that far
//   board   length, width and thickness along its own edges: a flat side and the material behind it. Of the ways a board can lie in a box, the smallest box counts,
//           so a slanted end or a slanted edge does not turn it
//
// What is mostly air in such a box (an angle, a profile, a tray, a bent tube) is neither, nor is a body of several separate pieces, and no size is given.
#pragma once

#include "drawing/parts_equal.hpp"
#include "generated/protocol.hpp"

#include <functional>
#include <optional>

namespace hc::drawing {

std::optional<protocol::DrawingPartSize> sizeOf(const PartForm& form, const std::function<void()>& checkpoint = {});

} // namespace hc::drawing
