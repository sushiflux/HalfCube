// Reading the stored document into the engine's own models: the plane frames of the origin planes, sketches as
// sketch::Sketch (lengths in mm, angles in rad) and the structural checks of a whole document. Every failure is an
// EngineError with code bad_document whose message names the path of the offending part; a value beyond one of the
// model limits (maxModelExtentMm, maxSketchConstraints, maxSketchGeometry) is one with code limit_exceeded and its
// LimitDetail instead. The limits are checked before any solver or kernel call.
#pragma once

#include "generated/protocol.hpp"
#include "sketch/sketch.hpp"

#include <string>

namespace hc::model {

struct Vec3d {
    double x = 0.0, y = 0.0, z = 0.0;
};

inline Vec3d operator+(Vec3d a, Vec3d b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline Vec3d operator*(Vec3d a, double s) { return {a.x * s, a.y * s, a.z * s}; }

// Placement of a sketch plane: sketch point (u, v) lies at origin + u * u + v * v; normal = u x v.
struct Frame {
    Vec3d origin, u, v, normal;

    Vec3d at(double pu, double pv) const { return origin + u * pu + v * pv; }
    // The same plane moved along its normal by distance mm.
    Frame offset(double distance) const { return {origin + normal * distance, u, v, normal}; }
};

// xy: u +X, v +Y, n +Z; xz: u +X, v +Z, n -Y; yz: u +Y, v +Z, n +X (fixed in the protocol).
Frame frameOf(const protocol::PlaneRef& plane);
protocol::PlaneFrame toProtocol(const Frame& f);

// A length or coordinate in mm: throws EngineError(bad_document) when it is not finite and EngineError(limit_exceeded,
// modelExtent) when its absolute value is above maxModelExtentMm. where names the value in the message.
void checkModelExtent(double mm, const std::string& where);

// The model limits of one stored sketch: the counts first (before anything walks the lists), then every point
// coordinate, circle radius and length dimension. Throws like checkModelExtent, or limit_exceeded with sketchConstraints
// or sketchGeometry.
void checkSketchLimits(const protocol::SketchData& data, const std::string& path);

// The sketch in the solver's terms. path names the sketch in messages, e.g. "sketch" or "document.timeline[0].sketch".
// Checks the limits first (checkSketchLimits). Throws EngineError(bad_document) for wrong units, unknown references or
// kinds that do not fit their references.
sketch::Sketch toSketch(const protocol::SketchData& data, const std::string& path);

// Structural checks of a whole document (format, unique ids, the bodies the extrusions create, references to
// earlier sketches) and its model limits (every sketch with checkSketchLimits, extrusion distances, length parameters).
// The rest of a sketch is checked when it is read. Throws EngineError(bad_document) or EngineError(limit_exceeded).
void checkDocument(const protocol::HalfCubeDocument& doc);

} // namespace hc::model
