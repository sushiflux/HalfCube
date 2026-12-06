// Construction plane "offset" (PlaneOffsetDefinition): the plane parallel to another one at a distance along its normal.
#include "features/construction_defs.hpp"
#include "model/document.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::PlaneOffsetDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkGeomRef(d.plane, GeomWant::Plane, scan, at + ".plane", step);
    model::checkModelExtent(model::lengthValue(d.distance, at + ".distance (" + step + ")"), at + ".distance (" + step + ")");
}

void addDefinitionNeeds(const protocol::PlaneOffsetDefinition& d, const StepContext& ctx, std::vector<std::string>& out) { addGeomNeeds(d.plane, ctx, out); }

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::PlaneOffsetDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, d.plane, GeomWant::Plane, ctx, site, "definition.plane");
    return out;
}

StepOutcome buildDefinition(const protocol::PlaneOffsetDefinition& d, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    return stepOutcome(offsetPlane(*geomsOf(resolved).refs[0].plane, d.distance.value), site.what, site.step);
}

} // namespace hc::features::construction
