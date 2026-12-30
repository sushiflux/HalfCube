#pragma once

// One picture calculated with Cycles: settings in, progress and pixels out. Reads and writes no file and opens no window.
//
//   RenderJob job(settings);
//   build_scene(job.scene());                 // add meshes, lights, materials; set the camera
//   job.on_progress([](const RenderProgress &p) { ... });
//   job.on_preview([](const RenderImage &image) { ... });
//   RenderResult result = job.run();          // blocks; cancel() from any thread ends it early

#include "scene/scene.h"
#include "session/session.h"

#include <atomic>
#include <cstdint>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

namespace halfcube::render {

struct RenderSettings {
  int width = 1920;
  int height = 1080;
  // Most samples per pixel. With a noise limit above zero a pixel stops earlier once it is clean enough.
  int samples = 256;
  float noise_limit = 0.01f;
  // 0 uses every logical processor.
  int threads = 0;
  bool denoise = true;
  // Seconds after which the picture is finished with the samples it has; 0 for no limit.
  double time_limit = 0.0;
  // Shortest time between two previews in seconds; 0 turns previews off.
  double preview_interval = 1.0;
  // true: nothing but the bodies and the shadow on shadow catchers, the rest is see-through. false: the background is part of the picture.
  bool transparent = true;
  // true: also with a background a shadow catcher leaves only its shadow, laid over what is behind it.
  bool shadow_only = false;
  // Factor on all light before it becomes a picture.
  float exposure = 1.0f;
  // Half the height of the picture on the view plane: 1 when the angle of the camera is that of the height, half the height of what is
  // seen for an orthographic camera.
  float half_height = 1.0f;

  // Pixels that are calculated around the picture on every side and cut off again. The denoiser can leave wrong pixels in the corner of what it is given.
  int margin() const { return denoise ? 8 : 0; }
};

// Linear light (Rec.709 primaries), four values per pixel, colour multiplied by alpha, first row at the top.
struct RenderImage {
  int width = 0;
  int height = 0;
  std::vector<float> rgba;
};

struct RenderProgress {
  double fraction = 0.0;  // 0 to 1
  int sample = 0;         // done per pixel
  double seconds = 0.0;
  std::string status;  // English text of the render core, for logs only
};

enum class RenderOutcome { Finished, Cancelled, Failed };

struct RenderResult {
  RenderOutcome outcome = RenderOutcome::Failed;
  std::string error;
  RenderImage image;            // filled when finished
  double seconds = 0.0;         // from run() until the picture is complete, scene preparation included
  double render_seconds = 0.0;  // path tracing and denoising alone
  int samples = 0;              // reached per pixel, at most; fewer than asked for when every pixel was clean enough or the time was up
};

class RenderJob {
 public:
  explicit RenderJob(const RenderSettings &settings);
  ~RenderJob();
  RenderJob(const RenderJob &) = delete;
  RenderJob &operator=(const RenderJob &) = delete;

  // The empty scene to fill before run(). Its size and view plane are set by run().
  ccl::Scene &scene();

  // Both are called from render threads, never at the same time as themselves. They must return quickly.
  void on_progress(std::function<void(const RenderProgress &)> callback);
  void on_preview(std::function<void(const RenderImage &)> callback);
  // Asked before a preview is made, in addition to the interval of the settings.
  void on_preview_due(std::function<bool()> due);

  // Calculates the picture. May be called once.
  RenderResult run();

  // Asked at every step of the calculation, from its threads: true ends run() like cancel().
  void cancel_when(std::function<bool()> wanted);
  // Samples per pixel so far. Safe from the callbacks.
  int samples_done() const;

  // Ends run() as soon as possible. Safe from any thread and at any time, also before run().
  void cancel();

 private:
  class Output;

  RenderSettings settings_;
  std::unique_ptr<ccl::Session> session_;
  Output *output_ = nullptr;  // owned by the session
  std::function<void(const RenderProgress &)> progress_callback_;
  std::function<bool()> cancel_wanted_;
  std::atomic<bool> cancelled_{false};
};

}  // namespace halfcube::render
