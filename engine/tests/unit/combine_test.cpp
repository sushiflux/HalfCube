// combine(target, tool, op): join, cut and intersect of two named boxes, checked for volume, the names carried through
// the boolean (the piece rule #1, #2 by position, the target's name winning where faces become one), and the named
// problems of a combine that cannot give a body.
#include "features/combine_ops.hpp"
#include "model/geometry.hpp"

#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <GProp_GProps.hxx>
#include <TopExp.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <set>
#include <string>
#include <vector>

using namespace hc;

namespace {

using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;
using AncestorMap = NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>;

// A box from p0 to p1 with names after the side each face looks at: <step>:x0 (the face at the smallest x), x1, y0,
// y1, z0, z1; edges <step>:<face>|<face>, vertices <step>:<face>|<face>|<face> (face names sorted).
model::BodyShape namedBox(const std::string& step, gp_Pnt p0, gp_Pnt p1) {
    model::BodyShape b;
    b.shape = BRepPrimAPI_MakeBox(p0, p1).Solid();
    b.history.step = step;
    ShapeMap faces;
    TopExp::MapShapes(b.shape, TopAbs_FACE, faces);
    std::vector<std::string> faceNames;
    for (int i = 1; i <= faces.Extent(); ++i) {
        GProp_GProps g;
        BRepGProp::SurfaceProperties(faces(i), g);
        const gp_Pnt c = g.CentreOfMass();
        std::string side;
        if (std::abs(c.X() - p0.X()) < 1e-9) side = "x0";
        else if (std::abs(c.X() - p1.X()) < 1e-9) side = "x1";
        else if (std::abs(c.Y() - p0.Y()) < 1e-9) side = "y0";
        else if (std::abs(c.Y() - p1.Y()) < 1e-9) side = "y1";
        else if (std::abs(c.Z() - p0.Z()) < 1e-9) side = "z0";
        else side = "z1";
        faceNames.push_back(side);
        b.faces.push_back({step + ":" + side, faces(i)});
    }
    const auto around = [&](TopAbs_ShapeEnum kind, std::vector<model::Named>& out) {
        AncestorMap ancestors;
        TopExp::MapShapesAndAncestors(b.shape, kind, TopAbs_FACE, ancestors);
        for (int i = 1; i <= ancestors.Extent(); ++i) {
            std::set<std::string> sides;
            for (const TopoDS_Shape& f : ancestors(i)) sides.insert(faceNames[static_cast<std::size_t>(faces.FindIndex(f) - 1)]);
            std::string name;
            for (const std::string& s : sides) name += (name.empty() ? "" : "|") + s;
            out.push_back({step + ":" + name, ancestors.FindKey(i)});
        }
    };
    around(TopAbs_EDGE, b.edges);
    around(TopAbs_VERTEX, b.vertices);
    return b;
}

std::set<std::string> faceNames(const model::BodyShape& b) {
    std::set<std::string> s;
    for (const auto& n : b.faces) s.insert(n.name);
    return s;
}

double volume(const model::BodyShape& b) {
    GProp_GProps g;
    BRepGProp::VolumeProperties(b.shape, g);
    return g.Mass();
}

gp_Pnt centre(const model::BodyShape& b, const std::string& face) {
    for (const auto& n : b.faces)
        if (n.name == face) {
            GProp_GProps g;
            BRepGProp::SurfaceProperties(n.shape, g);
            return g.CentreOfMass();
        }
    FAIL("no face " << face);
    return {};
}

features::CombineParams params(const char* op) {
    features::CombineParams p;
    p.step = "t";
    p.targetId = "b1";
    p.label = std::string("Test ") + op;
    return p;
}

// Every face, edge and vertex carries exactly one name (also checked inside combine; here from the outside).
void checkNamed(const model::BodyShape& b) {
    for (const auto& [kind, list] : {std::pair{TopAbs_FACE, &b.faces}, std::pair{TopAbs_EDGE, &b.edges}, std::pair{TopAbs_VERTEX, &b.vertices}}) {
        ShapeMap all;
        TopExp::MapShapes(b.shape, kind, all);
        CHECK(static_cast<int>(list->size()) == all.Extent());
        std::set<std::string> unique;
        for (const auto& n : *list) unique.insert(n.name);
        CHECK(unique.size() == list->size());
    }
}

const model::BodyShape A = namedBox("a", {0, 0, 0}, {10, 10, 10});

} // namespace

TEST_CASE("combine: the protocol words of the operations") {
    CHECK(std::string(features::nameOf(features::CombineOp::Join)) == "join");
    CHECK(std::string(features::nameOf(features::CombineOp::Cut)) == "cut");
    CHECK(std::string(features::nameOf(features::CombineOp::Intersect)) == "intersect");
}

TEST_CASE("combine join: overlapping boxes become one box; faces on one plane are one face with the target's name") {
    const auto tool = namedBox("t", {5, 0, 0}, {15, 10, 10});
    const auto r = features::combine(A, tool, features::CombineOp::Join, params("join"));
    REQUIRE_MESSAGE(r.body, (r.problem ? r.problem->message : std::string()));
    CHECK_FALSE(r.problem);
    CHECK(volume(*r.body) == doctest::Approx(1500.0).epsilon(1e-9));
    CHECK(r.solids == 1);
    CHECK(r.check->valid);
    CHECK(r.check->faces == 6);
    CHECK(r.commonVolume == doctest::Approx(500.0).epsilon(1e-9));
    CHECK(faceNames(*r.body) == std::set<std::string>{"a:x0", "a:y0", "a:y1", "a:z0", "a:z1", "t:x1"});
    checkNamed(*r.body);
    // The inputs are not changed (non-destructive).
    CHECK(volume(A) == doctest::Approx(1000.0).epsilon(1e-12));
}

TEST_CASE("combine cut: the tool's face becomes the new wall and keeps the tool's name") {
    const auto tool = namedBox("t", {5, 0, 0}, {15, 10, 10});
    const auto r = features::combine(A, tool, features::CombineOp::Cut, params("cut"));
    REQUIRE_MESSAGE(r.body, (r.problem ? r.problem->message : std::string()));
    CHECK(volume(*r.body) == doctest::Approx(500.0).epsilon(1e-9));
    CHECK(r.solids == 1);
    CHECK_FALSE(r.unchanged);
    CHECK(faceNames(*r.body) == std::set<std::string>{"a:x0", "a:y0", "a:y1", "a:z0", "a:z1", "t:x0"});
    CHECK(centre(*r.body, "t:x0").X() == doctest::Approx(5.0));
    checkNamed(*r.body);
}

TEST_CASE("combine cut: a slab through the middle leaves two pieces in one body; cut faces get #1 and #2 by position") {
    const auto slab = namedBox("t", {4, -1, -1}, {6, 11, 11});
    const auto r = features::combine(A, slab, features::CombineOp::Cut, params("cut"));
    REQUIRE_MESSAGE(r.body, (r.problem ? r.problem->message : std::string()));
    CHECK(volume(*r.body) == doctest::Approx(800.0).epsilon(1e-9));
    CHECK(r.solids == 2);
    CHECK(r.check->solids == 2);
    CHECK(faceNames(*r.body) == std::set<std::string>{"a:x0", "a:x1", "t:x0", "t:x1", "a:y0#1", "a:y0#2", "a:y1#1", "a:y1#2", "a:z0#1", "a:z0#2", "a:z1#1",
                                                      "a:z1#2"});
    // #1 is the piece with the smaller x.
    for (const char* side : {"a:y0", "a:y1", "a:z0", "a:z1"}) {
        INFO(side);
        CHECK(centre(*r.body, std::string(side) + "#1").X() == doctest::Approx(2.0));
        CHECK(centre(*r.body, std::string(side) + "#2").X() == doctest::Approx(8.0));
    }
    checkNamed(*r.body);
}

TEST_CASE("combine cut: a tool beside the body removes nothing; the body comes back unchanged and says so") {
    const auto away = namedBox("t", {20, 0, 0}, {30, 10, 10});
    const auto r = features::combine(A, away, features::CombineOp::Cut, params("cut"));
    REQUIRE(r.body);
    CHECK(r.unchanged);
    CHECK(volume(*r.body) == doctest::Approx(1000.0).epsilon(1e-9));
    CHECK(faceNames(*r.body) == faceNames(A));
}

TEST_CASE("combine intersect: what both enclose, faces from both sides with their own names") {
    const auto tool = namedBox("t", {5, 0, 0}, {15, 10, 10});
    const auto r = features::combine(A, tool, features::CombineOp::Intersect, params("intersect"));
    REQUIRE_MESSAGE(r.body, (r.problem ? r.problem->message : std::string()));
    CHECK(volume(*r.body) == doctest::Approx(500.0).epsilon(1e-9));
    CHECK(r.commonVolume == doctest::Approx(500.0).epsilon(1e-9));
    CHECK(faceNames(*r.body) == std::set<std::string>{"t:x0", "a:x1", "a:y0", "a:y1", "a:z0", "a:z1"});
    CHECK(centre(*r.body, "t:x0").X() == doctest::Approx(5.0));
    CHECK(centre(*r.body, "a:x1").X() == doctest::Approx(10.0));
    checkNamed(*r.body);
}

TEST_CASE("combine: what cannot give a body is a named problem") {
    const auto away = namedBox("t", {20, 0, 0}, {30, 10, 10});
    const auto inside = namedBox("t", {2, 2, 2}, {8, 8, 8});

    const auto disjoint = features::combine(A, away, features::CombineOp::Join, params("join"));
    CHECK_FALSE(disjoint.body);
    REQUIRE(disjoint.problem);
    CHECK(disjoint.problem->code == "join_disjoint");
    CHECK(disjoint.problem->refs == std::vector<std::string>{"b1"});

    const auto nothing = features::combine(A, inside, features::CombineOp::Join, params("join"));
    CHECK_FALSE(nothing.body);
    REQUIRE(nothing.problem);
    CHECK(nothing.problem->code == "join_adds_nothing");

    const auto empty = features::combine(A, away, features::CombineOp::Intersect, params("intersect"));
    CHECK_FALSE(empty.body);
    REQUIRE(empty.problem);
    // An intersection with nothing in common has its own problem (it was result_implausible before).
    CHECK(empty.problem->code == "intersect_empty");
    CHECK(empty.problem->refs == std::vector<std::string>{"b1"});
    CHECK(empty.solids == 0);

    // Cutting the whole body away leaves nothing either.
    const auto all = namedBox("t", {-1, -1, -1}, {11, 11, 11});
    const auto gone = features::combine(A, all, features::CombineOp::Cut, params("cut"));
    CHECK_FALSE(gone.body);
    REQUIRE(gone.problem);
    CHECK(gone.problem->code == "result_implausible");
}
