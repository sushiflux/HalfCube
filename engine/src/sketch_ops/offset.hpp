// sketch.curveOps op offsetApprox (see sketch_ops.hpp and the protocol text of CurveOpOffsetApprox).
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "sketch_ops/curve_set.hpp"

#include <vector>

namespace hc::sketch_ops {

// The answer to one offsetApprox request: the offset spline, or the problem (curve_not_found, offset_too_large, kernel_failed)
// in `result.problem`; `result.op` and `result.timeMs` are left to the caller.
void offsetApprox(const std::vector<CurveRec>& curves, const protocol::CurveOpOffsetApprox& op, const CancelCheck& cancelled,
                  protocol::SketchCurveOpsResult& result);

namespace detail {

// The largest curvature of the curve on one side (+1 left of its direction, -1 right): positive where its centre of curvature lies on
// that side, 0 when it bends away from it everywhere. Sampled densely; only real peaks are refined (a curve of constant curvature, a
// circle or an arc, has none and costs the samples only). `refined`, when given, receives how many peaks were refined.
double sideCurvature(const model::curves::PlaneCurve& g, double side, int* refined = nullptr);

} // namespace detail

} // namespace hc::sketch_ops
