// Whether two bodies are the same part: whether turning and moving brings one exactly onto the other.
//
// Numbers are looked at first (how many faces and edges there are, area, volume), then it is proved. The proof looks for the turn and the move from a few places both
// bodies have, and accepts them only when every edge falls on an edge of the same curve and every face on a face of the same surface between the same edges. Between
// curves and surfaces of a free form the whole length and the whole face are compared, not only their ends. A mirrored body never passes: no turn makes one of the other.
//
// Where a circle or a closed face starts is no part of the form. A hole drilled from the other side is the same hole.
#pragma once

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>

#include <cstddef>
#include <functional>
#include <optional>
#include <vector>

namespace hc::drawing {

// Bodies are equal when nothing of one is farther than this (mm) from the other.
inline constexpr double kEqual = 1e-4;

// What the work on one body and on one pair may cost. A pair beyond it counts as different, which is the safe side.
struct EqualLimits {
    std::size_t faces = 50000;     // of a body; also as many edges, four times over
    std::size_t pairs = 4000000;   // of places of the second body that are held against two places of the first
    std::size_t tries = 2000;      // turns and moves that are proved
    std::size_t points = 40000;    // compared on one curve or surface of a free form
};

// A body as it is compared.
struct PartForm {
    struct Edge {
        TopoDS_Edge edge;
        BRepAdaptor_Curve curve;
        double length = 0.0;
        gp_Pnt centre;
        bool closed = false;
    };
    struct Face {
        TopoDS_Face face;
        BRepAdaptor_Surface surface;
        double area = 0.0;
        gp_Pnt centre;
        std::vector<std::size_t> edges;  // its borders in the list below, ascending; without the seam of a closed surface
    };
    // A place both bodies must have when they are equal.
    struct Mark {
        gp_Pnt at;
        int kind = 0;        // only marks of one kind can be the same place
        double size = 0.0;   // length or area of what it is the middle of
        double away = 0.0;   // from the middle of the body
        bool chosen = false; // where a closed curve starts: the kernel chose it, so it is a hint and proves nothing
    };

    TopoDS_Shape shape;
    double volume = 0.0, area = 0.0;
    gp_Pnt middle;  // of the surface
    std::vector<Edge> edges;
    std::vector<Face> faces;
    std::vector<Mark> marks;
    bool comparable = false;  // false: too large or not to be measured; equal only to a body made of the very same shape
};

// Throws what the kernel throws. `checkpoint` is called between two faces and may throw to stop (a cancel).
PartForm partFormOf(const TopoDS_Shape& shape, const std::function<void()>& checkpoint = {}, const EqualLimits& limits = {});

// The turn and the move that bring the first body onto the second; nothing whenever that cannot be proved.
std::optional<gp_Trsf> ontoEqual(const PartForm& a, const PartForm& b, const std::function<void()>& checkpoint = {}, const EqualLimits& limits = {});

} // namespace hc::drawing
