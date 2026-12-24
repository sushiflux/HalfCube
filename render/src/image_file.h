#pragma once

#include "render_job.h"

#include <string>

namespace halfcube::render {

// Writes the picture as an 8-bit PNG in sRGB. A transparent picture keeps its alpha channel; with opaque_white it is laid
// on white. Throws std::runtime_error when the file cannot be written.
void write_png(const RenderImage &image, const std::string &path, bool opaque_white);

}  // namespace halfcube::render
