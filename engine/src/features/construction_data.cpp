// The parts of a coordinate system (features/construction_data.hpp): its planes as frames and each part as a datum, worked
// out from its origin and axes in one place, so the sketch step, the steps on a plane and the references read the same frame.
#include "features/construction_data.hpp"

#include "core/errors.hpp"

namespace hc::features {

namespace {

model::Vec3d vecOf(const gp_Dir& d) { return {d.X(), d.Y(), d.Z()}; }

// A direction given in the model's axes, carried into the coordinate system's axes.
model::Vec3d carried(const gp_Ax3& axes, const model::Vec3d& v) {
    const model::Vec3d x = vecOf(axes.XDirection()), y = vecOf(axes.YDirection()), z = vecOf(axes.Direction());
    return x * v.x + y * v.y + z * v.z;
}

} // namespace

DatumKind coordinateSystemPartKind(const std::string& part) {
    if (part == "xy" || part == "xz" || part == "yz") return DatumKind::Plane;
    if (part == "x" || part == "y" || part == "z") return DatumKind::Axis;
    if (part == "origin") return DatumKind::Point;
    throw EngineError(protocol::err::kInternal, "\"" + part + "\" is no part of a coordinate system.");
}

model::Frame coordinateSystemFrame(const gp_Ax3& axes, const std::string& plane) {
    if (coordinateSystemPartKind(plane) != DatumKind::Plane)
        throw EngineError(protocol::err::kInternal, "\"" + plane + "\" is no plane of a coordinate system.");
    protocol::OriginPlaneRef origin;
    origin.kind = "originPlane";
    origin.plane = plane;
    // The origin plane's frame lies in the model's axes; the same frame in the coordinate system's axes.
    const model::Frame f = model::frameOf(origin);
    const gp_Pnt& o = axes.Location();
    return {{o.X(), o.Y(), o.Z()}, carried(axes, f.u), carried(axes, f.v), carried(axes, f.normal)};
}

ConstructionStepData coordinateSystemPart(const gp_Ax3& axes, const std::string& part) {
    ConstructionStepData d;
    d.kind = coordinateSystemPartKind(part);
    const gp_Pnt& o = axes.Location();
    d.origin = {o.X(), o.Y(), o.Z()};
    if (d.kind == DatumKind::Plane) d.direction = coordinateSystemFrame(axes, part).normal;
    else if (d.kind == DatumKind::Axis) d.direction = vecOf(part == "x" ? axes.XDirection() : part == "y" ? axes.YDirection() : axes.Direction());
    return d;
}

} // namespace hc::features
