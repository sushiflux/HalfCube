// The shell of the picture program: reads messages, answers ping and cancel at once from the reading thread, hands scenes and pictures to
// the Renderer on the calling thread and writes the answers. Shell is the part without a process around it (tests); runProgram is main().
#pragma once

#include "render/renderer.hpp"

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <functional>
#include <mutex>
#include <optional>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace hc::render {

// Exit codes; each end from the inside writes "halfcube-render: exits with code <n>: <reason>" as the last line on stderr.
inline constexpr int kExitAsked = 0;         // the input ended
inline constexpr int kExitBrokenFrames = 2;  // the input is not a valid frame stream
inline constexpr int kExitInputLost = 10;    // the input ended inside a message
inline constexpr int kExitOutputLost = 11;   // an answer could not be written
inline constexpr int kExitOutOfMemory = 20;  // no memory where nothing could be answered any more

// Writes one frame. Called by one thread at a time.
using Send = std::function<void(const std::string& header, std::span<const std::uint8_t> payload)>;

class Shell {
public:
    Shell(Renderer& renderer, Send send);

    // From the reading thread: a whole message. Never throws; what is wrong with it is answered with "error".
    void receive(std::string_view header, std::vector<std::uint8_t> payload);
    // The input ended: stops the picture and makes run() return.
    void stop();
    // Works until stop().
    void run();
    // Works on what waits now (tests).
    void runWaiting();

private:
    struct Work {
        ToProgram message;
        std::vector<std::uint8_t> payload;
    };
    class JobProgress;

    void work(Work item);
    void render(const RenderMessage& job);
    void send(const Json& header, std::span<const std::uint8_t> payload = {});
    void fail(const std::string& code, const std::string& message, const std::string& detail, std::optional<std::int64_t> job, std::optional<std::int64_t> scene);

    Renderer& renderer_;
    Send send_;
    std::mutex sending_;
    std::mutex m_;
    std::condition_variable wake_;
    std::deque<Work> waiting_;
    bool stopped_ = false;
    std::atomic<std::int64_t> job_{0};  // the picture that waits or runs; 0: none
    std::atomic<bool> cancel_{false};
    std::shared_ptr<const Scene> scene_;
};

// main() of a picture program: frames on stdin and stdout, everything else on stderr. Takes no arguments.
int runProgram(int argc, Renderer& renderer);

} // namespace hc::render
