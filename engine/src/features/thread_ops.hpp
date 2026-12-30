// The kernel side of the thread step, testable without a document: where a thread lies on a
// cylindrical face of a body. A cosmetic thread changes no geometry; the step records the thread and works out what the view
// and the dialogs need to show it (protocol ThreadGeometry): the axis, the start, the length on the face and the diameters of
// the 60 degree basic profile (ISO 68-1: H = sqrt(3)/2 x pitch, the thread is 5/8 H deep, so the minor diameter is the major
// one minus 5 sqrt(3)/8 x pitch).
//
// Who else reads the placement:
//   - the modelled thread (features/thread_model.hpp): the same placement (placeThread) gives axis, start, length and
//     diameters, and whether each end of the thread lies at an end of the face; the groove is built from them.
//   - the display: ThreadStepData::geometry is what the view draws; it goes to the app as StepStatus.threads.
#pragma once

#include "core/errors.hpp"
#include "features/feature.hpp"
#include "generated/protocol.hpp"

#include <TopoDS_Face.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::features::thread {

// How deep the 60 degree basic profile is below its crest: 5/8 H with H = sqrt(3)/2 x pitch (= 0.541266 x pitch).
double profileDepth(double pitch);

// The part of the nominal diameter a thread leaves as its core: with less the turns of its groove meet at the axis.
inline constexpr double kMinCoreShare = 0.1;

// The largest pitch a thread of this nominal diameter can have: its minor diameter is then kMinCoreShare of the nominal one.
double largestPitch(double major);

// thread_size_mismatch (values pitch, majorDiameter and allowed, the largest pitch; refs: the step) when the pitch is larger than
// that; nothing when it fits. The same limit for a cosmetic and a modelled thread and for the thread of a hole.
std::optional<protocol::Problem> pitchProblem(const std::string& what, const std::string& step, double major, double pitch);

// A face that lies on a cylinder, as it sits in its solid.
struct CylinderFace {
    gp_Pnt start;       // on the axis, at the end of the face where the face's axis begins
    gp_Dir direction;   // the face's axis, from start towards the other end
    double length = 0;  // the extent of the face along its axis (its uv bounds), mm
    double radius = 0;  // mm
    bool internal = false;  // the face's outward normal points to the axis: the wall of a hole
};

// The cylinder a face lies on; nothing when its surface is no cylinder. `face` must be oriented as it lies in its solid
// (model::detail::faceInSolid), so the side of the material is known. Throws what the kernel throws (Standard_Failure).
// against: the axis runs against the one of the kernel's cylinder (Named::against of the face, naming/face_direction.hpp).
std::optional<CylinderFace> cylinderFace(const TopoDS_Face& face, bool against = false);

// What a thread step asks for.
struct ThreadInput {
    std::string what;   // the step for messages: "Thread f5"
    std::string step;   // its id
    std::string body;   // the body of the face
    std::string face;   // the face's name as the step stores it (for problems)
    std::string found;  // the name the face has now (ThreadGeometry.face; a piece name when found through its only piece)
    double pitch = 0;   // mm, > 0
    std::optional<double> diameter;  // the nominal (major) diameter; absent: worked out from the face
    bool internal = false;           // what the step stores
    bool full = true;
    double length = 0;  // !full: mm, > 0
    double offset = 0;  // !full: mm, >= 0
    bool reversed = false;
    bool against = false;  // Named::against of the face: which of its ends the thread starts at stays with the name of the face
    // Asked after the kernel has read the face; when it answers true, placeThread throws EngineError(cancelled). Empty: never.
    CancelCheck cancelled;
};

struct ThreadOutcome {
    std::optional<protocol::ThreadGeometry> geometry;
    std::optional<protocol::Problem> problem;  // thread_not_cylinder, thread_size_mismatch (the pitch), kernel_failed
    // Set with geometry: the cylinder of the face, and whether the thread starts / ends at an end of the face (rather than inside
    // it, after an offset or before the end of a shorter length).
    CylinderFace cylinder;
    bool startsAtFaceEnd = false;
    bool endsAtFaceEnd = false;
};

// Where the thread lies on the face. thread_not_cylinder (refs: body, stored face name; Problem.reference names the field
// "face") when the face is no cylinder, when it is an inner face and the step stores an outer thread or the other way round
// (values.internal), or when the offset leaves nothing of the face (values.faceLength, values.offset). thread_size_mismatch when
// the pitch leaves no core (pitchProblem). A thread that reaches
// beyond the end of the face is shortened to it (clipped). Kernel exceptions become kernel_failed; a cancel throws
// EngineError(cancelled).
ThreadOutcome placeThread(const TopoDS_Face& face, const ThreadInput& in);

// The same on a cylinder that was read before, such as the one several pieces of a face lie on.
ThreadOutcome placeOn(const CylinderFace& cylinder, const ThreadInput& in);

// The pieces of one cylindrical face as one, from the first of them along its axis to the last; at least one.
CylinderFace spanOf(const std::vector<CylinderFace>& pieces);

// What a thread step publishes for later steps and for StepStatus.threads.
struct ThreadStepData final : StepData {
    protocol::ThreadGeometry geometry;
};

} // namespace hc::features::thread
