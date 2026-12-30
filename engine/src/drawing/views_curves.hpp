// The curves of a finished view: hidden ones that lie under visible ones are taken out, the box around them, and how they are written into the payload.
#pragma once

#include "drawing/views_hidden.hpp"
#include "generated/protocol.hpp"

#include <optional>
#include <vector>

namespace hc::drawing {

// Takes out the hidden pieces that visible ones cover completely, together if need be: they would only make the line above them thicker.
// False: it was stopped, and the pieces are as they were.
bool dropCovered(std::vector<Piece>& pieces, const StopCheck& stop = {});

// Around every curve, exactly for all but splines, whose box is tight within a micrometre. Nothing for an empty list.
std::optional<protocol::DrawingBox> boxAround(const std::vector<Piece>& pieces);

// Appends the numbers of a curve in the layout of DrawingViewResult.numbers.
void writeNumbers(const features::PlaneCurve& curve, std::vector<double>& numbers);

} // namespace hc::drawing
