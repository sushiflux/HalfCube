#include "render_job.h"

#include "device/device.h"
#include "scene/background.h"
#include "scene/camera.h"
#include "scene/film.h"
#include "scene/integrator.h"
#include "scene/pass.h"
#include "session/buffers.h"
#include "session/output_driver.h"

#include <OpenColorIO/OpenColorIO.h>

#include <chrono>
#include <mutex>
#include <stdexcept>

namespace halfcube::render {
namespace {

using Clock = std::chrono::steady_clock;

constexpr const char *kPassName = "combined";
// The denoiser can leave wrong pixels in the corner of what it is given. So it gets a little more than the picture, and the edge is cut off.
constexpr int kDenoiseMargin = 8;

double seconds_since(Clock::time_point start)
{
  return std::chrono::duration<double>(Clock::now() - start).count();
}

ccl::SessionParams session_params(const RenderSettings &settings)
{
  const ccl::vector<ccl::DeviceInfo> devices = ccl::Device::available_devices(ccl::DEVICE_MASK_CPU);
  if (devices.empty()) {
    throw std::runtime_error("no processor device in this build of the render core");
  }
  ccl::SessionParams params;
  params.device = devices.front();
  params.denoise_device = devices.front();
  // "background" stops after the last sample. "headless" would also suppress every preview.
  params.background = true;
  params.headless = false;
  params.samples = settings.samples;
  params.threads = settings.threads;
  params.time_limit = settings.time_limit;
  // Tiles are written to temporary files; the whole picture stays in memory instead.
  params.use_auto_tile = false;
  params.use_resolution_divider = false;
  return params;
}

ccl::SceneParams scene_params()
{
  ccl::SceneParams params;
  params.background = true;
  // No converted copies of textures on the disk.
  params.use_texture_cache = false;
  params.auto_texture_cache = false;
  // The scene does not change during a render, so the better and slower tree pays off.
  params.bvh_type = ccl::BVH_TYPE_STATIC;
  return params;
}

// OpenColorIO otherwise loads the configuration file named by the environment variable OCIO. Colours stay linear in here,
// so an empty configuration is all it needs.
void use_builtin_colors()
{
  static std::once_flag once;
  std::call_once(once, [] { OCIO_NAMESPACE::SetCurrentConfig(OCIO_NAMESPACE::Config::CreateRaw()); });
}

}  // namespace

// Receives the pixels from Cycles, in memory.
class RenderJob::Output : public ccl::OutputDriver {
 public:
  Output(double preview_interval, int margin) : preview_interval_(preview_interval), margin_(margin) {}

  void write_render_tile(const Tile &tile) override
  {
    RenderImage image;
    if (read(tile, image)) {
      final_ = std::move(image);
    }
  }

  bool update_render_tile(const Tile &tile) override
  {
    if (!preview_callback_ || preview_interval_ <= 0.0) {
      return false;
    }
    if (has_preview_ && seconds_since(last_preview_) < preview_interval_) {
      return false;
    }
    if (preview_due_ && !preview_due_()) {
      return false;
    }
    RenderImage image;
    if (!read(tile, image)) {
      return false;
    }
    preview_callback_(image);
    has_preview_ = true;
    last_preview_ = Clock::now();
    return true;
  }

  std::function<void(const RenderImage &)> preview_callback_;
  std::function<bool()> preview_due_;
  RenderImage final_;

 private:
  bool read(const Tile &tile, RenderImage &image) const
  {
    if (tile.size.x != tile.full_size.x || tile.size.y != tile.full_size.y) {
      return false;
    }
    const size_t row = size_t(tile.size.x) * 4;
    std::vector<float> pixels(row * size_t(tile.size.y));
    if (!tile.get_pass_pixels(kPassName, 4, pixels.data())) {
      return false;
    }
    // Cycles starts with the bottom row.
    image.width = tile.size.x - 2 * margin_;
    image.height = tile.size.y - 2 * margin_;
    const size_t kept = size_t(image.width) * 4;
    image.rgba.resize(kept * size_t(image.height));
    for (int y = 0; y < image.height; ++y) {
      const auto source = pixels.begin() + std::ptrdiff_t(row * size_t(tile.size.y - 1 - margin_ - y) + size_t(margin_) * 4);
      std::copy(source, source + std::ptrdiff_t(kept), image.rgba.begin() + std::ptrdiff_t(kept * size_t(y)));
    }
    return true;
  }

  double preview_interval_;
  int margin_;
  bool has_preview_ = false;
  Clock::time_point last_preview_;
};

RenderJob::RenderJob(const RenderSettings &settings) : settings_(settings)
{
  if (settings.width < 1 || settings.height < 1 || settings.samples < 1 || settings.threads < 0) {
    throw std::invalid_argument("size and samples must be at least 1, threads at least 0");
  }
  use_builtin_colors();
  session_ = std::make_unique<ccl::Session>(session_params(settings), scene_params());
  auto output = ccl::make_unique<Output>(settings.preview_interval, settings.denoise ? kDenoiseMargin : 0);
  output_ = output.get();
  session_->set_output_driver(std::move(output));
}

RenderJob::~RenderJob() = default;

ccl::Scene &RenderJob::scene()
{
  return *session_->scene;
}

void RenderJob::on_progress(std::function<void(const RenderProgress &)> callback)
{
  progress_callback_ = std::move(callback);
}

void RenderJob::on_preview(std::function<void(const RenderImage &)> callback)
{
  output_->preview_callback_ = std::move(callback);
}

void RenderJob::on_preview_due(std::function<bool()> due)
{
  output_->preview_due_ = std::move(due);
}

void RenderJob::cancel_when(std::function<bool()> wanted)
{
  cancel_wanted_ = std::move(wanted);
}

int RenderJob::samples_done() const
{
  return session_->progress.get_current_sample();
}

void RenderJob::cancel()
{
  cancelled_ = true;
}

RenderResult RenderJob::run()
{
  const Clock::time_point start = Clock::now();
  ccl::Scene &scene = *session_->scene;

  const int margin = settings_.denoise ? kDenoiseMargin : 0;
  const int width = settings_.width + 2 * margin, height = settings_.height + 2 * margin;
  scene.camera->set_full_width(width);
  scene.camera->set_full_height(height);
  // The height of the picture always shows the same, however wide it is; the margin shows more around it.
  const float pixel = 2.0f * settings_.half_height / float(settings_.height);
  scene.camera->set_viewplane_left(-0.5f * pixel * float(width));
  scene.camera->set_viewplane_right(0.5f * pixel * float(width));
  scene.camera->set_viewplane_bottom(-0.5f * pixel * float(height));
  scene.camera->set_viewplane_top(0.5f * pixel * float(height));
  scene.camera->need_flags_update = true;
  scene.camera->need_device_update = true;

  scene.integrator->set_use_adaptive_sampling(settings_.noise_limit > 0.0f);
  scene.integrator->set_adaptive_threshold(settings_.noise_limit);
  scene.integrator->set_use_denoise(settings_.denoise);
  scene.integrator->set_denoiser_type(ccl::DENOISER_OPENIMAGEDENOISE);
  scene.integrator->set_denoise_use_gpu(false);

  // With a transparent background the floor (a shadow catcher) leaves only its shadow in the alpha channel.
  scene.background->set_transparent(settings_.transparent);
  scene.film->set_use_approximate_shadow_catcher(settings_.transparent);
  scene.film->set_exposure(settings_.exposure);

  ccl::Pass *pass = scene.create_node<ccl::Pass>();
  pass->set_name(ccl::ustring(kPassName));
  pass->set_type(ccl::PASS_COMBINED);
  pass->set_mode(settings_.denoise ? ccl::PassMode::DENOISED : ccl::PassMode::NOISY);

  // Cycles asks this callback at every step whether to stop, so cancel() needs no lock and no reference to the session.
  session_->progress.set_cancel_callback([this] {
    if (!cancelled_ && cancel_wanted_ && cancel_wanted_()) {
      cancelled_ = true;
    }
    if (cancelled_) {
      session_->progress.set_cancel("cancelled");
    }
  });
  if (progress_callback_) {
    session_->progress.set_update_callback([this, start] {
      RenderProgress report;
      ccl::string status, detail;
      session_->progress.get_status(status, detail);
      report.fraction = session_->progress.get_progress();
      report.sample = session_->progress.get_current_sample();
      report.seconds = seconds_since(start);
      report.status = detail.empty() ? status : status + ": " + detail;
      progress_callback_(report);
    });
  }

  ccl::BufferParams buffer;
  buffer.width = buffer.full_width = width;
  buffer.height = buffer.full_height = height;
  session_->reset(session_->params, buffer);
  session_->start();
  session_->wait();

  RenderResult result;
  result.seconds = seconds_since(start);
  double total = 0.0;
  session_->progress.get_time(total, result.render_seconds);
  result.samples = session_->progress.get_current_sample();
  if (cancelled_) {
    result.outcome = RenderOutcome::Cancelled;
  }
  else if (session_->progress.get_error()) {
    result.error = session_->progress.get_error_message();
  }
  else if (output_->final_.rgba.empty()) {
    result.error = "the render core delivered no picture";
  }
  else {
    result.outcome = RenderOutcome::Finished;
    result.image = std::move(output_->final_);
  }
  return result;
}

}  // namespace halfcube::render
