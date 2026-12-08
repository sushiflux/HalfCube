// The edges and corners of a connected set of faces that is thickened (features/thicken_pieces.hpp), and what becomes of them at a distance
// from the faces: how far the offset faces keep the outline of the faces they came from, and the volume in between.
//
// Both are worked out before the kernel's offset is asked, and without it. The kernel's offset cuts the offset faces with each other and
// takes it for granted that the result has the same edges in the same order. Where an edge has shrunk to nothing and turned around (the
// layer of the top of a body coming out below a side that is not as high), or the moved outline of a face runs into a hole of it, the kernel
// gives no solid, one turned inside out that still passes for valid, or ends the process.
#pragma once

#include "features/thicken_pieces.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <Geom_Surface.hxx>
#include <Standard_Handle.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Ax1.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <cstddef>
#include <optional>
#include <string>
#include <vector>

namespace hc::features::thicken {

// Two directions this close (the sine of the angle between them) are one.
inline constexpr double kSameDirection = 1e-7;
// Two points this close are one, mm. Far below the kernel's tolerance: a mitre that misses a wall by more is built from pieces.
inline constexpr double kSamePoint = 1e-6;
// The tolerance the kernel's offset works with (see thicken_ops.hpp: the volumes are exact with it).
inline constexpr double kOffsetTolerance = 1e-4;
// Two faces folded closer than this (1 + the cosine between their normals, about 2.6 degrees between them) have a mitre that runs away.
inline constexpr double kSharpestFold = 1e-3;

// The angle up to which the kernel's offset takes two faces for smooth (TolAngle in BRepOffset_MakeOffset::MakeOffsetShape).
double smoothAngle(const ThickParams& p);

// The distances the faces are offset by, along their outward normals.
std::vector<double> distancesOf(const ThickParams& p);

// The outward normal of a face at a parameter of one of its edges; nothing where it is not defined.
std::optional<gp_Vec> normalAt(const TopoDS_Edge& edge, const TopoDS_Face& face, double at);

// The point of the mitre between two flat faces with the normals a and b, per mm of offset, seen from their edge.
gp_Vec mitreOf(const gp_Vec& a, const gp_Vec& b);

// Whether a face is turned around an axis with a straight profile: a plane across it, a cylinder or a cone around it.
bool turnedAround(const BRepAdaptor_Surface& s, const gp_Ax1& axis);

// An edge between two faces of the set, or a free one of one face.
struct SetEdge {
    TopoDS_Edge edge;                // forward
    std::vector<std::size_t> faces;  // one (free) or two
    double first = 0.0, last = 0.0;
    double angle = 0.0;              // the largest angle between the normals of its two faces
    bool angled = false;             // between two faces that do not continue each other smoothly
    bool isFree() const { return faces.size() == 1; }
};

// One end of an edge of the set at a vertex.
struct EdgeEnd {
    std::size_t edge = 0;
    bool atFirst = true;
};

// The edges of the set and which of them end at which vertex. A seam (one face on both sides) and a degenerate edge are none.
struct Net {
    std::vector<SetEdge> edges;
    model::detail::ShapeMap vertices;
    std::vector<std::vector<EdgeEnd>> at;  // by vertex index - 1
    bool clean = true;                     // false: an edge with more than two faces, or a normal that is not defined

    double parameter(const EdgeEnd& e) const { return e.atFirst ? edges[e.edge].first : edges[e.edge].last; }
    gp_Pnt point(const EdgeEnd& e) const;
    // The direction in which the edge runs away from this end.
    std::optional<gp_Vec> away(const EdgeEnd& e) const;
    std::optional<gp_Vec> normal(const std::vector<TopoDS_Face>& faces, const EdgeEnd& e, std::size_t face) const;
};

Net netOf(const std::vector<TopoDS_Face>& faces, const ThickParams& p);

// The plane a free edge's wall lies in (its normal), seen from one end: the edge and the face's normals along it stay in the plane of
// their directions there. Nothing for a wall that bends (along a rounding of a flat face) or twists.
std::optional<gp_Vec> flatWall(const Net& net, const std::vector<TopoDS_Face>& faces, const EdgeEnd& end);

// The direction from a point of an edge into a face of it, along the face and across the edge; nothing where it is not defined.
std::optional<gp_Vec> intoFace(const SetEdge& e, const TopoDS_Face& face, double at);

// On which side of an edge between two faces their layers stand apart: 1 outside (a convex edge), -1 inside (a hollow one). Nothing where a
// normal is not defined.
std::optional<int> gapSideOf(const SetEdge& e, const std::vector<TopoDS_Face>& faces);

// Puts a face onto another surface of the same kind: the lines of its edges stay where they are in the parameters, less `turn` in the first
// one. Writes into the face and its edges, so only for a copy whose faces do not share surfaces.
void putOnSurface(const TopoDS_Face& face, const occ::handle<Geom_Surface>& surface, double turn);

// Why the offset faces of the set, mitred with each other, do not have the outline of the faces they came from; empty when they have it.
// Looked at: that every edge keeps its direction, and that the moved edges of each plane, cylinder, cone and sphere neither meet nor pass
// each other. Faces of other kinds and corners between them are taken as they are. Only for a set whose ends fit (endsFit).
std::string foldsOver(const Net& net, const std::vector<TopoDS_Face>& faces, const ThickParams& p);

// The volume between the faces and their offsets, mitred along the edges between them.
struct ThickVolume {
    double value = 0.0;
    double slack = 0.0;  // what edges the kernel takes for smooth add or take at most
};
// Worked out from the areas of the faces and the cross sections of the mitres: exact for planes, cylinders, cones, spheres and tori that meet
// smoothly, along straight edges of planes and cylinders, or along circles they are turned around. Nothing for a set with another face or
// edge. Right only as long as the set does not fold over and its layers do not reach each other.
std::optional<ThickVolume> volumeBetween(const Net& net, const std::vector<TopoDS_Face>& faces, const ThickParams& p);

} // namespace hc::features::thicken
