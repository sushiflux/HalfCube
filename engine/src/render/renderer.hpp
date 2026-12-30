// What calculates pictures behind the shell of the picture program (shell.hpp). The shell owns the messages, their limits, the order of things
// and the end of the program; an implementation only fills in this class. All calls come from one thread, one at a time.
#pragma once

#include "render/scene.hpp"

#include <cstdint>
#include <memory>
#include <span>
#include <stdexcept>
#include <string>
#include <vector>

namespace hc::render {

// RGBA, 8 bit each, sRGB, not multiplied with alpha, rows from the top: ready to be shown and saved.
struct Picture {
    std::int64_t width = 0;
    std::int64_t height = 0;
    std::vector<std::uint8_t> rgba;
};

// Why a scene or a picture failed: a code of the message "error" (device_failed, out_of_memory, internal ...). std::bad_alloc is
// out_of_memory by itself, any other exception internal.
class RenderFailure : public std::runtime_error {
public:
    RenderFailure(std::string code, const std::string& message, std::string detail = {}) : std::runtime_error(message), code(std::move(code)), detail(std::move(detail)) {}
    std::string code;
    std::string detail;
};

// What a running picture tells and asks. Safe to call from any thread.
class Progress {
public:
    virtual ~Progress() = default;
    // Asked often (at least a few times a second): true when the picture is to be stopped.
    virtual bool cancelled() const = 0;
    // phase: "preparing", "rendering" or "denoising"; part 0 to 1. Sent at most a few times a second.
    virtual void report(const char* phase, std::int64_t samples, double part) = 0;
    // True when the next preview may be sent; ask before making one.
    virtual bool previewDue() const = 0;
    // The whole picture in its full size, as exact as it is by now. Kept as what a cancel leaves. Never a part or a smaller one.
    virtual void preview(std::int64_t samples, Picture picture) = 0;
};

struct Finished {
    Picture picture;
    std::int64_t samples = 0;
    std::string end;     // "samples", "noise" or "time"
    std::string device;  // RenderDevice::name
};

// Where everything is in one picture: as the scene has it, or as the job says. Checked like the scene itself.
struct View {
    std::span<const RenderInstance> instances;
    const RenderCamera& camera;
    std::span<const RenderOwnLamp> lamps;
};

class Renderer {
public:
    virtual ~Renderer() = default;
    // program, version and devices; the shell fills in the protocol version.
    virtual ReadyMessage describe() = 0;
    // Takes over the scene. It stays the same object until the next one.
    virtual void setScene(std::shared_ptr<const Scene> scene) = 0;
    // Calculates a picture of the scene as `view` shows it, not as the scene has its own places and camera. After progress.cancelled() turned true it returns soon; what it returns then is not looked at.
    virtual Finished render(const RenderMessage& job, const View& view, Progress& progress) = 0;
};

} // namespace hc::render
