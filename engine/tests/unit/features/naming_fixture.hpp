// Shared pieces of the naming regression tests of the step kinds (one <kind>_naming_test.cpp per kind) and of
// the tests of the shared seams (body_operation_test.cpp, geom_ref_test.cpp):
//
//   - namedBox: a body with every face, edge and vertex named, as a step kind hands it to applyBodyOperation or combine;
//   - registries in which test kinds replace built-in ones (a stub replaced by a small test kind);
//   - readers of a model.sync answer: the names of a body's parts, a step's state and problem, the plane of a face;
//   - the checks of the naming rules every kind must pass: a reference survives a change before it, it becomes
//     reference_lost (never a guess) when its part is gone, and it names the field it sits in.
#pragma once

#include "features/feature.hpp"
#include "model/geometry.hpp"
#include "timeline_support.hpp"

#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <GProp_GProps.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_List.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <initializer_list>
#include <set>
#include <string>
#include <string_view>
#include <vector>

namespace hc::testing::naming {

// A box from p0 to p1 with names after the side each face looks at: <step>:x0 (the face at the smallest x), x1, y0, y1, z0,
// z1; edges <step>:<face>|<face>, vertices <step>:<face>|<face>|<face> (the short side names sorted).
inline model::BodyShape namedBox(const std::string& step, gp_Pnt p0, gp_Pnt p1) {
    using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;
    using AncestorMap = NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>;
    model::BodyShape b;
    b.shape = BRepPrimAPI_MakeBox(p0, p1).Solid();
    b.history.step = step;
    ShapeMap faces;
    TopExp::MapShapes(b.shape, TopAbs_FACE, faces);
    std::vector<std::string> sides;
    for (int i = 1; i <= faces.Extent(); ++i) {
        GProp_GProps g;
        BRepGProp::SurfaceProperties(faces(i), g);
        const gp_Pnt c = g.CentreOfMass();
        std::string side = "z1";
        if (std::abs(c.X() - p0.X()) < 1e-9) side = "x0";
        else if (std::abs(c.X() - p1.X()) < 1e-9) side = "x1";
        else if (std::abs(c.Y() - p0.Y()) < 1e-9) side = "y0";
        else if (std::abs(c.Y() - p1.Y()) < 1e-9) side = "y1";
        else if (std::abs(c.Z() - p0.Z()) < 1e-9) side = "z0";
        sides.push_back(side);
        b.faces.push_back({step + ":" + side, faces(i)});
    }
    const auto around = [&](TopAbs_ShapeEnum kind, std::vector<model::Named>& out) {
        AncestorMap ancestors;
        TopExp::MapShapesAndAncestors(b.shape, kind, TopAbs_FACE, ancestors);
        for (int i = 1; i <= ancestors.Extent(); ++i) {
            std::set<std::string> touching;
            for (const TopoDS_Shape& f : ancestors(i)) touching.insert(sides[static_cast<std::size_t>(faces.FindIndex(f) - 1)]);
            std::string name;
            for (const std::string& s : touching) name += (name.empty() ? "" : "|") + s;
            out.push_back({step + ":" + name, ancestors.FindKey(i)});
        }
    };
    around(TopAbs_EDGE, b.edges);
    around(TopAbs_VERTEX, b.vertices);
    return b;
}

// A sketch of timeline_support.hpp (rectangle, disc) with every id and reference given a suffix, so a document can hold it
// more than once (ids are unique in the whole document). The fixed references (@origin, @axisU, @axisV) stay.
inline Json suffixed(Json sketch, const std::string& s) {
    const auto mark = [&](Json& v) {
        if (!v.get<std::string>().starts_with("@")) v = v.get<std::string>() + s;
    };
    for (const char* list : {"points", "lines", "circles", "constraints"})
        for (Json& e : sketch[list]) {
            mark(e["id"]);
            for (const char* field : {"p1", "p2", "center"})
                if (e.contains(field)) mark(e[field]);
            if (e.contains("refs"))
                for (Json& r : e["refs"]) mark(r);
        }
    return sketch;
}

// The built-in kinds with some of them replaced by test kinds (each replacement has the type of the kind it replaces).
class ReplacedRegistry {
public:
    explicit ReplacedRegistry(std::initializer_list<const features::FeatureKind*> replacements) {
        std::set<std::string> replaced;
        for (const features::FeatureKind* k : replacements) {
            registry_.add(*k);
            replaced.insert(k->type());
        }
        for (const features::FeatureKind* k : features::builtinRegistry().kinds())
            if (!replaced.count(k->type())) registry_.add(*k);
    }
    const features::Registry& registry() const { return registry_; }

private:
    features::Registry registry_;
};

// ------------------------------------------------------------------------------------------------ reading an answer

inline std::set<std::string> partNames(const Reply& r, std::string_view body, const char* list) {
    std::set<std::string> out;
    const Json& b = bodyResult(r, body);
    if (b.contains(list))
        for (const Json& e : b[list]) out.insert(e["name"].get<std::string>());
    return out;
}
inline std::set<std::string> faceNames(const Reply& r, std::string_view body) { return partNames(r, body, "faces"); }
inline std::set<std::string> edgeNames(const Reply& r, std::string_view body) { return partNames(r, body, "edges"); }
inline std::set<std::string> vertexNames(const Reply& r, std::string_view body) { return partNames(r, body, "vertices"); }

inline bool hasBody(const Reply& r, std::string_view body) {
    for (const Json& b : r.header["bodies"])
        if (b["bodyId"] == std::string(body)) return true;
    return false;
}

inline std::string stateOf(const Reply& r, std::string_view step) { return stepResult(r, step)["state"].get<std::string>(); }

// The problem code of a step, or "" when it has none.
inline std::string problemOf(const Reply& r, std::string_view step) {
    const Json& s = stepResult(r, step);
    return s.contains("problem") ? s["problem"]["code"].get<std::string>() : std::string();
}

inline double volumeOf(const Reply& r, std::string_view body) { return bodyResult(r, body)["volume"].get<double>(); }
inline std::string meshKeyOf(const Reply& r, std::string_view body) { return bodyResult(r, body)["meshKey"].get<std::string>(); }

// The plane of a planar face of a body in an answer (BodyFace.plane): a point and the outward normal.
struct FacePlane {
    gp_Pnt point;
    gp_Dir normal;
};
inline FacePlane facePlaneOf(const Reply& r, std::string_view body, std::string_view face) {
    for (const Json& f : bodyResult(r, body)["faces"])
        if (f["name"] == std::string(face)) {
            REQUIRE_MESSAGE(f.contains("plane"), "face " << face << " is not planar");
            const Json& p = f["plane"];
            return {gp_Pnt(p["point"]["x"].get<double>(), p["point"]["y"].get<double>(), p["point"]["z"].get<double>()),
                    gp_Dir(p["normal"]["x"].get<double>(), p["normal"]["y"].get<double>(), p["normal"]["z"].get<double>())};
        }
    FAIL("no face " << face << " on body " << body);
    return {};
}

// ------------------------------------------------------------------------------------------------ the naming rules

// Rule "survives": the step that holds the reference built.
inline void checkResolved(const Reply& r, std::string_view step) {
    INFO("step " << step << ": " << stepResult(r, step).dump());
    CHECK(stateOf(r, step) != "error");
}

// Rule "lost": the step fails with reference_lost (or reference_ambiguous), and the problem names the step and field the
// reference sits in, so the dialog can mark it; nothing is guessed in its place.
inline void checkLost(const Reply& r, std::string_view step, std::string_view field, const char* code = "reference_lost") {
    const Json& s = stepResult(r, step);
    INFO("step " << step << ": " << s.dump());
    CHECK(s["state"] == "error");
    REQUIRE(s.contains("problem"));
    CHECK(s["problem"]["code"] == code);
    REQUIRE(s["problem"].contains("reference"));
    CHECK(s["problem"]["reference"]["step"] == std::string(step));
    CHECK(s["problem"]["reference"]["field"] == std::string(field));
}

// Rule "byte-identical key": a body's mesh key in a fresh engine is the recorded one, and the cached answer keeps it.
inline void checkMeshKey(const Json& document, std::string_view body, std::string_view meshKey) {
    Client c;
    const Reply first = c.sync(document);
    CHECK(meshKeyOf(first, body) == std::string(meshKey));
    const Reply again = c.sync(document);
    CHECK(meshKeyOf(again, body) == std::string(meshKey));
    CHECK(again.payload == first.payload);
}

} // namespace hc::testing::naming
