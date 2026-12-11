// Mesh bodies in the rebuild: how model.sync describes one, its volume and inertia, that no step takes one as if it had faces and edges,
// and how the analysing commands answer about one. The mesh step itself is replaced by a test kind that leaves a cube of triangles.
#include "features/naming_fixture.hpp"
#include "inspect/inspect_context.hpp"
#include "mesh/mesh_body.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <cstring>
#include <functional>
#include <memory>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

// A box a x b x c of twelve triangles with one corner at `at`.
mesh::TriangleMesh boxMesh(double a, double b, double c, const mesh::Point& at = {0, 0, 0}) {
    mesh::TriangleMesh m;
    for (int i = 0; i < 8; ++i) m.points.push_back({at[0] + (i & 1 ? a : 0.0), at[1] + (i & 2 ? b : 0.0), at[2] + (i & 4 ? c : 0.0)});
    m.triangles = {{0, 2, 1}, {1, 2, 3}, {4, 5, 6}, {5, 7, 6}, {0, 1, 4}, {1, 5, 4}, {2, 6, 3}, {3, 6, 7}, {0, 4, 2}, {2, 4, 6}, {1, 3, 5}, {3, 7, 5}};
    m.closed = true;
    return m;
}

// The type of the mesh step, but a cube of 10 mm with one corner at (200, 0, 0). With `plain` it makes a kernel box of the same size, so
// a test can change what the body is made of without changing the document.
class CubeKind final : public features::FeatureKind {
public:
    bool plain = false;

    const char* type() const override { return "meshImport"; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string&) const override {
        scan.create(features::as<protocol::MeshImportFeature>(f).body);
    }
    std::vector<std::string> needs(const protocol::Feature&, const features::StepContext&) const override { return {}; }
    features::StepKey key(const protocol::Feature& f, const features::StepContext&) const override {
        features::StepKey k;
        k.text = (plain ? "plain " : "cube ") + features::idOf(f);
        return k;
    }
    features::StepOutcome build(const protocol::Feature& f, const features::StepContext&, const features::Resolved*) const override {
        const auto& step = features::as<protocol::MeshImportFeature>(f);
        features::StepOutcome out;
        out.status.state = "ok";
        model::BodyShape shape;
        if (plain)
            shape = namedBox(step.id, gp_Pnt(200, 0, 0), gp_Pnt(210, 10, 10));
        else
            shape.mesh = std::make_shared<const mesh::TriangleMesh>(boxMesh(10, 10, 10, {200, 0, 0}));
        out.bodies.emplace_back(step.body, std::move(shape));
        return out;
    }
};

Json step(const std::string& id, const std::string& type, Json fields) {
    fields["id"] = id;
    fields["type"] = type;
    fields["name"] = id;
    fields["component"] = "root";
    return fields;
}

Json meshStep(const std::string& id, const std::string& body) {
    return step(id, "meshImport", {{"checksum", std::string(64, 'a')}, {"format", "stl"}, {"unit", "mm"}, {"placement", {{"x", mm(0)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", body}});
}

// b1 = the box of boxDocument (f1, f2), b3 = the cube of the mesh step f3, then the given steps and their bodies.
Json withCube(const Json& steps = Json::array(), const Json& bodies = Json::array()) {
    Json all = Json::array({meshStep("f3", "b3")});
    for (const Json& s : steps) all.push_back(s);
    Json listed = Json::array({body("b3", "f3")});
    for (const Json& b : bodies) listed.push_back(b);
    return boxDocument(all, listed);
}

const Json kXy{{"kind", "originPlane"}, {"plane", "xy"}};
const Json kCubeFace{{"body", "b3"}, {"face", "f3:mesh"}};
const Json kCubeEdge{{"body", "b3"}, {"edge", "f3:edge"}};
const Json kPoint{{"kind", "originPoint"}};

std::string codeOf(const std::function<void()>& f) {
    try {
        f();
    } catch (const EngineError& e) {
        return e.code();
    }
    return "";
}

} // namespace

TEST_CASE("mesh body: volume, centre and inertia of a closed mesh are exact, wherever it stands and whichever way it faces") {
    for (const mesh::Point& at : {mesh::Point{0, 0, 0}, mesh::Point{900, -700, 4000}}) {
        mesh::TriangleMesh m = boxMesh(60, 40, 20, at);
        for (const bool inwards : {false, true}) {
            if (inwards)
                for (mesh::Triangle& t : m.triangles) std::swap(t[1], t[2]);
            const auto mass = mesh::massOf(m);
            REQUIRE(mass);
            CHECK(mass->volume == doctest::Approx(48000.0).epsilon(1e-12));
            CHECK(mass->center[0] == doctest::Approx(at[0] + 30).epsilon(1e-12));
            CHECK(mass->center[1] == doctest::Approx(at[1] + 20).epsilon(1e-12));
            CHECK(mass->center[2] == doctest::Approx(at[2] + 10).epsilon(1e-12));
            CHECK(mass->inertia[0] == doctest::Approx(48000.0 * (1600 + 400) / 12).epsilon(1e-10));
            CHECK(mass->inertia[1] == doctest::Approx(48000.0 * (3600 + 400) / 12).epsilon(1e-10));
            CHECK(mass->inertia[2] == doctest::Approx(48000.0 * (3600 + 1600) / 12).epsilon(1e-10));
            for (std::size_t k = 3; k < 6; ++k) CHECK(std::abs(mass->inertia[k]) < 1e-5);
        }
        CHECK(mesh::areaOf(m) == doctest::Approx(2.0 * (2400 + 800 + 1200)));
    }
    // The products carry the signs of the tensor: a tetrahedron with its corners at the origin and 1 on each axis has the integral of
    // x y over it 1/120, about its centre 1/120 - 1/6 * 1/16 = -1/480.
    mesh::TriangleMesh tetrahedron;
    tetrahedron.points = {{0, 0, 0}, {1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    tetrahedron.triangles = {{0, 2, 1}, {0, 1, 3}, {0, 3, 2}, {1, 2, 3}};
    tetrahedron.closed = true;
    const auto mass = mesh::massOf(tetrahedron);
    REQUIRE(mass);
    CHECK(mass->volume == doctest::Approx(1.0 / 6));
    CHECK(mass->center[0] == doctest::Approx(0.25));
    CHECK(mass->inertia[3] == doctest::Approx(1.0 / 480));
    CHECK(mass->inertia[0] == doctest::Approx(2.0 * (1.0 / 60 - 1.0 / 96)));
    // An open mesh encloses nothing.
    tetrahedron.closed = false;
    CHECK_FALSE(mesh::massOf(tetrahedron));
    CHECK_FALSE(mesh::massOf(mesh::TriangleMesh{}));
}

TEST_CASE("mesh body: model.sync describes it with its kind, one face, its triangles and its volume") {
    const CubeKind cube;
    const ReplacedRegistry kinds{&cube};
    model::Model m(kinds.registry());
    const Reply r = syncModel(m, withCube(), 1);
    REQUIRE(stateOf(r, "f3") == "ok");
    const Json b = bodyResult(r, "b3");
    CHECK(b["kind"] == "mesh");
    CHECK(b["featureId"] == "f3");
    REQUIRE(b["faces"].size() == 1);
    CHECK(b["faces"][0]["name"] == "f3:mesh");
    CHECK(b["faces"][0]["surface"] == "other");
    CHECK_FALSE(b["faces"][0].contains("plane"));
    CHECK(b["faces"][0]["triangleCount"] == 12);
    CHECK(b["edges"].empty());
    CHECK(b["vertices"].empty());
    CHECK(b["volume"].get<double>() == doctest::Approx(1000.0));
    CHECK(b["area"].get<double>() == doctest::Approx(600.0));
    CHECK(b["mass"]["center"]["x"].get<double>() == doctest::Approx(205.0));
    CHECK(b["bbox"]["min"]["x"] == 200.0);
    CHECK(b["bbox"]["max"]["x"] == 210.0);
    CHECK(b["mesh"]["triangleCount"] == 12);
    CHECK(b["mesh"]["vertexCount"] == 36);
    CHECK(b["mesh"]["edgePointCount"] == 0);
    // The normal of every corner points out of the cube.
    const auto floats = [&](const char* name) {
        const Json& ref = b["mesh"][name];
        std::vector<float> v(ref["byteLength"].get<std::size_t>() / sizeof(float));
        std::memcpy(v.data(), r.payload.data() + ref["offset"].get<std::size_t>(), v.size() * sizeof(float));
        return v;
    };
    const std::vector<float> positions = floats("positions"), normals = floats("normals");
    REQUIRE(positions.size() == 108);
    REQUIRE(normals.size() == 108);
    for (std::size_t k = 0; k < 108; k += 3) {
        const double outward = (positions[k] - 205.0) * normals[k] + (positions[k + 1] - 5.0) * normals[k + 1] + (positions[k + 2] - 5.0) * normals[k + 2];
        CHECK(outward == doctest::Approx(5.0));
    }
    // The kernel body next to it is described as always, and the mesh comes from the cache the next time.
    CHECK_FALSE(bodyResult(r, "b1").contains("kind"));
    const Reply again = syncModel(m, withCube(), 2);
    CHECK(stepResult(again, "f3")["cached"] == true);
    CHECK(bodyResult(again, "b3")["meshKey"] == b["meshKey"]);
    CHECK(again.payload == r.payload);
}

TEST_CASE("mesh body: every step that works on a body refuses one by name and leaves everything as it was") {
    const CubeKind cube;
    const ReplacedRegistry kinds{&cube};
    const Json profile{{"sketch", "f1"}, {"region", "l1,l2,l3,l4"}};
    const Json newBody = Json::array({body("b9", "f9")});
    struct Case {
        const char* name;
        Json step;
        Json bodies;
    };
    const Case cases[] = {
        {"combine, as the tool", step("f9", "combine", {{"target", "b1"}, {"tools", {"b3"}}, {"operation", "join"}, {"keepTools", false}}), Json::array()},
        {"combine, as the target", step("f9", "combine", {{"target", "b3"}, {"tools", {"b1"}}, {"operation", "cut"}, {"keepTools", false}}), Json::array()},
        {"extrusion joined to it", profileExtrude("f9", "f1", "l1,l2,l3,l4", 20, "join", "b3"), Json::array()},
        {"extrusion of its face", faceExtrude("f9", "b3", "f3:mesh", 5, "join", "b3"), Json::array()},
        {"primitive cut from it",
         step("f9", "box", {{"plane", kXy}, {"center", {{"x", 205}, {"y", 5}}}, {"width", mm(4)}, {"depth", mm(4)}, {"height", mm(40)}, {"operation", "cut"}, {"body", "b3"}}),
         Json::array()},
        {"sketch on its face", faceSketchStep("f9", "b3", "f3:mesh", suffixed(rectangle(5, 5), "a")), Json::array()},
        {"hole", step("f9", "hole", {{"placement", {{"kind", "points"}, {"points", {kPoint}}}}, {"holeType", "simple"}, {"diameter", mm(5)}, {"throughAll", true}, {"body", "b3"}}),
         Json::array()},
        {"fillet", step("f9", "fillet", {{"sets", {{{"edges", {kCubeEdge}}, {"radius", mm(1)}}}}}), Json::array()},
        {"chamfer", step("f9", "chamfer", {{"sets", {{{"edges", {kCubeEdge}}, {"kind", "equal"}, {"distance", mm(1)}}}}}), Json::array()},
        {"shell", step("f9", "shell", {{"body", "b3"}, {"openFaces", Json::array()}, {"thickness", mm(1)}, {"side", "inside"}}), Json::array()},
        {"offset face", step("f9", "offsetFace", {{"faces", {kCubeFace}}, {"distance", mm(1)}, {"tool", "offsetFace"}}), Json::array()},
        {"split body", step("f9", "splitBody", {{"body", "b3"}, {"tools", {{{"kind", "plane"}, {"plane", kXy}}}}, {"extendTool", false}}), Json::array()},
        {"split body with it", step("f9", "splitBody", {{"body", "b1"}, {"tools", {{{"kind", "body"}, {"body", "b3"}}}}, {"extendTool", false}}), Json::array()},
        {"move", step("f9", "move", {{"objects", {"b3"}}, {"transform", {{"kind", "translate"}, {"vector", {{"x", mm(5)}, {"y", mm(0)}, {"z", mm(0)}}}}}, {"copy", false}}), Json::array()},
        {"scale", step("f9", "scale", {{"bodies", {"b3"}}, {"point", kPoint}, {"factor", {{"value", 2.0}}}}), Json::array()},
        {"mirror",
         step("f9", "mirror", {{"source", "bodies"}, {"objects", {"b3"}}, {"plane", {{"kind", "originPlane"}, {"plane", "yz"}}}, {"operation", "newBody"}, {"body", "b9"}}), newBody},
        {"thicken", step("f9", "thicken", {{"faces", {kCubeFace}}, {"thickness", mm(1)}, {"side", "outside"}, {"operation", "newBody"}, {"body", "b9"}}), newBody},
        {"construction plane on its face",
         step("f9", "constructionPlane", {{"visible", true}, {"definition", {{"kind", "offset"}, {"plane", {{"kind", "bodyFace"}, {"face", kCubeFace}}}, {"distance", mm(5)}}}}),
         Json::array()},
        {"remove", step("f9", "remove", {{"bodies", {"b3"}}}), Json::array()},
    };
    model::Model m(kinds.registry());
    std::int64_t revision = 0;
    const Reply before = syncModel(m, withCube(), ++revision);
    for (const Case& c : cases) {
        INFO(c.name);
        const Reply r = syncModel(m, withCube(Json::array({c.step}), c.bodies), ++revision);
        INFO(stepResult(r, "f9").dump());
        CHECK(stateOf(r, "f9") == "error");
        CHECK(problemOf(r, "f9") == "reference_unsuitable");
        if (problemOf(r, "f9") != "reference_unsuitable") continue;
        CHECK(stepResult(r, "f9")["problem"]["refs"] == Json::array({"b3"}));
        CHECK(stepResult(r, "f9")["problem"]["message"].get<std::string>().find("which is a mesh body") != std::string::npos);
        // Both bodies are exactly as they were.
        CHECK(r.header["bodies"].size() == 2);
        CHECK(bodyResult(r, "b1")["meshKey"] == bodyResult(before, "b1")["meshKey"]);
        CHECK(bodyResult(r, "b3")["meshKey"] == bodyResult(before, "b3")["meshKey"]);
        CHECK_FALSE(r.header.contains("endedBodies"));
    }
}

TEST_CASE("mesh body: a sketch that projects one is solved without it and says why") {
    const CubeKind cube;
    const ReplacedRegistry kinds{&cube};
    model::Model m(kinds.registry());
    Json sketch = sketchStep("f9", suffixed(rectangle(5, 5), "a"));
    sketch["projections"] = Json::array({{{"mode", "project"}, {"sources", {{{"kind", "body"}, {"body", "b3"}}}}, {"linked", true}}});
    const Reply r = syncModel(m, withCube(Json::array({sketch})), 1);
    INFO(stepResult(r, "f9").dump());
    CHECK(problemOf(r, "f9") == "reference_unsuitable");
    CHECK(stepResult(r, "f9")["problem"]["refs"] == Json::array({"b3"}));
}

TEST_CASE("mesh body: the refusal is never answered from the cache once the body is something else, and the other way round") {
    CubeKind cube;
    const ReplacedRegistry kinds{&cube};
    model::Model m(kinds.registry());
    const Json doc = withCube(Json::array({step("f9", "scale", {{"bodies", {"b3"}}, {"point", kPoint}, {"factor", {{"value", 2.0}}}})}));
    CHECK(problemOf(syncModel(m, doc, 1), "f9") == "reference_unsuitable");
    CHECK(stepResult(syncModel(m, doc, 2), "f9")["cached"] == true);
    cube.plain = true;
    const Reply solid = syncModel(m, doc, 3);
    CHECK(stateOf(solid, "f9") == "ok");
    CHECK(volumeOf(solid, "b3") == doctest::Approx(8000.0));
    CHECK_FALSE(bodyResult(solid, "b3").contains("kind"));
    cube.plain = false;
    const Reply back = syncModel(m, doc, 4);
    CHECK(problemOf(back, "f9") == "reference_unsuitable");
    CHECK(volumeOf(back, "b3") == doctest::Approx(1000.0));
}

TEST_CASE("mesh body: what the analysing commands find, and what they refuse") {
    const CubeKind cube;
    const ReplacedRegistry kinds{&cube};
    model::Model m(kinds.registry());
    const CancelCheck never = [] { return false; };
    (void)syncModel(m, withCube(), 7, Json{{"displayAccuracy", "fine"}});

    const inspect::InspectContext context = m.inspectContext("inspect.measure", never);
    CHECK(context.revision() == 7);
    CHECK(context.accuracy() == model::DisplayAccuracy::Fine);
    CHECK(context.what() == "Command \"inspect.measure\"");
    CHECK(context.bodies().size() == 2);
    CHECK(context.find("b9") == nullptr);
    const std::string solidId = "b1", meshId = "b3";
    const inspect::BuiltBody& solid = context.solid(solidId);
    const inspect::BuiltBody& triangles = context.meshBody(meshId);
    CHECK_FALSE(solid.isMesh());
    CHECK(triangles.isMesh());
    CHECK(solid.meshKey().size() == 16);
    CHECK(&context.body("b1") == &solid);
    CHECK(codeOf([&] { (void)context.body("b9"); }) == "unknown_body");
    CHECK(codeOf([&] { (void)context.solid("b9"); }) == "unknown_body");
    CHECK(codeOf([&] { (void)context.solid("b3"); }) == "unsuitable_body");
    CHECK(codeOf([&] { (void)context.meshBody("b1"); }) == "unsuitable_body");
    CHECK(codeOf([&] { context.stopIfCancelled(); }).empty());
    CHECK(codeOf([&] { m.inspectContext("inspect.measure", [] { return true; }).stopIfCancelled(); }) == "cancelled");

    // Parts by name; a mesh body has none.
    REQUIRE(context.face(solid, "f2:end"));
    CHECK(context.face(solid, "f2:end")->name == "f2:end");
    CHECK(context.edge(solid, "f2:end:l1") != nullptr);
    CHECK(context.vertex(solid, "f2:end:p3") != nullptr);
    CHECK(context.face(solid, "f2:gone") == nullptr);
    CHECK(context.face(triangles, "f3:mesh") == nullptr);
    std::vector<std::string> missing;
    CHECK(context.faces(solid, nullptr, missing).size() == 6);
    const std::vector<std::string> names{"f2:end", "f2:gone", "f2:start", "f2:end"};
    CHECK(context.faces(solid, &names, missing).size() == 2);
    CHECK(missing == std::vector<std::string>{"f2:gone"});

    // Curvature needs exact surfaces; a comb on an edge of a mesh body finds no edge.
    protocol::AnalysisSurfaceCurvatureCommand curvature;
    curvature.body = "b3";
    CHECK(codeOf([&] { (void)m.surfaceCurvature(curvature, never); }) == "unsuitable_body");
    curvature.body = "b9";
    CHECK(codeOf([&] { (void)m.surfaceCurvature(curvature, never); }) == "unknown_body");
    protocol::AnalysisEdgeCombCommand comb;
    protocol::BodyEdgeRef edge;
    edge.body = "b3";
    edge.edge = "f3:edge";
    comb.edges.push_back(edge);
    comb.teeth = 20;
    CHECK(m.edgeComb(comb, never).message.missing.size() == 1);
}

TEST_CASE("mesh body: the store keeps a mesh by the checksum of its file and how it was read") {
    mesh::MeshStore store;
    const auto m = std::make_shared<const mesh::TriangleMesh>(boxMesh(1, 1, 1));
    CHECK(store.find("aa", "stl") == nullptr);
    store.put("aa", "stl", m);
    CHECK(store.find("aa", "stl") == m);
    CHECK(store.find("aa", "obj") == nullptr);
    CHECK(store.size() == 1);
}
