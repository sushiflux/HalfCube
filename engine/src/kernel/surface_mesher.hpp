// Cuts the faces of a shape into triangles for the display and for mesh files.
//
// Edges, planes, cylinders, spheres, faces that end in a tip and everything not named below are cut by the kernel's mesher as it is. For
// cones, tori, free-form surfaces and curves swept straight or around an axis the kernel sets far more points inside the face than the tolerance needs (rows across the straight lines of a cone, grids that
// ignore the direction a tube is bent in), and some of its triangles on a torus still miss the
// surface by several times the tolerance. Here the points inside those faces come from the curvature of the surface: rows along the
// direction that needs them, on each row only as many points as the bend at that place asks for. The kernel then joins the points and
// checks every triangle against the surface; where one is further away than the deflection, it adds points.
//
// The points on the edges are the kernel's, so neighbouring faces share them exactly as before.
#pragma once

#include <Message_ProgressRange.hxx>
#include <TopoDS_Shape.hxx>

namespace hc::kernel {

// Raised whenever the same shape with the same tolerance is cut differently. Saved steps hold meshes and name it (cache/step_memory.cpp), so
// those of an older number are built anew. The mesh keys do not: nobody keeps a mesh by its key longer than one engine program runs.
inline constexpr int kMeshRevision = 2;

// Stores the triangles on the faces and edges of the shape, as BRepMesh_IncrementalMesh does, with an absolute deflection (mm) and the
// largest angle between neighbouring segments (radians). Not parallel. A face that has a fitting mesh keeps it.
void meshSurfaces(const TopoDS_Shape& shape, double deflection, double angle, const Message_ProgressRange& range);

} // namespace hc::kernel
