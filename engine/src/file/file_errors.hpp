// Errors of the project file code: each throws an EngineError with the protocol code the UI maps to its message.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"

#include <string>

namespace hc::file {

[[noreturn]] inline void throwNotAProjectFile(const std::string& message) {
    throw EngineError(protocol::err::kNotAProjectFile, message);
}

[[noreturn]] inline void throwDamaged(const std::string& message, const std::string& detail = {}) {
    throw EngineError(protocol::err::kDamagedProjectFile, message, detail);
}

[[noreturn]] inline void throwRefused(const std::string& message) {
    throw EngineError(protocol::err::kRefusedStructure, message);
}

// what is a LimitDetail.what value; actual is what was found (or the first value past the limit), allowed the limit.
[[noreturn]] inline void throwLimit(const char* what, double actual, double allowed, const std::string& message) {
    throw EngineError(protocol::err::kLimitExceeded, message).withLimit(LimitInfo{what, actual, allowed});
}

} // namespace hc::file
