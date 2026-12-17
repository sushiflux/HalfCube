// How far a long command is (protocol message progress). The work calls the sink right before each piece it has to compute; the engine
// decides whether a message goes out (engine.cpp: not before progressAfterMs). Besides what the user sees, each message proves
// to the application that the pieces before it are finished, so it waits for the next message and never bounds the whole command.
#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>

namespace hc {

// phase is a value of the message's field phase; done pieces are finished, number done + 1 starts now. Empty: nobody wants to know.
using ProgressSink = std::function<void(const char* phase, std::int64_t done, std::int64_t total)>;

inline void reportProgress(const ProgressSink& sink, const char* phase, std::size_t done, std::size_t total) {
    if (sink) sink(phase, static_cast<std::int64_t>(done), static_cast<std::int64_t>(total));
}

} // namespace hc
