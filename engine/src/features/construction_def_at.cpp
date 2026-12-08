// Construction point "at" (PointAtDefinition): the point a point reference gives. A corner, a construction point, the origin, a sketch
// point and a part of a coordinate system are points themselves; a circular edge, a sketch circle, arc, ellipse or ellipse arc gives its
// centre, a spherical or toroidal face the centre of the sphere or torus (features/geom_ref.hpp resolves all of them and refuses the
// rest by name: an edge that is not circular, a face that is no sphere or torus is reference_unsuitable).
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PointAtDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.point, GeomWant::Point, scan, at + ".point", step);
}

void addDefinitionNeeds(const protocol::PointAtDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addGeomNeeds(d.point, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointAtDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, d.point, GeomWant::Point, ctx, site, "definition.point");
    return out;
}

StepOutcome buildDefinition(const protocol::PointAtDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    const GeomsResolved& g = geomsOf(resolved);
    // The point is the reference's own place; the model extent is the only thing left that can refuse it (stepOutcome).
    return stepOutcome(pointDatum(*g.refs[0].point), site.what, site.step);
}

} // namespace hc::features::construction
