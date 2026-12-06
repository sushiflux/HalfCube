// The construction point step: a point at a corner of a body, and the Block 6 ways (at what a point reference gives, where two
// curves cross, where three planes meet, where a curve crosses a plane, along a path). It makes no body; it publishes its point as
// ConstructionStepData (features/construction_data.hpp, StepStatus.datum), which later steps read through a ConstructionGeomRef (a
// point of an axis or a plane through points). Each way of making the point lives in its own file (features/construction_defs.hpp);
// corners are found by their persistent names at every rebuild (features/geom_ref.hpp, never guessed): reference_lost when one is
// gone, reference_ambiguous when its name now fits several corners.
#include "features/construction_step.hpp"

namespace hc::features {

namespace {

class ConstructionPointKind final : public construction::ConstructionStepKind<protocol::ConstructionPointFeature> {
public:
    const char* type() const override { return "constructionPoint"; }

protected:
    const char* label() const override { return "Construction point"; }
};

} // namespace

} // namespace hc::features

HC_REGISTER_FEATURE(constructionPoint, hc::features::ConstructionPointKind)
