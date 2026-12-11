// The steps that cut a body with a plane only to find lines (sketch projections with "intersect", a draft on both sides, a face split)
// read a body that earlier steps made and that stays in the cache. A plane that passes a corner within the tolerances the kernel adds up
// is the case in which the kernel's usual mode raises the tolerances of that body in place.
#include "features/draft_ops.hpp"
#include "features/sketch_project.hpp"
#include "features/split_ops.hpp"
#include "kernel/interrupt.hpp"
#include "shape_state.hpp"

#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

// A box 60 x 40 x 10 with its parts named in the order the kernel lists them.
model::BodyShape box() {
    model::BodyShape out;
    out.shape = BRepPrimAPI_MakeBox(60.0, 40.0, 10.0).Shape();
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faces, edges, vertices;
    TopExp::MapShapes(out.shape, TopAbs_FACE, faces);
    TopExp::MapShapes(out.shape, TopAbs_EDGE, edges);
    TopExp::MapShapes(out.shape, TopAbs_VERTEX, vertices);
    for (int i = 1; i <= faces.Extent(); ++i) out.faces.push_back({"s:F" + std::to_string(i), faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) out.edges.push_back({"s:E" + std::to_string(i), edges(i)});
    for (int i = 1; i <= vertices.Extent(); ++i) out.vertices.push_back({"s:V" + std::to_string(i), vertices(i)});
    return out;
}

bool same(const ShapeState& a, const ShapeState& b) { return a == b; }

constexpr double kHair = 1.5e-7;

} // namespace

TEST_CASE("sections leave bodies: the intersection of a sketch plane with a body") {
    const model::BodyShape body = box();
    const ShapeState before(body.shape);
    for (const double z : {10.0 + kHair, 10.0 - kHair, kHair, 5.0}) {
        CAPTURE(z);
        const model::Frame frame{{0, 0, z}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
        const features::SourcedCurves cut = features::sectionOf(body, body.shape, frame, {});
        CHECK_FALSE(cut.failure.has_value());
        CHECK(same(ShapeState(body.shape), before));
    }
}

TEST_CASE("sections leave bodies: the edges a plane cuts into the faces of a body") {
    const model::BodyShape body = box();
    const ShapeState before(body.shape);
    kernel::Interrupt interrupt({});
    std::size_t crossed = 0;
    for (const double z : {10.0 - kHair, kHair, 5.0}) {
        const TopoDS_Face plane = BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(0, 0, z), gp_Dir(0, 0, 1)), -100, 100, -100, 100).Face();
        for (const model::Named& f : body.faces) {
            const std::vector<TopoDS_Edge> edges = features::split::sectionEdges(TopoDS::Face(f.shape), plane, interrupt, "The cut");
            if (z == 5.0) crossed += edges.size();
        }
        CAPTURE(z);
        CHECK(same(ShapeState(body.shape), before));
    }
    CHECK(crossed == 4);
}

TEST_CASE("sections leave bodies: a draft on both sides of a neutral plane") {
    for (const double z : {kHair, 10.0 - kHair, 5.0}) {
        CAPTURE(z);
        const model::BodyShape body = box();
        const ShapeState before(body.shape);
        features::draft::Params p;
        p.step = "f9";
        p.what = "Draft f9";
        p.pull = gp_Dir(0, 0, 1);
        p.neutral = gp_Pln(gp_Pnt(0, 0, z), gp_Dir(0, 0, 1));
        p.angle = 3.0;
        p.angle2 = 2.0;
        const features::ModifyInput in{body, {{&body.faces[0]}}};
        (void)features::draft::draftFaces(in, p);
        CHECK(same(ShapeState(body.shape), before));
    }
}
