#include "features/construction_ops.hpp"

#include "generated/protocol.hpp"

#include <gp_Vec.hxx>

#include <algorithm>
#include <cmath>

namespace hc::features::construction {

namespace {

constexpr double kPi = 3.14159265358979323846;

model::Vec3d vec(const gp_XYZ& p) { return {p.X(), p.Y(), p.Z()}; }

ConstructionStepData datum(DatumKind kind, const gp_Pnt& origin, const gp_Dir& direction) {
    ConstructionStepData d;
    d.kind = kind;
    d.origin = vec(origin.XYZ());
    d.direction = vec(direction.XYZ());
    return d;
}

double degrees(double rad) { return rad * 180.0 / kPi; }

} // namespace

const char* reasonCode(DegenerateReason reason) {
    switch (reason) {
    case DegenerateReason::Unspecified: return nullptr;
    case DegenerateReason::AxisTiltedOutOfPlane: return "axis_tilted_out_of_plane";
    case DegenerateReason::AxisBesidePlane: return "axis_beside_plane";
    case DegenerateReason::PlanesIdentical: return "planes_identical";
    case DegenerateReason::PlanesParallel: return "planes_parallel";
    case DegenerateReason::PointsCoincide: return "points_coincide";
    case DegenerateReason::PointsCollinear: return "points_collinear";
    case DegenerateReason::AxisPointsCoincide: return "axis_points_coincide";
    case DegenerateReason::CurveInPlane: return "curve_in_plane";
    case DegenerateReason::LineParallelToPlane: return "line_parallel_to_plane";
    case DegenerateReason::CurveMissesPlane: return "curve_misses_plane";
    case DegenerateReason::CurveMissesPlaneUnmeasured: return "curve_misses_plane_unmeasured";
    case DegenerateReason::CrossingNumberTooLarge: return "crossing_number_too_large";
    case DegenerateReason::PointAtCurveCentre: return "point_at_curve_centre";
    case DegenerateReason::PointNoFootOnFace: return "point_no_foot_on_face";
    case DegenerateReason::PathNoLength: return "path_no_length";
    case DegenerateReason::FractionOffPath: return "fraction_off_path";
    case DegenerateReason::DistanceOffPath: return "distance_off_path";
    case DegenerateReason::PositionNotFound: return "position_not_found";
    case DegenerateReason::PlanePerpendicularToAxis: return "plane_perpendicular_to_axis";
    case DegenerateReason::ThreePlanesTwoParallel: return "three_planes_two_parallel";
    case DegenerateReason::ThreePlanesParallelToLine: return "three_planes_parallel_to_line";
    case DegenerateReason::CurvesIdentical: return "curves_identical";
    case DegenerateReason::CurvesParallel: return "curves_parallel";
    case DegenerateReason::CurvesSkew: return "curves_skew";
    case DegenerateReason::CurvesMiss: return "curves_miss";
    case DegenerateReason::LinesSkew: return "lines_skew";
    case DegenerateReason::LinesIdentical: return "lines_identical";
    case DegenerateReason::AxesNearlyParallel: return "axes_nearly_parallel";
    }
    return nullptr;
}

std::vector<DegenerateReason> allDegenerateReasons() {
    return {
        DegenerateReason::AxisTiltedOutOfPlane,
        DegenerateReason::AxisBesidePlane,
        DegenerateReason::PlanesIdentical,
        DegenerateReason::PlanesParallel,
        DegenerateReason::PointsCoincide,
        DegenerateReason::PointsCollinear,
        DegenerateReason::AxisPointsCoincide,
        DegenerateReason::CurveInPlane,
        DegenerateReason::LineParallelToPlane,
        DegenerateReason::CurveMissesPlane,
        DegenerateReason::CurveMissesPlaneUnmeasured,
        DegenerateReason::CrossingNumberTooLarge,
        DegenerateReason::PointAtCurveCentre,
        DegenerateReason::PointNoFootOnFace,
        DegenerateReason::PathNoLength,
        DegenerateReason::FractionOffPath,
        DegenerateReason::DistanceOffPath,
        DegenerateReason::PositionNotFound,
        DegenerateReason::PlanePerpendicularToAxis,
        DegenerateReason::ThreePlanesTwoParallel,
        DegenerateReason::ThreePlanesParallelToLine,
        DegenerateReason::CurvesIdentical,
        DegenerateReason::CurvesParallel,
        DegenerateReason::CurvesSkew,
        DegenerateReason::CurvesMiss,
        DegenerateReason::LinesSkew,
        DegenerateReason::LinesIdentical,
        DegenerateReason::AxesNearlyParallel,
    };
}

Outcome offsetPlane(const gp_Pln& plane, double distance) {
    const gp_Dir n = plane.Axis().Direction();
    return datum(DatumKind::Plane, plane.Location().Translated(gp_Vec(n) * distance), n);
}

Outcome anglePlane(const gp_Ax1& axis, const gp_Pln& plane, double angleDeg) {
    const gp_Dir n = plane.Axis().Direction();
    const gp_Dir& d = axis.Direction();
    // The direction must lie in the plane: its part along the normal is the sine of the angle it leaves the plane at.
    const double out = std::abs(d.Dot(n));
    if (out > std::sin(kAngularTolRad)) {
        return Degenerate{"its axis does not lie in its plane: the axis leaves the plane at " + exactNumber(degrees(std::asin(std::min(out, 1.0)))) + " deg",
                          {{"angle", degrees(std::asin(std::min(out, 1.0)))}}, DegenerateReason::AxisTiltedOutOfPlane};
    }
    const double off = std::abs(gp_Vec(plane.Location(), axis.Location()).Dot(gp_Vec(n)));
    if (off > kLinearTolMm)
        return Degenerate{"its axis does not lie in its plane: the axis runs " + exactNumber(off) + " mm beside the plane", {{"distance", off}}, DegenerateReason::AxisBesidePlane};
    // Turned around the axis by the right-hand rule; the axis lies in the result at every angle.
    const gp_Dir turned = n.Rotated(axis, angleDeg * kPi / 180.0);
    return datum(DatumKind::Plane, axis.Location(), turned);
}

Outcome midPlane(const gp_Pln& first, const gp_Pln& second) {
    const gp_Dir n1 = first.Axis().Direction();
    const gp_Dir n2 = second.Axis().Direction();
    const gp_Pnt p1 = first.Location();
    const gp_Pnt p2 = second.Location();
    const gp_Pnt middle((p1.XYZ() + p2.XYZ()) * 0.5);
    const std::optional<gp_Ax1> line = crossingLine(first, second);
    if (!line) {
        // Parallel, facing the same way or opposite: the distance between them along the first normal.
        const double distance = std::abs(gp_Vec(p1, p2).Dot(gp_Vec(n1)));
        if (distance <= kLinearTolMm)
            return Degenerate{"its two planes are parallel and lie in one place (" + exactNumber(distance) + " mm apart), so there is no plane between them",
                              {{"distance", distance}}, DegenerateReason::PlanesIdentical};
        // The point halfway between the two points lies halfway between the planes.
        return datum(DatumKind::Plane, middle, n1);
    }
    const gp_Dir normal(gp_Vec(n1) - gp_Vec(n2));
    return datum(DatumKind::Plane, line->Location(), normal);
}

std::optional<gp_Ax1> crossingLine(const gp_Pln& first, const gp_Pln& second) {
    const gp_Dir n1 = first.Axis().Direction();
    const gp_Dir n2 = second.Axis().Direction();
    const gp_Pnt p1 = first.Location();
    const gp_Pnt p2 = second.Location();
    const gp_Vec cross = gp_Vec(n1).Crossed(gp_Vec(n2));
    if (cross.Magnitude() <= std::sin(kAngularTolRad)) return std::nullopt;
    // Through the point x0 with n1.x0 = d1 and n2.x0 = d2, then along the line to the point nearest to the middle of p1 and p2.
    const double d1 = gp_Vec(p1.XYZ()).Dot(gp_Vec(n1));
    const double d2 = gp_Vec(p2.XYZ()).Dot(gp_Vec(n2));
    const double c2 = cross.SquareMagnitude();
    const gp_Vec x0 = (gp_Vec(n2).Crossed(cross) * d1 + cross.Crossed(gp_Vec(n1)) * d2) / c2;
    const gp_Dir along(cross);
    const gp_Vec toMiddle = gp_Vec((p1.XYZ() + p2.XYZ()) * 0.5) - x0;
    const gp_Vec onLine = x0 + gp_Vec(along) * toMiddle.Dot(gp_Vec(along));
    return gp_Ax1(gp_Pnt(onLine.XYZ()), along);
}

Outcome threePointPlane(const gp_Pnt& a, const gp_Pnt& b, const gp_Pnt& c) {
    const gp_Vec ab(a, b), ac(a, c), bc(b, c);
    const double closest = std::min({ab.Magnitude(), ac.Magnitude(), bc.Magnitude()});
    if (closest <= kLinearTolMm)
        return Degenerate{"two of its three points lie in one place (" + exactNumber(closest) + " mm apart), so they give no plane", {{"distance", closest}},
                          DegenerateReason::PointsCoincide};
    // Twice the area of the triangle is the length of the cross product; over the longest side it is the smallest height, which is the
    // distance of the point farthest from the line through the other two.
    const gp_Vec cross = ab.Crossed(ac);
    const double longest = std::max({ab.Magnitude(), ac.Magnitude(), bc.Magnitude()});
    const double height = cross.Magnitude() / longest;
    if (height <= kLinearTolMm)
        return Degenerate{"its three points lie on one line (the farthest is " + exactNumber(height) + " mm off the line through the other two), so they give no plane",
                          {{"distance", height}}, DegenerateReason::PointsCollinear};
    return datum(DatumKind::Plane, a, gp_Dir(cross));
}

Outcome twoPointAxis(const gp_Pnt& from, const gp_Pnt& to) {
    const double distance = from.Distance(to);
    if (distance <= kLinearTolMm) return Degenerate{"its two points lie in one place (" + exactNumber(distance) + " mm apart), so they give no axis", {{"distance", distance}}, DegenerateReason::AxisPointsCoincide};
    return datum(DatumKind::Axis, from, gp_Dir(gp_Vec(from, to)));
}

ConstructionStepData pointDatum(const gp_Pnt& point) {
    ConstructionStepData d;
    d.kind = DatumKind::Point;
    d.origin = vec(point.XYZ());
    return d;
}

ConstructionStepData axisDatum(const gp_Ax1& axis) { return datum(DatumKind::Axis, axis.Location(), axis.Direction()); }

ConstructionStepData planeDatum(const gp_Pnt& point, const gp_Dir& normal) { return datum(DatumKind::Plane, point, normal); }

std::optional<double> beyondExtent(const ConstructionStepData& d) {
    constexpr double kMax = static_cast<double>(protocol::kMaxModelExtentMm);
    const auto reach = [](const model::Vec3d& p) { return std::max({std::abs(p.x), std::abs(p.y), std::abs(p.z)}); };
    double r = reach(d.origin);
    if (d.kind == DatumKind::Plane) {
        // The frame origin of a sketch on the plane: the model origin moved perpendicularly onto it, n (n . p).
        const double along = d.origin.x * d.direction.x + d.origin.y * d.direction.y + d.origin.z * d.direction.z;
        r = std::max(r, reach(d.direction * along));
    }
    if (!std::isfinite(r)) return r;
    return r > kMax ? std::optional<double>(r) : std::nullopt;
}

StepOutcome failedStep(protocol::Problem problem) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = std::move(problem);
    return out;
}

StepOutcome stepOutcome(const Outcome& outcome, const std::string& what, const std::string& id) {
    if (const auto* bad = std::get_if<Degenerate>(&outcome)) {
        protocol::Problem p = makeProblem(protocol::problem::kDatumDegenerate, what + " cannot be made: " + bad->why + ".", {id});
        if (!bad->values.empty()) p.values = bad->values;
        if (const char* reason = reasonCode(bad->reason)) p.reason = reason;
        return failedStep(std::move(p));
    }
    const auto& made = std::get<ConstructionStepData>(outcome);
    // A unit direction is all the geometry above can give; a value that is not finite would come from a reference that is not.
    const bool finite = std::isfinite(made.origin.x) && std::isfinite(made.origin.y) && std::isfinite(made.origin.z) && std::isfinite(made.direction.x) &&
                        std::isfinite(made.direction.y) && std::isfinite(made.direction.z);
    if (!finite) throw EngineError(protocol::err::kInternal, what + ": its datum is not finite.");
    if (const auto reach = beyondExtent(made)) return failedStep(extentProblem(what, id, *reach));
    StepOutcome out;
    out.status.state = "ok";
    out.status.datum = toProtocol(made);
    out.data = std::make_shared<ConstructionStepData>(made);
    return out;
}

} // namespace hc::features::construction
