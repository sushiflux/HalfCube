// Construction axis "faceAxis" (AxisThroughFaceDefinition): the axis of a cylindrical, conical or toroidal face, or of a surface of
// revolution, in the direction it keeps with the name of the face (naming/face_direction.hpp). A face that is not round fails with reference_unsuitable (features/geom_ref.hpp).
#include "features/construction_defs.hpp"

namespace hc::features::construction {

void checkDefinition(const protocol::AxisThroughFaceDefinition& d, DocumentScan& scan, const std::string& at, const std::string& step) {
    checkBodyPart(d.face.body, d.face.face, scan, at + ".face", step);
}

void addDefinitionNeeds(const protocol::AxisThroughFaceDefinition& d, const StepContext& ctx, std::vector<std::string>& out) {
    addPartNeeds(d.face.body, d.face.face, ctx, out);
}

std::unique_ptr<DefinitionResolved> resolveDefinition(const protocol::AxisThroughFaceDefinition& d, const StepContext& ctx, const DefinitionSite& site) {
    protocol::BodyFaceGeomRef ref;
    ref.kind = "bodyFace";
    ref.face = d.face;
    auto out = std::make_unique<GeomsResolved>();
    addGeom(*out, protocol::GeomRef{ref}, GeomWant::Axis, ctx, site, "definition.face");
    return out;
}

StepOutcome buildDefinition(const protocol::AxisThroughFaceDefinition&, const DefinitionResolved& resolved, const StepContext&, const DefinitionSite& site) {
    return stepOutcome(axisDatum(*geomsOf(resolved).refs[0].axis), site.what, site.step);
}

} // namespace hc::features::construction
