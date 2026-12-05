// The kernel side of the coil, without a document: the cross-section, the values the two defining
// ones give, the check that the turns do not run into each other, the sweep along the helix or flat spiral (features/helix.hpp)
// and the persistent names of what comes out. The step kind (features/coil.cpp) resolves the plane and hands the values here.
//
// A coil stands on a plane: its axis is the normal of the plane through the point `center` (in the frame of the plane), it
// starts at the angle 0 (the u direction of the frame) and advances along the normal (a negative height against it). The
// cross-section lies in the half plane through the axis at the start; the middle of its bounding box is on the spine (the
// helix or spiral), so `diameter` is the diameter of the spine at the start. Sections (mm, `size` is the wire diameter, the side
// of the square, the base of the triangle):
//   circular         a circle of diameter size
//   square           size x size (radial x axial)
//   triangleOutside  an equilateral triangle with its base (size, axial) on the inner side and its apex on the outer side
//   triangleInside   the same turned round: base on the outer side, apex on the inner side
//
// Names (<step> is the id of the step): <step>:start and <step>:end the caps; <step>:side:<side> the faces the sections' sides sweep,
// <side> being circle (circular), inner / outer (the sides parallel to the axis) and lower / upper (the sides across it, below or
// above the section's middle along the plane normal). A side that the sweep makes in several pieces (the helix is built from
// several segments) gives <step>:side:<side>#1, #2 ... in the order along the spine. Edges and vertices are named after their
// neighbours as everywhere (<step>:edge:<face>|<face>, <step>:vertex:<edge>|...).
#pragma once

#include "core/errors.hpp"
#include "features/helix.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"

#include <array>
#include <optional>
#include <string>
#include <vector>

namespace hc::features::coil {

// The smallest size of a coil, mm: below it the kernel's precision decides, not the coil.
inline constexpr double kMinSizeMm = 1e-3;
// The most turns of a coil. The helix is approximated in B-spline pieces (HelixBRep_BuilderHelix gives up beyond 1000 segments), which
// sets the limit; measured in engine/tests/unit/features/helix_test.cpp.
inline constexpr double kMaxRevolutions = 100.0;

enum class Section { Circular, Square, TriangleOutside, TriangleInside };
// Circular / square / triangleOutside / triangleInside of the protocol; nothing for another word.
std::optional<Section> sectionOf(const std::string& word);

enum class Kind { RevolutionsHeight, RevolutionsPitch, HeightPitch, Spiral };
// The protocol's coilType words; nothing for another word.
std::optional<Kind> kindOf(const std::string& word);

// A cross-section in the half plane through the axis: (radial, axial) in mm from the point of the spine at the start (radial
// outwards from the axis, axial along the plane normal).
struct SectionShape {
    bool circle = false;
    double size = 0.0;
    std::vector<std::array<double, 2>> corners;  // counter-clockwise (radial, axial); empty for the circle
    double area = 0.0;
    double centroidRadial = 0.0;  // the centroid's radial offset from the spine
    double innerRadial = 0.0;     // the smallest radial offset (<= 0)
    double outerRadial = 0.0;
    double axialExtent = 0.0;     // the height of the section along the axis
};
SectionShape sectionShape(Section section, double size);

// The signed gap between a section and its copy shifted by (radial, axial): the distance between the two when they are apart,
// minus the depth of the overlap when they overlap (the Minkowski difference of the section with itself, its distance to the
// shift).
double gapBetweenCopies(const SectionShape& shape, double radial, double axial);

struct Params {
    std::string step;         // the id of the step: the names start with it
    model::Frame plane;       // the frame of the plane the coil stands on
    double centerX = 0.0, centerY = 0.0;  // mm in the frame of the plane
    double diameter = 0.0;    // mm, of the spine at the start
    Kind kind = Kind::RevolutionsHeight;
    double revolutions = 0.0;
    double height = 0.0;      // mm along the plane normal, signed (the direction); 0 for a spiral
    double pitch = 0.0;       // mm per turn (a spiral: the growth of the radius per turn)
    double angleDeg = 0.0;    // the cone angle of the helix (positive widens), 0 for a spiral
    Section section = Section::Circular;
    double sectionSize = 0.0;
    bool leftHanded = false;
    CancelCheck cancelled;
};

// What the coil kind defines: of revolutions, height and pitch the two its kind names are taken, the third follows. The
// direction along the normal comes from the sign of the stored height (a coil with a height of 0 goes along the normal).
struct Values {
    double turns = 0.0;
    double pitch = 0.0;
    double height = 0.0;  // signed
};
Values valuesOf(const Params& p);

// The helix spec for the values (frame at the start circle, along the sign of the height), and its section.
helix::Spec specOf(const Params& p, const Values& v);

// Why the coil would run into itself (the turns overlap or the section reaches the axis), or nothing: a complete sentence
// without the step name ("the pitch of 2 mm is less than the section's height of 3 mm, so the turns would run into each other").
std::optional<std::string> selfIntersection(const Params& p, const Values& v);

// The volume of the coil by Pappus-Guldin (helix::sweptVolume of the section's area and centroid), exact while the turns do not
// overlap.
double expectedVolume(const Params& p, const Values& v);

struct Outcome {
    std::optional<model::BodyShape> body;  // missing when the step failed
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
};

// Builds the coil and checks it (BRepCheck_Analyzer, one solid, the volume against expectedVolume to 1e-4), with every face, edge and
// vertex named. Problems: sweep_self_intersects (selfIntersection), kernel_failed (the helix or the sweep failed),
// result_invalid and result_implausible. Asks the cancel check before and after the sweep and after the checks and throws
// EngineError(cancelled) when it answers true.
Outcome buildCoil(const Params& p);

} // namespace hc::features::coil
