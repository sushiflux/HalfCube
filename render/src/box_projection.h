// Pictures on a surface as nodes of Cycles. How they lie on a body is the formula of app/src/materials/box-projection.ts, which the 3D view draws with; a change
// there has to be made here too (tests/unit/render/render-textures.test.ts compares the two).
#pragma once

#include "render/scene.hpp"

#include "scene/image.h"
#include "scene/shader_graph.h"
#include "scene/shader_nodes.h"

#include <vector>

namespace halfcube::render {

// The images of a scene, each handed to Cycles once. The pixels stay in the scene, which has to live as long as Cycles loads them.
class Images {
 public:
  Images(ccl::ImageManager &manager, const std::vector<hc::render::Texture> &textures) : manager_(manager), textures_(textures), handles_(textures.size()) {}

  const ccl::ImageHandle &of(std::size_t index);

 private:
  ccl::ImageManager &manager_;
  const std::vector<hc::render::Texture> &textures_;
  std::vector<ccl::ImageHandle> handles_;
};

// Connects what the pictures say to the inputs of the surface, whose colour and roughness are set already. `scale`: units of the scene per metre.
void texture_surface(ccl::ShaderGraph &graph, ccl::PrincipledBsdfNode &surface, const hc::render::RenderSurface &from, const hc::render::RenderVec3 &origin, double scale, Images &images);

}  // namespace halfcube::render
