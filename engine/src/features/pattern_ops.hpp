// The layouts of the pattern step: where the copies of a pattern go, as one transformation per place,
// with the rules of the counts, the spacing and the places left out. No document and no kernel body is needed, so the tests can
// drive it with plain directions, axes and curves; features/pattern.cpp reads the step, resolves its references, and hands the
// places to the shared copy helper (features/replicate.hpp).
//
// Places. A pattern has count1 places along its first direction (around its axis, along its path) and, rectangular with a second
// direction, count2 along that one; the source counts as one of them: place (0, 0), where nothing is copied. A place is named by
// its position in the layout (index1, index2), never by the order copies are made in, so leaving a place out (skipped) changes
// no other place. The copies are made in the order index1 fastest, then index2 (place (1, 0), (2, 0) ... (0, 1), (1, 1) ...).
//
// Distances between places (distribution):
//   spacing   spacing1 / spacing2 is the distance (circular: the angle) from one place to the next;
//   extent    from the first place to the last one, the places evenly between: extent / (count - 1). Two exceptions where the
//             last place would lie on the first: a circular extent of a full turn (360 degrees) and a path extent of the whole
//             length of a closed path put the places at extent / count, evenly around.
// The sign of a spacing or an extent is the direction: along the direction or against it, by the right-hand rule about the axis
// or against it, from the start of the path forward or from its end backward.
//
//   rectangular  place (i, j) is the source moved by i x step1 along direction1 and j x step2 along direction2.
//   circular     place i is the source turned by i x step about the axis; at most one turn: (count - 1) x |step| < 360 degrees.
//   path         place i is the source moved from the point of the path at its start (its end for a negative distance) to the
//                point at the distance d_i = i x |step| along the path from there; with orientation "path" it is also turned by
//                the turn that takes the direction of the path at the start into its direction at d_i (in a plane path about the
//                normal of its plane, otherwise about the cross product of the two directions). Every place must lie on the path:
//                d_i at most its length (pattern_path_too_short), on a closed path less than its length.
//
// Progression (rectangular and circular; the owner's choice of 2026-12-03, decision E122, "start and end apart"): the size, the
// distance between neighbours (rows) and the distance from the axis (around an axis) change evenly from place 0 to the last place
// of the first direction. Each has a start (place 0) and an end (place count1 - 1); place i takes start + (end - start) x i / (count1 - 1).
// The distance between neighbours is a gap between two places, so it runs over the count1 - 1 gaps: gap k (place k to k + 1) is
// start + (end - start) x k / (count1 - 2), and with 2 places only the start counts. Sizes are percent of the source; a copy is scaled
// about the centre of the sources (PatternGrowth::centre) first, then moved (and turned) to its place. The source is never changed,
// so a start other than 100 % (or a radius other than the source's own) only shifts the series of the copies; the copy helper checks
// every copy's volume against the source's times the cube of its scale factor. Rows along direction2 repeat the series of the first row.
#pragma once

#include "core/errors.hpp"
#include "features/geom_ref.hpp"
#include "generated/protocol.hpp"

#include <TopoDS_Shape.hxx>
#include <gp_Ax1.hxx>
#include <gp_Dir.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>

#include <cstdint>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::features {

// The most copies one pattern makes (the copies of every object together; F14): each costs a boolean operation.
inline constexpr std::int64_t kMaxPatternCopies = 1000;

enum class PatternLayout { Rectangular, Circular, Path };

// The layout of the protocol word (rectangular, circular, path); EngineError(internal) for another word.
PatternLayout patternLayoutOf(const std::string& layout);

// One place of the layout with the transformation from the source to its copy.
struct PatternSlot {
    std::int64_t index1 = 0;
    std::int64_t index2 = 0;
    gp_Trsf trsf;
};

// The place as text: "3" on one row, "3.1" with a second index (the second index only when it is not 0, so a pattern that gets a
// second direction later keeps the names of its first row). Used in the copy word (features/replicate.hpp).
std::string slotWord(std::int64_t index1, std::int64_t index2);
// The place for messages: "place 3", "place (3, 1)".
std::string slotLabel(std::int64_t index1, std::int64_t index2, bool twoIndices);

using SkippedPlaces = std::set<std::pair<std::int64_t, std::int64_t>>;

// The number of places (count1 x count2), the copies of one object (places - 1 - skipped), all in std::int64_t.
std::int64_t patternCopies(std::int64_t count1, std::int64_t count2, std::size_t skipped);

// The distance from one place to the next (circular: degrees) for the distribution, value and count; full: the extent is the full
// turn or the whole closed path (the places then go evenly around, value / count).
double patternStep(const std::string& distribution, double value, std::int64_t count, bool full);

// The value at place i of a progression from start (place 0) to end (place count - 1); start for a count below 2.
double progressionAt(double start, double end, std::int64_t i, std::int64_t count);

// How the copies grow or shrink: the sizes in percent at place 0 and at the last place of the first direction, and the point they
// are scaled about. The default changes nothing.
struct PatternGrowth {
    double sizeStart = 100.0;
    double sizeEnd = 100.0;
    gp_Pnt centre;
    bool scales() const { return sizeStart != 100.0 || sizeEnd != 100.0; }
};

// The centre of mass of the shapes together (their volumes as weights); the centre of their bounding box when they have no volume.
// A Standard_Failure of the kernel goes to the caller.
gp_Pnt centreOfShapes(const std::vector<TopoDS_Shape>& shapes);

// The places of a rectangular pattern (the source place and the skipped ones left out). direction2 absent: one row (count2 1).
// stepEnd: the distance from the next-to-last place to the last one, the distances between them changing evenly from step1 (see the
// head of this file); absent: step1 everywhere. growth: the sizes of the places along direction1.
std::vector<PatternSlot> rectangularSlots(const gp_Dir& direction1, std::int64_t count1, double step1, const std::optional<gp_Dir>& direction2,
                                          std::int64_t count2, double step2, const SkippedPlaces& skipped, const PatternGrowth& growth = {},
                                          std::optional<double> stepEnd = std::nullopt);

// Where the centre of the sources lies from an axis: its distance and the direction straight away from the axis (absent when the
// centre lies on the axis, within 1e-7 mm).
struct RadialPlace {
    double distance = 0.0;
    std::optional<gp_Dir> outward;
};
RadialPlace radialPlaceOf(const gp_Ax1& axis, const gp_Pnt& centre);

// A circular pattern whose places move away from the axis or towards it: the distance of the centre at place 0 and at the last place,
// and where the centre of the sources lies (radialPlaceOf).
struct PatternSpiral {
    double radiusStart = 0.0;
    double radiusEnd = 0.0;
    RadialPlace source;
    // Some place lies at another distance than the source (by more than 1e-7 mm): the copies must be moved.
    bool moves(std::int64_t count) const;
};

// The places of a circular pattern; stepDeg as patternStep gives it. growth: the sizes of the places; spiral: their distances from
// the axis (the caller made sure the source has a direction away from the axis when the spiral moves the copies; EngineError(internal)
// otherwise).
std::vector<PatternSlot> circularSlots(const gp_Ax1& axis, std::int64_t count, double stepDeg, const SkippedPlaces& skipped, const PatternGrowth& growth = {},
                                       const std::optional<PatternSpiral>& spiral = std::nullopt);

struct PathSlots {
    std::vector<PatternSlot> slots;
    double length = 0.0;  // of the path, mm
    double needed = 0.0;  // mm along the path to the last place
    std::optional<protocol::Problem> problem;
};

// The places of a pattern along a path (the curves of resolveChain, in order and turned the way the chain runs; closed as there).
// The distance of place i is i x |step| from the start (step > 0) or back from the end (step < 0); `full`: the places go evenly around
// a closed path (patternStep with full, step = length / count) and the caller passes the step it computed with the path's length.
// alongPath: orientation "path". Problems: pattern_path_too_short (values needed and length) naming the step; kernel_failed when the
// kernel cannot measure a curve. what names the step ("Pattern f9"), step is its id. Throws EngineError(cancelled) on a cancel.
PathSlots pathSlots(const std::vector<ChainCurve>& curves, bool closed, std::int64_t count, double step, bool alongPath, const SkippedPlaces& skipped,
                    const std::string& what, const std::string& stepId, const CancelCheck& cancelled = {});

// The length of a chain of curves in mm (the sum of the curves' lengths); kernel_failed as a Standard_Failure the caller catches.
double chainLength(const std::vector<ChainCurve>& curves);

} // namespace hc::features
