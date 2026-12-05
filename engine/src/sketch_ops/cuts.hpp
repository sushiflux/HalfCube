// sketch.curveOps op cuts (see sketch_ops.hpp and the protocol text of CurveOpCuts).
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "sketch_ops/curve_set.hpp"

#include <vector>

namespace hc::sketch_ops {

// One entry per curve of `curves`, in their order: where it is cut by the others (and by itself, a spline or conic) and, for lines,
// arcs and ellipse arcs, where their extensions would meet the others. Checks `cancelled` inside the loops. Throws EngineError
// limit_exceeded (curveCuts) as soon as the answer would list more than `maxPlaces` places, cuts and extension hits together
// (protocol::kMaxCurveCuts; a test passes a smaller number), so an answer too large for one frame is refused in words.
std::vector<protocol::CurveCuts> computeCuts(const std::vector<CurveRec>& curves, const CancelCheck& cancelled,
                                             std::size_t maxPlaces = protocol::kMaxCurveCuts);

} // namespace hc::sketch_ops
