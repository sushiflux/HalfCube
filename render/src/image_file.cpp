#include "image_file.h"

#include <OpenImageIO/imageio.h>

#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace halfcube::render {
namespace {

float to_srgb(float linear)
{
  const float v = std::clamp(linear, 0.0f, 1.0f);
  return v <= 0.0031308f ? v * 12.92f : 1.055f * std::pow(v, 1.0f / 2.4f) - 0.055f;
}

unsigned char to_byte(float v)
{
  return static_cast<unsigned char>(std::clamp(v, 0.0f, 1.0f) * 255.0f + 0.5f);
}

}  // namespace

void write_png(const RenderImage &image, const std::string &path, bool opaque_white)
{
  const int channels = opaque_white ? 3 : 4;
  const size_t count = size_t(image.width) * size_t(image.height);
  std::vector<unsigned char> bytes(count * size_t(channels));
  for (size_t i = 0; i < count; ++i) {
    const float *in = &image.rgba[i * 4];
    unsigned char *out = &bytes[i * size_t(channels)];
    const float alpha = std::clamp(in[3], 0.0f, 1.0f);
    for (int c = 0; c < 3; ++c) {
      // PNG stores colour that is not multiplied by alpha.
      const float linear = opaque_white ? in[c] + (1.0f - alpha) : (alpha > 0.0f ? in[c] / alpha : 0.0f);
      out[c] = to_byte(to_srgb(linear));
    }
    if (!opaque_white) {
      out[3] = to_byte(alpha);
    }
  }

  OIIO::ImageSpec spec(image.width, image.height, channels, OIIO::TypeDesc::UINT8);
  spec.attribute("oiio:ColorSpace", "sRGB");
  spec.attribute("oiio:UnassociatedAlpha", 1);
  auto file = OIIO::ImageOutput::create(path);
  if (!file) {
    throw std::runtime_error("no writer for this picture format: " + OIIO::geterror());
  }
  if (!file->open(path, spec) || !file->write_image(OIIO::TypeDesc::UINT8, bytes.data()) || !file->close()) {
    throw std::runtime_error("cannot write the picture: " + file->geterror());
  }
}

}  // namespace halfcube::render
