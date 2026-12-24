#include "demo_scene.h"

#include "scene/background.h"
#include "scene/camera.h"
#include "scene/light.h"
#include "scene/mesh.h"
#include "scene/object.h"
#include "scene/shader.h"
#include "scene/shader_graph.h"
#include "scene/shader_nodes.h"

#include <cmath>
#include <functional>
#include <stdexcept>
#include <vector>

namespace halfcube::render {
namespace {

using ccl::float3;
using ccl::make_float3;

constexpr double kPi = 3.14159265358979323846;

// Triangles with one normal per corner point. Points at sharp edges exist once per side.
struct MeshData {
  std::vector<float3> points;
  std::vector<float3> normals;
  std::vector<int> corners;

  int add(float3 point, float3 normal)
  {
    points.push_back(point);
    normals.push_back(ccl::normalize(normal));
    return int(points.size()) - 1;
  }
  // Corners counter-clockwise seen from outside.
  void quad(int a, int b, int c, int d)
  {
    corners.insert(corners.end(), {a, b, c, a, c, d});
  }
  void flat_quad(float3 a, float3 b, float3 c, float3 d)
  {
    const float3 normal = ccl::cross(b - a, c - a);
    const int i = add(a, normal), j = add(b, normal), k = add(c, normal), l = add(d, normal);
    quad(i, j, k, l);
  }
};

struct ProfilePoint {
  double radius, z;
};

// Turns a profile (from bottom to top, outside on the right) around the Z axis. Corners of the profile stay sharp.
void revolve(MeshData &mesh, const std::vector<ProfilePoint> &profile, int segments)
{
  for (size_t i = 0; i + 1 < profile.size(); ++i) {
    const ProfilePoint a = profile[i], b = profile[i + 1];
    const double dr = b.radius - a.radius, dz = b.z - a.z;
    const int first = int(mesh.points.size());
    for (int s = 0; s <= segments; ++s) {
      const double angle = 2.0 * kPi * s / segments, c = std::cos(angle), n = std::sin(angle);
      const float3 normal = make_float3(float(dz * c), float(dz * n), float(-dr));
      mesh.add(make_float3(float(a.radius * c), float(a.radius * n), float(a.z)), normal);
      mesh.add(make_float3(float(b.radius * c), float(b.radius * n), float(b.z)), normal);
    }
    for (int s = 0; s < segments; ++s) {
      const int k = first + 2 * s;
      mesh.quad(k, k + 2, k + 3, k + 1);
    }
  }
}

// A ring between an inner and an outer outline, both given as radius over angle, from z0 to z1.
void ring(MeshData &mesh, const std::function<double(double)> &inner, const std::function<double(double)> &outer, double z0,
          double z1, int segments, int layers)
{
  const auto at = [](double radius, double angle, double z) {
    return make_float3(float(radius * std::cos(angle)), float(radius * std::sin(angle)), float(z));
  };
  for (int s = 0; s < segments; ++s) {
    const double a = 2.0 * kPi * s / segments, b = 2.0 * kPi * (s + 1) / segments;
    for (int l = 0; l < layers; ++l) {
      const double low = z0 + (z1 - z0) * l / layers, high = z0 + (z1 - z0) * (l + 1) / layers;
      mesh.flat_quad(at(outer(a), a, low), at(outer(b), b, low), at(outer(b), b, high), at(outer(a), a, high));
      mesh.flat_quad(at(inner(b), b, low), at(inner(a), a, low), at(inner(a), a, high), at(inner(b), b, high));
      const double t0 = double(l) / layers, t1 = double(l + 1) / layers;
      const auto between = [&](double angle, double t) { return inner(angle) + (outer(angle) - inner(angle)) * t; };
      mesh.flat_quad(at(between(a, t0), a, z1), at(between(a, t1), a, z1), at(between(b, t1), b, z1), at(between(b, t0), b, z1));
      mesh.flat_quad(at(between(b, t0), b, z0), at(between(b, t1), b, z0), at(between(a, t1), a, z0), at(between(a, t0), a, z0));
    }
  }
}

void box(MeshData &mesh, float3 lo, float3 hi)
{
  const float3 p[8] = {make_float3(lo.x, lo.y, lo.z), make_float3(hi.x, lo.y, lo.z), make_float3(hi.x, hi.y, lo.z),
                       make_float3(lo.x, hi.y, lo.z), make_float3(lo.x, lo.y, hi.z), make_float3(hi.x, lo.y, hi.z),
                       make_float3(hi.x, hi.y, hi.z), make_float3(lo.x, hi.y, hi.z)};
  mesh.flat_quad(p[0], p[3], p[2], p[1]);
  mesh.flat_quad(p[4], p[5], p[6], p[7]);
  mesh.flat_quad(p[0], p[1], p[5], p[4]);
  mesh.flat_quad(p[1], p[2], p[6], p[5]);
  mesh.flat_quad(p[2], p[3], p[7], p[6]);
  mesh.flat_quad(p[3], p[0], p[4], p[7]);
}

void sphere(MeshData &mesh, float3 centre, float radius, int segments)
{
  const int rings = segments / 2;
  const int first = int(mesh.points.size());
  for (int r = 0; r <= rings; ++r) {
    const double v = kPi * r / rings;
    for (int s = 0; s <= segments; ++s) {
      const double u = 2.0 * kPi * s / segments;
      const float3 n = make_float3(float(std::sin(v) * std::cos(u)), float(std::sin(v) * std::sin(u)), float(-std::cos(v)));
      mesh.add(centre + n * radius, n);
    }
  }
  for (int r = 0; r < rings; ++r) {
    for (int s = 0; s < segments; ++s) {
      const int k = first + r * (segments + 1) + s;
      mesh.quad(k, k + 1, k + segments + 2, k + segments + 1);
    }
  }
}

class Builder {
 public:
  explicit Builder(ccl::Scene &scene) : scene_(scene)
  {
    // The default light of Cycles has the strength 0; the strength of each light multiplies this one.
    auto graph = ccl::make_unique<ccl::ShaderGraph>();
    ccl::EmissionNode *emission = graph->create_node<ccl::EmissionNode>();
    emission->set_color(make_float3(1.0f, 1.0f, 1.0f));
    emission->set_strength(1.0f);
    graph->connect(emission->output("Emission"), graph->output()->input("Surface"));
    light_shader_ = scene_.create_node<ccl::Shader>();
    light_shader_->set_graph(std::move(graph));
    light_shader_->tag_update(&scene_);
  }

  ccl::Shader *material(float3 color, float metallic, float roughness)
  {
    auto graph = ccl::make_unique<ccl::ShaderGraph>();
    ccl::PrincipledBsdfNode *surface = graph->create_node<ccl::PrincipledBsdfNode>();
    surface->set_base_color(color);
    surface->set_metallic(metallic);
    surface->set_roughness(roughness);
    graph->connect(surface->output("BSDF"), graph->output()->input("Surface"));
    ccl::Shader *shader = scene_.create_node<ccl::Shader>();
    shader->set_graph(std::move(graph));
    shader->tag_update(&scene_);
    return shader;
  }

  ccl::Mesh *mesh(const MeshData &data, ccl::Shader *shader)
  {
    ccl::Mesh *mesh = scene_.create_node<ccl::Mesh>();
    ccl::array<ccl::Node *> shaders;
    shaders.push_back_slow(shader);
    mesh->set_used_shaders(shaders);

    const size_t triangles = data.corners.size() / 3;
    mesh->resize_mesh(int(data.points.size()), int(triangles));
    ccl::packed_float3 *points = mesh->get_position_for_write();
    for (size_t i = 0; i < data.points.size(); ++i) {
      points[i] = data.points[i];
    }
    std::copy(data.corners.begin(), data.corners.end(), mesh->get_triangles().data());
    std::fill_n(mesh->get_smooth().data(), triangles, true);
    std::fill_n(mesh->get_shader().data(), triangles, 0);
    mesh->tag_triangles_modified();
    mesh->tag_smooth_modified();
    mesh->tag_shader_modified();

    ccl::Attribute *attribute = mesh->attributes.add(ccl::ATTR_STD_VERTEX_NORMAL);
    ccl::packed_normal *normals = attribute->data_for_write<ccl::packed_normal>();
    for (size_t i = 0; i < data.normals.size(); ++i) {
      normals[i] = ccl::packed_normal(data.normals[i]);
    }
    return mesh;
  }

  // Several objects may share one mesh.
  ccl::Object *place(ccl::Mesh *mesh, const ccl::Transform &transform)
  {
    ccl::Object *object = scene_.create_node<ccl::Object>();
    object->set_geometry(mesh);
    object->set_tfm(transform);
    info.triangles += mesh->num_triangles();
    info.objects += 1;
    return object;
  }

  void area_light(float3 position, float3 target, float size, float watts)
  {
    ccl::AreaLight *light = scene_.create_node<ccl::AreaLight>();
    light->set_sizeu(size);
    light->set_sizev(size);
    light->set_strength(make_float3(watts, watts, watts));
    light->set_use_mis(true);
    ccl::array<ccl::Node *> shaders;
    shaders.push_back_slow(light_shader_);
    light->set_used_shaders(shaders);

    ccl::Object *object = scene_.create_node<ccl::Object>();
    // A light shines against its Z axis.
    object->set_tfm(look(position, target, -1.0f));
    object->set_visibility(ccl::PATH_RAY_VISIBILITY_ALL & ~ccl::PATH_RAY_VISIBILITY_CAMERA);
    // Without this the floor is compared with a floor that this light does not reach, and its shadow is lost.
    object->set_is_shadow_catcher(true);
    object->set_geometry(light);
  }

  void environment(float3 color)
  {
    auto graph = ccl::make_unique<ccl::ShaderGraph>();
    ccl::BackgroundNode *node = graph->create_node<ccl::BackgroundNode>();
    node->set_color(color);
    graph->connect(node->output("Background"), graph->output()->input("Surface"));
    scene_.default_background->set_graph(std::move(graph));
    scene_.default_background->tag_update(&scene_);
  }

  // Large plane at z that shows only the shadows on it.
  void shadow_floor(float z, float half)
  {
    MeshData data;
    data.flat_quad(make_float3(-half, -half, z), make_float3(half, -half, z), make_float3(half, half, z), make_float3(-half, half, z));
    place(mesh(data, material(make_float3(0.8f, 0.8f, 0.8f), 0.0f, 0.8f)), ccl::transform_identity())->set_is_shadow_catcher(true);
  }

  void camera(float3 position, float3 target, float vertical_degrees)
  {
    // The camera looks along its Z axis with Y up.
    scene_.camera->set_matrix(look(position, target, 1.0f));
    scene_.camera->set_camera_type(ccl::CAMERA_PERSPECTIVE);
    scene_.camera->set_fov(float(vertical_degrees * kPi / 180.0));
  }

  SceneInfo info;

 private:
  // Columns: right, up, direction to the target times sign, position.
  static ccl::Transform look(float3 position, float3 target, float sign)
  {
    const float3 forward = ccl::normalize(target - position);
    const float3 right = ccl::normalize(ccl::cross(forward, make_float3(0.0f, 0.0f, 1.0f)));
    const float3 up = ccl::cross(right, forward);
    const float3 z = forward * sign;
    return ccl::make_transform(right.x, up.x, z.x, position.x, right.y, up.y, z.y, position.y, right.z, up.z, z.z, position.z);
  }

  ccl::Scene &scene_;
  ccl::Shader *light_shader_ = nullptr;
};

void build_basic(Builder &builder)
{
  MeshData ball;
  sphere(ball, make_float3(0.0f, 0.0f, 0.5f), 0.5f, 192);
  builder.place(builder.mesh(ball, builder.material(make_float3(0.75f, 0.76f, 0.78f), 1.0f, 0.18f)),
                ccl::transform_translate(make_float3(-0.65f, 0.0f, 0.0f)));
  MeshData cube;
  box(cube, make_float3(-0.4f, -0.4f, 0.0f), make_float3(0.4f, 0.4f, 0.8f));
  builder.place(builder.mesh(cube, builder.material(make_float3(0.08f, 0.25f, 0.6f), 0.0f, 0.35f)),
                ccl::transform_translate(make_float3(0.6f, 0.15f, 0.0f)) * ccl::transform_rotate(0.5f, make_float3(0.0f, 0.0f, 1.0f)));
  builder.camera(make_float3(0.6f, -3.6f, 1.7f), make_float3(0.0f, 0.0f, 0.42f), 30.0f);
}

void build_part(Builder &builder)
{
  // Gear: 32 teeth with sloped flanks, a wide rim and a bore.
  constexpr int kTeeth = 32;
  const auto tooth = [](double angle) {
    const double phase = angle * kTeeth / (2.0 * kPi);
    const double x = std::abs(2.0 * (phase - std::floor(phase)) - 1.0);  // 1 between the teeth, 0 in the middle of one
    const double height = std::min(1.0, std::max(0.0, (0.68 - x) / 0.32));
    return 0.88 + 0.12 * height;
  };
  MeshData gear;
  ring(gear, [](double) { return 0.42; }, tooth, 0.12, 0.42, kTeeth * 64, 8);

  // Shaft with a flange, turned in one piece; the rounded edges are many short pieces.
  std::vector<ProfilePoint> profile = {{0.0, 0.0}};
  const auto corner = [&](double radius, double z, double r, double from, double to) {
    for (int i = 0; i <= 12; ++i) {
      const double angle = from + (to - from) * i / 12.0;
      profile.push_back({radius + r * std::cos(angle), z + r * std::sin(angle)});
    }
  };
  corner(0.66, 0.02, 0.02, -kPi / 2, 0.0);
  corner(0.66, 0.10, 0.02, 0.0, kPi / 2);
  profile.push_back({0.41, 0.12});
  profile.push_back({0.41, 0.44});
  corner(0.58, 0.45, 0.02, -kPi / 2, 0.0);
  corner(0.58, 0.51, 0.02, 0.0, kPi / 2);
  corner(0.29, 0.58, 0.05, kPi * 1.5, kPi);
  corner(0.21, 1.02, 0.03, 0.0, kPi / 2);
  profile.push_back({0.12, 1.05});
  profile.push_back({0.10, 1.03});
  profile.push_back({0.10, 0.70});
  profile.push_back({0.0, 0.66});
  MeshData shaft;
  revolve(shaft, profile, 384);

  // Hexagon screws on the upper flange, one mesh placed eight times.
  MeshData screw;
  const auto hexagon = [](double angle) {
    const double part = std::fmod(angle + kPi / 6.0, kPi / 3.0) - kPi / 6.0;
    return 0.052 / std::cos(part);
  };
  ring(screw, [](double) { return 0.0001; }, hexagon, 0.012, 0.055, 96, 4);
  revolve(screw, {{0.0, 0.0}, {0.062, 0.0}, {0.062, 0.012}, {0.0, 0.012}}, 96);

  builder.place(builder.mesh(gear, builder.material(make_float3(0.62f, 0.63f, 0.65f), 1.0f, 0.32f)), ccl::transform_identity());
  builder.place(builder.mesh(shaft, builder.material(make_float3(0.80f, 0.36f, 0.10f), 0.0f, 0.30f)), ccl::transform_identity());
  ccl::Mesh *screw_mesh = builder.mesh(screw, builder.material(make_float3(0.12f, 0.12f, 0.13f), 1.0f, 0.25f));
  for (int i = 0; i < 8; ++i) {
    const double angle = 2.0 * kPi * i / 8.0;
    builder.place(screw_mesh, ccl::transform_translate(make_float3(float(0.44 * std::cos(angle)), float(0.44 * std::sin(angle)), 0.53f)));
  }
  builder.camera(make_float3(1.9f, -3.7f, 2.7f), make_float3(0.0f, 0.0f, 0.36f), 28.0f);
}

}  // namespace

SceneInfo build_demo_scene(ccl::Scene &scene, const std::string &name)
{
  Builder builder(scene);
  if (name == "basic") {
    build_basic(builder);
  }
  else if (name == "part") {
    build_part(builder);
  }
  else {
    throw std::invalid_argument("unknown scene: " + name);
  }
  builder.shadow_floor(0.0f, 200.0f);
  builder.environment(make_float3(0.22f, 0.23f, 0.25f));
  const float3 target = make_float3(0.0f, 0.0f, 0.4f);
  builder.area_light(make_float3(-3.0f, -2.5f, 4.0f), target, 2.0f, 120.0f);
  builder.area_light(make_float3(3.5f, -1.5f, 2.5f), target, 2.5f, 45.0f);
  builder.area_light(make_float3(0.5f, 4.0f, 3.5f), target, 1.5f, 70.0f);
  return builder.info;
}

}  // namespace halfcube::render
