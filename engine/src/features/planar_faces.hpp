// Faces that are flat but carry a free-form surface. Some kernel operations (a loft through sections, a sweep along a path) build every
// face as a B-spline or a swept surface, also a face that lies in a plane. flattenPlanarFaces gives such faces their plane, so a later step
// can sketch on them, extrude them or measure them as planes, like the faces of an extrusion. Shared by the kinds that need it (loft,
// sweep); a kind calls it on its own fresh result, before it names and checks it.
#pragma once

#include <TopoDS_Shape.hxx>

namespace hc::features {

// Every face of `shape` whose surface is not a Geom_Plane but lies in a plane within 1e-7 mm (GeomLib_IsPlanarSurface) gets that plane,
// in place: the same faces and edges (the kernel's history and the names stay valid), the plane keeps the direction of the surface's
// normal (the side the material lies on does not change), and every edge of such a face gets its curve on the plane. Returns how many
// faces it changed. Throws Standard_Failure when an edge has no 3D curve or cannot be put on the plane.
int flattenPlanarFaces(const TopoDS_Shape& shape);

} // namespace hc::features
