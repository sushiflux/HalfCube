// What a 3D curve step (curve3d) publishes for later steps: its pieces as kernel edges, in their order along the curve and each running
// in the curve's direction, with their persistent names. Read by features/geom_ref.hpp for a Curve3dGeomRef (a path, a rail, a centre
// line), and turned into StepStatus.curve for the view.
#pragma once

#include "features/feature.hpp"

#include <TopoDS_Edge.hxx>

#include <string>
#include <vector>

namespace hc::features {

// The step type of a 3D curve ("curve3d").
inline constexpr const char* kCurve3dStepType = "curve3d";

// One piece of a 3D curve: one edge, oriented so that it runs along the curve.
struct Curve3dPiece {
    std::string name;
    TopoDS_Edge edge;
};

// Published by a curve3d step that worked (StepContext::data<Curve3dStepData>).
struct Curve3dStepData : StepData {
    std::vector<Curve3dPiece> pieces;  // not empty; pieces of one part follow each other end to end
    int chains = 1;                    // how many separate parts the pieces form
    bool closed = false;               // one part whose end meets its start
};

} // namespace hc::features
