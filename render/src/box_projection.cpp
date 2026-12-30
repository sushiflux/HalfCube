#include "box_projection.h"

#include "scene/image_loader.h"
#include "util/image_metadata.h"

#include <array>
#include <cmath>
#include <cstring>
#include <numbers>
#include <optional>
#include <string>

namespace halfcube::render {
namespace {

namespace msg = hc::render;

// Pixels that are in memory already. Cycles never opens a file for them.
class MemoryLoader : public ccl::ImageLoader {
 public:
  MemoryLoader(const msg::Texture &texture, std::size_t index) : texture_(texture), index_(index) {}

  bool load_metadata(ccl::ImageMetaData &metadata, const ccl::ImageLoaderParams & /*params*/, ccl::Progress & /*progress*/) override
  {
    metadata.width = std::int64_t(texture_.width);
    metadata.height = std::int64_t(texture_.height);
    metadata.channels = int(texture_.channels);
    metadata.type = texture_.channels == 4 ? ccl::IMAGE_DATA_TYPE_BYTE4 : ccl::IMAGE_DATA_TYPE_BYTE;
    return true;
  }
  bool load_pixels(const ccl::ImageMetaData &metadata, void *pixels) override
  {
    std::memcpy(pixels, texture_.pixels.data(), texture_.pixels.size());
    metadata.conform_pixels(pixels);
    return true;
  }
  ccl::string name() const override
  {
    return "surface " + std::to_string(index_);
  }
  bool equals(const ccl::ImageLoader &other) const override
  {
    const auto *same = dynamic_cast<const MemoryLoader *>(&other);
    return same && &same->texture_ == &texture_;
  }

 private:
  const msg::Texture &texture_;
  std::size_t index_;
};

// A number in a graph: what a node gives out, or a constant.
struct Value {
  ccl::ShaderOutput *from = nullptr;
  float constant = 0.0f;

  Value(ccl::ShaderOutput *output) : from(output) {}
  Value(double number) : constant(float(number)) {}
};

class Maths {
 public:
  explicit Maths(ccl::ShaderGraph &graph) : graph_(graph) {}

  Value add(Value a, Value b) { return make(ccl::NODE_MATH_ADD, a, b); }
  Value sub(Value a, Value b) { return make(ccl::NODE_MATH_SUBTRACT, a, b); }
  Value mul(Value a, Value b) { return make(ccl::NODE_MATH_MULTIPLY, a, b); }
  Value div(Value a, Value b) { return make(ccl::NODE_MATH_DIVIDE, a, b); }
  Value max(Value a, Value b) { return make(ccl::NODE_MATH_MAXIMUM, a, b); }
  Value abs(Value a) { return make(ccl::NODE_MATH_ABSOLUTE, a, 0.0); }
  Value sign(Value a) { return make(ccl::NODE_MATH_SIGN, a, 0.0); }

  void connect(Value from, ccl::ShaderInput *to) { graph_.connect(from.from, to); }
  ccl::ShaderGraph &graph() { return graph_; }

 private:
  Value make(ccl::NodeMathType type, Value a, Value b)
  {
    ccl::MathNode *node = graph_.create_node<ccl::MathNode>();
    node->set_math_type(type);
    node->set_value1(a.constant);
    node->set_value2(b.constant);
    if (a.from) {
      graph_.connect(a.from, node->input("Value1"));
    }
    if (b.from) {
      graph_.connect(b.from, node->input("Value2"));
    }
    return node->output("Value");
  }

  ccl::ShaderGraph &graph_;
};

struct Tiling {
  double cos, sin, across, up;
};
struct Side {
  Value weight, u, v;
};
using Triple = std::array<Value, 3>;

constexpr double kBlend = double(msg::kBoxBlendPercent) / 100.0;
constexpr std::array<double, 3> kRank{1.0 - kBlend, (1.0 - kBlend) * (1.0 - kBlend), 1.0};

// boxSides of box-projection.ts.
std::array<Side, 3> box_sides(Maths &o, const Triple &point, const Triple &normal, const Tiling &t)
{
  const Triple size{o.mul(o.abs(normal[0]), kRank[0]), o.mul(o.abs(normal[1]), kRank[1]), o.mul(o.abs(normal[2]), kRank[2])};
  const Value largest = o.max(size[0], o.max(size[1], size[2]));
  const auto share = [&](std::size_t i) { return o.max(o.sub(o.div(size[i], largest), 1.0 - kBlend), 0.0); };
  const Triple raw{share(0), share(1), share(2)};
  const Value sum = o.add(raw[0], o.add(raw[1], raw[2]));
  const Triple way{o.sign(normal[0]), o.sub(0.0, o.sign(normal[1])), o.sign(normal[2])};
  const auto side = [&](std::size_t i, Value along, Value b) {
    const Value a = o.mul(way[i], along);
    return Side{o.div(raw[i], sum), o.mul(o.add(o.mul(a, t.cos), o.mul(b, t.sin)), t.across), o.mul(o.sub(o.mul(b, t.cos), o.mul(a, t.sin)), t.up)};
  };
  return {side(0, point[1], point[2]), side(1, point[0], point[2]), side(2, point[0], point[1])};
}

// One picture on all three sides, blended; the output "Color" of each lookup.
std::array<ccl::ShaderOutput *, 3> lookups(Maths &o, const std::array<Side, 3> &sides, const ccl::ImageHandle &image, bool is_color)
{
  std::array<ccl::ShaderOutput *, 3> out{};
  for (std::size_t i = 0; i < 3; ++i) {
    ccl::CombineXYZNode *at = o.graph().create_node<ccl::CombineXYZNode>();
    o.connect(sides[i].u, at->input("X"));
    // The uppermost row comes first, so the place in the image runs down.
    o.connect(o.sub(0.0, sides[i].v), at->input("Y"));
    ccl::ImageTextureNode *node = o.graph().create_node<ccl::ImageTextureNode>();
    node->handle = image;
    node->set_colorspace(is_color ? ccl::u_colorspace_scene_linear_srgb : ccl::u_colorspace_data);
    node->set_alpha_type(ccl::IMAGE_ALPHA_IGNORE);
    node->set_interpolation(ccl::INTERPOLATION_LINEAR);
    node->set_extension(ccl::EXTENSION_REPEAT);
    o.graph().connect(at->output("Vector"), node->input("Vector"));
    out[i] = node->output("Color");
  }
  return out;
}

ccl::ShaderOutput *blended_color(Maths &o, const std::array<Side, 3> &sides, const ccl::ImageHandle &image)
{
  const auto found = lookups(o, sides, image, true);
  ccl::ShaderOutput *sum = nullptr;
  for (std::size_t i = 0; i < 3; ++i) {
    ccl::VectorMathNode *part = o.graph().create_node<ccl::VectorMathNode>();
    part->set_math_type(ccl::NODE_VECTOR_MATH_SCALE);
    o.graph().connect(found[i], part->input("Vector1"));
    o.connect(sides[i].weight, part->input("Scale"));
    if (!sum) {
      sum = part->output("Vector");
      continue;
    }
    ccl::VectorMathNode *both = o.graph().create_node<ccl::VectorMathNode>();
    both->set_math_type(ccl::NODE_VECTOR_MATH_ADD);
    o.graph().connect(sum, both->input("Vector1"));
    o.graph().connect(part->output("Vector"), both->input("Vector2"));
    sum = both->output("Vector");
  }
  return sum;
}

// `strength` of what the pictures say, the rest is the plain value of the surface.
ccl::ShaderOutput *over_plain(Maths &o, ccl::ShaderOutput *pictures, const ccl::float3 &plain, float strength)
{
  if (strength >= 1.0f) {
    return pictures;
  }
  ccl::VectorMathNode *part = o.graph().create_node<ccl::VectorMathNode>();
  part->set_math_type(ccl::NODE_VECTOR_MATH_SCALE);
  part->set_scale(strength);
  o.graph().connect(pictures, part->input("Vector1"));
  ccl::VectorMathNode *both = o.graph().create_node<ccl::VectorMathNode>();
  both->set_math_type(ccl::NODE_VECTOR_MATH_ADD);
  both->set_vector2(plain * (1.0f - strength));
  o.graph().connect(part->output("Vector"), both->input("Vector1"));
  return both->output("Vector");
}

Value blended_value(Maths &o, const std::array<Side, 3> &sides, const ccl::ImageHandle &image)
{
  const auto found = lookups(o, sides, image, false);
  Value sum = 0.0;
  for (std::size_t i = 0; i < 3; ++i) {
    // All three are the same number.
    ccl::SeparateColorNode *parts = o.graph().create_node<ccl::SeparateColorNode>();
    o.graph().connect(found[i], parts->input("Color"));
    const Value part = o.mul(parts->output("Red"), sides[i].weight);
    sum = i == 0 ? part : o.add(sum, part);
  }
  return sum;
}

}  // namespace

const ccl::ImageHandle &Images::of(std::size_t index)
{
  ccl::ImageHandle &handle = handles_[index];
  if (handle.empty()) {
    const msg::Texture &texture = textures_[index];
    ccl::ImageParams params;
    params.colorspace = texture.channels == 4 ? ccl::u_colorspace_scene_linear_srgb : ccl::u_colorspace_data;
    params.alpha_type = ccl::IMAGE_ALPHA_IGNORE;
    params.interpolation = ccl::INTERPOLATION_LINEAR;
    params.extension = ccl::EXTENSION_REPEAT;
    handle = manager_.add_image(ccl::make_unique<MemoryLoader>(texture, index), params);
  }
  return handle;
}

void texture_surface(ccl::ShaderGraph &graph, ccl::PrincipledBsdfNode &surface, const msg::RenderSurface &from, const msg::RenderVec3 &origin, double scale, Images &images)
{
  Maths o(graph);
  // The coordinates of the mesh, moved to those of the body, and the smooth normal there.
  ccl::TextureCoordinateNode *here = graph.create_node<ccl::TextureCoordinateNode>();
  ccl::VectorMathNode *moved = graph.create_node<ccl::VectorMathNode>();
  moved->set_math_type(ccl::NODE_VECTOR_MATH_ADD);
  moved->set_vector2(ccl::make_float3(float(origin.x * scale), float(origin.y * scale), float(origin.z * scale)));
  graph.connect(here->output("Object"), moved->input("Vector1"));
  const auto parts = [&](ccl::ShaderOutput *vector) {
    ccl::SeparateXYZNode *node = graph.create_node<ccl::SeparateXYZNode>();
    graph.connect(vector, node->input("Vector"));
    return Triple{node->output("X"), node->output("Y"), node->output("Z")};
  };
  const double angle = from.rotation * std::numbers::pi / 180.0;
  const Tiling tiling{std::cos(angle), std::sin(angle), 1.0 / (from.tileWidth * scale), 1.0 / (from.tileHeight * scale)};
  const auto sides = box_sides(o, parts(moved->output("Vector")), parts(here->output("Normal")), tiling);

  if (from.color) {
    graph.connect(over_plain(o, blended_color(o, sides, images.of(std::size_t(*from.color))), surface.get_base_color(), float(from.strength)), surface.input("Base Color"));
  }
  if (from.roughness) {
    const Value pictures = blended_value(o, sides, images.of(std::size_t(*from.roughness)));
    o.connect(from.strength >= 1.0 ? pictures : o.add(o.mul(pictures, from.strength), double(surface.get_roughness()) * (1.0 - from.strength)), surface.input("Roughness"));
  }
  if (from.height && from.relief > 0.0) {
    ccl::BumpNode *bump = graph.create_node<ccl::BumpNode>();
    bump->set_strength(1.0f);
    bump->set_distance(float(from.relief * scale));
    o.connect(blended_value(o, sides, images.of(std::size_t(*from.height))), bump->input("Height"));
    graph.connect(bump->output("Normal"), surface.input("Normal"));
  }
}

}  // namespace halfcube::render
