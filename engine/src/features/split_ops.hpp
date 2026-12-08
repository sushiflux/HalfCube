// The kernel work shared by the three split steps: split body (several bodies), split face and split along
// the silhouette (the body stays one solid). All three run OCCT's BRepAlgoAPI_Splitter (General Fuse), never BRepFeat_SplitShape:
//
//   - split body: the body is the argument, the tools are surfaces (a plane as a large square face, a face of a body, optionally
//     extended to its whole underlying surface, or the faces of a whole other body). The solids that come out are grouped into
//     bodies by the side of every tool they lie on (pieces on the same side of every tool stay ONE body) and the bodies are
//     ordered by those sides (piecesOf below), so the first body, which keeps the id, is the same one after a change before the step;
//   - split face and split along the silhouette: the tools are EDGES lying on the chosen faces (the section of a face with a plane or
//     a tool face, sketch curves projected onto it, the silhouette lines), so only those faces are cut and no other face is touched.
//
// The splitter records its history (Modified, IsDeleted) like a boolean, so the names are carried with naming::historyOf: a face
// that is cut becomes the pieces <name>#1, #2 by position (naming/carry.hpp), a neighbour whose edge only gets a new vertex keeps
// its name, the faces a split body gets from a tool are named by the tool's role (<step>:cut, <step>:cut2 ...).
//
// The silhouette of a face seen from a direction d is the curve on it where its normal n is perpendicular to d (n.d = 0). For a
// cylinder, a cone and a sphere it is exactly the section with one plane (through the axis or the apex, or the centre), which the
// kernel computes exactly; for every other surface it is traced with Contap_Contour (TKHLR) and put on the face as an edge through
// its (u, v) points. Only a face on which the silhouette is a LINE is split: a plane (n constant) never, a cylinder seen along its
// axis never (n.d = 0 everywhere); the user chooses the faces and the direction, the part is never classified as a whole.
#pragma once

#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "generated/protocol.hpp"
#include "kernel/interrupt.hpp"
#include "model/geometry.hpp"

#include <BRepAlgoAPI_Splitter.hxx>
#include <Bnd_Box.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace hc::features::split {

// ------------------------------------------------------------------------------------------------ tools

// The box every tool must reach across: the bounding box of the shape, grown on every side by its diagonal (at least 1 mm).
Bnd_Box reachOf(const TopoDS_Shape& shape);

// A plane as a square face that covers the box. The face's normal is the plane's normal (plane.Axis().Direction()), whatever the
// handedness of the plane's own axes.
TopoDS_Face planeFace(const gp_Pln& plane, const Bnd_Box& reach);

// The face extended to its whole underlying surface (the trimming of the face dropped), cut off by the box where the surface is
// unbounded (a plane, the length of a cylinder or an extrusion), with the orientation of the face. A cone stops at its apex. Nothing
// when the kernel cannot make such a face.
std::optional<TopoDS_Face> extendedFace(const TopoDS_Face& face, const Bnd_Box& reach);

// ------------------------------------------------------------------------------------------------ the splitter

// One run of BRepAlgoAPI_Splitter (non-destructive: the inputs stay as they are, so cached results of earlier steps are not touched).
// op is kept alive for its history (naming::historyOf).
struct Run {
    std::shared_ptr<BRepAlgoAPI_Splitter> op;
    TopoDS_Shape shape;
    std::optional<protocol::Problem> problem;  // kernel_failed naming what, with the kernel's own error text
};

// Splits arg by tools. Throws EngineError(cancelled) when the cancel check answers during or after the run.
Run splitShape(const TopoDS_Shape& arg, const std::vector<TopoDS_Shape>& tools, kernel::Interrupt& interrupt, const std::string& what, const std::string& step);

// The parts of the result the splitter made from `part` (a face, an edge): its pieces, or the part itself when it was not cut.
// Empty when the part is gone.
std::vector<TopoDS_Shape> imagesOf(BRepAlgoAPI_Splitter& op, const TopoDS_Shape& part, const TopoDS_Shape& result);

// Whether a face of the result holds an edge the splitter could not close into a cut (an INTERNAL edge: a tool edge that ends
// inside the face instead of reaching across it).
bool hasDanglingEdge(const TopoDS_Shape& result);

// ------------------------------------------------------------------------------------------------ split body

// One tool of a split body as kernel shapes.
struct BodyTool {
    TopoDS_Shape shape;               // what the splitter takes: a face, a compound of faces, or a solid
    std::vector<TopoDS_Face> faces;   // its faces, each oriented so that its normal points to the tool's + side
    std::optional<gp_Pln> plane;      // a plane tool (+ side: where the plane's normal points)
    std::optional<TopoDS_Shape> body; // a body tool (+ side: outside the body, where its faces' normals point)
    std::string role;                 // the name of the faces it gives the pieces: <step>:cut, <step>:cut2 ...
    std::vector<model::Named> named{};  // the face of the document's body each of `faces` is (a part of); empty for a plane
};

// A body of the result: the solids that lie on the same side of every tool.
struct Piece {
    std::vector<TopoDS_Shape> solids;
    TopoDS_Shape shape;      // the solid, or a compound of the solids
    std::vector<int> sides;  // per tool: +1 (the side the tool's normal points to), -1, or 0 when it could not be told
    gp_Pnt centre;           // centre of mass of all its solids
    double volume = 0.0;
};

// The solids of a split grouped into bodies and ordered:
//   1. by the side of the first tool, + before - (then by the side of the second tool, and so on);
//   2. by the position of the centre along the first tool's normal (a plane tool; further along it first);
//   3. by the centre's x, then y, then z (model::detail::placedBefore);
//   4. by volume, larger first.
// The side of a solid is read from the faces it got from the tool (how they face the tool's normal), so it is exact even where the
// centres of two pieces coincide (a cylinder as the tool, SB4); a solid that does not touch the tool is placed by a point inside it.
// With the grouping, the sides alone tell every two bodies apart; keys 2 to 4 only order bodies whose side could not be told.
std::vector<Piece> piecesOf(const Run& run, const std::vector<BodyTool>& tools);

// The part names of a split result divided onto its pieces: piece i gets every name whose part lies in it (a face two pieces share,
// the cut, is in both). The history goes to every piece.
std::vector<model::BodyShape> divideNames(const model::BodyShape& whole, const std::vector<Piece>& pieces);

// ------------------------------------------------------------------------------------------------ edges on a face

// The edges where the face meets the tool (a plane face, a face of a body), lying on the face (with their curves on it). Empty when
// they do not meet. Throws EngineError(cancelled).
std::vector<TopoDS_Edge> sectionEdges(const TopoDS_Face& face, const TopoDS_Shape& tool, kernel::Interrupt& interrupt, const std::string& what);

// Curves projected onto the face along a direction: every place the lines through the curve's points along the direction meet the
// face (a projection onto a cylinder meets its front and its back). Empty when the curves miss the face.
std::vector<TopoDS_Edge> projectAlong(const TopoDS_Face& face, const std::vector<TopoDS_Edge>& curves, const gp_Dir& direction);

// Curves projected onto the face along its normals (each point to its nearest point on the face). Empty when nothing lands on it.
std::vector<TopoDS_Edge> projectNormal(const TopoDS_Face& face, const std::vector<TopoDS_Edge>& curves);

// ------------------------------------------------------------------------------------------------ silhouette

// How a face looks from a direction.
enum class SilhouetteKind {
    Lines,   // the silhouette is one or more lines on the face: edges holds them
    None,    // no point of the face has n.d = 0 (or the lines miss the face)
    Whole,   // n.d = 0 on the whole face (a plane parallel to the direction, a cylinder seen along its axis): no line to split along
    Flat,    // a plane seen at an angle: n is constant, never perpendicular to the direction
};

struct Silhouette {
    SilhouetteKind kind = SilhouetteKind::None;
    std::vector<TopoDS_Edge> edges;
    double worstDot = 0.0;  // the largest |n.d| on the traced points (Contap only; 0 for the exact sections)
};

// The silhouette of the face seen from direction d (n.d = 0), as edges lying on the face (see the head of this file). Throws
// EngineError(cancelled).
Silhouette silhouetteOf(const TopoDS_Face& face, const gp_Dir& d, kernel::Interrupt& interrupt, const std::string& what);

// ------------------------------------------------------------------------------------------------ the steps' inputs

// The bodies the components list as created by the step, in the order of the components and their bodies: the further bodies
// of a split body, in the order the pieces after the first get them.
std::vector<std::string> listedBodies(const protocol::HalfCubeDocument& doc, const std::string& step);

// The key text of one split tool: a plane as the geometry it resolves to, a face or a body by its name with the state of its body,
// curves by the key of their sketch, their ids, the way they are projected and the direction it resolves to.
std::string toolKey(const protocol::SplitTool& tool, const StepContext& ctx, const GeomSite& site);

// A plane, face or body tool of a split body as kernel shapes. role names the faces it gives the pieces; reach is the box a plane
// (and an extended face) must cover. problem: the reference was not found (reference_lost, upstream_failed, face_not_planar ...).
// Curves are no tool of a split body (checkDocument rules them out: EngineError internal).
struct BodyToolLookup {
    std::optional<BodyTool> tool;
    std::optional<protocol::Problem> problem;
};
BodyToolLookup bodyToolOf(const protocol::SplitTool& tool, bool extend, const std::string& role, const Bnd_Box& reach, const StepContext& ctx, const GeomSite& site);

// The tool of a split face, resolved: a plane as a square face over reach, the faces of a face tool (all pieces of the named face,
// never extended), or sketch curves with the way they are projected. A body is no tool of a split face (EngineError internal).
struct FaceTool {
    std::optional<TopoDS_Face> plane;
    std::optional<TopoDS_Shape> faces;  // a compound of the tool's faces
    std::vector<TopoDS_Edge> curves;
    std::optional<gp_Dir> along;        // curves projected along this direction; curves without it are projected along the normals
    std::optional<protocol::Problem> problem;
};
FaceTool faceToolOf(const protocol::SplitTool& tool, const Bnd_Box& reach, const StepContext& ctx, const GeomSite& site);

// The edges the tool leaves on one face: its section with the plane or the tool faces, or the curves projected onto it.
std::vector<TopoDS_Edge> toolEdges(const TopoDS_Face& face, const FaceTool& tool, kernel::Interrupt& interrupt, const std::string& what);

// The view direction of a silhouette split: a plane (an origin plane, a planar body face, a constructionPlane step) gives its
// normal, every other reference (an origin axis, a straight edge, a sketch line, a constructionAxis step) its direction, the same
// reading as the document check (checkDirectionRef).
struct DirectionLookup {
    std::optional<gp_Dir> direction;
    std::optional<protocol::Problem> problem;
    std::string key;
};
DirectionLookup directionOf(const protocol::GeomRef& ref, const StepContext& ctx, const GeomSite& site);

} // namespace hc::features::split
