#include "render/shell.hpp"

#include "core/frame.hpp"
#include "core/pipe_write.hpp"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <exception>
#include <new>
#include <thread>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <unistd.h>
#endif

namespace hc::render {

namespace {

using Clock = std::chrono::steady_clock;
constexpr auto kReportEvery = std::chrono::milliseconds(200);

// The start of a text, cut between characters of UTF-8, so that it fits the limit of the message.
std::string shortened(std::string text) {
    constexpr std::size_t most = kMaxRenderTextChars;
    if (text.size() <= most) return text;
    std::size_t end = most;
    while (end > 0 && (static_cast<unsigned char>(text[end]) & 0xC0U) == 0x80U) --end;
    text.resize(end);
    return text;
}

RenderSize sizeOf(const Picture& p) { return {p.width, p.height}; }

bool whole(const Picture& p, const RenderSize& size) {
    return p.width == size.width && p.height == size.height && p.rgba.size() == static_cast<std::size_t>(size.width * size.height * 4);
}

RenderBuffer allOf(const Picture& p) { return {0, static_cast<std::int64_t>(p.rgba.size())}; }

} // namespace

class Shell::JobProgress : public Progress {
public:
    JobProgress(Shell& shell, const RenderMessage& job) : shell_(shell), job_(job) {}

    bool cancelled() const override { return shell_.cancel_.load(); }

    void report(const char* phase, std::int64_t samples, double part) override {
        const std::lock_guard<std::mutex> lk(m_);
        const auto now = Clock::now();
        if (phase == phase_ && now - reported_ < kReportEvery) return;
        phase_ = phase;
        reported_ = now;
        ProgressMessage out;
        out.job = job_.job;
        out.phase = phase;
        out.samples = std::clamp<std::int64_t>(samples, 0, kMaxRenderSamples);
        out.part = part >= 0 ? std::min(part, 1.0) : 0.0;
        shell_.send(out);
    }

    bool previewDue() const override {
        const std::lock_guard<std::mutex> lk(m_);
        return !shown_ || Clock::now() - *shown_ >= std::chrono::milliseconds(kRenderPreviewIntervalMs);
    }

    void preview(std::int64_t samples, Picture picture) override {
        if (!whole(picture, job_.size)) throw RenderFailure("internal", "A preview is not the whole picture.");
        const std::lock_guard<std::mutex> lk(m_);
        shown_ = Clock::now();
        PreviewMessage out;
        out.job = job_.job;
        out.size = job_.size;
        out.samples = std::clamp<std::int64_t>(samples, 1, kMaxRenderSamples);
        out.pixels = allOf(picture);
        shell_.send(out, picture.rgba);
        last_ = std::move(picture);
        lastSamples_ = out.samples;
    }

    // What a cancel leaves.
    const Picture& last() const { return last_; }
    std::int64_t lastSamples() const { return lastSamples_; }

private:
    Shell& shell_;
    const RenderMessage& job_;
    mutable std::mutex m_;
    std::string phase_;
    Clock::time_point reported_{};
    std::optional<Clock::time_point> shown_;
    Picture last_;
    std::int64_t lastSamples_ = 0;
};

Shell::Shell(Renderer& renderer, Send send) : renderer_(renderer), send_(std::move(send)) {}

void Shell::send(const Json& header, std::span<const std::uint8_t> payload) {
    // A text of a driver may be no valid UTF-8: replaced, never thrown for.
    const std::string text = header.dump(-1, ' ', false, Json::error_handler_t::replace);
    const std::lock_guard<std::mutex> lk(sending_);
    send_(text, payload);
}

void Shell::fail(const std::string& code, const std::string& message, const std::string& detail, std::optional<std::int64_t> job, std::optional<std::int64_t> scene) {
    ErrorMessage out;
    out.code = code;
    out.message = shortened(message);
    if (!detail.empty()) out.detail = shortened(detail);
    out.job = job;
    out.scene = scene;
    send(out);
}

void Shell::receive(std::string_view header, std::vector<std::uint8_t> payload) {
    try {
        ToProgram message = readToProgram(Json::parse(header), payload.size());
        if (const auto* ping = std::get_if<PingMessage>(&message)) return send(PongMessage{ping->id});
        if (const auto* cancel = std::get_if<CancelMessage>(&message)) {
            if (cancel->job == job_.load()) cancel_ = true;
            return;
        }
        if (const auto* job = std::get_if<RenderMessage>(&message)) {
            checkSize(job->size, "render.size");
            std::int64_t none = 0;
            if (!job_.compare_exchange_strong(none, job->job)) return fail("busy", "Another picture is being calculated.", {}, job->job, {});
            cancel_ = false;
        }
        {
            const std::lock_guard<std::mutex> lk(m_);
            waiting_.push_back({std::move(message), std::move(payload)});
        }
        wake_.notify_one();
    } catch (const std::bad_alloc&) {
        fail("out_of_memory", "There is not enough memory to read a message.", {}, {}, {});
    } catch (const std::exception& e) {
        fail("bad_message", e.what(), {}, {}, {});
    }
}

void Shell::stop() {
    {
        const std::lock_guard<std::mutex> lk(m_);
        stopped_ = true;
        cancel_ = true;
    }
    wake_.notify_one();
}

void Shell::run() {
    for (;;) {
        Work next;
        {
            std::unique_lock<std::mutex> lk(m_);
            wake_.wait(lk, [this] { return stopped_ || !waiting_.empty(); });
            if (stopped_) return;
            next = std::move(waiting_.front());
            waiting_.pop_front();
        }
        work(std::move(next));
    }
}

void Shell::runWaiting() {
    for (;;) {
        Work next;
        {
            const std::lock_guard<std::mutex> lk(m_);
            if (waiting_.empty()) return;
            next = std::move(waiting_.front());
            waiting_.pop_front();
        }
        work(std::move(next));
    }
}

void Shell::work(Work item) {
    std::optional<std::int64_t> job, scene;
    if (const auto* m = std::get_if<RenderMessage>(&item.message)) job = m->job;
    if (const auto* m = std::get_if<SceneMessage>(&item.message)) scene = m->scene;
    const auto failed = [&](const std::string& code, const std::string& message, const std::string& detail = {}) {
        // Free for the next picture before the answer is out, as with a finished one.
        if (job) job_ = 0;
        fail(code, message, detail, job, scene);
    };
    try {
        if (const auto* hello = std::get_if<HelloMessage>(&item.message)) {
            if (hello->protocolVersion != kRenderProtocolVersion)
                fail("bad_message", "This picture program speaks version " + std::to_string(kRenderProtocolVersion) + " of the protocol, not " + std::to_string(hello->protocolVersion) + ".", {}, {}, {});
            ReadyMessage ready = renderer_.describe();
            ready.protocolVersion = kRenderProtocolVersion;
            if (ready.devices.size() > static_cast<std::size_t>(kMaxRenderDevices)) ready.devices.resize(static_cast<std::size_t>(kMaxRenderDevices));
            send(ready);
        } else if (const auto* m = std::get_if<SceneMessage>(&item.message)) {
            scene_ = nullptr;
            auto read = std::make_shared<Scene>(readScene(*m, item.payload));
            // The scene has its own copy; the message's bytes need not stay while the renderer builds its own.
            item.payload = {};
            renderer_.setScene(read);
            scene_ = std::move(read);
            send(SceneReadyMessage{m->scene});
        } else if (const auto* r = std::get_if<RenderMessage>(&item.message)) {
            render(*r);
        }
    } catch (const std::bad_alloc&) {
        failed("out_of_memory", job ? "There is not enough memory for a picture of this size." : "There is not enough memory for the scene.");
    } catch (const RenderFailure& e) {
        failed(e.code, e.what(), e.detail);
    } catch (const ProtocolError& e) {
        failed("bad_message", e.what());
    } catch (const std::exception& e) {
        failed("internal", "Something inside the picture program failed.", e.what());
    }
    // job_ is free since before the answer went out and may name the next picture by now: it is not touched here.
}

void Shell::render(const RenderMessage& job) {
    if (!scene_ || job.scene != scene_->id) throw ProtocolError("render.scene", "is not the scene that is there");
    if (job.instances) checkInstances(*job.instances, scene_->meshes.size(), "render");
    if (job.camera) checkCamera(*job.camera, "render");
    if (job.lamps) checkOwnLamps(*job.lamps, "render");
    const View view{job.instances ? *job.instances : scene_->instances, job.camera ? *job.camera : scene_->camera, job.lamps ? *job.lamps : scene_->lamps};
    const auto begin = Clock::now();
    JobProgress progress(*this, job);
    if (!cancel_) {
        Finished done = renderer_.render(job, view, progress);
        if (!cancel_) {
            if (!whole(done.picture, job.size)) throw RenderFailure("internal", "The picture does not have the size that was asked for.");
            ResultMessage out;
            out.job = job.job;
            out.size = sizeOf(done.picture);
            out.samples = std::clamp<std::int64_t>(done.samples, 1, kMaxRenderSamples);
            out.seconds = std::chrono::duration<double>(Clock::now() - begin).count();
            out.end = done.end;
            out.device = done.device.substr(0, 200);
            out.pixels = allOf(done.picture);
            // Free for the next picture before the answer is out: whoever reads it may ask for one at once.
            job_ = 0;
            return send(out, done.picture.rgba);
        }
    }
    CancelledMessage out;
    out.job = job.job;
    out.samples = progress.lastSamples();
    const Picture& last = progress.last();
    if (!last.rgba.empty()) {
        out.size = sizeOf(last);
        out.pixels = allOf(last);
    }
    job_ = 0;
    send(out, last.rgba);
}

// ------------------------------------------------------------------------------------------------ the process

namespace {

std::atomic<bool> gEnding{false};

[[noreturn]] void endProgram(int code, const char* reason) {
    if (gEnding.exchange(true))
        for (;;) std::this_thread::sleep_for(std::chrono::seconds(1));
    std::fprintf(stderr, "halfcube-render: exits with code %d: %s\n", code, reason);
    std::fflush(stderr);
    std::_Exit(code);
}

void onTerminate() {
    try {
        if (const auto e = std::current_exception()) std::rethrow_exception(e);
    } catch (const std::bad_alloc&) {
        endProgram(kExitOutOfMemory, "there was not enough memory");
    } catch (const std::exception& e) {
        std::fprintf(stderr, "halfcube-render: ended by an error nobody handled: %s\n", e.what());
    } catch (...) {
        std::fprintf(stderr, "halfcube-render: ended by an error nobody handled\n");
    }
    std::fflush(stderr);
    std::abort();
}

#ifdef _WIN32
int sysRead(void* to, unsigned n) { return _read(0, to, n); }
#else
int sysRead(void* to, unsigned n) { return static_cast<int>(::read(0, to, n)); }
#endif

// How many of the n bytes came before the input ended.
std::size_t readAll(std::uint8_t* to, std::size_t n) {
    std::size_t have = 0;
    while (have < n) {
        const int r = sysRead(to + have, static_cast<unsigned>(std::min<std::size_t>(n - have, 1U << 20)));
        if (r <= 0) break;
        have += static_cast<std::size_t>(r);
    }
    return have;
}

} // namespace

int runProgram(int argc, Renderer& renderer) {
    if (argc > 1) {
        std::fprintf(stderr, "halfcube-render: takes no arguments (frames on stdin/stdout)\n");
        return 64;
    }
#ifdef _WIN32
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    _set_abort_behavior(0, _WRITE_ABORT_MSG | _CALL_REPORTFAULT);
    _setmode(0, _O_BINARY);
    // Frames go to a private copy of stdout; what a library prints goes to stderr and cannot break the stream.
    const int out = _dup(1);
    _setmode(out, _O_BINARY);
    _dup2(2, 1);
#else
    const int out = ::dup(1);
    ::dup2(2, 1);
#endif
    std::set_terminate(onTerminate);

    DescriptorWriter pipe(out);
    Shell shell(renderer, [&pipe](const std::string& header, std::span<const std::uint8_t> payload) {
        const auto prefix = frame::encodePrefix(static_cast<std::uint32_t>(header.size()), static_cast<std::uint32_t>(payload.size()));
        std::string lost = pipe.write(prefix.data(), prefix.size());
        if (lost.empty()) lost = pipe.write(reinterpret_cast<const std::uint8_t*>(header.data()), header.size());
        if (lost.empty() && !payload.empty()) lost = pipe.write(payload.data(), payload.size());
        if (!lost.empty()) endProgram(kExitOutputLost, "writing to the parent process failed");
    });

    std::thread reader([&shell] {
        std::set_terminate(onTerminate);  // kept per thread on Windows
        for (;;) {
            std::uint8_t bytes[frame::kPrefixBytes];
            const std::size_t got = readAll(bytes, sizeof bytes);
            if (got == 0) return shell.stop();
            if (got < sizeof bytes) endProgram(kExitInputLost, "the input ended inside a message");
            const frame::Prefix prefix = frame::decodePrefix(bytes);
            if (!frame::checkPrefix(prefix).empty() || prefix.headerBytes > kMaxRenderHeaderBytes || prefix.payloadBytes > kMaxRenderPayloadBytes)
                endProgram(kExitBrokenFrames, "the input is not a valid frame stream");
            std::string header(prefix.headerBytes, '\0');
            std::vector<std::uint8_t> payload(prefix.payloadBytes);
            if (readAll(reinterpret_cast<std::uint8_t*>(header.data()), header.size()) < header.size() || readAll(payload.data(), payload.size()) < payload.size())
                endProgram(kExitInputLost, "the input ended inside a message");
            shell.receive(header, std::move(payload));
        }
    });
    reader.detach();
    shell.run();
    endProgram(kExitAsked, "the parent process closed the input");
}

} // namespace hc::render
