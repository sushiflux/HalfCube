// The modelled thread, testable without a document: the groove of a thread as a tool body that the
// thread step cuts from the body of its face (features/thread.cpp, through applyBodyOperation).
//
// The groove is the space between the teeth of the ISO 68-1 basic profile (60 degrees, H = sqrt(3)/2 x pitch, thread depth 5/8 H)
// in the half plane through the axis, a trapezium:
//   outer thread  its bottom is the minor diameter d1 = D - 5/4 H, P/4 wide; its flanks open at 30 degrees each towards the face
//                 and end a little past the larger of the face's and the major radius (the open side lies in the air);
//   inner thread  its bottom is the major diameter D, P/8 wide; its flanks open towards the axis and end a little inside the smaller
//                 of the face's and the minor radius.
// So where the face lies on the major (outer) or the minor (inner) diameter, the teeth that are left have the flats of the basic
// profile: P/8 at the crest of an outer thread, P/4 at the crest of an inner one. The groove is never as wide as the pitch, so its
// turns never touch each other.
//
// Kernel: the trapezium is swept along a helix (features/helix.hpp, a fixed binormal along the axis) that runs 1.5 pitches past both
// ends of the thread, and the sweep is cut to the length of the thread by an axial slab (a common with a cylinder whose end planes
// lie at the ends). An end inside the face is flat there; an end at an end of the face is flat there too when material follows
// (a shoulder, the bottom of a blind hole), and lies a quarter pitch past it when nothing follows (the tip of a shaft, the mouth of
// a hole), so the last turn is whole. Because the spine runs past the slab, every axial slice of the tool is the same turned
// trapezium, and Cavalieri gives its volume exactly: area x 2 pi x centroid radius x slab length / pitch (relative 1e-4, the
// B-spline approximation of the helix and of the swept faces).
//
// Names (<step> is the id of the step): <step>:flank+ (the flank facing the direction the thread runs in), <step>:flank-,
// <step>:root (the bottom of the groove), <step>:open (its open side, which the cut removes), <step>:start and <step>:end (the flat
// ends); each in pieces #1, #2 ... ordered along the axis when the sweep made several (one or more per turn: their number changes
// with the length, so later steps refer to them only as a set, naming rule 6). Edges and vertices after their
// neighbours.
#pragma once

#include "core/errors.hpp"
#include "features/body_operation.hpp"
#include "features/thread_ops.hpp"
#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>

#include <array>
#include <optional>
#include <string>

namespace hc::features::thread {

// The most turns (thread length / pitch) of a modelled thread. The spine adds three turns (1.5 at each end) and the helix of
// features/helix.hpp is measured up to 100 turns (features/coil_ops.hpp, kMaxRevolutions).
inline constexpr double kMaxModelledTurns = 96.0;
// How far the spine runs past each end of the thread, in pitches: one turn plus half the widest groove, so every slice of the slab
// is a whole turned trapezium (Cavalieri).
inline constexpr double kSpineRunOutPitches = 1.5;
// How far the groove runs past an end of the face where nothing follows, in pitches.
inline constexpr double kFreeEndPitches = 0.25;
// How far the open side of the groove lies past the face (or the major / minor radius), in pitches.
inline constexpr double kOpenMarginPitches = 0.05;

// The groove in the half plane through the axis: radius rho from the axis, axial offset a from the spine point (positive towards
// the direction the thread runs in).
struct Groove {
    double bottomRadius = 0.0;  // the root of the thread
    double bottomWidth = 0.0;
    double openRadius = 0.0;    // the open side, in the air past the face
    double spineRadius = 0.0;   // the radius of the helix the groove is swept along (between bottom and open side)
    bool internal = false;
    // The corners, counter-clockwise seen with rho to the right and a upwards: bottom -, bottom +, open +, open - (outer thread);
    // for an inner thread rho decreases from bottom to open side and the order keeps the same sense.
    std::array<std::array<double, 2>, 4> corners{};
};

// The width of the groove at a radius (linear between bottom and open side, 30 degree flanks).
double grooveWidth(const Groove& g, double rho);

// Why a thread of this size cannot be modelled on a face of this radius (thread_size_mismatch), or empty. An outer thread needs
// minor/2 < faceRadius <= major/2 + 0.04 pitch, an inner one minor/2 - 0.1 pitch <= faceRadius < major/2: within them the groove
// reaches into the material and stays narrower than the pitch (at most 0.98 of it), so its turns never meet.
std::string sizeProblem(double faceRadius, double major, double pitch, bool internal);

// The groove of a thread of nominal diameter `major` on a face of radius `faceRadius` (sizeProblem must be empty).
Groove grooveOf(double major, double pitch, bool internal, double faceRadius);

// Area and centroid radius of a part of the groove in its half plane.
struct Section {
    double area = 0.0;
    double centroidRadius = 0.0;
};
// The whole groove.
Section grooveSection(const Groove& g);
// The part of the groove on the side of the material (outer thread: inside the face's radius; inner thread: outside it): what the
// cut removes per turn where the body is a plain shaft or a plain wall around the thread.
Section materialSection(const Groove& g, double faceRadius);

// What lies past an end of the thread, along the axis.
enum class EndKind {
    Inside,   // the thread ends inside the face
    Free,     // the end of the face, and the body has no material past it there
    Bounded,  // the end of the face, and material follows (a shoulder, the bottom of a blind hole)
};

// Classifies the end of the face at `start` (true: the end where the thread starts) from the faces of `body` that meet `face` at
// its edges there: Free when every one of them faces away from the face along the axis (its outward normal has an axial component
// of at least 0.2 pointing past the end), Bounded otherwise (also for a neighbour that continues the cylinder). `face` is
// oriented as in `body`. Throws what the kernel throws.
EndKind endKindOf(const TopoDS_Shape& body, const TopoDS_Face& face, const protocol::ThreadGeometry& geometry, bool start);

struct ModelInput {
    std::string what;  // "Thread f5"
    std::string step;  // its id
    std::string face;  // the face's name as the step stores it (refs of thread_size_mismatch)
    protocol::ThreadGeometry geometry;  // the placement (placeThread)
    double faceRadius = 0.0;
    EndKind startKind = EndKind::Inside;
    EndKind endKind = EndKind::Inside;
    // Asked after every kernel call; when it answers true buildGroove throws EngineError(cancelled). Empty: never. The common takes a
    // range that stops it from inside; the sweep along the helix does not (OCCT 8.0.2's MakePipeShell ignores its range), so a cancel
    // during the sweep is seen only after it.
    CancelCheck cancelled;
};

struct ModelOutcome {
    std::optional<model::BodyShape> tool;      // the named groove, checked (valid, one solid, Cavalieri volume)
    std::optional<protocol::Problem> problem;  // thread_too_long, thread_size_mismatch, kernel_failed, result_invalid, result_implausible
    protocol::StepCheck check;                 // the tool's check
    Groove groove;
    double slabStart = 0.0;  // the axial interval of the tool from geometry.origin along geometry.direction, mm
    double slabEnd = 0.0;
    double turns = 0.0;      // thread length / pitch
};

// Builds the groove of a modelled thread as a tool body. Problems: thread_too_long (values.turns), thread_size_mismatch (values
// faceDiameter, minorDiameter, majorDiameter; refs the body and the face), kernel_failed, and the tool's check.
ModelOutcome buildGroove(const ModelInput& in);

// What a modelled thread step publishes: the groove as its tool (patterns and mirrors, source "steps") and where the thread lies.
struct ThreadToolData final : ToolBodyData {
    protocol::ThreadGeometry geometry;
    // flank+, flank-, root, open, start and end come in pieces along the axis (protocol ThreadFeature): only as a set.
    bool setOnlyRole(const std::string& role) const override;
};

// Where the thread of a thread step lies, from what the step published (cosmetic: ThreadStepData, modelled: ThreadToolData);
// null for anything else.
const protocol::ThreadGeometry* threadGeometryOf(const StepData* data);

} // namespace hc::features::thread
