// The bodies a drawing command names, each at its place (protocol: the fields bodies and at of drawing.views and drawing.anchors).
#pragma once

#include "generated/protocol.hpp"
#include "inspect/inspect_context.hpp"

#include <TopLoc_Location.hxx>
#include <TopoDS_Shape.hxx>

#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace hc::drawing {

// One entry of the list. Its index is what an answer calls entry.
struct Entry {
    std::string id;
    const inspect::BuiltBody* body = nullptr;  // null: the last model.sync did not build it
    TopLoc_Location place;                     // identity for a body where it was built

    bool built() const { return body != nullptr; }
    // Exact faces and edges are there; false for a mesh body and for one that was not built.
    bool solid() const { return body != nullptr && !body->isMesh() && !body->shape->shape.IsNull(); }
    // The shape at its place; it shares every face with the body. Only for solid().
    TopoDS_Shape shape() const { return body->shape->shape.Moved(place, false); }
};

// The entries in the order of the command. EngineError(bad_message) for more than maxDrawingFaces of them, for a list of places of another length, for a place that
// is none, and for a body named twice without places. A body that was not built is an entry without a body and no error.
std::vector<Entry> entriesOf(const std::vector<std::string>& bodies, const std::optional<std::vector<protocol::OccurrencePlace>>& at, const inspect::InspectContext& context);

// The bodies that were built, for DrawingViewsResult.bodies.
std::vector<protocol::BodyStamp> stampsOf(const std::vector<Entry>& entries);

// EngineError(bad_message) unless towards and up make a view: both of a length that can be used, and up not along towards. where: how the message calls the view.
void checkSight(const protocol::Vec3& towards, const protocol::Vec3& up, const std::string& where, const inspect::InspectContext& context);

// EngineError(bad_message) for a place in the list bodies that there is not. where: how the message calls the list or its entry.
void checkEntry(std::int64_t entry, std::size_t count, const std::string& where, const inspect::InspectContext& context);

} // namespace hc::drawing
