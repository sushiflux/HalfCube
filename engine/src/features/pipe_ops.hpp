// The kernel side of the pipe: a cross-section of a given size moved along a path chain into a tool body, solid
// or hollow, with persistent names and the checks every modelling operation passes. No document is needed, so the tests can drive it
// with a wire; features/pipe.cpp reads the step, resolves the chain and hands the result to applyBodyOperation.
//
// One kernel call over the whole chain: the cross-section is swept with ONE BRepOffsetAPI_MakePipeShell over the whole path wire
// (never per path element, never per arc segment with the pieces united afterwards). A hollow pipe is two such sweeps, the outer
// and the inner cross-section, and one subtraction of the inner body from the outer one. A chain the kernel cannot follow is
// reported, not mended.
//
// The cross-section is centred on the path at its start (its centroid on the path point) and stands perpendicular to the path there.
// Its first side direction is the world Z axis projected into that plane (the world X axis when the path runs along Z), so a pipe
// that is drawn the same way always sits the same way. The profile turns with the path (the corrected Frenet frame, no flips at
// inflection points); the corners of a chain with corners are mitred (BRepBuilderAPI_RightCorner). Where that frame breaks on a
// free-form path and the pipe fails its checks, the whole pipe is built once more with a steadier frame (features/path_frame.hpp) and
// has to pass the same checks.
//
// Sections (mm, `size` is the diameter, the side of the square, the side of the equilateral triangle):
//   circular     a circle of diameter size
//   square       a square of side size, a side parallel to the first side direction
//   triangular   an equilateral triangle of side size, one corner on the first side direction
// A hollow pipe has the same section reduced by `wall` on every side (diameter size - 2 wall, side size - 2 wall, a triangle of
// inradius reduced by wall: side size - 2 sqrt(3) wall).
//
// The volume is known exactly: the centroid of the section moves along the path, so the volume is area * path length (the mitres
// of the corners add and take away the same), for a hollow pipe (outer area - inner area) * length. It is checked to 1e-4.
//
// Names (<step> is the step id, <elem> a path element as the chain gives them: a sketch curve's id or a body edge's name with "#"
// written "~", <side> o1..on the sides of the outer section and i1..in those of the inner one, <point> the corners p1..pn of the
// outer and r1..rn of the inner section in the order of the sides, a circle has the side o1 / i1 and the seam corner seam:o1 / seam:i1):
//   <step>:side:<side>:<elem>      the face a side of the section sweeps along a path element (one per side and element)
//   <step>:start / :end            the caps of an open chain (the rings of a hollow pipe)
//   <step>:start:<side> / :end:<side>   the side at the start and the end cap
//   <step>:lateral:<point>:<elem>  the edge a corner sweeps along an element
//   <step>:start:<point> / :end:<point>   the corner at the start and the end cap
// A closed chain has no caps and none of the start and end names. What the kernel makes besides these (the rings where two path
// elements meet and the corners on them) is named after its neighbours (naming/carry.hpp nameTheRest).
#pragma once

#include "core/errors.hpp"
#include "features/sweep_ops.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Wire.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features::pipe {

// The smallest size and wall of a pipe, mm: below it the kernel's precision decides, not the pipe.
inline constexpr double kMinSizeMm = 1e-3;

enum class Section { Circular, Square, Triangular };
// circular / square / triangular of the protocol; nothing for another word.
std::optional<Section> sectionOf(const std::string& word);

// The area of the section (mm^2), the distance of its farthest point from its centroid (the reach), the size of the inner section of
// a hollow pipe with the wall, and the wall that leaves nothing (the wall must be less than this).
double areaOf(Section section, double size);
double reachOf(Section section, double size);
double innerSize(Section section, double size, double wall);
double wallLimit(Section section, double size);

struct Params {
    std::string step;  // the id of the step: the names start with it
    Section section = Section::Circular;
    double size = 0.0;
    bool hollow = false;
    double wall = 0.0;  // hollow only
    TopoDS_Wire path;   // the chain as ONE wire from the start of elements.front() to the end of elements.back()
    std::vector<SweepPathElement> elements;
    bool closed = false;
    CancelCheck cancelled;  // asked after every kernel call; EngineError(cancelled) when it answers true
};

struct Outcome {
    std::optional<model::BodyShape> body;  // missing when the step failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
};

// Sweeps the section along the path and checks the result (checkTool): valid, one solid, the volume. A kernel result that is invalid or
// short of the volume on a path that bends tighter than the section is wide, turns at a corner or crosses itself is
// sweep_self_intersects, naming the path elements. what names the step in messages ("Pipe f5").
Outcome buildPipe(const Params& p, const std::string& what);

} // namespace hc::features::pipe
