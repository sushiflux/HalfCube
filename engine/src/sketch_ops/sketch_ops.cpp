// sketch.curveOps, see sketch_ops.hpp: the request, the sketch and the projected geometry are read and checked as for
// sketch.solve, then the op runs on the curves of the sketch (curve_set.hpp): cuts.cpp, offset.cpp.
#include "sketch_ops/sketch_ops.hpp"

#include "model/document.hpp"
#include "model/sketch_plane.hpp"
#include "sketch_ops/curve_set.hpp"
#include "sketch_ops/cuts.hpp"
#include "sketch_ops/offset.hpp"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <string>
#include <variant>

namespace hc::sketch_ops {

namespace {

std::string number(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

// The bounds of op offsetApprox (the generated reader does not hold numbers to the bounds the protocol states).
void checkOffsetRequest(const protocol::CurveOpOffsetApprox& op) {
    constexpr double kMaxExtent = static_cast<double>(protocol::kMaxModelExtentMm);
    if (!std::isfinite(op.distance) || op.distance == 0.0 || std::abs(op.distance) > kMaxExtent)
        throw EngineError(protocol::err::kBadMessage, "The field \"op.distance\" is " + number(op.distance) + " mm; an offset is a finite length other than 0 mm, at most " +
                                                          number(kMaxExtent) + " mm in absolute value.");
    if (!(op.tolerance >= 1e-7 && op.tolerance <= 1.0))
        throw EngineError(protocol::err::kBadMessage, "The field \"op.tolerance\" is " + number(op.tolerance) + " mm; it lies between 1e-7 mm and 1 mm.");
}

} // namespace

protocol::SketchCurveOpsResult run(const protocol::SketchCurveOpsCommand& command, const CancelCheck& cancelled) {
    const auto started = std::chrono::steady_clock::now();
    throwIfCancelled(cancelled, "Command \"sketch.curveOps\"");
    if (const auto* offset = std::get_if<protocol::CurveOpOffsetApprox>(&command.op)) checkOffsetRequest(*offset);
    if (command.projected) model::checkProjected(*command.projected, "projected");
    const model::SketchInput input = model::readSketch(command.sketch, "sketch", command.projected ? &*command.projected : nullptr);
    const std::vector<CurveRec> curves = collectCurves(input);

    protocol::SketchCurveOpsResult result;
    if (std::holds_alternative<protocol::CurveOpCuts>(command.op)) {
        result.op = "cuts";
        result.cuts = computeCuts(curves, cancelled);
    } else {
        result.op = "offsetApprox";
        offsetApprox(curves, std::get<protocol::CurveOpOffsetApprox>(command.op), cancelled, result);
    }
    result.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    return result;
}

} // namespace hc::sketch_ops
