#include "surroundings.h"

#include "scene/background.h"
#include "scene/image.h"
#include "scene/image_loader.h"
#include "scene/light.h"
#include "scene/object.h"
#include "scene/shader.h"
#include "scene/shader_graph.h"
#include "scene/shader_nodes.h"
#include "util/image_metadata.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <numbers>

namespace halfcube::render {
namespace {

namespace msg = hc::render;

// Pixels that are in memory already, as light. Cycles never opens a file for them.
class LightLoader : public ccl::ImageLoader {
 public:
  explicit LightLoader(const msg::Surroundings &from) : from_(from) {}

  bool load_metadata(ccl::ImageMetaData &metadata, const ccl::ImageLoaderParams & /*params*/, ccl::Progress & /*progress*/) override
  {
    metadata.width = std::int64_t(from_.width);
    metadata.height = std::int64_t(from_.height);
    metadata.channels = 4;
    metadata.type = ccl::IMAGE_DATA_TYPE_FLOAT4;
    return true;
  }
  bool load_pixels(const ccl::ImageMetaData & /*metadata*/, void *pixels) override
  {
    std::array<float, 256> scale{};
    for (int e = 1; e < 256; ++e) {
      scale[std::size_t(e)] = std::ldexp(1.0f, e - 136);
    }
    float *to = static_cast<float *>(pixels);
    // Cycles has the lowest row first.
    for (std::size_t y = from_.height; y-- > 0;) {
      const std::uint8_t *in = &from_.pixels[y * from_.width * 4];
      for (std::size_t x = 0; x < from_.width; ++x, in += 4, to += 4) {
        const float by = scale[in[3]];
        to[0] = float(in[0]) * by;
        to[1] = float(in[1]) * by;
        to[2] = float(in[2]) * by;
        to[3] = 1.0f;
      }
    }
    return true;
  }
  ccl::string name() const override
  {
    return "surroundings";
  }
  // Only then is it read twice, for another interpolation.
  bool equals(const ccl::ImageLoader &other) const override
  {
    const auto *same = dynamic_cast<const LightLoader *>(&other);
    return same && &same->from_ == &from_;
  }

 private:
  const msg::Surroundings &from_;
};

ccl::VectorMathNode *vector_math(ccl::ShaderGraph &graph, ccl::NodeVectorMathType type)
{
  ccl::VectorMathNode *node = graph.create_node<ccl::VectorMathNode>();
  node->set_math_type(type);
  return node;
}

// forward + right * x + up * y, where x and y run from -1 to 1 over what is calculated.
ccl::ShaderOutput *direction_in(ccl::ShaderGraph &graph, const Window &window)
{
  ccl::TextureCoordinateNode *place = graph.create_node<ccl::TextureCoordinateNode>();
  ccl::SeparateXYZNode *parts = graph.create_node<ccl::SeparateXYZNode>();
  graph.connect(place->output("Window"), parts->input("Vector"));
  // Window runs from 0 to 1.
  ccl::ShaderOutput *sum = nullptr;
  for (const auto &[part, along] : {std::pair{"X", window.right}, std::pair{"Y", window.up}}) {
    ccl::CombineXYZNode *all = graph.create_node<ccl::CombineXYZNode>();
    for (const char *axis : {"X", "Y", "Z"}) {
      graph.connect(parts->output(part), all->input(axis));
    }
    ccl::VectorMathNode *way = vector_math(graph, ccl::NODE_VECTOR_MATH_MULTIPLY_ADD);
    graph.connect(all->output("Vector"), way->input("Vector1"));
    way->set_vector2(along * 2.0f);
    if (sum) {
      ccl::VectorMathNode *both = vector_math(graph, ccl::NODE_VECTOR_MATH_ADD);
      way->set_vector3(-along);
      graph.connect(way->output("Vector"), both->input("Vector1"));
      graph.connect(sum, both->input("Vector2"));
      sum = both->output("Vector");
    }
    else {
      way->set_vector3(window.forward - along);
      sum = way->output("Vector");
    }
  }
  return sum;
}

// How bright places are aimed at: Cycles makes a table of the picture with one value for each of its cells and takes that for all of the cell. Between two pixels the
// light runs from one to the other. Where a cell reaches into that at the rim of a sun, but its middle does not, a ray that comes there by chance brings light the
// table knows nothing of: a white dot, or a black one in a shadow, and more of them the longer it is calculated.
//
// So the cells lie on the pixels and there are at least two for each pixel: every cell in which the light changes has its share then. For a wide picture that would
// take gigabytes; there it is one cell for a pixel, and rays that are not seen directly get the light of the pixel they hit.
struct Aim {
  int cells;     // in the width
  bool stepped;  // light without a run between the pixels
};
constexpr int kMostCells = 4096;

Aim aim_for(const msg::Surroundings &from)
{
  const int width = int(from.width);
  if (width * 2 > kMostCells) {
    return {width, true};
  }
  // An even number of cells for each pixel, and not too few for a turn in small steps.
  const int each = std::max(2, 2048 / width / 2 * 2);
  return {width * each, false};
}

}  // namespace

void surround(ccl::Scene &out, const msg::Surroundings &from, const Window *window)
{
  ccl::ImageParams params;
  params.colorspace = ccl::u_colorspace_data;
  params.alpha_type = ccl::IMAGE_ALPHA_IGNORE;
  params.interpolation = ccl::INTERPOLATION_LINEAR;
  params.extension = ccl::EXTENSION_REPEAT;
  const ccl::ImageHandle smooth = out.image_manager->add_image(ccl::make_unique<LightLoader>(from), params);
  const Aim aim = aim_for(from);
  // Turned by whole cells.
  const double turn = std::round((-90.0 - from.rotation) / 360.0 * aim.cells) / aim.cells * 2.0 * std::numbers::pi;

  auto graph = ccl::make_unique<ccl::ShaderGraph>();
  const auto picture = [&](ccl::ShaderOutput *direction, const ccl::ImageHandle &image, const ccl::InterpolationType interpolation) {
    // Cycles has the middle of such a picture towards +X.
    ccl::VectorRotateNode *turned = graph->create_node<ccl::VectorRotateNode>();
    turned->set_rotate_type(ccl::NODE_VECTOR_ROTATE_TYPE_AXIS_Z);
    turned->set_angle(float(turn));
    graph->connect(direction, turned->input("Vector"));
    ccl::EnvironmentTextureNode *node = graph->create_node<ccl::EnvironmentTextureNode>();
    node->handle = image;
    node->set_colorspace(ccl::u_colorspace_data);
    node->set_alpha_type(ccl::IMAGE_ALPHA_IGNORE);
    node->set_interpolation(interpolation);
    node->set_projection(ccl::NODE_ENVIRONMENT_EQUIRECTANGULAR);
    graph->connect(turned->output("Vector"), node->input("Vector"));
    ccl::BackgroundNode *light = graph->create_node<ccl::BackgroundNode>();
    light->set_strength(float(from.strength));
    graph->connect(node->output("Color"), light->input("Color"));
    return light->output("Background");
  };
  ccl::TextureCoordinateNode *direction = graph->create_node<ccl::TextureCoordinateNode>();
  ccl::LightPathNode *path = graph->create_node<ccl::LightPathNode>();
  const auto choose = [&](const char *when, ccl::ShaderOutput *otherwise, ccl::ShaderOutput *then) {
    ccl::MixClosureNode *either = graph->create_node<ccl::MixClosureNode>();
    graph->connect(path->output(when), either->input("Fac"));
    graph->connect(otherwise, either->input("Closure1"));
    graph->connect(then, either->input("Closure2"));
    return either->output("Closure");
  };
  ccl::ShaderOutput *all = picture(direction->output("Generated"), smooth, ccl::INTERPOLATION_LINEAR);
  ccl::ShaderOutput *seen = window ? picture(direction_in(*graph, *window), smooth, ccl::INTERPOLATION_LINEAR) : all;
  if (aim.stepped) {
    params.interpolation = ccl::INTERPOLATION_CLOSEST;
    const ccl::ImageHandle steps = out.image_manager->add_image(ccl::make_unique<LightLoader>(from), params);
    // A mirror shows it as it is; nothing is aimed at for that.
    all = choose("Is Singular Ray", picture(direction->output("Generated"), steps, ccl::INTERPOLATION_CLOSEST), all);
  }
  if (seen != all) {
    all = choose("Is Camera Ray", all, seen);
  }
  graph->connect(all, graph->output()->input("Surface"));
  out.default_background->set_graph(std::move(graph));
  out.default_background->tag_update(&out);

  // Looks for the bright places of the picture on purpose: a sun of a few pixels is otherwise hit by one ray in a hundred thousand.
  ccl::BackgroundLight *light = out.create_node<ccl::BackgroundLight>();
  light->set_map_resolution(aim.cells);
  light->set_use_mis(true);
  ccl::array<ccl::Node *> shaders;
  shaders.push_back_slow(out.default_background);
  light->set_used_shaders(shaders);
  ccl::Object *object = out.create_node<ccl::Object>();
  object->set_tfm(ccl::transform_identity());
  // Without this its shadow on a shadow catcher is lost.
  object->set_is_shadow_catcher(true);
  object->set_geometry(light);
}

std::int64_t surroundings_memory(const msg::Surroundings &from)
{
  // Four numbers of four bytes for each pixel, and about as much as measured for each cell of the table while it is made.
  const Aim aim = aim_for(from);
  return std::int64_t(from.width * from.height) * (aim.stepped ? 32 : 16) + std::int64_t(aim.cells) * (aim.cells / 2) * 40;
}

}  // namespace halfcube::render
