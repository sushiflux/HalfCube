// The smallest radii of curvature of one face, found on the surface itself and never on a mesh. The command inspect.minRadius (min_radius.cpp)
// is a loop over the faces of a body that calls this for each one; the function is here so a test can hand it any face.
#pragma once

#include "core/errors.hpp"

#include <TopoDS_Face.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <string>

namespace hc::inspect::radius {

// A radius (mm) and a point of the face that has it.
struct Spot {
    double radius = 0.0;
    gp_Pnt point;
};

struct FaceRadii {
    // The smallest radius where the face curves away from the material (a boss) and where it curves into it (a hole), as seen from outside,
    // each over the part of the surface inside the face's boundary. Absent where the face is nowhere curved that way: a plane has neither,
    // a cylinder only one, a torus with a hole in the middle both.
    std::optional<Spot> convex;
    std::optional<Spot> concave;
    // The surface is a plane, cylinder, cone, sphere or torus: its curvature is the surface's own and the minimum is found at its place on
    // the face (every point for a cylinder or sphere, a boundary circle for a cone, an equator for a torus). Otherwise the minimum comes
    // from a grid of samples over the face (some in every knot span of the surface) and is then refined until the parameters agree to 1e-12
    // of the face's extent.
    bool exact = false;
};

// `face` must be the face as it sits in its solid: its orientation says which side is outside. The curvature of a direction counts as
// "straight" below 1e-9 per mm. Throws Standard_Failure for a face whose surface the kernel can evaluate nowhere. Stops with EngineError(cancelled) "<what> was cancelled." when `cancelled` answers true.
FaceRadii radiiOfFace(const TopoDS_Face& face, const CancelCheck& cancelled = {}, const std::string& what = {});

} // namespace hc::inspect::radius
