#pragma once

// Calculates the scenes of the picture program (engine/src/render) with Cycles.

#include "render/renderer.hpp"

namespace halfcube::render {

class CyclesRenderer : public hc::render::Renderer {
 public:
  hc::render::ReadyMessage describe() override;
  void setScene(std::shared_ptr<const hc::render::Scene> scene) override;
  hc::render::Finished render(const hc::render::RenderMessage &job, const hc::render::View &view, hc::render::Progress &progress) override;

 private:
  std::shared_ptr<const hc::render::Scene> scene_;
  double radius_ = 1.0;  // half the diagonal of the box around the bodies, in metres
};

}  // namespace halfcube::render
