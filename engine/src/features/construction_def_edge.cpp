// Construction axis "edge" (AxisAlongEdgeDefinition): the line of a straight edge, directed along the edge's own curve. An edge
// that is not straight fails with reference_unsuitable (features/geom_ref.hpp).
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::AxisAlongEdgeDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.edge.body, d.edge.edge, scan, at + ".edge", step);
}

void addDefinitionNeeds(const protocol::AxisAlongEdgeDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.edge.body, d.edge.edge, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::AxisAlongEdgeDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    protocol::BodyEdgeGeomRef ref;
    ref.kind = "bodyEdge";
    ref.edge = d.edge;
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, protocol::GeomRef{ref}, GeomWant::Axis, ctx, site, "definition.edge");
    return out;
}

StepOutcome buildDefinition(const protocol::AxisAlongEdgeDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    return stepOutcome(axisDatum(*geomsOf(resolved).refs[0].axis), site.what, site.step);
}

} // namespace hc::features::construction
