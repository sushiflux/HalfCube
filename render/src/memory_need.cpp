#include "memory_need.h"

// windows.h first: psapi.h needs it.
#include <windows.h>

#include <psapi.h>

namespace halfcube::render {
namespace {

constexpr double kMiB = 1048576.0;

}  // namespace

std::int64_t least_memory(const MemoryNeed &need)
{
  // Measured peaks (committed memory) of Cycles 5.3 with Open Image Denoise 3 on the processor, all sizes and shapes the program offers.
  const double megapixels = double(need.width) * double(need.height) / 1e6;
  double mib = 100.0 + 60.0 * megapixels;
  if (need.denoise) {
    // Up to about WQHD the denoiser takes the picture as a whole, above that in parts one after the other.
    mib = megapixels <= 3.7 ? 150.0 + 760.0 * megapixels : 2300.0 + 420.0 * (megapixels - 4.67);
  }
  if (need.transparent || need.surroundings_bytes > 0) {
    mib += 40.0 * megapixels;
  }
  // The scene as it came, as Cycles holds it, and the tree the rays run through. The pictures are there as they came and as Cycles holds them.
  return std::int64_t(mib * kMiB) + need.triangles * 80 + need.vertices * 30 + need.texture_bytes * 2 + need.surroundings_bytes;
}

bool can_have_memory(std::int64_t total)
{
  PROCESS_MEMORY_COUNTERS_EX now{};
  now.cb = sizeof(now);
  if (!GetProcessMemoryInfo(GetCurrentProcess(), reinterpret_cast<PROCESS_MEMORY_COUNTERS *>(&now), sizeof(now))) {
    return true;
  }
  const std::int64_t more = total - std::int64_t(now.PrivateUsage);
  if (more <= 0) {
    return true;
  }
  void *tried = VirtualAlloc(nullptr, SIZE_T(more), MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
  if (!tried) {
    return false;
  }
  VirtualFree(tried, 0, MEM_RELEASE);
  return true;
}

}  // namespace halfcube::render
