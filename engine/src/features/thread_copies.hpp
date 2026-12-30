// The cosmetic threads of copies. A copy of a tapped hole is a tapped hole, so a step that copies bodies or what other steps made (pattern,
// mirror, a move or align with copy) reports the threads on its copies in StepStatus.threads like the step that made the first one, each once:
//
//   - every step that makes or copies a cosmetic thread publishes it (StepData::threads) by the name of its face. The name of a face tells the
//     step to ask: that of the last copy (f3:hole:p1:wall@f9.2 -> f9), or the one that made the face; and a thread step may have been put on it.
//   - where a thread that covers a part of its face begins is kept along the axis of the surface of the face, which moves, turns and mirrors
//     with the face, so nothing has to be known about what happened to a body in between.
//   - it is reported where its face is after the step. A copy without its face, with another diameter (a scaled one) or as a pin instead of a
//     hole has no thread. Pieces of one face have one thread.
//   - what lies on a stretch that already has a thread is not reported again (the mirror image of a hole whose axis lies in the plane).
//
// The same tells where the threads are at the end of the timeline, after later steps moved or changed the bodies (threadsMoved).
#pragma once

#include "features/feature.hpp"
#include "generated/protocol.hpp"

#include <TopoDS_Face.hxx>

#include <map>
#include <optional>
#include <string>
#include <vector>

namespace hc::features::thread {

// What a step publishes of a thread it reports: `face` is the name of its face without the numbers of pieces that are all covered. length: as
// the step stores it, before it was shortened to the face; absent: over the whole face. The face lies on the cylinder the thread is on.
FaceThread faceThreadOf(std::string name, const TopoDS_Face& face, const protocol::ThreadGeometry& geometry, std::optional<double> length);

// The threads a copying step finds, before it copies: on what it copies, and on the bodies it changes.
struct ThreadsBefore {
    std::vector<FaceThread> copied;
    std::vector<FaceThread> targets;
    // For StepKey::reportOnly: empty without a thread, so the key of a step without one stays as it was.
    std::string key() const;
};

// source, objects: as in gatherReplicaSources (features/replicate.hpp). targets: the bodies the copies are combined with, none for new bodies.
ThreadsBefore threadsBefore(const std::string& source, const std::vector<std::string>& objects, const std::vector<std::string>& targets, const StepContext& ctx);

// The bodies a step changes with what it makes: none for new bodies.
template <class F>
std::vector<std::string> targetsOf(const F& f) {
    if (f.operation == "newBody") return {};
    std::vector<std::string> out{f.body};
    if (f.moreTargets) out.insert(out.end(), f.moreTargets->begin(), f.moreTargets->end());
    return out;
}

// Publishes the threads of the copies and reports those that are there. out: a step that built, with its bodies. words: the copy word of every
// place (naming/copy.hpp).
void reportCopies(StepOutcome& out, const ThreadsBefore& before, const std::vector<std::string>& words, const StepContext& ctx);

// Where the cosmetic threads of the steps are on these bodies at the end of the rebuild: for every step whose threads are not (all) where it reported them,
// those that are left, in its order. Later steps move a body, cut a part of a hole away, put the body into another one, or put a thread on top of the
// one that was there. A thread whose face has another diameter now (scaled) is not that thread any more. Nothing for a step whose report still holds.
std::map<std::string, std::vector<protocol::ThreadGeometry>> threadsMoved(const std::vector<std::string>& bodies, const StepContext& ctx);

} // namespace hc::features::thread
