#include "drawing/entries.hpp"

#include "core/errors.hpp"
#include "model/placement.hpp"

#include <cmath>
#include <set>

namespace hc::drawing {

std::vector<Entry> entriesOf(const std::vector<std::string>& bodies, const std::optional<std::vector<protocol::OccurrencePlace>>& at, const inspect::InspectContext& context) {
    namespace err = protocol::err;
    if (bodies.size() > protocol::kMaxDrawingFaces)
        throw EngineError(err::kBadMessage, context.what() + ": bodies has " + std::to_string(bodies.size()) + " entries; at most " + std::to_string(protocol::kMaxDrawingFaces) + " are allowed.");
    const std::vector<TopLoc_Location> places = model::locationsOf(at, bodies.size(), context.what());
    std::vector<Entry> out;
    out.reserve(bodies.size());
    std::set<std::string> seen;
    for (std::size_t i = 0; i < bodies.size(); ++i) {
        if (!at && !seen.insert(bodies[i]).second)
            throw EngineError(err::kBadMessage, context.what() + ": bodies names \"" + bodies[i] + "\" twice; without at every body is named once.");
        out.push_back(Entry{bodies[i], context.find(bodies[i]), places[i]});
    }
    return out;
}

std::vector<protocol::BodyStamp> stampsOf(const std::vector<Entry>& entries) {
    std::vector<protocol::BodyStamp> out;
    for (const Entry& e : entries) {
        if (!e.built()) continue;
        protocol::BodyStamp stamp;
        stamp.body = e.id;
        stamp.meshKey = e.body->meshKey();
        out.push_back(std::move(stamp));
    }
    return out;
}

void checkSight(const protocol::Vec3& towards, const protocol::Vec3& up, const std::string& where, const inspect::InspectContext& context) {
    const auto bad = [&](const std::string& message) { throw EngineError(protocol::err::kBadMessage, context.what() + ": " + where + message); };
    const auto lengthOf = [](const protocol::Vec3& v) { return std::hypot(v.x, v.y, v.z); };
    // Below the smallest and above the largest length a direction can be normalized without losing it.
    const auto usable = [](double length) { return std::isfinite(length) && length > 1e-9 && length < 1e9; };
    const double t = lengthOf(towards), u = lengthOf(up);
    if (!usable(t)) bad(".towards is no direction.");
    if (!usable(u)) bad(".up is no direction.");
    const double cross = std::hypot(towards.y * up.z - towards.z * up.y, towards.z * up.x - towards.x * up.z, towards.x * up.y - towards.y * up.x);
    if (!(cross > 1e-6 * t * u)) bad(".up points along towards, so nothing is up in the view.");
}

void checkEntry(std::int64_t entry, std::size_t count, const std::string& where, const inspect::InspectContext& context) {
    if (entry < 0 || static_cast<std::size_t>(entry) >= count)
        throw EngineError(protocol::err::kBadMessage, context.what() + ": " + where + " names the entry " + std::to_string(entry) + ", but bodies has " + std::to_string(count) + ".");
}

} // namespace hc::drawing
