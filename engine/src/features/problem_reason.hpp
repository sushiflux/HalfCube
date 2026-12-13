// Names the cause of a problem (protocol Problem.reason) for a code that has several: the UI picks its sentence by the reason and its numbers by
// the values, never by the English message. A header of its own so the files that name reasons need nothing else.
#pragma once

#include "generated/protocol.hpp"

#include <map>
#include <string>
#include <utility>

namespace hc::features {

// The problem with its reason and, when the sentence of the reason has numbers, those values (an empty map adds none).
inline protocol::Problem withReason(protocol::Problem p, const char* reason, std::map<std::string, double> values = {}) {
    p.reason = reason;
    if (!values.empty()) p.values = std::move(values);
    return p;
}

} // namespace hc::features
