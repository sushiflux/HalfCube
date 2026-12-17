// What the engine is doing inside model.sync, for the one line it writes to stderr when it dies of a hardware fault or an abort
// (protocol crashNotePrefix): "halfcube-engine: crashed in step <id> (<what>)". The application reads the step id from the
// diagnostics of the exit and sends it back in model.sync crashedSteps, so a step that ends the engine at every rebuild is not
// built again and the document still opens.
//
// The note is a fixed buffer written before each step is built and each body is meshed, and read only by the crash handler of
// the native main program (platform/main_native.cpp). A crash handler can do almost nothing safely, so the line is complete in
// the buffer before anything can go wrong and the handler only writes those bytes. Header-only, so no build list changes.
//
// The handler runs on the thread that failed. A thread that works on a body of its own (model/mesh_bodies.cpp) has its own buffer, which
// comes first; every other thread, also the kernel's own ones, counts for the step the command is at.
#pragma once

#include "generated/protocol.hpp"

#include <cstddef>
#include <cstring>
#include <string_view>

namespace hc::crash_note {

inline constexpr std::size_t kCapacity = 512;

// One line. Plain char storage: the handler reads it without any library call.
struct Line {
    char text[kCapacity] = {};  // the line including its newline, or empty
    volatile std::size_t length = 0;
};

namespace detail {
inline constinit Line gLine;
inline thread_local constinit Line tLine;
} // namespace detail

// Records in the line that the engine now works on the step: prefix + step + " (" + what + ")\n", cut to the buffer.
inline void write(Line& line, std::string_view step, std::string_view what) noexcept {
    line.length = 0;  // the handler writes nothing while the line is being replaced
    std::size_t n = 0;
    const auto add = [&](std::string_view s) {
        const std::size_t take = s.size() < kCapacity - 1 - n ? s.size() : kCapacity - 1 - n;
        std::memcpy(line.text + n, s.data(), take);
        n += take;
    };
    add(protocol::kCrashNotePrefix);
    add(step);
    add(" (");
    add(what);
    add(")");
    line.text[n++] = '\n';
    line.length = n;
}

inline void set(std::string_view step, std::string_view what) noexcept { write(detail::gLine, step, what); }

// Nothing is being built: a crash now writes no line.
inline void clear() noexcept {
    detail::gLine.length = 0;
    detail::tLine.length = 0;
}

// The current line without a terminating zero (empty when nothing is recorded).
inline std::string_view line() noexcept {
    const Line& line = detail::tLine.length > 0 ? detail::tLine : detail::gLine;
    return std::string_view(line.text, line.length);
}

// Sets the note for its lifetime and clears it at the end (also when the work throws).
class Scope {
public:
    Scope(std::string_view step, std::string_view what) noexcept { set(step, what); }
    ~Scope() { clear(); }
    Scope(const Scope&) = delete;
    Scope& operator=(const Scope&) = delete;
};

// The same for the thread it lives on.
class ThreadScope {
public:
    ThreadScope(std::string_view step, std::string_view what) noexcept { write(detail::tLine, step, what); }
    ~ThreadScope() { detail::tLine.length = 0; }
    ThreadScope(const ThreadScope&) = delete;
    ThreadScope& operator=(const ThreadScope&) = delete;
};

} // namespace hc::crash_note
