// What the inspecting commands (inspect/commands.hpp) can read: the bodies the last model.sync built, as they are after its last step.
// They only look: no shape, no name and no display mesh is ever changed (a command that needs another mesh works on a copy without
// triangulation, see model/analysis.cpp; a boolean is asked to leave its arguments alone).
#pragma once

#include "core/errors.hpp"
#include "core/progress.hpp"
#include "model/geometry.hpp"

#include <cstdint>
#include <map>
#include <string>
#include <vector>

namespace hc::inspect {

struct BuiltBody {
    std::string id;
    const model::BodyShape* shape = nullptr;      // never null; a mesh body has shape->mesh instead of shape->shape
    const model::MeshedBody* display = nullptr;   // never null; the display mesh, its info is the BodyResult of the reply

    bool isMesh() const { return shape->mesh != nullptr; }
    // Goes into the answer, so the application can tell an answer about an older state of the body.
    const std::string& meshKey() const { return display->info.meshKey; }
};

class InspectContext {
public:
    // progress: where a command that works through many bodies or pairs says how far it is.
    InspectContext(std::string command, std::map<std::string, BuiltBody> bodies, std::int64_t revision, model::DisplayAccuracy accuracy, CancelCheck cancelled,
                   ProgressSink progress = {});

    // The bodies of the last model.sync, by id.
    const std::map<std::string, BuiltBody>& bodies() const { return bodies_; }
    // A body by its id; null when the last model.sync did not build it.
    const BuiltBody* find(const std::string& id) const;
    // A body a command asks for: EngineError(unknown_body) when the last model.sync did not build it.
    const BuiltBody& body(const std::string& id) const;
    // The same for a command that needs exact faces and edges, or triangles: EngineError(unsuitable_body) for the other kind of body.
    const BuiltBody& solid(const std::string& id) const;
    const BuiltBody& meshBody(const std::string& id) const;

    // A face, edge or vertex by the name a reference stores: the part of exactly that name, else the one piece that is left of it. Null
    // when it is gone or was cut into several pieces, and for every name of a mesh body; no other part is taken instead.
    const model::Named* face(const BuiltBody& body, const std::string& name) const;
    const model::Named* edge(const BuiltBody& body, const std::string& name) const;
    const model::Named* vertex(const BuiltBody& body, const std::string& name) const;
    // Several faces, each once, in the order of the names; names that find nothing go to `missing`. names null: every face of the body.
    std::vector<const model::Named*> faces(const BuiltBody& body, const std::vector<std::string>* names, std::vector<std::string>& missing) const;

    std::int64_t revision() const { return revision_; }
    // The display accuracy of the last model.sync, for shapes a command makes to be shown next to the bodies.
    model::DisplayAccuracy accuracy() const { return accuracy_; }

    const CancelCheck& cancelled() const { return cancelled_; }
    const ProgressSink& progress() const { return progress_; }
    // The running command for messages: "Command \"inspect.measure\"".
    std::string what() const { return "Command \"" + command_ + "\""; }
    void stopIfCancelled() const { throwIfCancelled(cancelled_, what()); }

private:
    std::string command_;
    std::map<std::string, BuiltBody> bodies_;
    std::int64_t revision_;
    model::DisplayAccuracy accuracy_;
    CancelCheck cancelled_;
    ProgressSink progress_;
};

} // namespace hc::inspect
