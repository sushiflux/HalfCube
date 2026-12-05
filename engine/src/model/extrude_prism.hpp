// The persistent names of a prism made from a sketch region. The plain extrusion and every piece of the
// extended one (tapered halves, the second side, further regions) name their parts with the same function, so the roles stay the
// same everywhere: <step>:start / :end for the caps, <step>:side:<curve> per curve, <step>:start|end:<curve> for the cap edges,
// <step>:lateral:<point> for the lateral edges, <step>:start|end:<point> for the cap vertices. Only the words change per piece.
#pragma once

#include "model/geometry.hpp"

#include <BRepPrimAPI_MakePrism.hxx>

#include <string>

namespace hc::model {

// The words of the roles. The defaults are what an extrusion has always been named with; a piece that is joined to another one
// gets words of its own so the two never share a name (the caps that disappear in the join, the second side's walls), and a
// further region adds its tag to every name.
struct PrismNames {
    std::string capNear = "start";  // the cap on the profile plane (FirstShape of the prism)
    std::string capFar = "end";     // the cap at the other end (LastShape)
    std::string side = "side";     // the wall of a curve
    std::string lateral = "lateral";  // the edge a vertex of the profile sweeps
    std::string seam = "seam";     // the edge a circle's seam vertex sweeps
    std::string tag;               // appended to every name ("@l5" for a further region), empty for the first
};

// The prism with a name on every face, edge and vertex, in the fixed order of the extrusion (caps, then per curve its wall and
// the cap edges, then per point the lateral edge), and the history of what the profile generated. Throws EngineError(internal)
// when the kernel generated something other than one part from a part of the profile. The prism must have been made with
// copy = false and canonical = true from pf.face.
BodyShape namedPrism(BRepPrimAPI_MakePrism& prism, const ProfileFace& pf, const std::string& step, const PrismNames& names = {});

// extrudeRegion (model/geometry.hpp) with the words of the names given: one prism of one region, built and checked the same way.
// Several of these named differently (tapered halves, further regions) are the pieces of the extended extrusion.
ExtrudeOutcome extrudeRegionNamed(const RegionInfo& region, const Frame& frame, const ExtrudeParams& p, const PrismNames& names);

} // namespace hc::model
