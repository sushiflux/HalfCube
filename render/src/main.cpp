// Test program of the render core: calculates a built-in scene and writes it as a PNG.
//
//   halfcube-render-test --output picture.png [options]
//
//   --scene basic|part    built-in scene (default basic)
//   --size <w>x<h>        picture size (default 1920x1080)
//   --samples <n>         most samples per pixel (default 256)
//   --noise <x>           noise limit at which a pixel is finished, 0 for always all samples (default 0.01)
//   --threads <n>         threads to use, 0 for all (default 0)
//   --no-denoise          leave the noise in
//   --time-limit <s>      finish after this many seconds with the samples reached
//   --preview <s>         seconds between two previews, 0 for none (default 1)
//   --transparent         keep the background transparent instead of laying the picture on white
//   --cancel-after <s>    cancel after this many seconds, to test it
//
// Standard output carries one JSON object per line: "scene", "progress", "preview", then one of "finished", "cancelled"
// and "failed". A line "cancel" on standard input cancels.
// Exit code: 0 finished, 1 failed, 2 wrong options, 3 cancelled.

#include "demo_scene.h"
#include "image_file.h"
#include "render_job.h"

#include <windows.h>

#include <psapi.h>

#include <charconv>
#include <condition_variable>
#include <cstdio>
#include <iostream>
#include <stdexcept>
#include <string_view>
#include <thread>

using namespace halfcube::render;

namespace {

struct Options {
  RenderSettings settings;
  std::string scene = "basic";
  std::string output;
  bool transparent = false;
  double cancel_after = 0.0;
};

template<typename T> T number(std::string_view text, T lowest, T highest)
{
  T value{};
  const auto [end, error] = std::from_chars(text.data(), text.data() + text.size(), value);
  if (error != std::errc() || end != text.data() + text.size() || !(value >= lowest && value <= highest)) {
    throw std::invalid_argument("not a usable number: " + std::string(text));
  }
  return value;
}

Options parse(int argc, char **argv)
{
  Options options;
  for (int i = 1; i < argc; ++i) {
    const std::string_view name = argv[i];
    const auto value = [&]() -> std::string_view {
      if (++i >= argc) {
        throw std::invalid_argument("missing value after " + std::string(name));
      }
      return argv[i];
    };
    if (name == "--scene") options.scene = value();
    else if (name == "--output") options.output = value();
    else if (name == "--samples") options.settings.samples = number<int>(value(), 1, 1 << 20);
    else if (name == "--noise") options.settings.noise_limit = number<float>(value(), 0.0f, 1.0f);
    else if (name == "--threads") options.settings.threads = number<int>(value(), 0, 1024);
    else if (name == "--no-denoise") options.settings.denoise = false;
    else if (name == "--time-limit") options.settings.time_limit = number<double>(value(), 0.0, 86400.0);
    else if (name == "--preview") options.settings.preview_interval = number<double>(value(), 0.0, 3600.0);
    else if (name == "--transparent") options.transparent = true;
    else if (name == "--cancel-after") options.cancel_after = number<double>(value(), 0.0, 86400.0);
    else if (name == "--size") {
      const std::string_view size = value();
      const size_t x = size.find('x');
      if (x == std::string_view::npos) {
        throw std::invalid_argument("the size needs the form 1920x1080");
      }
      options.settings.width = number<int>(size.substr(0, x), 1, 16384);
      options.settings.height = number<int>(size.substr(x + 1), 1, 16384);
    }
    else throw std::invalid_argument("unknown option " + std::string(name));
  }
  if (options.output.empty()) {
    throw std::invalid_argument("--output is missing");
  }
  return options;
}

std::string json_text(std::string_view text)
{
  std::string out = "\"";
  for (const unsigned char c : text) {
    if (c == '"' || c == '\\') {
      out += '\\';
      out += char(c);
    }
    else if (c < 0x20) {
      char escaped[8];
      std::snprintf(escaped, sizeof(escaped), "\\u%04x", c);
      out += escaped;
    }
    else {
      out += char(c);
    }
  }
  return out + "\"";
}

// One line at a time, whichever thread it comes from.
void print_line(const std::string &line)
{
  static std::mutex mutex;
  const std::lock_guard lock(mutex);
  std::fwrite(line.data(), 1, line.size(), stdout);
  std::fputc('\n', stdout);
  std::fflush(stdout);
}

template<typename... Args> std::string format(const char *pattern, Args... args)
{
  char buffer[256];
  std::snprintf(buffer, sizeof(buffer), pattern, args...);
  return buffer;
}

double peak_memory_mb()
{
  PROCESS_MEMORY_COUNTERS counters{};
  counters.cb = sizeof(counters);
  GetProcessMemoryInfo(GetCurrentProcess(), &counters, sizeof(counters));
  return double(counters.PeakWorkingSetSize) / (1024.0 * 1024.0);
}

double processor_seconds()
{
  FILETIME created, ended, kernel, user;
  GetProcessTimes(GetCurrentProcess(), &created, &ended, &kernel, &user);
  const auto ticks = [](const FILETIME &t) { return (uint64_t(t.dwHighDateTime) << 32) | t.dwLowDateTime; };
  return double(ticks(kernel) + ticks(user)) / 1e7;
}

int run(const Options &options)
{
  RenderJob job(options.settings);
  const SceneInfo info = build_demo_scene(job.scene(), options.scene);
  print_line(format("{\"event\":\"scene\",\"triangles\":%zu,\"objects\":%zu}", info.triangles, info.objects));

  double last_report = -1.0;
  job.on_progress([&](const RenderProgress &p) {
    // Cycles reports far more often than anyone can read.
    if (p.seconds - last_report < 0.25) {
      return;
    }
    last_report = p.seconds;
    print_line(format("{\"event\":\"progress\",\"fraction\":%.4f,\"sample\":%d,\"seconds\":%.2f,\"status\":", p.fraction, p.sample,
                      p.seconds) + json_text(p.status) + "}");
  });
  job.on_preview([](const RenderImage &image) {
    print_line(format("{\"event\":\"preview\",\"width\":%d,\"height\":%d}", image.width, image.height));
  });

  using Clock = std::chrono::steady_clock;
  std::mutex mutex;
  std::condition_variable wake;
  bool done = false;
  std::atomic<Clock::rep> cancel_time{0};
  const auto cancel = [&] {
    cancel_time = Clock::now().time_since_epoch().count();
    job.cancel();
  };

  std::thread timer;
  if (options.cancel_after > 0.0) {
    timer = std::thread([&] {
      std::unique_lock lock(mutex);
      if (!wake.wait_for(lock, std::chrono::duration<double>(options.cancel_after), [&] { return done; })) {
        cancel();
      }
    });
  }
  // Blocks in a read until the input ends; the process ends without waiting for it.
  auto input_done = std::make_shared<std::atomic<bool>>(false);
  auto input_mutex = std::make_shared<std::mutex>();
  std::thread([input_done, input_mutex, &cancel] {
    std::string line;
    while (std::getline(std::cin, line)) {
      if (!line.empty() && line.back() == '\r') {
        line.pop_back();
      }
      const std::lock_guard lock(*input_mutex);
      if (*input_done) {
        return;
      }
      if (line == "cancel") {
        cancel();
      }
    }
  }).detach();

  const RenderResult result = job.run();

  {
    const std::lock_guard lock(*input_mutex);
    *input_done = true;
  }
  {
    const std::lock_guard lock(mutex);
    done = true;
  }
  wake.notify_all();
  if (timer.joinable()) {
    timer.join();
  }

  if (result.outcome == RenderOutcome::Failed) {
    print_line("{\"event\":\"failed\",\"error\":" + json_text(result.error) + "}");
    return 1;
  }
  if (result.outcome == RenderOutcome::Cancelled) {
    const double waited = std::chrono::duration<double>(Clock::now().time_since_epoch() - Clock::duration(cancel_time.load())).count();
    print_line(format("{\"event\":\"cancelled\",\"seconds\":%.2f,\"secondsToStop\":%.3f}", result.seconds, waited));
    return 3;
  }
  write_png(result.image, options.output, !options.transparent);
  print_line(format("{\"event\":\"finished\",\"seconds\":%.2f,\"renderSeconds\":%.2f,\"processorSeconds\":%.1f,\"peakMemoryMb\":%.0f}",
                    result.seconds, result.render_seconds, processor_seconds(), peak_memory_mb()));
  return 0;
}

}  // namespace

int main(int argc, char **argv)
{
  Options options;
  try {
    options = parse(argc, argv);
  }
  catch (const std::exception &error) {
    std::fprintf(stderr, "%s\n", error.what());
    return 2;
  }
  try {
    return run(options);
  }
  catch (const std::exception &error) {
    print_line("{\"event\":\"failed\",\"error\":" + json_text(error.what()) + "}");
    return 1;
  }
}
