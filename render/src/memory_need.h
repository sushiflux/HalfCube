// Tells before a picture is calculated that the memory cannot do, instead of after minutes: the denoiser needs the most, and it comes last.
#pragma once

#include <cstdint>

namespace halfcube::render {

struct MemoryNeed {
  std::int64_t width = 0;
  std::int64_t height = 0;
  bool denoise = true;
  bool transparent = false;
  // Of all meshes, each counted once.
  std::int64_t triangles = 0;
  std::int64_t vertices = 0;
  // Of all pictures on surfaces, each counted once.
  std::int64_t texture_bytes = 0;
  // Of a picture of the surroundings, everything that is made of it.
  std::int64_t surroundings_bytes = 0;
};

// What the whole program has at least committed at its peak while it makes this picture, in bytes. Deliberately a little too low (by 5 to 25 percent
// for the sizes the program offers): a picture that would have come about is never refused.
std::int64_t least_memory(const MemoryNeed &need);

// False when this process cannot get so much memory in total now, be it its own limit or the computer that has no more. It is tried and given back at
// once, so everything that counts is counted; nothing is written to it.
bool can_have_memory(std::int64_t total);

}  // namespace halfcube::render
