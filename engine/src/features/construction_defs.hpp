// The definitions of the construction steps (constructionPlane, constructionAxis, constructionPoint), one file each:
// features/construction_def_<name>.cpp. A definition is checked, resolved, built and tested in its own file, so the step files
// (construction_plane.cpp, construction_axis.cpp, construction_point.cpp, all made from features/construction_step.hpp) only hand
// the stored definition to the four functions below, chosen by its protocol type, and a new definition touches no other one.
//
// Every definition file defines, for its protocol type D:
//   checkDefinition     at checkDocument: the structural checks of its references and values (checkGeomRef, checkBodyPart,
//                       model limits); bad_document or limit_exceeded through scan.bad and the model checks. at: the path of the
//                       definition ("document.timeline[4].definition"), step: the step's id.
//   addDefinitionNeeds  the earlier steps its references cannot exist without (for FeatureKind::needs).
//   resolveDefinition   at every rebuild, before the cache is asked: its references as the steps before left them (resolveGeom,
//                       resolveCurve, resolveChain, findBodyPart), with the key text of what it read and the first problem in the
//                       order of its fields. Names are never guessed (the rules of naming/resolve.hpp).
//   buildDefinition     the datum from what resolveDefinition found, called only when it found everything (no problem): the
//                       step's outcome, normally construction::stepOutcome (datum_degenerate, extent_exceeded, the data later
//                       steps read).
// A definition this engine checks but does not build yet resolves nothing and builds
// notBuiltYet: the step fails with unsupported_feature, like a step kind that is not built (features/kind_stub.hpp).
#pragma once

#include "features/construction_ops.hpp"
#include "features/feature.hpp"
#include "features/geom_ref.hpp"
#include "features/kind_stub.hpp"
#include "generated/protocol.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Ax1.hxx>

#include <memory>
#include <optional>
#include <string>
#include <vector>

namespace hc::features::construction {

// Where a definition is resolved and built, for messages and problems.
struct DefinitionSite {
    std::string what;  // the step for messages: "Construction plane f5"
    std::string step;  // its id
};

// What resolveDefinition found.
struct DefinitionResolved {
    virtual ~DefinitionResolved() = default;
    // Everything the definition read, as exact text: "\n" and the key of each reference in the order of its fields. Equal text is
    // equal geometry, so the step is built again exactly when something it reads has moved.
    std::string key;
    // The first reference that was not found, in the order of the fields; the step fails with it.
    std::optional<protocol::Problem> problem;
};

// What the references of a definition gave, one list for each way of reading them, each in the order it was filled: planes, axes and
// points (addGeom), faces (addFace), single curves (addCurve), chains of curves (addChain). Every definition uses it: it adds its
// references in the order of its fields and reads them in buildDefinition (geomsOf), which runs only when all of them were found.
struct GeomsResolved final : DefinitionResolved {
    std::vector<ResolvedGeom> refs;
    std::vector<TopoDS_Face> faces;
    std::vector<std::optional<gp_Ax1>> faceAxes;  // of each of `faces`, in the direction it keeps with its name; nothing for one without
    std::vector<ResolvedCurve> curves;
    std::vector<ResolvedChain> chains;
};

// Resolves one reference into `into`: appended to refs, its key to the key text, its problem kept when it is the first.
// field: the path of the reference inside the step ("definition.plane", "definition.points[1]").
void addGeom(GeomsResolved& into, const protocol::GeomRef& ref, GeomWant want, const StepContext& ctx, const DefinitionSite& site,
             const std::string& field);

// A face a definition reads as a surface (the face a plane touches, an axis stands on): found by its persistent name (RefUse::Single,
// findBodyPart), oriented as it lies in the solid, so its normal points out of the material (datum::footOnFace). Its key holds the
// state of the whole body: any change of the body before the step asks again, which costs nothing compared with a stale datum.
// Appended to faces (a null face when it was not found), its axis to faceAxes (naming::directedAxis). Whether the surface can serve is buildDefinition's answer
// (reference_unsuitable through features::partProblem).
void addFace(GeomsResolved& into, const protocol::BodyFaceRef& ref, const StepContext& ctx, const DefinitionSite& site, const std::string& field);

// A single curve (a sketch curve or a body edge, GeomWant::Curve) in its own direction (resolveCurve). Appended to curves: after a
// resolve without a problem, curves[i].edge is set.
void addCurve(GeomsResolved& into, const protocol::GeomRef& ref, const StepContext& ctx, const DefinitionSite& site, const std::string& field);

// A path: the curves as one connected chain in order (resolveChain; the field of reference i is field + "[i]"). Appended to chains.
void addChain(GeomsResolved& into, const std::vector<protocol::GeomRef>& refs, const StepContext& ctx, const DefinitionSite& site, const std::string& field);

// The edges of a chain in its order, each turned to run along it, as datum::onChain takes them.
std::vector<TopoDS_Edge> edgesOf(const ResolvedChain& chain);

// What a GeomsResolved definition found, from the DefinitionResolved its resolveDefinition made. Throws EngineError(internal) for
// another kind of result.
const GeomsResolved& geomsOf(const DefinitionResolved& resolved);

// An angle value of a definition: the unit deg and a finite number (bad_document naming where, e.g. at + ".angle").
void checkAngle(const protocol::Quantity& angle, DocumentScan& scan, const std::string& where, const std::string& step);

// A position along a path (PathPosition): a fraction a finite number, a distance a length in mm within the model extent
// (bad_document, limit_exceeded). Whether it lies on the path is the rebuild's answer (datum_degenerate). where: at + ".position".
void checkPathPosition(const protocol::PathPosition& position, DocumentScan& scan, const std::string& where, const std::string& step);

// The result of a definition that resolves nothing (one not built yet): empty key, no problem.
std::unique_ptr<DefinitionResolved> nothingResolved();

// The outcome of a definition this engine checks but does not build yet: state error with unsupported_feature naming the step.
// way: the definition in the plural, for the message ("tangent planes").
StepOutcome notBuiltYet(const DefinitionSite& site, const char* way);

#define HC_CONSTRUCTION_DEFINITION(Def)                                                                                                      \
    void checkDefinition(const protocol::Def& d, DocumentScan& scan, const std::string& at, const std::string& step);                       \
    void addDefinitionNeeds(const protocol::Def& d, const StepContext& ctx, std::vector<std::string>& out);                                \
    std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::Def& d, const StepContext& ctx, const DefinitionSite& site);      \
    StepOutcome buildDefinition(const protocol::Def& d, const DefinitionResolved& resolved, const StepContext& ctx, const DefinitionSite& site);

// constructionPlane
HC_CONSTRUCTION_DEFINITION(PlaneOffsetDefinition)          // construction_def_offset.cpp
HC_CONSTRUCTION_DEFINITION(PlaneAngleDefinition)           // construction_def_angle.cpp
HC_CONSTRUCTION_DEFINITION(PlaneMidDefinition)             // construction_def_midplane.cpp
HC_CONSTRUCTION_DEFINITION(PlaneThreePointsDefinition)     // construction_def_threePoints.cpp
HC_CONSTRUCTION_DEFINITION(PlaneTangentDefinition)         // construction_def_tangent.cpp
HC_CONSTRUCTION_DEFINITION(PlaneTangentAngleDefinition)    // construction_def_tangentAngle.cpp
HC_CONSTRUCTION_DEFINITION(PlaneNormalToCurveDefinition)   // construction_def_normalToCurve.cpp
HC_CONSTRUCTION_DEFINITION(PlaneTwoLinesDefinition)        // construction_def_twoLines.cpp
HC_CONSTRUCTION_DEFINITION(PlaneAlongPathDefinition)       // construction_def_planeAlongPath.cpp

// constructionAxis
HC_CONSTRUCTION_DEFINITION(AxisThroughFaceDefinition)      // construction_def_faceAxis.cpp
HC_CONSTRUCTION_DEFINITION(AxisAlongEdgeDefinition)        // construction_def_edge.cpp
HC_CONSTRUCTION_DEFINITION(AxisTwoPointsDefinition)        // construction_def_twoPoints.cpp
HC_CONSTRUCTION_DEFINITION(AxisNormalToFaceDefinition)     // construction_def_normalToFace.cpp
HC_CONSTRUCTION_DEFINITION(AxisTwoPlanesDefinition)        // construction_def_twoPlanes.cpp

// constructionPoint
HC_CONSTRUCTION_DEFINITION(PointAtVertexDefinition)        // construction_def_vertex.cpp
HC_CONSTRUCTION_DEFINITION(PointAtDefinition)              // construction_def_at.cpp
HC_CONSTRUCTION_DEFINITION(PointTwoCurvesDefinition)       // construction_def_twoCurves.cpp
HC_CONSTRUCTION_DEFINITION(PointThreePlanesDefinition)     // construction_def_threePlanes.cpp
HC_CONSTRUCTION_DEFINITION(PointCurvePlaneDefinition)      // construction_def_curvePlane.cpp
HC_CONSTRUCTION_DEFINITION(PointAlongPathDefinition)       // construction_def_pointAlongPath.cpp

#undef HC_CONSTRUCTION_DEFINITION

} // namespace hc::features::construction
