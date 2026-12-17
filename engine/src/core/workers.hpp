// Independent pieces of one command on several threads. The calling thread does none of the pieces: it waits, and while it waits it alone
// asks the command's cancel check and reports its progress, so neither has to be safe to call from several threads.
#pragma once

#include <cstddef>
#include <functional>

namespace hc {

// How many threads are worth starting for so many pieces: the cores of the machine less one, at most 16, never more than pieces. 1 where
// the platform has no threads; the caller then does the pieces itself, one after the other.
std::size_t workersFor(std::size_t pieces);

// Runs work(0) ... work(pieces - 1) on `threads` threads, each thread taking the next piece when it is done with one, and returns when all
// are done. waiting() runs on the calling thread after every finished piece and at least every 10 ms. work must not throw and must see for
// itself when to stop; waiting may throw nothing either. Throws std::system_error when not even one thread could be started; with fewer than
// asked for the pieces still all run.
void runOnWorkers(std::size_t pieces, std::size_t threads, const std::function<void(std::size_t)>& work, const std::function<void()>& waiting);

} // namespace hc
