// The place of a body a command names (protocol OccurrencePlace): checked, and as the kernel and the exporters need it. A point p of the body lies at
// move + turn * p.
#pragma once

#include "generated/protocol.hpp"

#include <TopLoc_Location.hxx>
#include <gp_Trsf.hxx>

#include <optional>
#include <string>
#include <vector>

namespace hc::model {

// The place as a movement of the kernel. `where` names the field in the message. EngineError(bad_message) for a number that is not finite and a turn that has not
// the length 1, EngineError(limit_exceeded, modelExtent) for a place farther away than the places of all levels together can lead.
gp_Trsf trsfOf(const protocol::OccurrencePlace& place, const std::string& where);

// Whether two places are the same numbers.
bool samePlace(const protocol::OccurrencePlace& a, const protocol::OccurrencePlace& b);

// The places of a list of bodies, one per entry; every entry without a list is where it was built. EngineError(bad_message) for a list of another length.
// Entries at the same place share one location, so the kernel still sees that two parts of one body at one place are the same.
std::vector<TopLoc_Location> locationsOf(const std::optional<std::vector<protocol::OccurrencePlace>>& at, std::size_t entries, const std::string& what);

} // namespace hc::model
