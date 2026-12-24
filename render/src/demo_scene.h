#pragma once

#include "scene/scene.h"

#include <cstddef>
#include <string>

namespace halfcube::render {

struct SceneInfo {
  size_t triangles = 0;
  size_t objects = 0;
};

// Fills an empty scene with test content, a floor that only catches shadows, three area lights and a camera.
//   "basic"  a sphere and a box
//   "part"   a gear with a flanged shaft and eight screws, as a typical part (about 225,000 triangles)
// Throws std::invalid_argument for another name.
SceneInfo build_demo_scene(ccl::Scene &scene, const std::string &name);

}  // namespace halfcube::render
