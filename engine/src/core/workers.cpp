#include "core/workers.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <system_error>
#include <thread>
#include <vector>

namespace hc {

std::size_t workersFor(std::size_t pieces) {
#if defined(__EMSCRIPTEN__) && !defined(__EMSCRIPTEN_PTHREADS__)
    (void)pieces;
    return 1;
#else
    const std::size_t cores = std::thread::hardware_concurrency();
    return std::clamp<std::size_t>(std::min(pieces, cores > 1 ? cores - 1 : 1), 1, 16);
#endif
}

void runOnWorkers(std::size_t pieces, std::size_t threads, const std::function<void(std::size_t)>& work, const std::function<void()>& waiting) {
    std::atomic<std::size_t> next{0};
    std::mutex mutex;
    std::condition_variable finished;
    std::size_t done = 0;
    const auto run = [&] {
        for (std::size_t i = next.fetch_add(1); i < pieces; i = next.fetch_add(1)) {
            work(i);
            // Told while the lock is held: the caller returns, and these variables end, as soon as it has seen the last piece.
            const std::lock_guard lock(mutex);
            ++done;
            finished.notify_one();
        }
    };
    std::vector<std::jthread> workers;
    for (std::size_t i = 0; i < std::min(threads, pieces); ++i) {
        try {
            workers.emplace_back(run);
        } catch (const std::system_error&) {
            if (workers.empty()) throw;
            break;
        }
    }
    std::unique_lock lock(mutex);
    while (done < pieces) {
        finished.wait_for(lock, std::chrono::milliseconds(10));
        lock.unlock();
        waiting();
        lock.lock();
    }
}

} // namespace hc
