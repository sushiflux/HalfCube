// Construction axis "normalToFace" (AxisNormalToFaceDefinition): the axis perpendicular to a face through the foot of the perpendicular from a point.
// The axis starts at the foot and runs along the face's normal there, which points out of the material. Round surfaces count as their
// whole surface (datum::footOnFace), so a point above the end of a cylinder still has its foot. A point without a single foot
// (on the axis of a cylinder or cone, at the centre of a sphere, at the apex of a cone, beyond the edge of a free-form face) is
// datum_degenerate.
#include "features/construction_defs.hpp"

#include "features/datum_geometry.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::AxisNormalToFaceDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.face.body, d.face.face, scan, at + ".face", step);
    checkGeomRef(d.point, GeomWant::Point, scan, at + ".point", step);
}

void addDefinitionNeeds(const protocol::AxisNormalToFaceDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.face.body, d.face.face, ctx, out);
    addGeomNeeds(d.point, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::AxisNormalToFaceDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addFace(*out, d.face, ctx, site, "definition.face");
    addGeom(*out, d.point, GeomWant::Point, ctx, site, "definition.point");
    return out;
}

StepOutcome buildDefinition(const protocol::AxisNormalToFaceDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    const std::optional<datum::FaceFoot> foot = datum::footOnFace(g.faces[0], *g.refs[0].point);
    if (!foot) {
        return stepOutcome(Degenerate{"its point has no single perpendicular foot on the face (it lies on the axis of a round face, at the centre of a sphere or at the apex of a cone, "
                                      "or beyond the edge of a free-form face), so there is no axis perpendicular to it",
                                      {}, DegenerateReason::PointNoFootOnFace},
                           site.what, site.step);
    }
    return stepOutcome(axisDatum(gp_Ax1(foot->point, foot->normal)), site.what, site.step);
}

} // namespace hc::features::construction
