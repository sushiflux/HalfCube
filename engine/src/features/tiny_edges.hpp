// A body without the edges that are too short for the kernel to work with. A boolean leaves such edges where faces of its two arguments
// touch tangentially: the crossing of the faces is found a few millionths of a millimetre beside the point where the edges of the body already
// end, and the two points are farther apart than the tolerance, so the kernel joins them by an edge of that length. The body is valid, and
// most operations do not mind. The fillet builder does: it walks from edge to edge and finds no start on one that is shorter than its own
// accuracy, and then refuses a radius the body has room for.
//
// Nothing is moved: the curves and faces stay what they were, only the ends of each tiny edge become one vertex whose tolerance covers both.
#pragma once

#include "model/geometry.hpp"
#include "naming/carry.hpp"

#include <optional>
#include <string>

namespace hc::features {

// An edge up to this length (mm) is tiny: the accuracy the fillet builder computes its surfaces to (the default tolerance in space of
// BRepFilletAPI_MakeFillet), a tenth of the smallest radius a fillet may have.
inline constexpr double kTinyEdgeMm = 1e-4;

struct WithoutTinyEdges {
    model::BodyShape body;          // with the names of the body it comes from; a tiny edge has none any more
    naming::ShapeHistory history;   // what became of the parts of that body; holds what it needs
};

// Nothing when the body has no tiny edge, or when it cannot lose them without becoming another body: the result must be valid, with the same
// solids and faces and the same volume, and every other edge must stay. step: for the history of the names.
std::optional<WithoutTinyEdges> withoutTinyEdges(const model::BodyShape& body, const std::string& step);

} // namespace hc::features
