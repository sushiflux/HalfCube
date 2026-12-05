// The kernel side of the primitive steps (box, cylinder, sphere, torus), without a document: each builder places one
// solid in the frame of the plane the user chose and names every face, edge and vertex of it by a fixed role, so a reference
// to "the top of box f5" keeps meaning exactly that face however the sizes change.
//
// Placement: the solid's own centre or base centre lies at (centerU, centerV) in the frame (frame.at), the sizes run along
// the frame's axes: width along u, depth along v, height along the normal (a negative height goes against it). Nothing is
// derived from a sketch and no sketch plane is worked out here: the plane is only where the solid stands (patent rule;
// Einschätzung, keine Rechtsberatung).
//
// Names (the step id in front of every one: f5:top):
//   box       faces   top (+normal), bottom (-normal), back (+v), front (-v), right (+u), left (-u)
//             edges   edge:<a>-<b>, the two faces it lies between, in the order top/bottom, back/front, right/left
//             vertices vertex:<a>-<b>-<c>, the three faces it lies between, in the same order
//   cylinder  faces   side, cap+ (at the +normal end), cap- (at the -normal end)
//             edges   edge:rim+, edge:rim- (the circles), edge:seam (the line on the side)
//             vertices vertex:seam+, vertex:seam- (the ends of the seam)
//   sphere    faces   sphere
//             edges   edge:seam (the meridian), edge:pole+, edge:pole- (the degenerate edges at the poles)
//             vertices vertex:pole+, vertex:pole-
//   torus     faces   torus
//             edges   edge:major (the outer circle in the plane of the ring), edge:minor (the circle of the tube)
//             vertices vertex:seam
// The roles follow the frame, not the order of the sizes: a box with a negative height has its top at the plane.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <optional>
#include <string>

namespace hc::features {

// The smallest size a primitive takes, mm: the kernel's own precision. A smaller size counts as 0 for the kernel.
inline constexpr double kMinPrimitiveSizeMm = 1e-7;

struct PrimitiveResult {
    std::optional<model::BodyShape> body;  // missing when the step failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
};

// All sizes in mm; every size above kMinPrimitiveSizeMm in absolute value (height: not 0; the others greater than 0; the torus
// minor diameter smaller than the major one) is a precondition the caller checked (the step's check()). step: the id of the step
// (the prefix of the names), what: how messages name it ("Box f5"). Asks `cancelled` after every kernel call and throws
// EngineError(cancelled) when it answers true. Checks the result with BRepCheck_Analyzer and its volume (the formula) and its
// face count, and gives result_invalid or result_implausible for a result that fails.
PrimitiveResult buildBox(const model::Frame& frame, double centerU, double centerV, double width, double depth, double height, bool symmetric, const std::string& step,
                         const std::string& what, const CancelCheck& cancelled = {});
PrimitiveResult buildCylinder(const model::Frame& frame, double centerU, double centerV, double diameter, double height, const std::string& step,
                              const std::string& what, const CancelCheck& cancelled = {});
PrimitiveResult buildSphere(const model::Frame& frame, double centerU, double centerV, double diameter, const std::string& step, const std::string& what,
                            const CancelCheck& cancelled = {});
PrimitiveResult buildTorus(const model::Frame& frame, double centerU, double centerV, double majorDiameter, double minorDiameter, const std::string& step,
                           const std::string& what, const CancelCheck& cancelled = {});

// The volumes the builders expect, by the formulas (mm^3).
double boxVolume(double width, double depth, double height);
double cylinderVolume(double diameter, double height);
double sphereVolume(double diameter);
double torusVolume(double majorDiameter, double minorDiameter);

} // namespace hc::features
