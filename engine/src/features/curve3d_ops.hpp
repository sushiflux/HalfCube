// The kernel side of the 3D curve step (features/curve3d.cpp): the curve where two surfaces meet, sketch curves laid onto faces, a smooth
// curve through points, the order of the pieces, their names and the polyline the view draws. No document is needed, so the tests can drive
// it with plain faces, planes, edges and points.
//
// Build rules (they decide how the code works):
//   - a projection is a straight projection with the kernel's projectors (BRepProj_Projection along the sketch normal,
//     BRepOffsetAPI_NormalProjection perpendicular to the faces), never a mapping of the sketch through a 2D grid onto the faces;
//   - nothing is added to a chain or chosen for the user: the pieces of an intersection or a projection are only put in order where
//     they already meet end to end;
//   - the curve has no constraints of its own; it is fixed geometry that is worked out again at every rebuild;
//   - several curves are never joined into a surface.
//
// Names of the pieces (<step> is the step id):
//   <step>:x:<a>+<b>          intersection: a and b name what the piece lies on on each side (a face's persistent name, "plane", or
//                             the face name of a whole body)
//   <step>:p:<sketch>/<curve> projection: the sketch curve it comes from
//   <step>:s                  through points
// (the edge chain names its pieces in features/curve3d.cpp). Several pieces of one name get #1, #2 ... by the position of their middle
// (x, then y, then z), like every piece of the engine (naming/carry.hpp).
#pragma once

#include "core/errors.hpp"
#include "features/curve3d_data.hpp"
#include "generated/protocol.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features::curve3d {

// A face with the name the pieces on it carry.
struct NamedFace {
    std::string name;
    TopoDS_Face face;
};

// One side of an intersection: a plane (sized to reach over the other side) or faces (one face, or every face of a body).
struct Surface {
    std::optional<gp_Pln> plane;
    std::vector<NamedFace> faces;
};

// The pieces as the step publishes them: in order, each running along the curve.
struct Made {
    std::vector<Curve3dPiece> pieces;
    int chains = 0;
    bool closed = false;
    // The index in pieces where each chain starts (one entry per chain, ascending) when the pieces come from ordered(). Chains that meet at a
    // point of three or more ends touch end to end there, so only this list tells where one stops and the next begins.
    std::vector<std::size_t> starts;
};

struct Outcome {
    std::optional<Made> curve;
    std::optional<protocol::Problem> problem;
};

// The curve where a and b meet (BRepAlgoAPI_Section, one call). Two planes are refused by the document check before. Nothing found:
// curve3d_empty with reason surfaces_miss. what names the step in messages ("3D curve f7").
Outcome intersect(const Surface& a, const Surface& b, const std::string& step, const std::string& what, const CancelCheck& cancelled);

// A sketch curve to project: its name in the pieces (<sketch>/<curve>), its edge in model coordinates and the normal of its sketch.
struct Source {
    std::string name;
    TopoDS_Edge edge;
    gp_Dir normal;
};

// The sources laid onto the faces: along their sketch normal (alongSketch, both ways) or perpendicular to the faces. Every chain keeps the
// direction of the source curve its first piece comes from. Nothing found: curve3d_empty with reason projection_misses.
Outcome project(const std::vector<Source>& sources, const std::vector<NamedFace>& faces, bool alongSketch, const std::string& step, const std::string& what,
                const CancelCheck& cancelled);

// A smooth curve through the points in order (GeomAPI_Interpolate), periodic when closed. Two points within kPointTolMm of each other:
// reference_unsuitable with reason curve3d_points_coincide (refs the step, values first and second: the numbers of the points from 1).
Outcome throughPoints(const std::vector<gp_Pnt>& points, bool closed, const std::string& step, const std::string& what);

// The pieces put in order: where they meet end to end (within their vertex tolerance) they form one chain; an open chain starts at the end
// that comes first by x, then y, then z; a closed one at its first point in that order. A point where three or more ends meet ends the chains
// there (nothing is chosen). The pieces are turned so that each runs along its chain. Made::starts says where each chain begins. The ends are
// found through a grid, so a curve of thousands of pieces (a plate with hundreds of holes cut by a plane) takes no more than a moment;
// throws EngineError(cancelled) when `cancelled` answers true (what names the work in the message).
Made ordered(std::vector<Curve3dPiece> pieces, const CancelCheck& cancelled = {}, const std::string& what = "The 3D curve");

// What one link of a chain of the edges kind is made of (ChainCurve): a sketch curve (sketch set), a piece of a 3D curve (curve3d set) or an edge of a
// body (body set); name is the curve id, the piece name or the stored name of the edge.
struct LinkSource {
    std::string name, body, sketch, curve3d;
};

// The names of the pieces of a chain of the edges kind, one per link: <step>:e:<link>, a link being <sketch>/<curve> for a sketch curve, the piece name for
// a piece of a 3D curve and the stored name of an edge for an edge of a body. The names of edges are only unique inside one body, so when two links of
// the chain share their name (the same name on two bodies) each of them takes its body in front: <body>/<name>. A link whose name is its own keeps it,
// so choosing another edge never renames the ones before.
std::vector<std::string> linkPieceNames(const std::string& step, const std::vector<LinkSource>& links);

// Two places closer than this are one (mm).
inline constexpr double kPointTolMm = 1e-6;

// The curve as the protocol reports it (StepStatus.curve): every piece as a polyline within 0.01 mm and 3 degrees of it, at most 2000 points
// a piece, and the length of all pieces.
protocol::Curve3dShape shapeOf(const Made& made);

} // namespace hc::features::curve3d
