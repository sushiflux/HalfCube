// Construction plane "tangentAngle" (PlaneTangentAngleDefinition): the plane that touches a cylinder or a cone along one of its straight
// lines. The line lies where the reference plane's normal, laid perpendicular to the face's axis, points after it is turned about the
// axis by the angle (right-hand rule, the axis in the direction it keeps with the name of the face, naming/face_direction.hpp); the plane's normal is that radial direction
// (cylinder) or the surface normal along the line (cone). Only these two surfaces are touched along a line: a sphere, a torus or a free-form face needs a point (the "tangent" plane).
#include "features/construction_defs.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepGProp.hxx>
#include <GProp_GProps.hxx>
#include <gp_Cone.hxx>
#include <gp_Cylinder.hxx>

#include <algorithm>
#include <cmath>
#include <numbers>

namespace hc::features::construction {

namespace {

constexpr double kDegToRad = std::numbers::pi / 180.0;

// The axis of the round face, the radius at its reference position and the cone's half angle (0 for a cylinder; positive when the radius
// grows along the axis).
struct Round {
    gp_Pnt location;
    gp_Dir axis;
    double radius = 0;
    double halfAngle = 0;
};

// directed: the axis of the face in its direction (GeomsResolved::faceAxes); nothing for a face without one.
std::optional<Round> roundOf(const TopoDS_Face& face, const std::optional<gp_Ax1>& directed) {
    if (!directed) return std::nullopt;
    const gp_Dir axis = directed->Direction();
    const BRepAdaptor_Surface a(face, false);
    if (a.GetType() == GeomAbs_Cylinder) {
        const gp_Cylinder c = a.Cylinder();
        return Round{c.Location(), axis, c.Radius(), 0.0};
    }
    if (a.GetType() == GeomAbs_Cone) {
        const gp_Cone c = a.Cone();
        // Seen along the other direction a cone that opens closes.
        return Round{c.Location(), axis, c.RefRadius(), axis.Dot(c.Axis().Direction()) > 0.0 ? c.SemiAngle() : -c.SemiAngle()};
    }
    return std::nullopt;
}

} // namespace

void checkDefinition(const protocol::PlaneTangentAngleDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.face.body, d.face.face, scan, at + ".face", step);
    checkGeomRef(d.plane, GeomWant::Plane, scan, at + ".plane", step);
    checkAngle(d.angle, scan, at + ".angle", step);
}

void addDefinitionNeeds(const protocol::PlaneTangentAngleDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.face.body, d.face.face, ctx, out);
    addGeomNeeds(d.plane, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneTangentAngleDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addFace(*out, d.face, ctx, site, "definition.face");
    addGeom(*out, d.plane, GeomWant::Plane, ctx, site, "definition.plane");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneTangentAngleDefinition& d, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const TopoDS_Face& face = g.faces[0];
    const std::optional<Round> surface = roundOf(face, g.faceAxes[0]);
    if (!surface)
        return failedStep(partProblem(protocol::problem::kReferenceUnsuitable,
                                      site.what + ": the face " + d.face.face + " of body " + d.face.body +
                                          " is neither a cylinder nor a cone, so no plane touches it along a straight line; use a tangent plane through a point.",
                                      {site.what, site.step, "definition.face"}, naming::RefKind::Face, d.face.body, d.face.face));

    // The direction to count the angle from: the reference plane's normal with its part along the axis taken away.
    const gp_Vec axis(surface->axis);
    const gp_Vec normal(g.refs[0].plane->Axis().Direction());
    const gp_Vec start = normal - axis * normal.Dot(axis);
    if (start.Magnitude() <= kAngularTolRad) {
        const double out = std::asin(std::min(1.0, std::abs(normal.Dot(axis)))) / kDegToRad;
        return stepOutcome(Degenerate{"the axis of its face stands upright on the reference plane (" + exactNumber(out) +
                                          " deg out of it), so the plane has no direction to count the angle from",
                                      {{"angle", out}}, DegenerateReason::PlanePerpendicularToAxis},
                           site.what, site.step);
    }
    const gp_Ax1 about(surface->location, surface->axis);
    const gp_Dir radial = gp_Dir(start).Rotated(about, d.angle.value * kDegToRad);

    // The point on the contact line level with the middle of the face along the axis, where the plane is drawn.
    GProp_GProps props;
    BRepGProp::SurfaceProperties(face, props);
    const double along = gp_Vec(surface->location, props.CentreOfMass()).Dot(axis);
    const double radius = surface->radius + along * std::tan(surface->halfAngle);
    const gp_Pnt point = surface->location.Translated(axis * along + gp_Vec(radial) * radius);
    // A cone's surface normal along the line leans against the axis by the half angle; a cylinder's is the radial direction.
    const gp_Vec lean = gp_Vec(radial) * std::cos(surface->halfAngle) - axis * std::sin(surface->halfAngle);
    return stepOutcome(planeDatum(point, gp_Dir(lean)), site.what, site.step);
}

} // namespace hc::features::construction
