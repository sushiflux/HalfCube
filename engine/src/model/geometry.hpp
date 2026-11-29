// Kernel side of the slice: the planar face of a sketch region (built from our own vertices and edges, so the sketch
// id behind every edge and vertex is known without asking OCCT's wire history), its triangles for display, the
// extrusion with persistent names, the result checks, and the triangle mesh of a body.
#pragma once

#include "generated/protocol.hpp"
#include "kernel/shape_check.hpp"
#include "model/document.hpp"
#include "model/profiles.hpp"
#include "sketch/sketch.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <TopoDS_Vertex.hxx>

#include <cstdint>
#include <optional>
#include <string>
#include <utility>
#include <vector>

namespace hc::model {

// How finely curved faces and edges are cut for display: the maximum chord deviation (mm) and the maximum angle (deg)
// between neighbouring segments of a triangulation. Both only go to OCCT's mesher; the geometry itself is never changed
// by them, and no mesh format of our own exists besides the buffers of the reply.
struct MeshQuality {
    double deflection;
    double angleDeg;
};

// The levels of the protocol field model.sync.displayAccuracy. Normal is what the engine always used (the values of the
// kernel test), so the meshes and mesh keys of existing documents stay exactly as they were.
enum class DisplayAccuracy { Normal, Fine, VeryFine };

MeshQuality meshQuality(DisplayAccuracy accuracy);
// The protocol name ("normal", "fine", "veryFine") of a level.
const char* nameOf(DisplayAccuracy accuracy);
// The level of a protocol name; throws EngineError(bad_message) for anything else (the protocol reader checks the enum
// already, so this only guards against a protocol that grew a level this engine does not know).
DisplayAccuracy displayAccuracyOf(const std::string& name);

struct ProfileFace {
    TopoDS_Face face;
    std::vector<std::pair<std::string, TopoDS_Edge>> edges;       // curve id -> edge, in loop order
    std::vector<std::pair<std::string, TopoDS_Vertex>> vertices;  // point group -> vertex (line loops)
    std::vector<std::pair<std::string, TopoDS_Vertex>> seams;     // circle id -> the vertex of its closed edge
};

// Builds the planar face of a region of the solved sketch on the plane frame. Throws EngineError(internal) when the
// kernel refuses to build it; check the face with kernel::inspectShape.
ProfileFace buildProfileFace(const RegionInfo& region, const sketch::Sketch& solved, const Frame& frame);

// Triangles of a region in sketch coordinates: (u, v) pairs and indices, counter-clockwise seen from the normal.
// loops: the outline of every loop (the outer loop first, then the holes in the order of region.holes) as (u, v)
// pairs, the first point not repeated at the end; outer loops counter-clockwise, holes clockwise. Circles are cut by
// the same mesher as the fill, so their points are corner points of the triangles. The sketch always uses the Normal
// quality: the accuracy setting is for bodies, sketch.solve does not carry it.
struct RegionTriangles {
    std::vector<float> uv;
    std::vector<std::uint32_t> indices;
    std::vector<std::vector<float>> loops;
};
RegionTriangles triangulateRegion(const RegionInfo& region, const sketch::Sketch& solved);

// One named sub-shape of a body. Names: <step>:<role>[:<origin>], e.g. f12:side:l7, f12:start, f12:lateral:p3.
struct Named {
    std::string name;
    TopoDS_Shape shape;
};

// Which step made which named parts, and how. Extrusions generate their parts from the sketch or from the named edges
// and vertices of a body face; a join adds "modified" and "deleted" entries for the names of its inputs. Each step's
// names are carried by us from the names of the step before, never with BRepTools_History::Merge.
struct OpHistory {
    struct Entry {
        std::string input;    // sketch curve, point group, the profile ("profile"), or a persistent name of an input body
        std::string relation; // generated, modified or deleted
        std::vector<std::string> outputs;
    };
    std::string step;
    std::vector<Entry> entries;
};

struct BodyShape {
    TopoDS_Shape shape;
    std::vector<Named> faces, edges, vertices;
    OpHistory history;
};

struct ExtrudeParams {
    std::string featureId;
    std::string extent;  // oneSide or symmetric
    double distance = 0.0;  // mm; oneSide: sign = direction along the normal; symmetric: total thickness
};

struct ExtrudeOutcome {
    std::optional<BodyShape> body;  // missing when the step failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
};

// Extrudes one region and checks the result: BRepCheck_Analyzer on the profile face and on the solid, solid count 1,
// volume = region area x thickness (relative 1e-6), faces = curves of all loops + 2, and every face, edge and vertex
// carrying exactly one name.
ExtrudeOutcome extrudeRegion(const RegionInfo& region, const sketch::Sketch& solved, const Frame& frame, const ExtrudeParams& p);

// Extrudes a planar face of a body along its outward normal (a negative distance goes into the material) into a prism of
// its own; the body itself is not changed. The face is copied, so the prism shares no topology with the body. Names:
// <step>:start / :end for the caps, <step>:side:<edge name> per edge of the face, <step>:start|end:<edge name> for the
// cap edges, <step>:lateral:<vertex name> per vertex, <step>:start|end:<vertex name> for the cap vertices; the edge and
// vertex names are the body's persistent names, so the prism's names follow the body's. Checked like extrudeRegion:
// valid, one solid, volume = face area x thickness, faces = edges of the face + 2. bodyId only goes into problem refs.
ExtrudeOutcome extrudeFace(const BodyShape& source, const Named& face, const std::string& bodyId, const ExtrudeParams& p);

// Fuses `tool` (an extruded part with its names) into `target` and carries the names through the boolean's history:
// a face, edge or vertex the fuse leaves in place keeps its name; one it cuts into pieces gives each piece its name with
// #1, #2 ... appended, ordered by position; where a part of the target and a part of the tool become one, the target's
// name wins; a part the fuse removes loses its name (history entry "deleted"). Parts that the fuse creates from scratch
// (intersection edges and vertices) are named after their neighbours: <step>:edge:<face>|<face>, <step>:vertex:<edge>|...
// Then, as post-processing of the finished result, faces on one surface and edges on one curve are merged where a face
// of the target meets a face of the tool (or two pieces of one face meet again); the merged part keeps the target's
// name, and a part made whole from all pieces of one name gets that name back. Neither input is changed
// (non-destructive boolean). Checks: valid; one solid (otherwise join_disjoint); the join adds material (otherwise
// join_adds_nothing); volume = target + tool - their common volume (relative 1e-6), on the fused and again on the merged
// result; the merge may only lower the counts of faces, edges and vertices. targetId only goes into problem refs.
ExtrudeOutcome joinInto(const BodyShape& target, const BodyShape& tool, const std::string& featureId, const std::string& targetId);

// The largest absolute coordinate of the shape when it reaches beyond the model extent (protocol::kMaxModelExtentMm,
// with one micrometre of slack for the bounding box computation), otherwise nothing.
std::optional<double> extentBeyondLimit(const TopoDS_Shape& shape);

// Triangle mesh of a body: buffers in `block` with offsets relative to the block start.
struct MeshedBody {
    protocol::BodyResult info;
    std::vector<std::uint8_t> block;
    double meshMs = 0.0;
    double encodeMs = 0.0;
};
// The plane of a named face of a body (a point on the face and its outward normal, see FacePlane), or nothing when the face
// is not planar. The same rule as BodyFace.plane, so a face that stays whole has the same plane in both.
std::optional<protocol::FacePlane> facePlaneOf(const BodyShape& body, const Named& face);

// The kind of surface a face lies on, as BodyFace.surface names it (plane, cylinder, cone, sphere, torus, bspline, other).
const char* surfaceKindOf(const TopoDS_Face& face);

MeshedBody meshBody(const BodyShape& body, const std::string& bodyId, const std::string& featureId, const std::string& meshKey,
                    DisplayAccuracy accuracy = DisplayAccuracy::Normal);

} // namespace hc::model
