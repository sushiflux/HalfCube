#include "cycles_renderer.h"

#include "box_projection.h"
#include "memory_need.h"
#include "render_job.h"
#include "surroundings.h"

#include "scene/background.h"
#include "scene/camera.h"
#include "scene/integrator.h"
#include "scene/light.h"
#include "scene/mesh.h"
#include "scene/object.h"
#include "scene/shader.h"
#include "scene/shader_graph.h"
#include "scene/shader_nodes.h"
#include "util/version.h"

#include <tbb/parallel_for.h>

#include <algorithm>
#include <array>
#include <cmath>
#include <intrin.h>
#include <limits>
#include <map>
#include <string>
#include <tuple>
#include <vector>

// The Windows headers behind Cycles' make macros of these names, which are fields of the camera.
#undef near
#undef far

namespace halfcube::render {
namespace {

namespace msg = hc::render;
using ccl::float3;
using ccl::make_float3;

constexpr const char *kProcessor = "cpu";
// Where the ground starts to fade into the background and where it is gone, in radii of the bodies around the middle of the scene.
constexpr float kFadeFrom = 2.6f, kFadeTo = 7.5f;
// An index of refraction that changes no direction one could see, but makes a ray begin anew at the surface, so that its way through a sheet is known.
constexpr float kStraight = 1.0001f;
// How far a body one can see through is drawn in, so that nothing lies in the same place as its surface; the radius of the scene is 1.
constexpr float kLoose = 2e-5f;
// How far the ground reaches when it only keeps the shadow.
constexpr float kShadowReach = 30.0f;

std::string processor_name()
{
  std::array<int, 12> text{};
  int most[4] = {};
  __cpuid(most, int(0x80000000));
  if (unsigned(most[0]) < 0x80000004U) {
    return "CPU";
  }
  for (int i = 0; i < 3; ++i) {
    __cpuid(text.data() + 4 * i, int(0x80000002U + unsigned(i)));
  }
  std::string name(reinterpret_cast<const char *>(text.data()), sizeof text);
  name.resize(std::min(name.find('\0'), name.size()));
  const size_t first = name.find_first_not_of(' '), last = name.find_last_not_of(' ');
  return first == std::string::npos ? "CPU" : name.substr(first, last - first + 1);
}

float3 vector(const msg::RenderVec3 &v)
{
  return make_float3(float(v.x), float(v.y), float(v.z));
}
float3 color(const msg::RenderColor &v)
{
  return make_float3(float(v.r), float(v.g), float(v.b));
}
float3 color(const msg::RenderRadiance &v)
{
  return make_float3(float(v.r), float(v.g), float(v.b));
}

ccl::Transform columns(float3 x, float3 y, float3 z, float3 at)
{
  return ccl::make_transform(x.x, y.x, z.x, at.x, x.y, y.y, z.y, at.y, x.z, y.z, z.z, at.z);
}

// Fills the scene of Cycles from the scene of the message. Everything is scaled so that the bodies have the radius 1: Cycles' tolerances are
// made for scenes of a few units, and a part of 5 mm must come out like one of 5 m. Light does not change with the scale.
class SceneBuilder {
 public:
  SceneBuilder(ccl::Scene &out, const msg::Scene &in, const msg::View &view, double radius, int seed, const RenderSettings &settings)
      : out_(out), in_(in), view_(view), scale_(1.0 / radius), seed_(seed), settings_(settings), images_(*out.image_manager, in.textures)
  {
  }

  void build()
  {
    integrator();
    if (in_.surroundings) {
      around();
    }
    else {
      sky();
    }
    lamps();
    bodies();
    // From below there is no ground in the way.
    if (view_.camera.eye.z > in_.ground.z) {
      ground();
    }
    camera();
  }

 private:
  float scaled(double metres) const
  {
    return float(metres * scale_);
  }
  float3 scaled(const msg::RenderVec3 &v) const
  {
    return make_float3(scaled(v.x), scaled(v.y), scaled(v.z));
  }

  void integrator()
  {
    ccl::Integrator &to = *out_.integrator;
    to.set_seed(seed_);
    to.set_max_bounce(12);
    to.set_max_diffuse_bounce(4);
    to.set_max_glossy_bounce(6);
    to.set_max_transmission_bounce(12);
    to.set_transparent_max_bounce(64);
    // Single very bright points that a picture never gets rid of otherwise.
    to.set_sample_clamp_indirect(10.0f);
    to.set_filter_glossy(1.0f);
  }

  ccl::Shader *shader(ccl::unique_ptr<ccl::ShaderGraph> graph)
  {
    ccl::Shader *made = out_.create_node<ccl::Shader>();
    made->set_graph(std::move(graph));
    made->tag_update(&out_);
    return made;
  }

  // What light finds that hits nothing; what the camera sees there is the background of the picture instead.
  void sky()
  {
    auto graph = ccl::make_unique<ccl::ShaderGraph>();
    const auto even = [&](const msg::RenderRadiance &light) {
      ccl::BackgroundNode *node = graph->create_node<ccl::BackgroundNode>();
      node->set_color(color(light));
      node->set_strength(1.0f);
      return node->output("Background");
    };
    const auto mix = [&](ccl::ShaderOutput *fac, ccl::ShaderOutput *zero, ccl::ShaderOutput *one) {
      ccl::MixClosureNode *node = graph->create_node<ccl::MixClosureNode>();
      graph->connect(fac, node->input("Fac"));
      graph->connect(zero, node->input("Closure1"));
      graph->connect(one, node->input("Closure2"));
      return node->output("Closure");
    };
    // The direction; its z is the sine of the height, and the mix holds it between 0 and 1.
    ccl::TextureCoordinateNode *direction = graph->create_node<ccl::TextureCoordinateNode>();
    ccl::SeparateXYZNode *parts = graph->create_node<ccl::SeparateXYZNode>();
    graph->connect(direction->output("Generated"), parts->input("Vector"));
    ccl::LightPathNode *path = graph->create_node<ccl::LightPathNode>();
    ccl::ShaderOutput *dome = mix(parts->output("Z"), even(in_.light.horizon), even(in_.light.zenith));
    graph->connect(mix(path->output("Is Camera Ray"), dome, even(in_.ground.background)), graph->output()->input("Surface"));
    out_.default_background->set_graph(std::move(graph));
    out_.default_background->tag_update(&out_);
  }

  void around()
  {
    const msg::RenderCamera &camera = view_.camera;
    if (camera.projection == "perspective") {
      surround(out_, *in_.surroundings, nullptr);
      return;
    }
    const float3 forward = vector(camera.forward), up = vector(camera.up);
    // To the edge of what is calculated, not of the picture.
    const float per_pixel = 2.0f * std::tan(float(camera.fovY) / 2.0f) / float(settings_.height);
    const float half_width = float(settings_.width) / 2.0f + float(settings_.margin()), half_height = float(settings_.height) / 2.0f + float(settings_.margin());
    const Window window{forward, up * (per_pixel * half_height), ccl::cross(forward, up) * (per_pixel * half_width)};
    surround(out_, *in_.surroundings, &window);
  }

  void lamps()
  {
    auto graph = ccl::make_unique<ccl::ShaderGraph>();
    ccl::EmissionNode *emission = graph->create_node<ccl::EmissionNode>();
    emission->set_color(ccl::one_float3());
    emission->set_strength(1.0f);
    graph->connect(emission->output("Emission"), graph->output()->input("Surface"));
    ccl::Shader *shining = shader(std::move(graph));

    for (const msg::RenderLamp &lamp : in_.light.lamps) {
      ccl::AreaLight *light = out_.create_node<ccl::AreaLight>();
      light->set_sizeu(scaled(lamp.width));
      light->set_sizev(scaled(lamp.height));
      // Without the division by the area the strength is pi times the radiance.
      light->set_normalize(false);
      light->set_strength(color(lamp.radiance) * M_PI_F);
      place(light, lamp, shining, ccl::PATH_RAY_VISIBILITY_ALL & ~ccl::PATH_RAY_VISIBILITY_CAMERA);
    }
    for (const msg::RenderOwnLamp &lamp : view_.lamps) {
      own_lamp(lamp, shining);
    }
  }

  // A lamp the user put into the scene. Its brightness is given whatever its size is, so Cycles divides by the area.
  void own_lamp(const msg::RenderOwnLamp &lamp, ccl::Shader *shining)
  {
    // How far the light of a spot fades towards the edge of its cone; the 3D view takes the same part (app/src/viewport/view-lights.ts).
    constexpr float kSpotFade = 0.35f;
    ccl::Light *light = nullptr;
    if (lamp.kind == "area") {
      ccl::AreaLight *area = out_.create_node<ccl::AreaLight>();
      area->set_sizeu(scaled(lamp.width));
      area->set_sizev(scaled(lamp.height));
      light = area;
    }
    else if (lamp.kind == "spot") {
      ccl::SpotLight *spot = out_.create_node<ccl::SpotLight>();
      spot->set_radius(scaled(lamp.width) / 2.0f);
      spot->set_angle(float(lamp.angle.value_or(1.0)));
      spot->set_smooth(kSpotFade);
      light = spot;
    }
    else {
      ccl::PointLight *ball = out_.create_node<ccl::PointLight>();
      ball->set_radius(scaled(lamp.width) / 2.0f);
      light = ball;
    }
    // Normalized, the strength of a rectangle is pi times radiance times area, that of a ball the power it gives off to all sides: 4 pi times its intensity.
    const double to = scale_ * scale_ * double(M_PI_F) * (lamp.kind == "area" ? 1.0 : 4.0);
    light->set_normalize(true);
    light->set_strength(make_float3(float(lamp.intensity.r * to), float(lamp.intensity.g * to), float(lamp.intensity.b * to)));
    place(light, lamp, shining, ccl::PATH_RAY_VISIBILITY_ALL & ~ccl::PATH_RAY_VISIBILITY_CAMERA & ~ccl::PATH_RAY_VISIBILITY_TRANSMIT);
  }

  template<class Lamp> void place(ccl::Light *light, const Lamp &lamp, ccl::Shader *shining, unsigned int visibility)
  {
    light->set_use_mis(true);
    ccl::array<ccl::Node *> shaders;
    shaders.push_back_slow(shining);
    light->set_used_shaders(shaders);

    ccl::Object *object = out_.create_node<ccl::Object>();
    const float3 right = vector(lamp.right), up = vector(lamp.up);
    // Cycles' lamps shine against their Z axis too.
    object->set_tfm(columns(right, up, ccl::cross(right, up), scaled(lamp.center)));
    object->set_visibility(visibility);
    // Without this the shadow this lamp throws on a shadow catcher is lost.
    object->set_is_shadow_catcher(true);
    object->set_geometry(light);
  }

  // `origin`: where the mesh lies in the coordinates of its body, which the pictures of the surface follow.
  ccl::Shader *surface(const msg::RenderLook &look, const msg::RenderVec3 &origin)
  {
    if (look.transmission > 0.5) {
      return glass(look);
    }
    auto graph = ccl::make_unique<ccl::ShaderGraph>();
    ccl::PrincipledBsdfNode *node = graph->create_node<ccl::PrincipledBsdfNode>();
    node->set_base_color(color(look.color));
    node->set_metallic(float(look.metalness));
    node->set_roughness(float(look.roughness));
    node->set_transmission_weight(float(look.transmission));
    node->set_ior(float(look.ior));
    node->set_alpha(float(look.opacity));
    if (look.fades.value_or(false)) {
      ccl::ObjectInfoNode *body = graph->create_node<ccl::ObjectInfoNode>();
      ccl::MathNode *there = graph->create_node<ccl::MathNode>();
      there->set_math_type(ccl::NODE_MATH_MULTIPLY);
      there->set_value2(float(look.opacity));
      graph->connect(body->output("Alpha"), there->input("Value1"));
      graph->connect(there->output("Value"), node->input("Alpha"));
    }
    if (look.surface) {
      texture_surface(*graph, *node, *look.surface, origin, scale_, images_);
    }
    if (look.coat) {
      node->set_coat_weight(float(look.coat->weight));
      node->set_coat_roughness(float(look.coat->roughness));
    }
    if (look.glow) {
      node->set_emission_color(color(*look.glow));
      node->set_emission_strength(1.0f);
      limit_seen_glow(*graph, *node, color(*look.glow));
    }
    graph->connect(node->output("BSDF"), graph->output()->input("Surface"));
    return shader(std::move(graph));
  }

  // A strong light would be white in the picture, whatever its colour. What the camera sees of the surface itself, straight or through glass, is therefore held at
  // kGlowSeen; everything the surface lights gets all of it.
  static void limit_seen_glow(ccl::ShaderGraph &graph, ccl::PrincipledBsdfNode &node, const float3 &glow)
  {
    constexpr float kGlowSeen = 1.5f;
    const float peak = std::max({glow.x, glow.y, glow.z});
    if (peak <= kGlowSeen) {
      return;
    }
    ccl::LightPathNode *path = graph.create_node<ccl::LightPathNode>();
    ccl::MathNode *seen = graph.create_node<ccl::MathNode>();
    seen->set_math_type(ccl::NODE_MATH_MAXIMUM);
    graph.connect(path->output("Is Camera Ray"), seen->input("Value1"));
    graph.connect(path->output("Is Transmission Ray"), seen->input("Value2"));
    // 1 for every other ray, less for those.
    ccl::MathNode *strength = graph.create_node<ccl::MathNode>();
    strength->set_math_type(ccl::NODE_MATH_MULTIPLY_ADD);
    graph.connect(seen->output("Value"), strength->input("Value1"));
    strength->set_value2(kGlowSeen / peak - 1.0f);
    strength->set_value3(1.0f);
    graph.connect(strength->output("Value"), node.input("Emission Strength"));
  }

  // Glass. What the camera sees through it or in it is bent and mirrored as it is, with one exception: at a narrow bend between two flat panes real glass shows
  // what lies behind it twice, which looks like a fault of the model, so such a body mirrors and takes its colour but bends nothing. (Frosted glass scatters, there
  // nothing is seen twice.) For light on its way to a surface everything behind a pane would be dark or full of noise: there every thin sheet lets it straight
  // through, less what it mirrors and takes away. A thick body, a ball or a block, keeps its shadow and the light it gathers. The colour bodies() gives an object
  // says which of these it is, see sheet_of().
  ccl::Shader *glass(const msg::RenderLook &look)
  {
    auto graph = ccl::make_unique<ccl::ShaderGraph>();
    const auto math = [&](ccl::NodeMathType type, float value2, float value3 = 0.0f) {
      ccl::MathNode *node = graph->create_node<ccl::MathNode>();
      node->set_math_type(type);
      node->set_value2(value2);
      node->set_value3(value3);
      return node;
    };
    const float roughness = float(look.roughness), ior = float(look.ior);
    const float depth = scaled(look.depth.value_or(0.0));
    // Never quite nothing: the thinnest pane of a deep red would be black in green and blue.
    const float3 tint = ccl::max(color(look.color), make_float3(0.002f));
    ccl::LightPathNode *path = graph->create_node<ccl::LightPathNode>();
    ccl::ObjectInfoNode *body = graph->create_node<ccl::ObjectInfoNode>();
    ccl::SeparateColorNode *sheet = graph->create_node<ccl::SeparateColorNode>();
    graph->connect(body->output("Color"), sheet->input("Color"));

    // What the camera sees: the way through is known where a ray meets the inside of the surface.
    ccl::GlassBsdfNode *thick = graph->create_node<ccl::GlassBsdfNode>();
    thick->set_roughness(roughness);
    thick->set_IOR(ior);
    ccl::RefractionBsdfNode *straight = graph->create_node<ccl::RefractionBsdfNode>();
    straight->set_roughness(0.0f);
    straight->set_IOR(kStraight);
    if (depth > 0.0f) {
      ccl::GeometryNode *here = graph->create_node<ccl::GeometryNode>();
      ccl::MathNode *way = math(ccl::NODE_MATH_MULTIPLY, 1.0f / depth), *inside = math(ccl::NODE_MATH_MULTIPLY, 0.0f);
      graph->connect(path->output("Ray Length"), way->input("Value1"));
      graph->connect(way->output("Value"), inside->input("Value1"));
      graph->connect(here->output("Backfacing"), inside->input("Value2"));
      ccl::GammaNode *taken = graph->create_node<ccl::GammaNode>();
      taken->set_color(tint);
      graph->connect(inside->output("Value"), taken->input("Gamma"));
      graph->connect(taken->output("Color"), thick->input("Color"));
      graph->connect(taken->output("Color"), straight->input("Color"));
    }
    else {
      thick->set_color(ccl::sqrt(tint));
      straight->set_color(ccl::sqrt(tint));
    }

    // What light on its way finds of a sheet: half of its thickness at each of its two sides.
    ccl::TransparentBsdfNode *through = graph->create_node<ccl::TransparentBsdfNode>();
    if (depth > 0.0f) {
      ccl::MathNode *half = math(ccl::NODE_MATH_MULTIPLY, 0.5f / depth);
      graph->connect(sheet->output("Red"), half->input("Value1"));
      ccl::GammaNode *taken = graph->create_node<ccl::GammaNode>();
      taken->set_color(tint);
      graph->connect(half->output("Value"), taken->input("Gamma"));
      graph->connect(taken->output("Color"), through->input("Color"));
    }
    else {
      through->set_color(ccl::sqrt(tint));
    }
    ccl::GlossyBsdfNode *mirrored = graph->create_node<ccl::GlossyBsdfNode>();
    mirrored->set_color(ccl::one_float3());
    mirrored->set_roughness(roughness);
    // Schlick's approximation; the Fresnel node would mirror everything at the inside of a slanted sheet, where the light really comes in bent.
    const float straight_on = ccl::sqr((ior - 1.0f) / (ior + 1.0f));
    ccl::LayerWeightNode *slant = graph->create_node<ccl::LayerWeightNode>();
    ccl::MathNode *fifth = math(ccl::NODE_MATH_POWER, 5.0f), *share = math(ccl::NODE_MATH_MULTIPLY_ADD, 1.0f - straight_on, straight_on);
    graph->connect(slant->output("Facing"), fifth->input("Value1"));
    graph->connect(fifth->output("Value"), share->input("Value1"));
    ccl::MixClosureNode *thin = graph->create_node<ccl::MixClosureNode>();
    graph->connect(share->output("Value"), thin->input("Fac"));
    graph->connect(through->output("BSDF"), thin->input("Closure1"));
    graph->connect(mirrored->output("BSDF"), thin->input("Closure2"));
    ccl::MixClosureNode *seen_sheet = graph->create_node<ccl::MixClosureNode>(), *seen = graph->create_node<ccl::MixClosureNode>();
    graph->connect(share->output("Value"), seen_sheet->input("Fac"));
    graph->connect(straight->output("BSDF"), seen_sheet->input("Closure1"));
    graph->connect(mirrored->output("BSDF"), seen_sheet->input("Closure2"));
    seen->set_fac(0.0f);
    if (roughness <= 0.0f) {
      graph->connect(sheet->output("Blue"), seen->input("Fac"));
    }
    graph->connect(thick->output("BSDF"), seen->input("Closure1"));
    graph->connect(seen_sheet->output("Closure"), seen->input("Closure2"));

    // Light on its way: shadow rays, and what a matt or a rough shiny surface sends out. A sharp mirror image is seen like by the camera, and a ray that
    // went into frosted glass has to come out of it the same way.
    ccl::MathNode *known = math(ccl::NODE_MATH_ADD, 0.0f), *blurred = math(ccl::NODE_MATH_SUBTRACT, 0.0f), *sent = math(ccl::NODE_MATH_ADD, 0.0f), *light = math(ccl::NODE_MATH_ADD, 0.0f);
    graph->connect(path->output("Is Glossy Ray"), blurred->input("Value1"));
    graph->connect(path->output("Is Singular Ray"), known->input("Value1"));
    graph->connect(path->output("Is Transmission Ray"), known->input("Value2"));
    graph->connect(known->output("Value"), blurred->input("Value2"));
    blurred->set_use_clamp(true);
    graph->connect(blurred->output("Value"), sent->input("Value1"));
    graph->connect(path->output("Is Diffuse Ray"), sent->input("Value2"));
    graph->connect(sent->output("Value"), light->input("Value1"));
    graph->connect(path->output("Is Shadow Ray"), light->input("Value2"));
    light->set_use_clamp(true);
    ccl::MathNode *as_sheet = math(ccl::NODE_MATH_MULTIPLY, 0.0f);
    graph->connect(light->output("Value"), as_sheet->input("Value1"));
    graph->connect(sheet->output("Green"), as_sheet->input("Value2"));
    ccl::MixClosureNode *all = graph->create_node<ccl::MixClosureNode>();
    graph->connect(as_sheet->output("Value"), all->input("Fac"));
    graph->connect(seen->output("Closure"), all->input("Closure1"));
    graph->connect(thin->output("Closure"), all->input("Closure2"));
    if (look.fades.value_or(false)) {
      ccl::TransparentBsdfNode *nothing = graph->create_node<ccl::TransparentBsdfNode>();
      nothing->set_color(ccl::one_float3());
      ccl::MixClosureNode *there = graph->create_node<ccl::MixClosureNode>();
      graph->connect(body->output("Alpha"), there->input("Fac"));
      graph->connect(nothing->output("BSDF"), there->input("Closure1"));
      graph->connect(all->output("Closure"), there->input("Closure2"));
      graph->connect(there->output("Closure"), graph->output()->input("Surface"));
    }
    else {
      graph->connect(all->output("Closure"), graph->output()->input("Surface"));
    }
    return shader(std::move(graph));
  }

  // What glass() wants to know of a body: how thick it is on average (scaled), how much of a thin sheet it is (0 to 1), and whether it is made of flat panes at
  // an angle to each other.
  float3 sheet_of(const msg::Mesh &from) const
  {
    double volume = 0.0, area = 0.0, flat = 0.0;
    std::array<double, 6> directions{};  // of the normals, weighted with the area: xx, yy, zz, xy, xz, yz
    std::array<double, 3> low{INFINITY, INFINITY, INFINITY}, high{-INFINITY, -INFINITY, -INFINITY};
    const auto point = [&](size_t i) { return std::array<double, 3>{from.positions[3 * i], from.positions[3 * i + 1], from.positions[3 * i + 2]}; };
    if (from.indices.empty()) {
      return ccl::zero_float3();
    }
    const auto origin = point(from.indices[0]);
    for (size_t i = 0; i + 2 < from.indices.size(); i += 3) {
      std::array<std::array<double, 3>, 3> p{point(from.indices[i]), point(from.indices[i + 1]), point(from.indices[i + 2])};
      for (auto &corner : p) {
        for (size_t k = 0; k < 3; ++k) {
          low[k] = std::min(low[k], corner[k]);
          high[k] = std::max(high[k], corner[k]);
          corner[k] -= origin[k];
        }
      }
      const auto cross = [](const auto &a, const auto &b) { return std::array<double, 3>{a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]}; };
      const std::array<double, 3> u{p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]}, v{p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]};
      const auto n = cross(u, v);
      const double twice = std::hypot(n[0], n[1], n[2]);
      if (!(twice > 0.0)) {
        continue;
      }
      area += twice / 2.0;
      const double weight = 1.0 / (2.0 * twice);
      const std::array<double, 6> part{n[0] * n[0], n[1] * n[1], n[2] * n[2], n[0] * n[1], n[0] * n[2], n[1] * n[2]};
      for (size_t k = 0; k < 6; ++k) {
        directions[k] += part[k] * weight;
      }
      flat += is_flat(from, i) ? twice / 2.0 : 0.0;
      const auto c = cross(p[1], p[2]);
      volume += (p[0][0] * c[0] + p[0][1] * c[1] + p[0][2] * c[2]) / 6.0;
    }
    const double size = std::hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]);
    if (!(area > 0.0) || !(size > 0.0)) {
      return ccl::zero_float3();
    }
    // Of a sheet the two sides are nearly all of its area. A ball or a cube comes to about 0.19 of its size, a pane or the wall of a bottle to less than 0.05.
    const double thickness = 2.0 * std::fabs(volume) / area;
    const double thin = std::clamp((0.15 - thickness / size) / 0.1, 0.0, 1.0);
    // How much of the area lies in the direction most of it has: of a single pane all but its narrow sides, of two at a right angle about half.
    std::array<double, 3> main{1.0, 0.7, 0.4};
    double most = 0.0;
    for (int step = 0; step < 40; ++step) {
      const auto &d = directions;
      const std::array<double, 3> next{d[0] * main[0] + d[3] * main[1] + d[4] * main[2], d[3] * main[0] + d[1] * main[1] + d[5] * main[2],
                                       d[4] * main[0] + d[5] * main[1] + d[2] * main[2]};
      const double length = std::hypot(next[0], next[1], next[2]);
      if (!(length > 0.0)) {
        break;
      }
      most = length / std::hypot(main[0], main[1], main[2]) / area;
      main = {next[0] / length, next[1] / length, next[2] / length};
    }
    // More than the narrow sides of one pane can have (they are at most 2.83 times its size around), and mostly flat: a bottle or a dome is curved all over, there one
    // expects to see the bending. Yes or no: something in between would show everything behind it twice.
    const bool panes = thin >= 0.5 && flat > 0.5 * area && (1.0 - most) * area > 1.5 * 2.83 * size * thickness;
    return make_float3(scaled(thickness), float(thin), panes ? 1.0f : 0.0f);
  }

  // Whether the triangle that begins at that index is a piece of a flat face: its corners have the same normal.
  static bool is_flat(const msg::Mesh &from, size_t first)
  {
    const auto normal = [&](size_t k) {
      const size_t i = 3 * size_t(from.indices[first + k]);
      return ccl::safe_normalize(make_float3(from.normals[i], from.normals[i + 1], from.normals[i + 2]));
    };
    const float3 a = normal(0);
    return ccl::dot(a, normal(1)) > 0.99999f && ccl::dot(a, normal(2)) > 0.99999f;
  }

  bool is_clear(const msg::Mesh &from) const
  {
    const auto clear = [&](std::uint32_t look) { return in_.looks[look].transmission > 0.0 || in_.looks[look].opacity < 1.0; };
    return from.triangleLooks.empty() ? clear(std::uint32_t(from.look)) : std::any_of(from.triangleLooks.begin(), from.triangleLooks.end(), clear);
  }

  // A body that touches glass shares a face with it: a print on a pane, a liquid in its bottle. Of two surfaces in one place a ray meets now this one and now that
  // one, which shows as stripes or as a black area. So the glass is drawn in by a hair. Where it is curved, both are cut into flat pieces that stand off the true
  // surface, each in its own way; there it goes in by as much as its own pieces stand off.
  static void draw_in(const msg::Mesh &from, float thickness, ccl::packed_float3 *at)
  {
    const size_t points = from.positions.size() / 3;
    const auto normal = [&](size_t i) { return ccl::safe_normalize(make_float3(from.normals[3 * i], from.normals[3 * i + 1], from.normals[3 * i + 2])); };
    // The points of all faces that meet in one corner move together, or the body would open at its edges.
    struct Corner {
      float depth = kLoose;
      std::vector<float3> normals;
    };
    std::map<std::array<float, 3>, Corner> corners;
    std::vector<Corner *> corner_of(points);
    for (size_t i = 0; i < points; ++i) {
      Corner &corner = corners[{from.positions[3 * i], from.positions[3 * i + 1], from.positions[3 * i + 2]}];
      corner_of[i] = &corner;
      const float3 n = normal(i);
      if (std::none_of(corner.normals.begin(), corner.normals.end(), [&](const float3 &known) { return ccl::dot(known, n) > 0.999f; })) {
        corner.normals.push_back(n);
      }
    }
    for (size_t i = 0; i < from.indices.size(); ++i) {
      const size_t a = from.indices[i], b = from.indices[i % 3 == 2 ? i - 2 : i + 1];
      // The height of an arc over its chord: length times angle by eight; a quarter more for the other body.
      const float stands_off = 1.25f * ccl::len(float3(at[b]) - float3(at[a])) * ccl::len(normal(b) - normal(a)) / 8.0f;
      corner_of[a]->depth = std::max(corner_of[a]->depth, stands_off);
      corner_of[b]->depth = std::max(corner_of[b]->depth, stands_off);
    }
    const float most = 0.1f * thickness;
    for (size_t i = 0; i < points; ++i) {
      const Corner &corner = *corner_of[i];
      const float depth = std::min(corner.depth, most);
      // The way that takes the corner in by the same depth from each of its faces.
      float3 way = ccl::zero_float3();
      for (int step = 0; step < 24; ++step) {
        for (const float3 &n : corner.normals) {
          way = way - n * (depth + ccl::dot(way, n));
        }
      }
      const float length = ccl::len(way);
      at[i] = float3(at[i]) + (length > 3.0f * depth ? way * (3.0f * depth / length) : way);
    }
  }

  // The shader of a look on a mesh. One with pictures knows where the mesh lies in its body, so it is made for each such place.
  ccl::Shader *look_on(std::uint32_t look, const msg::Mesh &mesh)
  {
    using Key = std::tuple<std::uint32_t, double, double, double>;
    const bool lies = in_.looks[look].surface.has_value();
    const Key key = lies ? Key{look, mesh.origin.x, mesh.origin.y, mesh.origin.z} : Key{look, 0.0, 0.0, 0.0};
    ccl::Shader *&made = looks_[key];
    if (!made) {
      made = surface(in_.looks[look], mesh.origin);
    }
    return made;
  }

  // The parts of a mesh are given as 32 bit numbers; Cycles counts in int, which the limits of the protocol stay below.
  ccl::Mesh *mesh(const msg::Mesh &from, float thickness)
  {
    ccl::Mesh *to = out_.create_node<ccl::Mesh>();
    const size_t points = from.positions.size() / 3, triangles = from.indices.size() / 3;
    to->resize_mesh(int(points), int(triangles));
    ccl::packed_float3 *at = to->get_position_for_write();
    for (size_t i = 0; i < points; ++i) {
      at[i] = make_float3(scaled(from.positions[3 * i]), scaled(from.positions[3 * i + 1]), scaled(from.positions[3 * i + 2]));
    }
    if (is_clear(from)) {
      draw_in(from, thickness, at);
    }
    std::transform(from.indices.begin(), from.indices.end(), to->get_triangles().data(), [](std::uint32_t i) { return int(i); });
    std::fill_n(to->get_smooth().data(), triangles, true);

    ccl::array<ccl::Node *> shaders;
    if (from.triangleLooks.empty()) {
      shaders.push_back_slow(look_on(from.look, from));
      std::fill_n(to->get_shader().data(), triangles, 0);
    }
    else {
      std::map<std::uint32_t, int> used;
      int *of = to->get_shader().data();
      for (size_t i = 0; i < triangles; ++i) {
        const auto [place, fresh] = used.try_emplace(from.triangleLooks[i], int(used.size()));
        if (fresh) {
          shaders.push_back_slow(look_on(place->first, from));
        }
        of[i] = place->second;
      }
    }
    to->set_used_shaders(shaders);
    to->tag_triangles_modified();
    to->tag_smooth_modified();
    to->tag_shader_modified();

    ccl::packed_normal *normals = to->attributes.add(ccl::ATTR_STD_VERTEX_NORMAL)->data_for_write<ccl::packed_normal>();
    for (size_t i = 0; i < points; ++i) {
      const float3 n = make_float3(from.normals[3 * i], from.normals[3 * i + 1], from.normals[3 * i + 2]);
      const float length = ccl::len(n);
      normals[i] = ccl::packed_normal(length > 0.0f ? n / length : make_float3(0.0f, 0.0f, 1.0f));
    }
    return to;
  }

  void bodies()
  {
    std::vector<ccl::Mesh *> meshes;
    std::vector<float3> sheets;
    for (const msg::Mesh &from : in_.meshes) {
      sheets.push_back(sheet_of(from));
      meshes.push_back(mesh(from, sheets.back().x));
    }
    for (const msg::RenderInstance &from : view_.instances) {
      const auto &m = from.matrix;
      ccl::Object *object = out_.create_node<ccl::Object>();
      object->set_geometry(meshes[size_t(from.mesh)]);
      object->set_color(sheets[size_t(from.mesh)]);
      object->set_alpha(float(from.opacity.value_or(1.0)));
      object->set_tfm(ccl::make_transform(float(m[0]), float(m[1]), float(m[2]), scaled(m[3]), float(m[4]), float(m[5]), float(m[6]),
                                          scaled(m[7]), float(m[8]), float(m[9]), float(m[10]), scaled(m[11])));
    }
  }

  void ground()
  {
    const msg::RenderGround &from = in_.ground;
    auto graph = ccl::make_unique<ccl::ShaderGraph>();
    ccl::PrincipledBsdfNode *node = graph->create_node<ccl::PrincipledBsdfNode>();
    node->set_base_color(color(from.color));
    node->set_roughness(float(from.roughness));
    if (from.mirror) {
      // Polished stone rather than plastic: beside its own brightness a light ground needs much more shine than a dark one to show the same mirror image.
      const float light = std::min(1.0f, float(std::max({from.color.r, from.color.g, from.color.b})) / 0.6f);
      node->set_ior(2.4f + 1.6f * light);
    }
    else {
      // Calm under the lamps, and nothing in it that could be taken for a mirror image.
      node->set_specular_ior_level(0.1f);
    }
    const bool only_shadow = from.transparent || in_.surroundings;
    if (!only_shadow) {
      ccl::GeometryNode *here = graph->create_node<ccl::GeometryNode>();
      ccl::VectorMathNode *flat = graph->create_node<ccl::VectorMathNode>();
      flat->set_math_type(ccl::NODE_VECTOR_MATH_MULTIPLY);
      flat->set_vector2(make_float3(1.0f, 1.0f, 0.0f));
      graph->connect(here->output("Position"), flat->input("Vector1"));
      ccl::VectorMathNode *distance = graph->create_node<ccl::VectorMathNode>();
      distance->set_math_type(ccl::NODE_VECTOR_MATH_LENGTH);
      graph->connect(flat->output("Vector"), distance->input("Vector1"));
      ccl::MapRangeNode *there = graph->create_node<ccl::MapRangeNode>();
      there->set_range_type(ccl::NODE_MAP_RANGE_SMOOTHSTEP);
      there->set_from_min(kFadeFrom);
      there->set_from_max(kFadeTo);
      there->set_to_min(1.0f);
      there->set_to_max(0.0f);
      there->set_clamp(true);
      graph->connect(distance->output("Value"), there->input("Value"));
      graph->connect(there->output("Result"), node->input("Alpha"));
    }
    graph->connect(node->output("BSDF"), graph->output()->input("Surface"));

    ccl::Mesh *plane = out_.create_node<ccl::Mesh>();
    ccl::array<ccl::Node *> shaders;
    shaders.push_back_slow(shader(std::move(graph)));
    plane->set_used_shaders(shaders);
    plane->resize_mesh(4, 2);
    const float reach = only_shadow ? kShadowReach : kFadeTo;
    // A hair below the bodies that stand on it, so that no face lies in the other.
    const float z = scaled(from.z) - 2e-4f;
    ccl::packed_float3 *points = plane->get_position_for_write();
    for (int i = 0; i < 4; ++i) {
      points[i] = make_float3(i == 1 || i == 2 ? reach : -reach, i >= 2 ? reach : -reach, z);
    }
    const int corners[] = {0, 1, 2, 0, 2, 3};
    std::copy(std::begin(corners), std::end(corners), plane->get_triangles().data());
    std::fill_n(plane->get_smooth().data(), 2, false);
    std::fill_n(plane->get_shader().data(), 2, 0);
    plane->tag_triangles_modified();
    plane->tag_smooth_modified();
    plane->tag_shader_modified();
    ccl::Object *object = out_.create_node<ccl::Object>();
    object->set_geometry(plane);
    object->set_tfm(ccl::transform_identity());
    object->set_is_shadow_catcher(only_shadow);
    if (in_.surroundings) {
      // The picture has a ground of its own, which lights the bodies from below and is mirrored in them.
      object->set_visibility(ccl::PATH_RAY_VISIBILITY_CAMERA);
    }
  }

  void camera()
  {
    const msg::RenderCamera &from = view_.camera;
    ccl::Camera &to = *out_.camera;
    const float3 forward = vector(from.forward), up = vector(from.up);
    to.set_matrix(columns(ccl::cross(forward, up), up, forward, scaled(from.eye)));
    const bool perspective = from.projection == "perspective";
    to.set_camera_type(perspective ? ccl::CAMERA_PERSPECTIVE : ccl::CAMERA_ORTHOGRAPHIC);
    to.set_fov(float(from.fovY));
    to.set_nearclip(perspective ? std::max(scaled(from.near), 1e-5f) : scaled(from.near));
    to.set_farclip(scaled(from.far));
    to.set_aperturesize(perspective ? scaled(from.aperture) : 0.0f);
    to.set_focaldistance(scaled(from.focus));
  }

  ccl::Scene &out_;
  const msg::Scene &in_;
  const msg::View &view_;
  const double scale_;
  const int seed_;
  const RenderSettings &settings_;
  Images images_;
  std::map<std::tuple<std::uint32_t, double, double, double>, ccl::Shader *> looks_;
};

// Bright light fades into white instead of being cut off, and dark tones keep some depth; colours stay what they are. This is the neutral
// curve for product pictures that the Khronos Group publishes ("PBR Neutral").
float3 toned(float3 c)
{
  constexpr float start = 0.8f - 0.04f, desaturation = 0.15f;
  const float low = std::min({c.x, c.y, c.z});
  c = c - make_float3(low < 0.08f ? low - 6.25f * low * low : 0.04f);
  const float peak = std::max({c.x, c.y, c.z});
  if (peak < start) {
    return c;
  }
  constexpr float d = 1.0f - start;
  const float pressed = 1.0f - d * d / (peak + d - start);
  c = c * (pressed / peak);
  const float g = 1.0f - 1.0f / (desaturation * (peak - pressed) + 1.0f);
  return c * (1.0f - g) + make_float3(pressed) * g;
}

std::uint8_t srgb_byte(float linear)
{
  const float v = std::clamp(linear, 0.0f, 1.0f);
  return std::uint8_t(std::lround(255.0f * (v <= 0.0031308f ? 12.92f * v : 1.055f * std::pow(v, 1.0f / 2.4f) - 0.055f)));
}

msg::Picture picture_of(const RenderImage &image)
{
  msg::Picture out;
  out.width = image.width;
  out.height = image.height;
  out.rgba.resize(image.rgba.size());
  tbb::parallel_for(0, image.height, [&](int y) {
    const size_t row = size_t(image.width) * 4, first = size_t(y) * row;
    for (size_t i = first; i < first + row; i += 4) {
      const float *in = &image.rgba[i];
      const float alpha = std::clamp(in[3], 0.0f, 1.0f);
      float3 c = ccl::zero_float3();
      if (alpha > 0.0f) {
        c = toned(ccl::max(make_float3(in[0], in[1], in[2]) / alpha, ccl::zero_float3()));
      }
      out.rgba[i] = srgb_byte(c.x);
      out.rgba[i + 1] = srgb_byte(c.y);
      out.rgba[i + 2] = srgb_byte(c.z);
      out.rgba[i + 3] = std::uint8_t(std::lround(255.0f * alpha));
    }
  });
  return out;
}

// Half the diagonal of the box around all bodies at their places.
double radius_of(const msg::Scene &scene)
{
  std::array<double, 3> low, high;
  low.fill(std::numeric_limits<double>::infinity());
  high.fill(-std::numeric_limits<double>::infinity());
  std::vector<std::array<float, 6>> boxes;
  for (const msg::Mesh &mesh : scene.meshes) {
    std::array<float, 6> box = {mesh.positions[0], mesh.positions[1], mesh.positions[2], mesh.positions[0], mesh.positions[1], mesh.positions[2]};
    for (size_t i = 0; i < mesh.positions.size(); ++i) {
      box[i % 3] = std::min(box[i % 3], mesh.positions[i]);
      box[i % 3 + 3] = std::max(box[i % 3 + 3], mesh.positions[i]);
    }
    boxes.push_back(box);
  }
  for (const msg::RenderInstance &at : scene.instances) {
    const std::array<float, 6> &box = boxes[size_t(at.mesh)];
    for (int corner = 0; corner < 8; ++corner) {
      const double p[3] = {box[corner & 1 ? 3 : 0], box[corner & 2 ? 4 : 1], box[corner & 4 ? 5 : 2]};
      for (size_t row = 0; row < 3; ++row) {
        const double v = at.matrix[4 * row] * p[0] + at.matrix[4 * row + 1] * p[1] + at.matrix[4 * row + 2] * p[2] + at.matrix[4 * row + 3];
        low[row] = std::min(low[row], v);
        high[row] = std::max(high[row], v);
      }
    }
  }
  return std::max(std::hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2.0, 1e-6);
}

}  // namespace

msg::ReadyMessage CyclesRenderer::describe()
{
  msg::ReadyMessage out;
  out.program = "cycles";
  out.version = CYCLES_VERSION_STRING;
  out.revision = HC_RENDER_REVISION;
  msg::RenderDevice device;
  device.id = kProcessor;
  device.kind = "cpu";
  device.name = processor_name();
  device.usable = true;
  out.devices.push_back(device);
  return out;
}

void CyclesRenderer::setScene(std::shared_ptr<const msg::Scene> scene)
{
  radius_ = scene->radius ? std::max(*scene->radius, 1e-6) : radius_of(*scene);
  scene_ = std::move(scene);
}

msg::Finished CyclesRenderer::render(const msg::RenderMessage &message, const msg::View &view, msg::Progress &progress)
{
  if (message.device && *message.device != kProcessor) {
    throw msg::RenderFailure("device_failed", "This device is not there.", *message.device);
  }
  MemoryNeed need;
  need.width = message.size.width;
  need.height = message.size.height;
  need.denoise = message.denoise;
  need.transparent = scene_->ground.transparent;
  for (const msg::Mesh &mesh : scene_->meshes) {
    need.triangles += std::int64_t(mesh.indices.size() / 3);
    need.vertices += std::int64_t(mesh.positions.size() / 3);
  }
  for (const msg::Texture &texture : scene_->textures) {
    need.texture_bytes += std::int64_t(texture.pixels.size());
  }
  if (scene_->surroundings) {
    need.surroundings_bytes = std::int64_t(scene_->surroundings->pixels.size()) + surroundings_memory(*scene_->surroundings);
  }
  if (const std::int64_t least = least_memory(need); !can_have_memory(least)) {
    throw msg::RenderFailure("out_of_memory", "There is not enough memory for a picture of this size.", "It needs at least " + std::to_string(least / 1048576) + " MB.");
  }
  progress.report("preparing", 0, 0.0);
  const msg::RenderCamera &camera = view.camera;
  RenderSettings settings;
  settings.width = int(message.size.width);
  settings.height = int(message.size.height);
  settings.samples = int(message.samples);
  settings.noise_limit = float(message.noiseThreshold);
  settings.denoise = message.denoise;
  settings.time_limit = message.seconds;
  settings.preview_interval = 0.001;  // when the next one is due is up to the shell
  settings.transparent = scene_->ground.transparent;
  settings.shadow_only = scene_->surroundings.has_value();
  settings.exposure = float(scene_->light.exposure);
  settings.half_height = camera.projection == "perspective" ? 1.0f : float(camera.height / 2.0 / radius_);

  RenderJob job(settings);
  SceneBuilder(job.scene(), *scene_, view, radius_, int(message.seed.value_or(0)), settings).build();

  job.on_progress([&](const RenderProgress &now) {
    const bool last = now.sample >= settings.samples;
    progress.report(now.sample <= 0 ? "preparing" : last && settings.denoise ? "denoising" : "rendering", now.sample, now.fraction);
  });
  job.on_preview_due([&] { return progress.previewDue(); });
  job.on_preview([&](const RenderImage &image) { progress.preview(std::max(1, job.samples_done()), picture_of(image)); });
  job.cancel_when([&] { return progress.cancelled(); });

  RenderResult result = job.run();
  if (result.outcome == RenderOutcome::Cancelled) {
    return {};
  }
  if (result.outcome == RenderOutcome::Failed) {
    if (result.error.find("memory") != std::string::npos) {
      throw msg::RenderFailure("out_of_memory", "There is not enough memory for a picture of this size.", result.error);
    }
    throw msg::RenderFailure("internal", "The picture could not be calculated.", result.error);
  }
  msg::Finished out;
  out.picture = picture_of(result.image);
  out.samples = std::max(1, result.samples);
  const bool late = settings.time_limit > 0.0 && result.render_seconds >= settings.time_limit * 0.98;
  out.end = result.samples >= settings.samples ? "samples" : late ? "time" : "noise";
  out.device = processor_name();
  return out;
}

}  // namespace halfcube::render
