// How far a body reaches along the three axes, from its exact edges and faces and without any gap or tolerance.
#pragma once

#include "mesh/mesh_data.hpp"

#include <TopoDS_Shape.hxx>
#include <gp_Trsf.hxx>

#include <array>
#include <functional>
#include <limits>

namespace hc::drawing {

struct Reach {
    std::array<double, 3> low{std::numeric_limits<double>::infinity(), std::numeric_limits<double>::infinity(), std::numeric_limits<double>::infinity()};
    std::array<double, 3> high{-std::numeric_limits<double>::infinity(), -std::numeric_limits<double>::infinity(), -std::numeric_limits<double>::infinity()};

    // Nothing was in it.
    bool empty() const { return low[0] > high[0]; }
    void add(double x, double y, double z);
    void add(const Reach& other);
    // The same body moved without a turn.
    Reach moved(double x, double y, double z) const;
};

// The reach of the faces and edges of a shape. `checkpoint` is called between two of them and may throw to stop (a cancel).
//
// A flat, cylindrical or conical face reaches no farther than its edges. A sphere and a torus have their own farthest points, which count where they lie on the face.
// Only a free-form edge or face has to be searched for its farthest point, which is slow, so that happens only where its control points lie outside what is
// reached already.
Reach reachOf(const TopoDS_Shape& shape, const std::function<void()>& checkpoint = {});

// The reach of a mesh body, which is that of its points.
Reach reachOf(const mesh::TriangleMesh& mesh, const gp_Trsf& place);

} // namespace hc::drawing
