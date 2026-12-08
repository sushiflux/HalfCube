// Bodies and calls for the kernel side of the thicken step (thicken_border_test.cpp, thicken_limits_test.cpp): a shape with names on all its
// parts, its faces found by place, and the step's own checks on the result.
#pragma once

#include "features/body_operation.hpp"
#include "features/thicken_ops.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"

#include <TopExp.hxx>
#include <doctest/doctest.h>

#include <string>
#include <vector>

namespace hc::testing::thickening {

using ShapeMap = model::detail::ShapeMap;

inline model::BodyShape namedAll(const TopoDS_Shape& shape) {
    model::BodyShape b;
    b.shape = shape;
    b.history.step = "f1";
    ShapeMap faces, edges, vertices;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    TopExp::MapShapes(shape, TopAbs_VERTEX, vertices);
    for (int i = 1; i <= faces.Extent(); ++i) b.faces.push_back({"f1:f" + std::to_string(i), faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) b.edges.push_back({"f1:e" + std::to_string(i), edges(i)});
    for (int i = 1; i <= vertices.Extent(); ++i) b.vertices.push_back({"f1:v" + std::to_string(i), vertices(i)});
    return b;
}

struct Made {
    features::thicken::Outcome outcome;
    bool ok = false;  // a solid that passed the checks of the step
    double volume = 0.0;
};
inline Made thicken(const model::BodyShape& body, const std::vector<const model::Named*>& faces, const std::string& side, double t) {
    for (const model::Named* f : faces) REQUIRE(f);
    Made m;
    features::thicken::Params p;
    p.step = "f5";
    p.bodyId = "b1";
    p.thickness = t;
    p.side = side;
    m.outcome = features::thicken::thickenFaces(body, faces, p, "Thicken f5");
    if (m.outcome.tool) {
        m.ok = features::checkTool(*m.outcome.tool, m.outcome.expect, "Thicken f5").ok();
        m.volume = kernel::inspectShape(m.outcome.tool->shape).volume;
    }
    return m;
}
inline void checkRefused(const Made& m) {
    CHECK_FALSE(m.outcome.tool);
    REQUIRE(m.outcome.problem);
    CHECK(m.outcome.problem->code == "thicken_failed");
}

} // namespace hc::testing::thickening
