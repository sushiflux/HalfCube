// sketch.curveOps (protocol/parts/sketch/sketch-modify.json): geometry the sketch modify tools need and the application cannot
// work out exactly or cheaply itself, for one sketch, keeping nothing between commands (like sketch.solve).
//   op cuts          where the curves of the sketch (own ones, construction curves too, and the projected ones) cut each other
//                    and where lines, arcs and ellipse arcs would meet the others when extended, with the same intersection
//                    computation the regions are cut with (model/profile_curves.hpp, curves::intersect / selfIntersect);
//   op offsetApprox  one non-rational B-spline that approximates the offset of one curve (Geom2d_OffsetCurve approximated by
//                    Geom2dConvert_ApproxCurve; OCCT counts the offset side the other way round than the protocol).
// The sketch is read and checked like the sketch of sketch.solve (model::readSketch, path "sketch"): EngineError bad_document or
// limit_exceeded naming the path; projected geometry is checked like sketch.solve's (bad_message, limit_exceeded). What the op
// cannot compute (offset_too_large, curve_not_found, kernel_failed) is a normal answer with SketchCurveOpsResult::problem.
//
// The sources of this module are every engine/src/sketch_ops/*.cpp (engine/CMakeLists.txt collects them), so the module can be
// split into further files without touching the build.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"

namespace hc::sketch_ops {

// Answers one sketch.curveOps command. Checks `cancelled` between larger steps (EngineError cancelled).
protocol::SketchCurveOpsResult run(const protocol::SketchCurveOpsCommand& command, const CancelCheck& cancelled);

} // namespace hc::sketch_ops
