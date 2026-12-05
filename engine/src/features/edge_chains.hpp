// The tangent chains of a body's edges (protocol BodyEdge.chain): edges a fillet or chamfer of one of them rounds together,
// because they continue each other smoothly. The display mesh sends the chain number with each edge, so the app can show and
// pick the whole chain before the user rounds it. Lives here (src/features is compiled in as a whole) and
// is used by model/mesh.cpp.
#pragma once

#include "model/geometry.hpp"

#include <functional>
#include <vector>

namespace hc::features {

// The chain number of each edge of body.edges (same order): 0 for an edge in no chain of two or more, otherwise 1, 2, ... in
// the order the chains first appear in body.edges. The chains follow the contour walk of OCCT's fillet builder
// (ChFi3d_Builder::PerformElement, OCCT 8.0.2): two sharp edges (between faces that are not tangent) continue each other at a
// vertex where they are the only sharp edges and every other edge is smooth, unless the contour turns back there. The walk is
// done here with the builder's own tests (ChFi3d::IsTangentFaces and its tolerances) instead of BRepFilletAPI_MakeFillet::Add,
// which also builds the spine of every chain and costs about 3 ms per chain; edgeChainsOfBuilder is the reference the
// tests compare with. Only vertices where a chain can continue are looked at: a body without one (a box, a plain extrusion, a
// plate with holes) costs one tangency test per edge, most of them answered from the normals at one point. stop is called now
// and then and may throw (cancel).
std::vector<int> edgeChains(const model::BodyShape& body, const std::function<void()>& stop = {});

// The same numbers from the contours BRepFilletAPI_MakeFillet::Add(E) makes for every edge (nothing is built). Slow; only for
// the tests that check edgeChains against the kernel.
std::vector<int> edgeChainsOfBuilder(const model::BodyShape& body);

} // namespace hc::features
