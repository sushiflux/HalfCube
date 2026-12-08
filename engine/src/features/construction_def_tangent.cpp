// Construction plane "tangent" (PlaneTangentDefinition): the plane that touches a face at the foot of the perpendicular from a point,
// its normal the face's outward normal there. The foot and the normal come from datum::footOnFace, which refuses a foot that is no
// perpendicular foot (a point on the axis of a round face, at the centre of a sphere, beyond the border of a free-form face).
#include "features/construction_defs.hpp"

#include "features/datum_geometry.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneTangentDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.face.body, d.face.face, scan, at + ".face", step);
    checkGeomRef(d.point, GeomWant::Point, scan, at + ".point", step);
}

void addDefinitionNeeds(const protocol::PlaneTangentDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.face.body, d.face.face, ctx, out);
    addGeomNeeds(d.point, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneTangentDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addFace(*out, d.face, ctx, site, "definition.face");
    addGeom(*out, d.point, GeomWant::Point, ctx, site, "definition.point");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneTangentDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const std::optional<datum::FaceFoot> foot = datum::footOnFace(g.faces[0], *g.refs[0].point);
    if (!foot)
        return stepOutcome(Degenerate{"its point has no perpendicular foot on the face: it lies on the axis of a round face or at the centre of a sphere, "
                                      "or beyond the border of a free-form face, so every foot or none is the nearest",
                                      {}, DegenerateReason::PointNoFootOnFace},
                           site.what, site.step);
    return stepOutcome(planeDatum(foot->point, foot->normal), site.what, site.step);
}

} // namespace hc::features::construction
