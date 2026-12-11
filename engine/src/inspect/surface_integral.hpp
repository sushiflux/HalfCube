// Integrals over the faces of a shape with free-form geometry: the moments of the volume they enclose, and their area.
//
// The kernel's adaptive rules (BRepGProp with a tolerance) ask for an accuracy relative to each face's OWN share. A share that is 0 can
// never reach it (seconds for a coil away from the origin), and the rule that is fast stops too early (the centre of a prism with a
// B-spline top came out 0.015 mm off, the wall of an elliptic cylinder 6.5e-5 of its area). Here the accuracy is absolute, measured
// against the whole body: a face that adds nothing is done at once, and nothing depends on where the body stands.
//
// The way: an integral over a face is turned into one along its edges in the parameter plane (Green). Across the face it is summed
// between the knots with a Gauss rule that is exact for polynomial surfaces; along an edge with the Gauss-Kronrod pair of 21 points,
// halving a piece until both agree.
#pragma once

#include <TopoDS_Shape.hxx>
#include <gp_Pnt.hxx>

#include <array>
#include <optional>

namespace hc::inspect {

// The integrals over the volume inside the faces, coordinates from `from`: the volume, x, y, z, and xx, yy, zz, xy, xz, yz.
using VolumeMoments = std::array<double, 10>;
// volume: about what the volume is, size: about how far the shape reaches from `from`; both only set the accuracy (1e-9 of them, which the
// result stays far below). Nothing when a face has no usable boundary or the result is no finite number.
std::optional<VolumeMoments> volumeMoments(const TopoDS_Shape& shape, const gp_Pnt& from, double volume, double size);

// The area of the faces and the integrals of x, y and z over it, coordinates from `from`. area: about what the area is.
using AreaMoments = std::array<double, 4>;
std::optional<AreaMoments> areaMoments(const TopoDS_Shape& faces, const gp_Pnt& from, double area, double size);

} // namespace hc::inspect
