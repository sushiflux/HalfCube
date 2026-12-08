// The geometry of the construction steps, without a document: a plane at an offset from
// another plane, a plane through an axis at an angle to a reference plane, the plane midway between two planes, the plane through
// three points, the axis through two points, the point at a corner, and the checks of what a construction step publishes (finite,
// a unit direction, within the model extent). features/construction_plane.cpp, construction_axis.cpp and construction_point.cpp
// resolve the references (features/geom_ref.hpp) and hand the planes, axes and points here; the unit tests call these functions
// directly.
#pragma once

#include "features/construction_data.hpp"

#include <gp_Ax1.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <map>
#include <optional>
#include <string>
#include <utility>
#include <variant>
#include <vector>

namespace hc::features::construction {

// How far (mm) the point of an axis may lie off the reference plane of an angled plane and still count as lying in it, and how
// far two parallel planes must be apart for a midplane between them. The references come from exact geometry (origin planes,
// body faces read from their surfaces, edges between two vertices), so this only absorbs rounding.
constexpr double kLinearTolMm = 1e-6;
// How far (rad) an axis may turn out of its reference plane and still count as lying in it, and how far two planes may turn
// against each other and still count as parallel for a midplane. Below this, the line where two planes cross would lie far
// outside every model.
constexpr double kAngularTolRad = 1e-7;

// Why a construction step could not make its datum, as a stable name the app picks its sentence by (Problem.reason, the same names as
// protocol/engine-protocol.json lists). Unspecified: no name is sent and the app says its general sentence. Every value but
// Unspecified has a German and an English text (app/src/i18n/{de,en}/problem/datum.ts), kept in step by tests/unit/model/datum-reasons.test.ts.
enum class DegenerateReason {
    Unspecified,
    AxisTiltedOutOfPlane,
    AxisBesidePlane,
    PlanesIdentical,
    PlanesParallel,
    PointsCoincide,
    PointsCollinear,
    AxisPointsCoincide,
    CurveInPlane,
    LineParallelToPlane,
    CurveMissesPlane,
    CurveMissesPlaneUnmeasured,
    CrossingNumberTooLarge,
    PointAtCurveCentre,
    PointNoFootOnFace,
    PathNoLength,
    FractionOffPath,
    DistanceOffPath,
    PositionNotFound,
    PlanePerpendicularToAxis,
    ThreePlanesTwoParallel,
    ThreePlanesParallelToLine,
    CurvesIdentical,
    CurvesParallel,
    CurvesSkew,
    CurvesMiss,
    LinesSkew,
    LinesIdentical,
    AxesNearlyParallel,
};

// The protocol name of a reason ("axis_beside_plane"); nullptr for Unspecified.
const char* reasonCode(DegenerateReason reason);

// Every reason with a name, in the order of the enum (for the test that every one is in the protocol).
std::vector<DegenerateReason> allDegenerateReasons();

// A construction step could not make its datum from references that were all found (datum_degenerate). why: the end of the
// message after the step ("... the axis does not lie in the plane"); values: what was measured (distance in mm, angle in deg, and the
// numbers the reason's sentence names); reason: the stable cause.
struct Degenerate {
    Degenerate(std::string whyText, std::map<std::string, double> measured, DegenerateReason because = DegenerateReason::Unspecified)
        : why(std::move(whyText)), values(std::move(measured)), reason(because) {}
    std::string why;
    std::map<std::string, double> values;
    DegenerateReason reason;
};

// The datum (kind, origin and direction in model coordinates), or why there is none.
using Outcome = std::variant<ConstructionStepData, Degenerate>;

// The plane parallel to `plane` at `distance` mm along its normal (negative: against it). Its normal is that of `plane`, its
// point the point of `plane` moved by the distance. Never degenerate.
Outcome offsetPlane(const gp_Pln& plane, double distance);

// The plane through `axis`, turned out of `plane` by `angleDeg` degrees around the axis direction (right-hand rule): at 0 it is
// `plane` itself (same normal), at 90 it stands upright on it. Its point is the point of the axis. Degenerate when the axis does
// not lie in `plane` (its direction turned out of it by more than kAngularTolRad: values angle in deg; or its point more than
// kLinearTolMm off it: values distance in mm).
Outcome anglePlane(const gp_Ax1& axis, const gp_Pln& plane, double angleDeg);

// The plane midway between two planes. Parallel planes (normals within kAngularTolRad of each other, either way round) give the
// plane halfway between them, with the normal of `first` and the point halfway between the points of the two planes; planes
// that lie in one place (closer than kLinearTolMm) are degenerate (values distance in mm). Crossing planes give the plane through
// their line of intersection that halves the angle between them: it contains the bisector of their normals (n1 + n2), so its
// normal is normalize(n1 - n2); between two faces of a body that meet at an edge it runs through the material. Its point is the
// point of the line of intersection nearest to the point halfway between the points of the two planes.
Outcome midPlane(const gp_Pln& first, const gp_Pln& second);

// The line where two planes cross, directed along the normal of `first` x the normal of `second`, its point the point of the line
// nearest to the point halfway between the points of the two planes. Nothing for parallel planes and for one plane twice (normals
// within kAngularTolRad of each other, either way round). Nearly parallel planes can cross far outside the model: stepOutcome then
// answers extent_exceeded.
std::optional<gp_Ax1> crossingLine(const gp_Pln& first, const gp_Pln& second);

// The plane through three points, its normal by the right-hand rule along the points in order (a to b to c turns counter-clockwise
// seen from the side the normal points to), its point the first point. Degenerate (values distance in mm) when two of the points
// lie in one place (closer than kLinearTolMm: values distance = the closest pair) or when the three lie on one line (the point
// farthest from the line through the other two is no farther from it than kLinearTolMm: values distance = that distance, the
// smallest height of the triangle).
Outcome threePointPlane(const gp_Pnt& a, const gp_Pnt& b, const gp_Pnt& c);

// The axis through two points, directed from the first to the second, its point the first. Degenerate (values distance in mm) when
// the two lie no farther apart than kLinearTolMm.
Outcome twoPointAxis(const gp_Pnt& from, const gp_Pnt& to);

// The datum of a point as a step publishes it (it has no direction).
ConstructionStepData pointDatum(const gp_Pnt& point);

// The datum of an axis as a step publishes it: the location and direction of `axis`.
ConstructionStepData axisDatum(const gp_Ax1& axis);

// The datum of a plane as a step publishes it: a point of it and its normal.
ConstructionStepData planeDatum(const gp_Pnt& point, const gp_Dir& normal);

// How far the datum reaches from the model origin in one axis when it lies beyond the model extent (maxModelExtentMm), or
// nothing when it lies within: the point, and for a plane also the point of the plane nearest to the model origin (the origin
// of the frame a sketch on the plane gets, which sketch.solve holds to the model extent).
std::optional<double> beyondExtent(const ConstructionStepData& datum);

// ------------------------------------------------------------------------------------------------ the step's result

// A construction step that failed: state error with the problem, no datum and no data (later steps that use it then fail with
// upstream_failed).
StepOutcome failedStep(protocol::Problem problem);

// The result of a construction step from what its geometry gave: state ok with the datum (StepStatus.datum) and the data later
// steps read, or the failure datum_degenerate (what + " cannot be made: " + why, values as measured) or extent_exceeded. what:
// the step for messages ("Construction plane f5"); id: the step's id (the problem's refs).
StepOutcome stepOutcome(const Outcome& outcome, const std::string& what, const std::string& id);

} // namespace hc::features::construction
