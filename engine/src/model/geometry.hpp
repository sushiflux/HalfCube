// Kernel side of the model: the planar face of a sketch region (built from our own vertices and edges, so the sketch
// id behind every edge and vertex is known without asking OCCT's wire history) and its triangles for display
// (profile_face.cpp), the extrusion with persistent names (extrude_ops.cpp), planes and edges of named body faces
// (face_geometry.cpp), the extent check (shape_tools.cpp) and the triangle mesh of a body (mesh.cpp). Combining bodies
// with join, cut and intersect is features/combine_ops.hpp; carrying names through an operation is naming/carry.hpp.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "kernel/shape_check.hpp"
#include "mesh/mesh_data.hpp"
#include "model/document.hpp"
#include "model/profiles.hpp"
#include "sketch/sketch.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <TopoDS_Vertex.hxx>

#include <cstdint>
#include <memory>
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

// The levels of the protocol field model.sync.displayAccuracy. Normal is what the engine always used, so the meshes and mesh
// keys of existing documents stay exactly as they were.
enum class DisplayAccuracy { Normal, Fine, VeryFine };

MeshQuality meshQuality(DisplayAccuracy accuracy);
// The protocol name ("normal", "fine", "veryFine") of a level.
const char* nameOf(DisplayAccuracy accuracy);
// The level of a protocol name; throws EngineError(bad_message) for anything else (the protocol reader checks the enum
// already, so this only guards against a protocol that grew a level this engine does not know).
DisplayAccuracy displayAccuracyOf(const std::string& name);

struct ProfileFace {
    TopoDS_Face face;
    std::vector<std::pair<std::string, TopoDS_Edge>> edges;       // curve or piece id -> edge, in loop order
    std::vector<std::pair<std::string, TopoDS_Vertex>> vertices;  // vertex name (point group or crossing) -> vertex (lines and arcs)
    std::vector<std::pair<std::string, TopoDS_Vertex>> seams;     // circle id -> the vertex of its closed edge
};

// Builds the planar face of a region (which carries its own geometry) on the plane frame. Throws EngineError(internal)
// when the kernel refuses to build it; check the face with kernel::inspectShape.
ProfileFace buildProfileFace(const RegionInfo& region, const Frame& frame);

// The planar face of a region, built (buildProfileFace) and checked with BRepCheck_Analyzer: the face, or the problem
// result_invalid "<what>: the profile face of region <key> is not valid (<findings>)." with refs [region key]. Every step that
// builds from a profile takes its face from here (features/sketch_input.hpp), the extrusion included. Asks cancelled after
// each kernel call and throws EngineError(cancelled) "<what> was cancelled." when it answers true.
struct CheckedProfileFace {
    std::optional<ProfileFace> face;
    std::optional<protocol::Problem> problem;
};
CheckedProfileFace checkedProfileFace(const RegionInfo& region, const Frame& frame, const std::string& what, const CancelCheck& cancelled = {});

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
// The mesher polls `cancelled`; when it comes, EngineError(cancelled) is thrown (the face is built for this call only).
RegionTriangles triangulateRegion(const RegionInfo& region, const CancelCheck& cancelled = {});

// One named sub-shape of a body. Names: <step>:<role>[:<origin>], e.g. f12:side:l7, f12:start, f12:lateral:p3.
struct Named {
    std::string name;
    TopoDS_Shape shape;
    // The direction the part keeps under its name runs against the one the kernel stores: for an edge that of its curve
    // (naming/edge_direction.hpp), for a round face that of the axis of its surface (naming/face_direction.hpp). Never read from the orientation
    // of `shape`, which is the one of the face or builder the shape was taken from. False for every other part.
    bool against = false;
    // Among the inputs of one operation: where parts become one, the name of the lower rank wins, whatever the order of the list (0 the body, 1 the
    // tool). The results of an operation all have 0.
    int rank = 0;
    // Names of parts of the body that went into this one when parts became one and another name stayed (naming/carry.hpp). A part cut into pieces hands
    // them to every piece. A reference looks at them when nothing has its name any more (naming/resolve.hpp). Each runs the way this part does.
    std::vector<std::string> absorbed{};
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
    // Set for a mesh body, a body made of the triangles of a mesh file, in model coordinates (mm). It has no kernel shape and no named
    // parts: shape is null and the lists are empty. Steps never see such a body (features::StepContext::body).
    std::shared_ptr<const mesh::TriangleMesh> mesh;
};

struct ExtrudeParams {
    std::string featureId;
    std::string extent;  // oneSide or symmetric
    double distance = 0.0;  // mm; oneSide: sign = direction along the normal; symmetric: total thickness
    // Asked after every kernel call of the extrusion; when it answers true the extrusion throws EngineError(cancelled)
    // instead of returning a result. Empty: never cancelled.
    CancelCheck cancelled;
};

struct ExtrudeOutcome {
    std::optional<BodyShape> body;  // missing when the step failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
};

// Extrudes one region and checks the result: BRepCheck_Analyzer on the profile face and on the solid, solid count 1,
// volume = region area x thickness (relative 1e-6), faces = curves of all loops + 2, and every face, edge and vertex
// carrying exactly one name.
ExtrudeOutcome extrudeRegion(const RegionInfo& region, const Frame& frame, const ExtrudeParams& p);

// Extrudes a planar face of a body along its outward normal (a negative distance goes into the material) into a prism of
// its own; the body itself is not changed. The face is copied, so the prism shares no topology with the body. Names:
// <step>:start / :end for the caps, <step>:side:<edge name> per edge of the face, <step>:start|end:<edge name> for the
// cap edges, <step>:lateral:<vertex name> per vertex, <step>:start|end:<vertex name> for the cap vertices; the edge and
// vertex names are the body's persistent names, so the prism's names follow the body's. Checked like extrudeRegion:
// valid, one solid, volume = face area x thickness, faces = edges of the face + 2. bodyId only goes into problem refs.
ExtrudeOutcome extrudeFace(const BodyShape& source, const Named& face, const std::string& bodyId, const ExtrudeParams& p);

// The largest absolute coordinate of the shape when it reaches beyond the model extent (protocol::kMaxModelExtentMm,
// with one micrometre of slack for the bounding box computation), otherwise nothing.
std::optional<double> extentBeyondLimit(const TopoDS_Shape& shape);

// Whether a reach (the largest absolute coordinate of a shape's box) is within the model extent, with the same slack as extentBeyondLimit:
// a check made before the kernel runs then agrees with the check of the built shape.
bool reachWithinLimit(double reach);

// Triangle mesh of a body: buffers in `block` with offsets relative to the block start.
struct MeshedBody {
    protocol::BodyResult info;
    std::vector<std::uint8_t> block;
    double meshMs = 0.0;
    double encodeMs = 0.0;
};
// The plane of a named face of a body (a point on the face and its outward normal, see FacePlane), or nothing when the face
// is not planar. The same rule as BodyFace.plane, so a face that stays whole has the same plane in both.
// When the cancel check answers true during the search for a point on the face, EngineError(cancelled) "<what> was cancelled."
// is thrown (see detail::planeOfFace).
std::optional<protocol::FacePlane> facePlaneOf(const BodyShape& body, const Named& face, const CancelCheck& cancelled = {}, const std::string& what = {});

// The plane of a named face, cheaply (no area, no classification; for every rebuild of a sketch on the face): a point of
// the plane and the outward unit normal (pointing out of the material), or nothing when the face is not planar. The point
// is the location of the face's plane, which is not on the face in general; a sketch only needs the plane.
struct PlanePlacement {
    Vec3d point, normal;
};
std::optional<PlanePlacement> planeAndNormalOf(const BodyShape& body, const Named& face);

// The edges of a named planar face as projected geometry in the sketch frame (ids from the persistent edge and vertex
// names, see sketch_plane.hpp): straight edges as lines between their vertices, closed circular edges as circles, other
// circular edges as arcs counter-clockwise seen from frame.normal; edges of other curve types and degenerated edges are
// left out. Each list is sorted by id.
protocol::ProjectedGeometry projectFaceEdges(const BodyShape& body, const Named& face, const Frame& frame);

// The kind of surface a face lies on, as BodyFace.surface names it (plane, cylinder, cone, sphere, torus, bspline, other).
const char* surfaceKindOf(const TopoDS_Face& face);

// The mesher polls `cancelled` (kernel/interrupt.hpp); when it comes, the shape gets back exactly the triangulations and edge
// polygons it had before (a partial mesh left on a cached shape would be reused by the next call as if it were complete) and
// EngineError(cancelled) is thrown.
MeshedBody meshBody(const BodyShape& body, const std::string& bodyId, const std::string& featureId, const std::string& meshKey,
                    DisplayAccuracy accuracy = DisplayAccuracy::Normal, const CancelCheck& cancelled = {});

} // namespace hc::model
