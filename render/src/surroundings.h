// A picture of everything around the scene as the background of Cycles: it lights the bodies, is mirrored in them and is seen behind them.
#pragma once

#include "render/scene.hpp"

#include "scene/scene.h"
#include "util/transform.h"

namespace halfcube::render {

// How an orthographic camera sees it: every point of such a picture looks into the same direction, so all of it would have one colour. It is seen as a perspective
// camera at that place would see it. up and right reach from the middle of what is calculated (the picture and the edge around it) to its border, where forward is 1 long.
struct Window {
  ccl::float3 forward, up, right;
};

// The pixels have to live as long as Cycles loads them.
void surround(ccl::Scene &out, const hc::render::Surroundings &from, const Window *window);

// What Cycles needs for such a picture besides the pixels as they came, in bytes: as numbers, and the table that finds its bright places.
std::int64_t surroundings_memory(const hc::render::Surroundings &from);

}  // namespace halfcube::render
