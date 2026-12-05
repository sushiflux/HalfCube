// What the engine is doing inside model.sync, for the one line it writes to stderr when it dies of a hardware fault or an abort
// (protocol crashNotePrefix): "halfcube-engine: crashed in step <id> (<what>)". The application reads the step id from the
// diagnostics of the exit and sends it back in model.sync crashedSteps, so a step that ends the engine at every rebuild is not
// built again and the document still opens.
//
// The note is a fixed buffer written before each step is built and each body is meshed, and read only by the crash handler of
// the native main program (platform/main_native.cpp). A crash handler can do almost nothing safely, so the line is complete in
// the buffer before anything can go wrong and the handler only writes those bytes. Header-only, so no build list changes.
#pragma once

#include "generated/protocol.hpp"

#include <cstddef>
#include <cstring>
#include <string_view>

namespace hc::crash_note {

inline constexpr std::size_t kCapacity = 512;

namespace detail {
// The line including its newline, or empty. Plain char storage: the handler reads it without any library call.
inline char gLine[kCapacity] = {};
inline volatile std::size_t gLength = 0;
} // namespace detail

// Records that the engine now works on the step: prefix + step + " (" + what + ")\n", cut to the buffer.
inline void set(std::string_view step, std::string_view what) noexcept {
    detail::gLength = 0;  // the handler writes nothing while the line is being replaced
    std::size_t n = 0;
    const auto add = [&](std::string_view s) {
        const std::size_t take = s.size() < kCapacity - 1 - n ? s.size() : kCapacity - 1 - n;
        std::memcpy(detail::gLine + n, s.data(), take);
        n += take;
    };
    add(protocol::kCrashNotePrefix);
    add(step);
    add(" (");
    add(what);
    add(")");
    detail::gLine[n++] = '\n';
    detail::gLength = n;
}

// Nothing is being built: a crash now writes no line.
inline void clear() noexcept { detail::gLength = 0; }

// The current line without a terminating zero (empty when nothing is recorded).
inline std::string_view line() noexcept { return std::string_view(detail::gLine, detail::gLength); }

// Sets the note for its lifetime and clears it at the end (also when the work throws).
class Scope {
public:
    Scope(std::string_view step, std::string_view what) noexcept { set(step, what); }
    ~Scope() { clear(); }
    Scope(const Scope&) = delete;
    Scope& operator=(const Scope&) = delete;
};

} // namespace hc::crash_note
