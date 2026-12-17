#include "features/tolerance_keeper.hpp"

#include "model/shape_tools.hpp"

#include <BRep_Tool.hxx>
#include <TopExp.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Vertex.hxx>

#include <algorithm>

namespace hc::features {

namespace {

model::detail::ShapeMap partsOf(const TopoDS_Shape& shape) {
    model::detail::ShapeMap parts;
    for (const TopAbs_ShapeEnum kind : {TopAbs_VERTEX, TopAbs_EDGE, TopAbs_FACE}) TopExp::MapShapes(shape, kind, parts);
    return parts;
}

} // namespace

double largestTolerance(const TopoDS_Shape& shape) {
    const model::detail::ShapeMap parts = partsOf(shape);
    double most = 0.0;
    for (int i = 1; i <= parts.Extent(); ++i) {
        const TopoDS_Shape& s = parts(i);
        const TopAbs_ShapeEnum kind = s.ShapeType();
        most = std::max(most, kind == TopAbs_VERTEX ? BRep_Tool::Tolerance(TopoDS::Vertex(s)) : kind == TopAbs_EDGE ? BRep_Tool::Tolerance(TopoDS::Edge(s)) : BRep_Tool::Tolerance(TopoDS::Face(s)));
    }
    return most;
}

ToleranceKeeper::ToleranceKeeper(const TopoDS_Shape& shape) {
    const model::detail::ShapeMap parts = partsOf(shape);
    for (int i = 1; i <= parts.Extent(); ++i) {
        const occ::handle<TopoDS_TShape>& part = parts(i).TShape();
        if (const auto v = occ::down_cast<BRep_TVertex>(part); !v.IsNull()) vertices_.emplace_back(v, v->Tolerance());
        else if (const auto e = occ::down_cast<BRep_TEdge>(part); !e.IsNull()) edges_.emplace_back(e, e->Tolerance());
        else if (const auto f = occ::down_cast<BRep_TFace>(part); !f.IsNull()) faces_.emplace_back(f, f->Tolerance());
    }
}

ToleranceKeeper::~ToleranceKeeper() {
    if (!accepted_) restore();
}

void ToleranceKeeper::restore() const {
    const auto put = [](const auto& parts) {
        for (const auto& [part, tolerance] : parts)
            if (part->Tolerance() != tolerance) part->Tolerance(tolerance);
    };
    put(vertices_);
    put(edges_);
    put(faces_);
}

} // namespace hc::features
