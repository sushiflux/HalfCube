// Measurements several inspections share, each with the one rule that is exact and fast for every shape: mass properties of a body,
// length of an edge, area of faces, where a plane cuts a body, and rays against triangles. None of them changes the shape it is given.
#pragma once

#include "core/errors.hpp"
#include "mesh/mesh_data.hpp"

#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Mat.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>
#include <gp_XYZ.hxx>

#include <cstddef>
#include <cstdint>
#include <limits>
#include <optional>
#include <string>
#include <vector>

namespace hc::inspect {

// ------------------------------------------------------------------------------------------------ mass, length, area

struct MassOfShape {
    double volume = 0.0;  // mm^3, always exactly kernel::measureVolume of the shape
    // Centre of mass and inertia at density 1; nothing when the shape encloses no volume or the kernel finds no finite value.
    struct Moments {
        gp_Pnt center;   // mm, model coordinates
        gp_Mat inertia;  // mm^5 about the centre, along the model axes, with the signs of the tensor: (1, 2) is minus the integral of x y
    };
    std::optional<Moments> moments;
};
// Exact within rounding for a shape without free-form geometry (the kernel's fixed rule), far below 1e-8 relative for one with it
// (inspect/surface_integral.hpp). The time does not depend on where the shape stands.
MassOfShape massOf(const TopoDS_Shape& shape);

// The length of an edge in mm (kernel::curveLength: never the kernel's form without a tolerance). 0 for a degenerated edge.
double lengthOf(const TopoDS_Edge& edge);

struct AreaOfShape {
    double area = 0.0;             // mm^2
    std::optional<gp_Pnt> center;  // the centre of the area; nothing when the area is 0
};
// The area of one face or of all faces of a shape together, by the same rules.
AreaOfShape areaOf(const TopoDS_Shape& faces);

// ------------------------------------------------------------------------------------------------ plane through a body

// Where the plane cuts the solid: one face for each connected piece, its holes left open. Empty when the plane misses the solid; a
// plane that lies on a face of the solid gives that face. Nothing when the kernel could not cut. Stops with EngineError(cancelled)
// "<what> was cancelled.".
std::optional<std::vector<TopoDS_Face>> capOf(const TopoDS_Shape& solid, const gp_Pln& plane, const CancelCheck& cancelled = {}, const std::string& what = {});

// ------------------------------------------------------------------------------------------------ rays against triangles

// The triangles the mesher left on a shape, in model coordinates: three corners each. Read in double precision; the buffers of the
// reply are single precision, which is more than 1e-4 mm off from about 2 m away from the origin. Faces without triangles are left out.
std::vector<gp_XYZ> trianglesOf(const TopoDS_Shape& meshed);
std::vector<gp_XYZ> trianglesOf(const mesh::TriangleMesh& mesh);

// Triangles in a tree of boxes: a ray looks only at the few triangles near it (about 1 microsecond for 60 000 triangles).
class TriangleBvh {
public:
    // corners: three for each triangle, in any order of triangles.
    explicit TriangleBvh(std::vector<gp_XYZ> corners, const CancelCheck& cancelled = {}, const std::string& what = {});

    std::size_t triangles() const { return order_.size(); }

    struct Hit {
        double distance = 0.0;      // in lengths of the direction vector (mm for a unit vector)
        std::size_t triangle = 0;   // the number of the triangle in the list given to the constructor
    };
    // Whether the ray from `origin` along `direction` meets any triangle farther away than `from`. The side of the triangle does not
    // matter; a triangle the ray runs along inside its plane does not count.
    bool blocked(const gp_XYZ& origin, const gp_XYZ& direction, double from = 1e-9) const;
    // The nearest triangle farther away than `from`.
    std::optional<Hit> nearest(const gp_XYZ& origin, const gp_XYZ& direction, double from = 1e-9) const;

private:
    struct Node {
        gp_XYZ lo, hi;
        std::uint32_t first = 0, count = 0;  // a leaf: its part of order_
        std::uint32_t left = 0, right = 0;   // an inner node (count 0): its children
    };
    std::uint32_t build(std::size_t first, std::size_t count, const CancelCheck& cancelled, const std::string& what);
    template <class Found>
    void walk(const gp_XYZ& origin, const gp_XYZ& direction, double from, double to, Found&& found) const;

    std::vector<gp_XYZ> corners_;
    std::vector<std::uint32_t> order_;
    std::vector<Node> nodes_;
};

} // namespace hc::inspect
