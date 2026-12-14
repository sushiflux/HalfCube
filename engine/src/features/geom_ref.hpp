// Resolving a GeomRef (protocol: a plane, an axis or a point a step builds on) to kernel geometry, shared by every step kind
// that takes one (revolve axis, mirror plane, pattern directions, construction steps, loft points, hole points).
//
// Three stages, matching the three questions the rebuild asks a kind (features/feature.hpp):
//   checkGeomRef   at checkDocument: what the document alone can tell. A kind of reference that can never be what the field
//                  needs (an origin axis as a plane, a vertex as an axis, a sketch circle as an axis, a constructionAxis step
//                  where a plane is needed) is bad_document, as is a reference to a step or body that does not come earlier or
//                  to a sketch element that does not exist.
//   geomNeeds      the earlier steps the reference cannot exist without (for needs()).
//   resolveGeom    at every rebuild: the geometry as the steps before left it. Parts of bodies are found by their persistent
//                  names with the rules of naming/resolve.hpp (RefUse::Single): never guessed, reference_lost or
//                  reference_ambiguous otherwise; a part made by a step that failed gives upstream_failed. A part that exists
//                  but cannot serve (a face that is not planar as a plane: face_not_planar; a face that is not a surface of
//                  revolution as an axis, a face that is no sphere or torus as a point, an edge that is not straight as an axis,
//                  an edge that is not circular as a point: reference_unsuitable) fails by name too. A part of a coordinate
//                  system is read from what that step published (features/construction_data.hpp).
#pragma once

#include "features/feature.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"
#include "naming/resolve.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Ax1.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// What a field takes from its GeomRef. Curve: a path or a guide (sweep, pipe, rib, loft rails, pattern along a path), a curve
// of an earlier sketch, an edge of a body or an earlier 3D curve (Curve3dGeomRef, only ever a curve); checkGeomRef and geomNeeds
// take it like the others, but it is resolved with resolveCurve or resolveChain (below), not with resolveGeom.
enum class GeomWant { Plane, Axis, Point, Curve };

// "a plane", "an axis", "a point", "a curve", for messages.
const char* wantWord(GeomWant want);

// What a part of a coordinate system serves (CoordinateSystemGeomRef.part): xy, xz, yz a plane, x, y, z an axis, origin a point.
// The steps that work out what a reference is from its kind (a draft's pull, an align step) ask this for a coordinate system.
GeomWant coordinateSystemPartWant(const std::string& part);

// Where a GeomRef sits, for messages and the reference of a problem.
struct GeomSite {
    std::string what;   // the step for messages: "Revolution f5"
    std::string step;   // its id
    std::string field;  // the path of the reference inside the step, as in the document: "axis", "definition.points[1]"
};

// The structural checks of a reference at checkDocument (see above). where: the path of the field for messages
// ("document.timeline[4].axis"); step: the id of the step that holds it. Throws EngineError(bad_document) through scan.bad.
//
// allowProjected: a sketch curve with the reserved '@' of a projected curve (sketch::isReserved) is taken for a curve without looking
// for it in the sketch's lists. Projected geometry is no part of the document (it is worked out at every rebuild from the face or the
// edge a sketch projects), so only the rebuild can tell whether such a curve exists: it answers reference_unsuitable with the reason
// projected_curve_gone when it does not. Only the steps that read their curves one by one from the solved sketch (rib, web) allow it.
void checkGeomRef(const protocol::GeomRef& ref, GeomWant want, const DocumentScan& scan, const std::string& where, const std::string& step,
                  bool allowProjected = false);

// The earlier steps a reference needs (the construction step, the step that creates the body and the one that names the
// part, the sketch); nothing for the origin.
std::vector<std::string> geomNeeds(const protocol::GeomRef& ref, const StepContext& ctx);

// A resolved reference: exactly one of plane, axis and point is set (the one asked for), or problem.
struct ResolvedGeom {
    std::optional<gp_Pln> plane;  // the normal of a body face points out of the material
    std::optional<gp_Ax1> axis;
    std::optional<gp_Pnt> point;
    std::optional<protocol::Problem> problem;
    // The resolved geometry as exact text (or the problem), for the step's cache key: equal text = equal geometry.
    std::string key;

    bool found() const { return !problem; }
};

// The geometry of a reference at the step being built (see above). Never throws for a reference that is not found; throws
// EngineError(internal) only for what checkGeomRef rules out (and for GeomWant::Curve, see there), and EngineError(cancelled)
// when the cancel check answers true.
ResolvedGeom resolveGeom(const protocol::GeomRef& ref, GeomWant want, const StepContext& ctx, const GeomSite& site);

// ------------------------------------------------------------------------------------------------ curves, chains and sets of body parts

// One curve reference (GeomWant::Curve: a sketch curve, a body edge or a 3D curve of one piece) as a kernel edge at the step being built.
// A 3D curve of several pieces is reference_unsuitable (reason curve3d_pieces) here; only a chain (resolveChain) takes it.
struct ResolvedCurve {
    std::string name;     // the curve id of a sketch curve, the stored name of a body edge, the name of a piece of a 3D curve
    std::string body;     // the body of an edge; empty for a sketch curve and a 3D curve
    std::string sketch;   // the sketch of a sketch curve; empty for an edge and a 3D curve
    std::string curve3d;  // the curve3d step of a piece of a 3D curve; empty otherwise
    // A sketch curve in the direction it runs (features::sketchCurveEdge), a body edge in the direction of its own curve (never the
    // orientation it has in one face of the body, which a change elsewhere on the body can turn round).
    std::optional<TopoDS_Edge> edge;
    std::optional<protocol::Problem> problem;
    std::string key;  // the curve as exact text (name, points, the shape of a spline), or the problem: equal text = equal curve

    bool found() const { return !problem; }
};

// The edge of a curve reference. A sketch curve: upstream_failed when its sketch failed or is not usable,
// reference_unsuitable naming [sketch, curve] when the curve has no edge (no length). A body edge: found by its stored name
// with RefUse::Single (reference_lost, reference_ambiguous with Problem.reference; upstream_failed when its body or the step
// that names it failed), reference_unsuitable for a degenerated edge. Throws EngineError(internal) for a reference that is no
// curve (checkGeomRef with GeomWant::Curve rules it out) and EngineError(cancelled) on a cancel.
ResolvedCurve resolveCurve(const protocol::GeomRef& ref, const StepContext& ctx, const GeomSite& site);

// Several curve references, each on its own (no chain: rails, guides, open curves of a surface step). The field of reference i
// is site.field + "[i]". problem is the first reference's problem in list order, key joins every key.
struct ResolvedCurves {
    std::vector<ResolvedCurve> curves;
    std::optional<protocol::Problem> problem;
    std::string key;

    bool found() const { return !problem; }
};
ResolvedCurves resolveCurves(const std::vector<protocol::GeomRef>& refs, const StepContext& ctx, const GeomSite& site);

// One curve of a chain: its edge turned so that it runs along the chain.
struct ChainCurve {
    std::string name;
    std::string body;     // empty for a sketch curve and a 3D curve
    std::string sketch;   // empty for a body edge and a 3D curve
    std::string curve3d;  // the curve3d step of a piece of a 3D curve; empty otherwise
    TopoDS_Edge edge;    // as resolved, reversed when the chain runs against it
    bool reversed = false;
};

// An ordered chain of curve references (a sweep or pipe path, a centre line, the path of a pattern), sketch curves and body
// edges mixed, as ONE wire.
struct ResolvedChain {
    std::optional<TopoDS_Wire> wire;  // runs from the start of curves.front() to the end of curves.back()
    std::vector<ChainCurve> curves;   // in the order given
    bool closed = false;              // the end of the last curve meets the start of the first (or one closed curve)
    std::optional<protocol::Problem> problem;
    std::string key;

    bool found() const { return !problem; }
};

// The curves in the order given as one connected wire. Every reference is resolved first (resolveCurve; the field of
// reference i is site.field + "[i]"); a 3D curve (Curve3dGeomRef) stands for all its pieces in its own order, so it is one link of the
// chain however many pieces it has (reference_unsuitable with reason curve3d_separate when its pieces form separate parts,
// chain_closed_with_others when it is closed and the chain has other links). Then, all with reference_unsuitable naming the curves in refs:
//   - a curve named twice;
//   - a closed curve (a circle, a closed spline) together with other curves: a closed curve is a chain on its own;
//   - a branch: three or more curve ends meet at one point (refs: the curves that meet there);
//   - a gap: a curve does not begin where the one before it ends ("X does not continue where Y ends", refs [Y, X]).
// The direction comes from the order: the first curve runs away from where it meets the second, every further one away from
// the end of the one before; a single open curve keeps its own direction (a body edge: its curve's, see ResolvedCurve::edge).
// Ends meet within the largest vertex tolerance of the curves (at least Precision::Confusion()), the tolerance the kernel joins
// edges with. The wire may hold copies of the edges
// with shared vertices (BRepBuilderAPI_MakeWire); ChainCurve::edge is the resolved edge, only turned. key: every curve's key
// with its direction, and whether the chain is closed.
// An empty list is reference_unsuitable. Throws like resolveCurve.
ResolvedChain resolveChain(const std::vector<protocol::GeomRef>& refs, const StepContext& ctx, const GeomSite& site);

// Named parts of one body by their stored names (the edges of a fillet, the faces of a shell or a thicken), with the rules of
// naming/resolve.hpp: RefUse::Set takes every piece of a cut part, RefUse::Single fails as ambiguous when there are several.
// The field of name i is site.field + "[i]". upstream_failed when the body was not built or a lost name was made by a step that
// failed; reference_lost or reference_ambiguous (with Problem.reference) otherwise, for the first name in list order that is
// not found. parts: every part found, each once, in the order of the names.
struct FoundParts {
    const model::BodyShape* body = nullptr;
    std::vector<const model::Named*> parts;
    std::optional<protocol::Problem> problem;

    bool found() const { return !problem; }
};
FoundParts findBodyParts(const std::string& body, const std::vector<std::string>& names, naming::RefKind kind, naming::RefUse use,
                         const StepContext& ctx, const GeomSite& site);

// ------------------------------------------------------------------------------------------------ one named body part

// findBodyParts for a field that holds one name (ThreadFeature.face, the faces and edges of a hole placement): the same rules,
// but a problem names the field as it is (site.field, "face"), not as a list element ("face[0]").
FoundParts findBodyPart(const std::string& body, const std::string& name, naming::RefKind kind, naming::RefUse use, const StepContext& ctx,
                        const GeomSite& site);

// A problem about a stored reference to a part of a body that was found but cannot serve (reference_unsuitable, face_not_planar):
// refs [body, name], and Problem.reference naming the step, the field and the stored name like reference_lost does, so the step's
// dialog can mark the field. code: protocol::problem::k...; message: the whole sentence.
protocol::Problem partProblem(const char* code, const std::string& message, const GeomSite& site, naming::RefKind kind, const std::string& body,
                              const std::string& name);

// A single reference (RefUse::Single) to a face whose role exists only as a set (StepData::setOnlyRole: the flanks, root and ends of a
// modelled thread, naming rule 6): reference_unsuitable with refs [body, name] and Problem.reference naming the step and field, whether
// the name found one piece, several or the exact name. Nothing for every other reference and for a lost one (that stays reference_lost).
// Names of copies (<name>@<copy>, naming/copy.hpp) are not checked. Every single lookup of a face by name calls it after resolving.
std::optional<protocol::Problem> setOnlyReference(const naming::Resolution& found, const naming::ReferenceSite& site, const StepContext& ctx);

// Where a step stands that is placed on a PlaneRef (primitives, coils): the frame of an origin plane, of an earlier
// constructionPlane step, of a planar body face or of a plane of an earlier coordinate system, worked out exactly like the frame
// of a sketch on that plane (model::frameOf, model::faceSketchFrame with the stored up direction, coordinateSystemFrame): a step
// on a face stands where a sketch on it would, and its origin is the model origin moved perpendicularly onto the plane (never the
// middle of the face); on a plane of a coordinate system its origin is the coordinate system's origin.
// A ResolvedPlane is a Resolved, so a kind can hand it from key() to build() (StepKey::resolved).
struct ResolvedPlane : Resolved {
    model::Frame frame;
    // The stored up direction lay within 1 degree of the normal, so the axes were chosen as for a new sketch (model::
    // faceSketchFrame); the kind may warn like a sketch does (sketch_plane_turned).
    bool turned = false;
    std::optional<protocol::Problem> problem;
    // The frame as exact text ("frame\n<PlaneFrame JSON>") or the problem ("unresolved\n<Problem JSON>"), for the step key.
    std::string key;

    bool found() const { return !problem; }
};

// The frame of a PlaneRef at the step being built. Problems: upstream_failed (the construction step or the coordinate system
// failed or published no data, the body or the step that names the face failed), reference_lost / reference_ambiguous for the face (field
// site.field + ".face"), face_not_planar. noun names what stands on the plane in the face_not_planar message ("a coil":
// "Coil f5: the face f2:side:l1 of body b1 is not planar; a coil stands on a plane or a planar face."). The messages are those
// of the kinds that had their own copy (primitive.cpp, coil.cpp). Throws EngineError(internal) for a construction step that
// published no plane (checkDocument rules it out) and EngineError(cancelled) on a cancel.
ResolvedPlane resolvePlane(const protocol::PlaneRef& plane, const StepContext& ctx, const GeomSite& site, const std::string& noun);

} // namespace hc::features
