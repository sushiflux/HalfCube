// Projections of a sketch: body edges, faces and whole bodies
// brought into the sketch plane as fixed projected geometry, worked out at every rebuild (never stored).
//
//   project     an edge: the edge projected along the sketch normal, exactly (lines stay lines, circles become circles,
//               ellipses or - seen edge-on - lines, B-splines keep their knots with projected poles; an edge along the
//               normal becomes a point). A face: each of its edges so. A whole body: its outline, as silhouette.
//   silhouette  a face or a body: the boundary of its shadow on the sketch plane along the normal (outer outline and holes
//               of the shadow), from the exact hidden-line removal (HLRBRep_Algo, never the display mesh). An edge: as
//               project.
//   intersect   a face or a body: where it cuts the sketch plane (BRepAlgoAPI_Section). An edge: the points where it
//               crosses the plane.
//
// Projected geometry is a fixed reference of the sketch (patent build rule for US8913059B2, an assessment, no
// legal advice): every value is a constant of the solver, recomputed from the bodies at every rebuild, never an unknown
// and never solved together with own geometry as a group. Ellipses, ellipse arcs and splines are drawn, snapped to and
// bound regions, but like projected arcs they are no reference of constraints (their end points and centres are).
//
// Ids (the prefixes of projected geometry, model/sketch_plane.hpp, so the solver, the regions and the application treat
// them as fixed geometry): a curve "@edge:<base>", its centre "@center:<base>", an end point "@vertex:<body>/<vertex name>"
// when it is a vertex of the body, otherwise "@vertex:<base>:start" / ":end". base is "<body>/<edge name>" for a projected
// edge, "<body>/@sil:<source>" for a piece of an outline and "<body>/@sec:<source>" for a piece of a section, where source
// is the persistent name of the edge or face the piece lies on; several pieces of one source get #1, #2 ... by position
// (x, then y of their middle), like the pieces of a cut part (naming/carry.hpp). End points that meet (within 1e-6 mm) are
// one point: a point of the face the sketch lies on first, then a vertex of a body, then the smallest id.
#pragma once

#include "features/feature.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "sketch/sketch.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Shape.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Dir2d.hxx>
#include <gp_Pnt2d.hxx>

#include <functional>
#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// ------------------------------------------------------------------------------------------------ the kernel part (no document)

// Straight within this distance (mm): a projected B-spline whose poles lie this close to one line is a line (HLR and
// projection give edges seen edge-on as B-splines), a curve whose every point lies this close to one point is a point.
inline constexpr double kProjectStraight = 1e-7;
// End points of projected curves closer than this (mm) are one point.
inline constexpr double kProjectMerge = 1e-6;

// One curve or point of projected geometry in sketch coordinates (mm), before it gets its ids.
struct PlaneCurve {
    enum class Kind { Point, Line, Circle, Arc, Ellipse, EllipseArc, Spline };
    Kind kind = Kind::Point;
    // Point: start. Line: from start to end. Arc, EllipseArc: counter-clockwise (seen from the sketch normal) from start to
    // end. Open spline: its first and last point.
    gp_Pnt2d start, end;
    gp_Pnt2d center;                   // Circle, Arc, Ellipse, EllipseArc
    double radius = 0.0;               // Circle, Arc
    gp_Dir2d axis;                     // Ellipse, EllipseArc: direction of the major axis
    double major = 0.0, minor = 0.0;   // Ellipse, EllipseArc: radii, major > minor
    // Spline: OCCT's layout (distinct knots with multiplicities); weights empty for a non-rational spline.
    int degree = 0;
    std::vector<gp_Pnt2d> poles;
    std::vector<double> weights;
    std::vector<double> knots;
    std::vector<int> mults;
    bool periodic = false;
    // The persistent names of the body vertices at start and end, when the ends are vertices (projected edges).
    std::string startName, endName;
};

// The persistent name of a vertex of the body, or empty.
using VertexNames = std::function<std::string(const TopoDS_Vertex&)>;

// The exact projection of one edge along frame.normal into the frame's plane (see the header comment), in the frame's
// coordinates: (p - origin) . u, (p - origin) . v. Nothing for a degenerated edge. Rational B-splines are replaced by
// non-rational ones within 1e-7 mm where OCCT can approximate them (weights stay otherwise). names gives the startName and
// endName of ends that are vertices of the edge. Throws Standard_Failure only for curves the kernel cannot convert at all;
// callers catch it.
std::optional<PlaneCurve> projectEdge(const TopoDS_Edge& edge, const model::Frame& frame, const VertexNames& names = {});

// A curve made from a projection, with the name of the part of the body it comes from.
struct SourcedCurve {
    PlaneCurve curve;
    std::string source;  // the persistent name of the edge or face, empty when none was found (never guessed)
};

// What an outline or a section gave: the curves, or why the kernel failed (an English sentence, the kernel's text in it).
struct SourcedCurves {
    std::vector<SourcedCurve> curves;
    std::optional<std::string> failure;
};

// The outline (silhouette) of part, a solid, shell or face of body (or the body's shape itself), seen along frame.normal:
// the boundary of its shadow on the plane. Each piece is named after the body edge whose exact projection it lies on, or
// else after the curved face whose contour it is (smallest name when several fit). cancelled is asked after every kernel call.
SourcedCurves outlineOf(const model::BodyShape& body, const TopoDS_Shape& part, const model::Frame& frame, const CancelCheck& cancelled);

// Where part (a solid, shell, face or edge of body) cuts the plane of frame: curves named after the face they lie on, and
// points (PlaneCurve::Kind::Point) named after the edge that crosses the plane.
SourcedCurves sectionOf(const model::BodyShape& body, const TopoDS_Shape& part, const model::Frame& frame, const CancelCheck& cancelled);

// ------------------------------------------------------------------------------------------------ the sketch step

// The structural checks of SketchFeature.projections at checkDocument: not empty, every source names a body an earlier step
// creates and a non-empty edge or face name. Throws through scan.bad. where: the path of the step ("document.timeline[3]").
void checkProjections(const protocol::SketchFeature& f, const DocumentScan& scan, const std::string& where);

// The steps the projections cannot exist without: the creator of every body they name and the step that names each edge or face.
std::vector<std::string> projectionNeeds(const protocol::SketchFeature& f, const StepContext& ctx);

// The projected geometry of a sketch at one rebuild.
struct ProjectionResult {
    // The edges of the face the sketch lies on (faceEdges, unchanged) and everything the projections give, each list sorted by id.
    protocol::ProjectedGeometry geometry;
    // Why a projection gave nothing or only part of it: the first one in document order. The sketch is solved without what is
    // missing (state warning), except when fails is set (too much projected geometry): then the step fails like a face with too
    // many edges.
    std::optional<protocol::Problem> problem;
    bool fails = false;
    // Everything resolved, as exact text, for the step's cache key.
    std::string key;
};

// Works out f.projections (which must be present) on the bodies as the steps before the sketch left them, in the sketch's
// frame. faceEdges: the projected edges of the face the sketch lies on (faceBody its body), or null. Throws EngineError(cancelled).
ProjectionResult projectIntoSketch(const protocol::SketchFeature& f, const StepContext& ctx, const model::Frame& frame,
                                   const protocol::ProjectedGeometry* faceEdges, const std::string& faceBody);

// ------------------------------------------------------------------------------------------------ regions

// The solved sketch with the projected ellipses, ellipse arcs and non-rational splines added as curves (with fixed points of
// their own for the axis ends and poles), so that they bound regions like the projected arcs; only for findRegions. Nothing
// when the projected geometry has none of them (the solved sketch is used as it is, so every sketch without them keeps its
// regions exactly).
std::optional<sketch::Sketch> withProjectedCurves(const sketch::Sketch& solved, const protocol::ProjectedGeometry* projected);

} // namespace hc::features
