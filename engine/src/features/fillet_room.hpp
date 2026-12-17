// Whether the faces next to an edge reach as far as a fillet of it needs: the rolling ball touches each of the two faces at a distance from
// the edge that the radius and the angle between the faces decide, r / tan(angle / 2). Where a face ends before that, the ball has nothing to
// touch. Used to say why the kernel could not round an edge, never to refuse one: a fillet can run over the end of a face at a corner.
#pragma once

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>

#include <optional>

namespace hc::features {

struct NarrowFace {
    double reach = 0.0;   // mm the fillet needs on the face, where it needs most of those places
    double length = 0.0;  // mm of the edge along which the face does not reach that far
};

// Nothing when the faces reach far enough, when they fall short only near an end of the edge (a stretch of no more than twice the reach, which is what
// a slanted corner makes) or when neither is flat: how far a curved face reaches is not measured.
std::optional<NarrowFace> narrowFaceAt(const TopoDS_Edge& edge, const TopoDS_Face& a, const TopoDS_Face& b, double radius);

} // namespace hc::features
