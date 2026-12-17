#include "inspect/inspect_context.hpp"

#include "generated/protocol.hpp"
#include "naming/resolve.hpp"

#include <algorithm>
#include <utility>

namespace hc::inspect {

InspectContext::InspectContext(std::string command, std::map<std::string, BuiltBody> bodies, std::int64_t revision, model::DisplayAccuracy accuracy,
                               CancelCheck cancelled, ProgressSink progress)
    : command_(std::move(command)), bodies_(std::move(bodies)), revision_(revision), accuracy_(accuracy), cancelled_(std::move(cancelled)),
      progress_(std::move(progress)) {}

const BuiltBody* InspectContext::find(const std::string& id) const {
    const auto it = bodies_.find(id);
    return it == bodies_.end() ? nullptr : &it->second;
}

const BuiltBody& InspectContext::body(const std::string& id) const {
    if (const BuiltBody* found = find(id)) return *found;
    throw EngineError(protocol::err::kUnknownBody, command_ + ": body " + id + " was not built by the last model.sync (revision " + std::to_string(revision_) +
                                                       "): its step failed, the body does not exist, or no model.sync came first. Only built bodies can be analysed.");
}

const BuiltBody& InspectContext::solid(const std::string& id) const {
    const BuiltBody& found = body(id);
    if (found.isMesh())
        throw EngineError(protocol::err::kUnsuitableBody, command_ + ": body " + id + " is a mesh body; it has no exact faces and edges this command could work on.");
    return found;
}

const BuiltBody& InspectContext::meshBody(const std::string& id) const {
    const BuiltBody& found = body(id);
    if (!found.isMesh()) throw EngineError(protocol::err::kUnsuitableBody, command_ + ": body " + id + " is no mesh body; this command works on the triangles of a mesh file.");
    return found;
}

namespace {

const model::Named* single(const std::vector<model::Named>& parts, const std::string& name) {
    return naming::NameIndex(parts).resolve(name, naming::RefUse::Single).part();
}

} // namespace

const model::Named* InspectContext::face(const BuiltBody& body, const std::string& name) const { return single(body.shape->faces, name); }
const model::Named* InspectContext::edge(const BuiltBody& body, const std::string& name) const { return single(body.shape->edges, name); }
const model::Named* InspectContext::vertex(const BuiltBody& body, const std::string& name) const { return single(body.shape->vertices, name); }

std::vector<const model::Named*> InspectContext::faces(const BuiltBody& body, const std::vector<std::string>* names, std::vector<std::string>& missing) const {
    std::vector<const model::Named*> out;
    if (!names) {
        for (const model::Named& n : body.shape->faces) out.push_back(&n);
        return out;
    }
    const naming::NameIndex index(body.shape->faces);
    for (const std::string& name : *names) {
        const model::Named* part = index.resolve(name, naming::RefUse::Single).part();
        if (!part)
            missing.push_back(name);
        else if (std::find(out.begin(), out.end(), part) == out.end())
            out.push_back(part);
    }
    return out;
}

} // namespace hc::inspect
