// The construction axis step: the axis of a round face (cylinder, cone, torus, surface of revolution), the line of a straight
// edge, the line through two points, and the Block 6 ways (perpendicular to a face at a point, where two planes cross). It makes
// no body; it publishes its axis as ConstructionStepData (features/construction_data.hpp, StepStatus.datum), which later steps
// read through a ConstructionGeomRef (a revolution's axis, a pattern direction, an angled plane). Each way of making the axis lives
// in its own file (features/construction_defs.hpp); faces, edges and points are found by their persistent names at every rebuild
// (features/geom_ref.hpp, never guessed).
#include "features/construction_step.hpp"

namespace hc::features {

namespace {

class ConstructionAxisKind final : public construction::ConstructionStepKind<protocol::ConstructionAxisFeature> {
public:
    const char* type() const override { return "constructionAxis"; }

protected:
    const char* label() const override { return "Construction axis"; }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(constructionAxis, hc::features::ConstructionAxisKind)
