// The extended extrusion of a sketch region: a taper (the side walls lean), both sides of the profile
// plane with a taper of their own, a start offset, up to a plane, and several regions in one tool body. The plain extrusion
// (one side or symmetric, no taper) is model::extrudeRegion and stays exactly what it was; everything else is built here.
//
// How each part is made, and why:
//   - A taper of lines, arcs and circles: the straight prism, then BRepOffsetAPI_DraftAngle on every wall with the profile plane
//     as the neutral plane. The history is read with ModifiedShape(), never Modified() (which lists nothing for a wall). The
//     volume is checked against the cross-section areas at three heights (Simpson's rule, exact for these shapes) to a relative
//     1e-9, the faces exactly. LocOpe_DPrism is not used: it is up to 13 % off, invalid with holes, and throws with 20 holes.
//   - A taper of anything else (splines, ellipses; DraftAngle only tilts planes, cylinders and cones) or one DraftAngle refuses:
//     a ruled loft per loop from the loop to its offset curve (BRepOffsetAPI_MakeOffset, sharp corners), the holes as lofts of
//     their own cut out of the outer one. Accurate to about 0.01 % of the volume, so that is the tolerance there.
//   - Both sides with a taper: two pieces joined (features/combine_ops.hpp); without a taper one prism over the whole length.
//   - Up to a plane: a prism longer than needed, split by the plane (BRepAlgoAPI_Splitter), the piece on the profile side kept.
//   - Several regions: one extrusion each, the ones that touch joined into one solid, the others left as solids of the same body.
#pragma once

#include "core/errors.hpp"
#include "features/sketch_input.hpp"
#include "model/geometry.hpp"

#include <gp_Pln.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features {

struct ShapedExtrude {
    std::string featureId;
    // oneSide, symmetric, twoSides or toObject (protocol ExtrudeFeature.extent).
    std::string extent = "oneSide";
    // oneSide: signed, along the profile normal; symmetric: the total thickness; twoSides: the length along the normal (above 0);
    // toObject: only the sign counts, the direction.
    double distance = 0.0;
    double taper = 0.0;       // degrees, in (-90, 90); positive narrows with the distance; symmetric: both halves, twoSides: the +n half
    double distance2 = 0.0;   // twoSides: the length against the normal (above 0)
    double taper2 = 0.0;      // twoSides: degrees for the half against the normal
    double startOffset = 0.0; // mm along the normal: the profile plane is moved by this much first
    std::optional<gp_Pln> toPlane;  // toObject: the plane to run up to
    // Appended to every name of the pieces of a further region ("@l5"); empty for the first.
    std::string tag;
    CancelCheck cancelled;
};

// One region. The outcome is checked like model::extrudeRegion: BRepCheck_Analyzer, one solid, the volume, the faces. The names
// are those of an extrusion (caps start and end, a wall per curve ...); a second side that is joined to the first adds its own
// words (side2, lateral2, mid, mid2) and the cap that vanishes in the join takes no name into the result.
model::ExtrudeOutcome extrudeShaped(const model::RegionInfo& region, const model::Frame& frame, const ShapedExtrude& p);

// Several regions of one sketch as one tool body: the first keeps the plain names, every further one adds "@<its first curve>". Where two
// regions share that curve and their names do not become one in the join, the later one's get "+<hash of its region key>" as well
// (features/several_parts.hpp); everything that could be built without it has the names it always had.
// Regions that touch become one solid (their common walls are gone), the others are solids of the same body.
model::ExtrudeOutcome extrudeShapedRegions(const std::vector<SketchProfile>& profiles, const ShapedExtrude& p);

} // namespace hc::features
