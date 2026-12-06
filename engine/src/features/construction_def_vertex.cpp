// Construction point "vertex" (PointAtVertexDefinition): a point at a corner of a body, found by its persistent name.
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PointAtVertexDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.vertex.body, d.vertex.vertex, scan, at + ".vertex", step);
}

void addDefinitionNeeds(const protocol::PointAtVertexDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.vertex.body, d.vertex.vertex, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PointAtVertexDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    protocol::BodyVertexGeomRef ref;
    ref.kind = "bodyVertex";
    ref.vertex = d.vertex;
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, protocol::GeomRef{ref}, GeomWant::Point, ctx, site, "definition.vertex");
    return out;
}

StepOutcome buildDefinition(const protocol::PointAtVertexDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    return stepOutcome(pointDatum(*geomsOf(resolved).refs[0].point), site.what, site.step);
}

} // namespace hc::features::construction
