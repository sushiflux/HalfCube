// The plane of a sketch on a planar body face, without the geometry kernel: the frame rule (origin, u, v from the
// face's plane and the stored up direction), the up direction a new sketch gets, the checks of a frame and of projected
// geometry that a client sends with sketch.solve, and the ids of projected geometry. Kept free of OCCT so the rule can
// be tested directly and stays identical to the client's copy (both read the same table of cases).
#pragma once

#include "generated/protocol.hpp"
#include "model/document.hpp"

#include <optional>
#include <string>
#include <string_view>

namespace hc::model {

// Within this angle a face counts as horizontal at creation, and a stored up direction counts as lying on the normal.
inline constexpr double kSketchPlaneToleranceDeg = 1.0;

// Prefixes of the ids of projected geometry: a curve is named after its edge, an end point after its vertex (edges that
// meet there share it), the centre of a circle or arc after its edge.
inline constexpr std::string_view kProjectedEdge = "@edge:";
inline constexpr std::string_view kProjectedVertex = "@vertex:";
inline constexpr std::string_view kProjectedCenter = "@center:";

inline bool isProjectedId(std::string_view id) {
    return id.starts_with(kProjectedEdge) || id.starts_with(kProjectedVertex) || id.starts_with(kProjectedCenter);
}
inline std::string projectedEdgeId(const std::string& edgeName) { return std::string(kProjectedEdge) + edgeName; }
inline std::string projectedVertexId(const std::string& vertexName) { return std::string(kProjectedVertex) + vertexName; }
inline std::string projectedCenterId(const std::string& edgeName) { return std::string(kProjectedCenter) + edgeName; }

// The up direction a new sketch on a face with this outward normal gets (unit length; normal need not be unit length):
// a face within kSketchPlaneToleranceDeg of horizontal takes u = X projected into the plane and up = n x u (the top side
// then has u +X, v +Y like the plane xy, the underside u +X, v -Y); every other face takes Z projected into the plane,
// so v points up the face.
Vec3d defaultSketchUp(Vec3d normal);

// The frame of a sketch on a face: origin = the model origin moved perpendicularly onto the plane through point with this
// normal, v = up projected into the plane, u = v x n (so n = u x v). When up lies within kSketchPlaneToleranceDeg of the
// normal, the axes come from defaultSketchUp instead and turned is set. normal and up need not be unit length but must be
// finite and not zero (checkDocument makes sure of up; the normal comes from the kernel).
Frame faceSketchFrame(Vec3d point, Vec3d normal, Vec3d up, bool& turned);

// The frame as sent with sketch.solve: every number finite, u, v and normal unit vectors, perpendicular and right-handed
// (normal = u x v), each within 1e-9; otherwise EngineError(bad_message) naming field. An origin coordinate beyond
// maxModelExtentMm is EngineError(limit_exceeded, modelExtent).
Frame checkedFrame(const protocol::PlaneFrame& frame, const std::string& field);

// Projected geometry as sent with sketch.solve: ids of the right form and unique, lines, circles and arcs on its own
// points, finite coordinates and radii within maxProjectedReachMm (projected geometry is exempt from maxModelExtentMm in
// sketch coordinates), radii greater than 0; otherwise EngineError(bad_message) naming field. More elements than
// maxProjectedGeometry are EngineError(limit_exceeded, projectedGeometry); the sketch's own elements are counted apart.
void checkProjected(const protocol::ProjectedGeometry& projected, const std::string& field);

// Why the projected geometry model.sync worked out for a face cannot be solved, or nothing: more elements than
// maxProjectedGeometry (projected_too_many), or, never expected, a value beyond maxProjectedReachMm (extent_exceeded). Only
// that sketch step fails with it; a whole rebuild never fails for the face a sketch lies on. sketch, body and face name it.
std::optional<protocol::Problem> projectedLimitProblem(const protocol::ProjectedGeometry& projected, const std::string& sketch, const std::string& body,
                                                       const std::string& face);

// Sorts every list of the projected geometry by id (the order the protocol promises and the solver builds them in).
void sortProjected(protocol::ProjectedGeometry& projected);

} // namespace hc::model
