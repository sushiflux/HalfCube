// The kernel side of the hole step: the tool body of one hole (a solid of revolution made from a profile
// with its persistent names), where holes go (a point of a sketch, or two distances from the edges of a face) and the direction
// they are drilled in. No document is needed, so the tests can drive it with plain shapes; features/hole.cpp reads the step,
// resolves the places and cuts each tool from the body with combine.
//
// The profile of a hole is drawn in the half plane (radius r, depth z), z counted from the entry plane along the drill direction:
//
//   simple          wall from z 0 to the end of the cylinder
//   counterbore     a wider cylinder from z 0 to counterboreDepth, a flat floor, then the wall
//   countersink     a cone from the countersink diameter at z 0 down to the hole diameter, then the wall
//   end             blind: depth (the cylinder only), then a flat bottom, or a drill point of tipAngle (a cone that closes the hole);
//                   through all: the wall runs on beyond the far side of the body, so nothing of the end stays in the result
//
// The tool is the profile turned a full circle about the drill axis. Names of its parts (<step> the step id, <point> the sketch
// point or circle the hole sits at, "face" for a hole placed on a face):
//
//   faces     <step>:hole:<point>:top | cbore | cboreFloor | csink | wall | bottom | tip
//   edges     <step>:hole:<point>:<node>        the circle at a corner of the profile: rim | cboreEdge | cboreInner | csinkEdge | bottomEdge
//             <step>:hole:<point>:<face>:seam   the line where a turned face closes on itself (cbore, csink, wall, tip)
//             <step>:hole:<point>:apexEdge      the degenerate circle at the tip of a drill point
//   vertices  <step>:hole:<point>:<node>:seam   the corner of that circle where the seam meets it; <step>:hole:<point>:apex
// Anything the kernel makes besides these is named after its neighbours (naming/carry.hpp nameTheRest). After the cut the walls of
// the hole in the body keep these names; the top face and the rim stay with the body's own face.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "kernel/shape_check.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features::hole {

// What a hole is, in mm and degrees (the numbers of the step).
struct Spec {
    std::string holeType = "simple";  // simple, counterbore, countersink
    double diameter = 0.0;
    std::optional<double> depth;  // blind: from the entry plane to the end of the cylinder, the tip not counted
    bool throughAll = false;
    std::optional<double> tipAngle;  // deg; blind only
    double counterboreDiameter = 0.0;
    double counterboreDepth = 0.0;
    double countersinkDiameter = 0.0;
    double countersinkAngle = 0.0;  // deg, the full angle of the cone
};

// What is wrong with the numbers of a hole as a sentence ("the counterbore diameter ... must be greater than ..."), or nothing. The
// document check (bad_document) and the tests use it; the builder assumes the numbers passed it.
std::optional<std::string> specProblem(const Spec& spec);

// One hole's place: where its axis meets the entry plane and which way it is drilled.
struct Site {
    std::string name;  // the sketch point or circle id, "face" for a hole placed on a face: part of every name of the hole
    gp_Pnt origin;
    gp_Dir direction;  // into the material
    gp_Dir reference;  // a direction that stands across the axis (any, it only puts the seam of the turned faces somewhere stable)
};

// ---------------------------------------------------------------------------------------------------------------- the tool

struct ToolBuild {
    std::optional<model::BodyShape> body;  // named, not checked (features::checkTool): the check values are in `expect`
    kernel::Expectation expect;            // the volume and the face count the tool must have
    std::optional<protocol::Problem> problem;
};

// The volume of the tool of a spec when its cylinder ends at `length` from the entry plane (blind: the depth; through all: the
// length the builder is given). By the theorem of Pappus on the profile, independent of the kernel.
double toolVolume(const Spec& spec, double length);

// How far the tool of a through-all hole reaches: from the entry plane past the far side of the body, so it comes out of the body
// with margin. A body wholly behind the plane still gets a positive length (the cut then misses it and says so).
double throughLength(const TopoDS_Shape& body, const Site& site, const Spec& spec);

// The tool body of one hole at the site. For a blind hole `throughLength` is not used. Throws EngineError(cancelled) when the cancel
// check answers true after a kernel call. what names the step in messages ("Hole f5").
ToolBuild buildTool(const Spec& spec, const Site& site, double throughLength, const std::string& step, const std::string& what, const CancelCheck& cancelled = {});

// ---------------------------------------------------------------------------------------------------------------- places

// The way a hole at `at` is drilled when it starts on a sketch plane with this normal: into the material. Both sides of the plane are
// asked (a point a little in front and a little behind it, classified against the solids of the body): the side that holds material
// is the way. When both do (the plane cuts through the body) or neither does (the point is over an opening), the way is against
// the normal: a sketch on a face has the outward normal, and a hole goes into the face.
gp_Dir drillDirection(const TopoDS_Shape& body, const gp_Pnt& at, const gp_Dir& normal);

// drillDirection without throwing: a kernel failure of the classifier (a body the kernel cannot classify a point against) leaves
// direction empty and failure the kernel's text. The hole step asks it while it resolves its places (in key(), where no catch of the
// build stands), so the failure becomes the step's kernel_failed instead of an internal error of the whole rebuild.
struct DrillWay {
    std::optional<gp_Dir> direction;
    std::string failure;
};
DrillWay drillWay(const TopoDS_Shape& body, const gp_Pnt& at, const gp_Dir& normal);

struct FacePlace {
    std::optional<Site> site;
    std::optional<protocol::Problem> problem;
};

// The place of a hole given by its distances from two edges of a planar face: the point of the face's plane that lies d1 from the line
// of edge1 and d2 from the line of edge2, each on the side of the face's material. `plane` is the face's plane with the normal out
// of the material (the hole is drilled against it). Problems, all reference_unsuitable naming the edges (refs: body, edge name):
// an edge that is not straight, an edge that does not lie in the plane of the face or does not bound it, two edges that are parallel.
// body and the names only go into messages.
FacePlace placeOnFace(const TopoDS_Face& face, const gp_Pln& plane, const TopoDS_Edge& edge1, double distance1, const TopoDS_Edge& edge2, double distance2,
                      const std::string& body, const std::string& edge1Name, const std::string& edge2Name, const std::string& what);

} // namespace hc::features::hole
