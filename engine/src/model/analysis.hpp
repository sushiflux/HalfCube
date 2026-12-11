// Analysis data for the zebra, the curvature map and the curvature comb: a triangle mesh of chosen faces with normals
// and principal curvatures per vertex, and curvature samples along edges evenly spaced by arc length. Everything is
// computed from the exact surfaces and curves of the body; the body itself (and the triangulation its display mesh was
// made from) is never touched.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <cstdint>
#include <string>
#include <vector>

namespace hc::model {

// Mesh of the analysed faces; buffer offsets in `mesh` are relative to the start of `block`.
struct SurfaceAnalysis {
    std::vector<protocol::CurvatureFace> faces;
    std::vector<std::string> missingFaces;
    protocol::CurvatureMesh mesh;
    std::vector<std::uint8_t> block;
    double meshMs = 0.0;
};

// Meshes the named faces of `body` (all faces when `names` is null; each name resolves like a single reference of a step,
// naming/resolve.hpp: the face of exactly that name or the one piece of it left, otherwise the name is in missingFaces) on a copy of the body without its triangulation,
// with only the chord deviation and angle of `accuracy`, and evaluates normals and principal curvatures at every mesh
// vertex. Sign convention of k1 >= k2: positive where the face is convex seen from outside (centre of curvature inside
// the material), so a boss is positive and a hole negative. Stops with EngineError(cancelled) "<what> was cancelled.".
SurfaceAnalysis analyseSurface(const BodyShape& body, const std::vector<std::string>* names, DisplayAccuracy accuracy, const CancelCheck& cancelled,
                               const std::string& what);

// One edge to sample: the body it belongs to (for the answer) and the edge itself.
struct CombEdge {
    std::string body;
    std::string meshKey;
    std::string name;
    TopoDS_Edge edge;
};

struct EdgeCombAnalysis {
    std::vector<protocol::CombCurve> curves;
    double spacing = 0.0;
    double totalLength = 0.0;
    protocol::CombSamples samples;
    std::vector<std::uint8_t> block;
};

// Samples the edges evenly by arc length with one spacing for all of them (total length / teeth). Each edge gets
// round(length / spacing) intervals, at least kMinOpenIntervals or kMinClosedIntervals, and one sample more than it
// has intervals (start and end included). The spacing never depends on the curvature.
inline constexpr int kMinOpenIntervals = 1;
inline constexpr int kMinClosedIntervals = 4;
EdgeCombAnalysis sampleEdgeComb(const std::vector<CombEdge>& edges, std::int64_t teeth, const CancelCheck& cancelled);

} // namespace hc::model
