// The construction plane step: a plane at an offset from a plane, a plane through an axis at an angle to a plane, the plane midway
// between two planes, the plane through three points, and the Block 6 ways (tangent to a face at a point or at an angle,
// perpendicular to a curve, through two lines, along a path). It makes no body; it publishes its plane as ConstructionStepData
// (features/construction_data.hpp, StepStatus.datum), which later steps read through a ConstructionGeomRef and sketches through a
// ConstructionPlaneRef. Each way of making the plane lives in its own file (features/construction_defs.hpp); the references are
// resolved with features/geom_ref.hpp at every rebuild (body faces and corners by their persistent names, never guessed).
#include "features/construction_step.hpp"

namespace hc::features {

namespace {

class ConstructionPlaneKind final : public construction::ConstructionStepKind<protocol::ConstructionPlaneFeature> {
public:
    const char* type() const override { return "constructionPlane"; }

protected:
    const char* label() const override { return "Construction plane"; }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(constructionPlane, hc::features::ConstructionPlaneKind)
