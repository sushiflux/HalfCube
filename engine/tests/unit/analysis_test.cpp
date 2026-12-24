// analysis.surfaceCurvature and analysis.edgeComb through the engine core, plus the guarantee that an analysis never
// touches the body or the triangulation its display mesh was made from.
#include "core/engine.hpp"
#include "model/analysis.hpp"
#include "model/geometry.hpp"

#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRep_Tool.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <cstring>
#include <numbers>
#include <string>
#include <string_view>
#include <vector>

using namespace hc;

namespace {

struct Reply {
    Json header;
    std::vector<std::uint8_t> payload;
};

class CaptureOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>* payload) override {
        replies.push_back({Json::parse(header), payload ? *payload : std::vector<std::uint8_t>{}});
    }
    std::vector<Reply> replies;
};

class Client {
public:
    Client() : engine_(out_, EngineOptions{}) {
        call(Json{{"type", "hello"}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}});
    }
    Reply call(Json msg) {
        msg["id"] = ++id_;
        engine_.receive(msg.dump(), {});
        while (engine_.runNext(false)) {
        }
        REQUIRE_FALSE(out_.replies.empty());
        Reply r = out_.replies.back();
        CHECK(r.header["replyTo"] == id_);
        return r;
    }
    Reply sync(const Json& document, const char* accuracy = nullptr) {
        Json msg{{"type", "model.sync"}, {"revision", ++revision_}, {"document", document}, {"purpose", "commit"}};
        if (accuracy) msg["displayAccuracy"] = accuracy;
        return call(msg);
    }
    Reply surface(const std::string& body, const std::vector<std::string>* faces, const char* accuracy = "fine") {
        Json msg{{"type", "analysis.surfaceCurvature"}, {"body", body}, {"accuracy", accuracy}};
        if (faces) msg["faces"] = *faces;
        return call(msg);
    }
    Reply comb(const Json& edges, int teeth) { return call(Json{{"type", "analysis.edgeComb"}, {"edges", edges}, {"teeth", teeth}}); }

private:
    CaptureOutput out_;
    Engine engine_;
    std::int64_t id_ = 0;
    std::int64_t revision_ = 0;
};

Json mm(double v) { return Json{{"value", v}, {"unit", "mm"}}; }
Json point(const std::string& id, double x, double y) { return Json{{"id", id}, {"x", x}, {"y", y}}; }
Json line(const std::string& id, const std::string& a, const std::string& b) { return Json{{"id", id}, {"p1", a}, {"p2", b}, {"construction", false}}; }
Json circle(const std::string& id, const std::string& center, double r) { return Json{{"id", id}, {"center", center}, {"radius", r}, {"construction", false}}; }
Json constraint(const std::string& id, const std::string& kind, std::vector<std::string> refs) { return Json{{"id", id}, {"kind", kind}, {"refs", refs}}; }
Json dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, Json value) {
    return Json{{"id", id}, {"kind", kind}, {"refs", refs}, {"value", value}, {"driving", true}, {"label", {{"x", 0.0}, {"y", 0.0}}}};
}

// A 20 x 20 mm plate with a hole of radius 2 at (10, 10), or (boss = true) a lone circle of radius 5 at the origin.
Json sketchOf(bool boss) {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    if (boss) {
        s["points"].push_back(point("pc", 0, 0));
        s["circles"].push_back(circle("c1", "pc", 5));
        s["constraints"].push_back(constraint("k1", "coincident", {"pc", "@origin"}));
        s["constraints"].push_back(dimension("d1", "radius", {"c1"}, mm(5)));
        return s;
    }
    s["points"] = Json::array({point("p1", 0, 0), point("p2", 20, 0), point("p3", 20, 20), point("p4", 0, 20), point("pc", 10, 10)});
    s["lines"] = Json::array({line("l1", "p1", "p2"), line("l2", "p2", "p3"), line("l3", "p3", "p4"), line("l4", "p4", "p1")});
    s["circles"].push_back(circle("c1", "pc", 2));
    for (const char* p : {"p1", "p2", "p3", "p4", "pc"}) s["constraints"].push_back(constraint(std::string("k") + p, "fix", {p}));
    return s;
}

Json document(bool boss) {
    return Json{{"format", protocol::kDocumentFormatPlain},
                {"documentId", "doc-analysis"},
                {"settings", {{"lengthUnit", "mm"}}},
                {"nextId", 100},
                {"parameters", Json::array()},
                {"components", Json::array({{{"id", "root"}, {"name", "Teil"}, {"bodies", Json::array({{{"id", "b1"}, {"name", "Körper1"}, {"createdBy", "f2"}, {"visible", true}}})}}})},
                {"timeline", Json::array({{{"id", "f1"},
                                           {"type", "sketch"},
                                           {"name", "Skizze1"},
                                           {"component", "root"},
                                           {"visible", true},
                                           {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                                           {"sketch", sketchOf(boss)}},
                                          {{"id", "f2"},
                                           {"type", "extrude"},
                                           {"name", "Extrusion1"},
                                           {"component", "root"},
                                           {"profile", {{"sketch", "f1"}, {"region", boss ? "c1" : "l1,l2,l3,l4|c1"}}},
                                           {"extent", "oneSide"},
                                           {"distance", mm(10)},
                                           {"operation", "newBody"},
                                           {"body", "b1"}}})}};
}

template <class T>
std::vector<T> buffer(const Reply& r, const Json& ref) {
    const auto offset = ref["offset"].get<std::size_t>();
    const auto length = ref["byteLength"].get<std::size_t>();
    REQUIRE(offset % protocol::kPayloadAlignment == 0);
    REQUIRE(offset + length <= r.payload.size());
    std::vector<T> v(length / sizeof(T));
    if (length) std::memcpy(v.data(), r.payload.data() + offset, length);
    return v;
}

// The argument is a view, not a const std::string&: a string literal at the call site then creates no temporary
// that the returned reference could be mistaken to point into.
const Json& faceNamed(const Json& faces, std::string_view name) {
    for (const Json& f : faces)
        if (f["name"] == std::string(name)) return f;
    FAIL("no face " << name);
    return faces;
}

// Checks k1 and k2 of every vertex of a face against fixed values; every normal is a unit vector and no value is NaN.
void checkFace(const Reply& r, const std::string& name, double k1, double k2) {
    const Json& f = faceNamed(r.header["faces"], name);
    const auto K1 = buffer<float>(r, r.header["mesh"]["k1"]);
    const auto K2 = buffer<float>(r, r.header["mesh"]["k2"]);
    const auto N = buffer<float>(r, r.header["mesh"]["normals"]);
    const auto start = f["vertexStart"].get<std::size_t>(), count = f["vertexCount"].get<std::size_t>();
    REQUIRE(count > 0);
    CHECK(f["estimatedVertices"] == 0);
    for (std::size_t i = start; i < start + count; ++i) {
        INFO(name << " vertex " << i);
        REQUIRE(std::isfinite(K1[i]));
        REQUIRE(std::isfinite(K2[i]));
        CHECK(K1[i] >= K2[i]);
        CHECK(K1[i] == doctest::Approx(k1).epsilon(1e-5).scale(1.0));
        CHECK(K2[i] == doctest::Approx(k2).epsilon(1e-5).scale(1.0));
        const double len = std::hypot(N[3 * i], N[3 * i + 1], N[3 * i + 2]);
        CHECK(len == doctest::Approx(1.0).epsilon(1e-5));
    }
}

// Signed radial component of the normals of a cylinder face around the vertical axis through (cx, cy): +1 when every
// normal points away from the axis, -1 when every one points towards it, 0 otherwise.
int radialSide(const Reply& r, const std::string& name, double cx, double cy) {
    const Json& f = faceNamed(r.header["faces"], name);
    const auto P = buffer<float>(r, r.header["mesh"]["positions"]);
    const auto N = buffer<float>(r, r.header["mesh"]["normals"]);
    int out = 0, in = 0;
    for (std::size_t i = f["vertexStart"].get<std::size_t>(); i < f["vertexStart"].get<std::size_t>() + f["vertexCount"].get<std::size_t>(); ++i) {
        const double d = (P[3 * i] - cx) * N[3 * i] + (P[3 * i + 1] - cy) * N[3 * i + 1];
        (d > 0 ? out : in)++;
    }
    return in == 0 ? 1 : out == 0 ? -1 : 0;
}

} // namespace

TEST_CASE("analysis.surfaceCurvature: plane 0 and 0, boss 1/r and 0, hole 0 and -1/r, normals out of the material") {
    Client c;
    SUBCASE("boss") {
        REQUIRE(c.sync(document(true)).header["outcome"] == "ok");
        const Reply r = c.surface("b1", nullptr);
        INFO(r.header.dump().substr(0, 400));
        REQUIRE(r.header["type"] == "surfaceCurvatureResult");
        CHECK(r.header["faces"].size() == 3);
        CHECK(r.header["missingFaces"].empty());
        CHECK(faceNamed(r.header["faces"], "f2:side:c1")["surface"] == "cylinder");
        checkFace(r, "f2:start", 0.0, 0.0);
        checkFace(r, "f2:end", 0.0, 0.0);
        checkFace(r, "f2:side:c1", 1.0 / 5.0, 0.0);
        CHECK(radialSide(r, "f2:side:c1", 0, 0) == 1);
        CHECK(r.header["mesh"]["triangleCount"].get<std::int64_t>() * 3 * 4 == r.header["mesh"]["indices"]["byteLength"].get<std::int64_t>());
    }
    SUBCASE("hole, only the faces asked for, in the order asked, unknown names reported") {
        REQUIRE(c.sync(document(false)).header["outcome"] == "ok");
        const std::vector<std::string> faces{"f2:side:c1", "f2:start", "f2:nothing"};
        const Reply r = c.surface("b1", &faces, "veryFine");
        REQUIRE(r.header["type"] == "surfaceCurvatureResult");
        CHECK(r.header["accuracy"] == "veryFine");
        REQUIRE(r.header["faces"].size() == 2);
        CHECK(r.header["faces"][0]["name"] == "f2:side:c1");
        CHECK(r.header["faces"][1]["name"] == "f2:start");
        CHECK(r.header["missingFaces"] == Json::array({"f2:nothing"}));
        checkFace(r, "f2:side:c1", 0.0, -1.0 / 2.0);
        checkFace(r, "f2:start", 0.0, 0.0);
        CHECK(radialSide(r, "f2:side:c1", 10, 10) == -1);
        // Every triangle points out of the material: its winding agrees with the vertex normals.
        const auto P = buffer<float>(r, r.header["mesh"]["positions"]);
        const auto N = buffer<float>(r, r.header["mesh"]["normals"]);
        const auto I = buffer<std::uint32_t>(r, r.header["mesh"]["indices"]);
        for (std::size_t t = 0; t + 2 < I.size(); t += 3) {
            const std::size_t a = I[t], b = I[t + 1], d = I[t + 2];
            const double ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
            const double vx = P[3 * d] - P[3 * a], vy = P[3 * d + 1] - P[3 * a + 1], vz = P[3 * d + 2] - P[3 * a + 2];
            const double nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            CHECK(nx * N[3 * a] + ny * N[3 * a + 1] + nz * N[3 * a + 2] > 0);
        }
    }
    SUBCASE("fine is coarser than veryFine, and both are finer than the display mesh") {
        const Reply model = c.sync(document(false));
        const Reply fine = c.surface("b1", nullptr, "fine");
        const Reply veryFine = c.surface("b1", nullptr, "veryFine");
        const auto display = model.header["bodies"][0]["mesh"]["triangleCount"].get<std::int64_t>();
        CHECK(fine.header["mesh"]["triangleCount"].get<std::int64_t>() > display);
        CHECK(veryFine.header["mesh"]["triangleCount"].get<std::int64_t>() > fine.header["mesh"]["triangleCount"].get<std::int64_t>());
        CHECK(fine.header["meshKey"] == model.header["bodies"][0]["meshKey"]);
        CHECK(fine.header["revision"] == 1);
        // The same request gives the same bytes, also after a finer one (nothing is left behind on the body).
        const Reply again = c.surface("b1", nullptr, "fine");
        CHECK(again.payload == fine.payload);
    }
}

TEST_CASE("analysis.surfaceCurvature: unknown bodies and the normal level are refused") {
    Client c;
    const Reply before = c.surface("b1", nullptr);
    CHECK(before.header["code"] == "unknown_body");
    REQUIRE(c.sync(document(true)).header["outcome"] == "ok");
    const Reply other = c.surface("b9", nullptr);
    CHECK(other.header["code"] == "unknown_body");
    CHECK(other.header["message"].get<std::string>().find("b9") != std::string::npos);
    const Reply normal = c.surface("b1", nullptr, "normal");
    CHECK(normal.header["code"] == "bad_message");
    CHECK(normal.header["message"].get<std::string>().find("accuracy") != std::string::npos);
}

TEST_CASE("analysis.surfaceCurvature never changes the display mesh: the next model.sync gives the same bytes") {
    Client c;
    const Json doc = document(false);
    const Reply first = c.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    c.surface("b1", nullptr, "veryFine");
    // Another accuracy forces a new mesh of the step; back at normal it must be the original mesh, byte for byte.
    const Reply fine = c.sync(doc, "fine");
    c.surface("b1", nullptr, "veryFine");
    const Reply back = c.sync(doc, "normal");
    CHECK(fine.payload != first.payload);
    CHECK(back.payload == first.payload);
    CHECK(back.header["bodies"][0]["meshKey"] == first.header["bodies"][0]["meshKey"]);
}

TEST_CASE("analyseSurface works on a copy: the body keeps its triangulation and meshBody gives the same bytes") {
    using FaceMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;
    model::BodyShape body;
    body.shape = BRepPrimAPI_MakeCylinder(4.0, 10.0).Shape();
    FaceMap faces, edges;
    TopExp::MapShapes(body.shape, TopAbs_FACE, faces);
    TopExp::MapShapes(body.shape, TopAbs_EDGE, edges);
    for (int i = 1; i <= faces.Extent(); ++i) body.faces.push_back({"face" + std::to_string(i), faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) body.edges.push_back({"edge" + std::to_string(i), edges(i)});

    const model::MeshedBody before = model::meshBody(body, "b1", "f1", "key");
    std::vector<const Poly_Triangulation*> triangulations;
    for (const auto& f : body.faces) {
        TopLoc_Location loc;
        triangulations.push_back(BRep_Tool::Triangulation(TopoDS::Face(f.shape), loc).get());
    }
    const model::SurfaceAnalysis a = model::analyseSurface(body, nullptr, model::DisplayAccuracy::VeryFine, [] { return false; }, "Command \"analysis.surfaceCurvature\"");
    CHECK(a.mesh.triangleCount > before.info.mesh.triangleCount);
    for (std::size_t i = 0; i < body.faces.size(); ++i) {
        TopLoc_Location loc;
        CHECK(BRep_Tool::Triangulation(TopoDS::Face(body.faces[i].shape), loc).get() == triangulations[i]);
    }
    const model::MeshedBody after = model::meshBody(body, "b1", "f1", "key");
    CHECK(after.block == before.block);

    // Control: meshing the body itself finer would have leaked into the next display mesh. Without the copy the test above
    // could not tell the difference.
    BRepMesh_IncrementalMesh inPlace(body.shape, 0.005, false, 5.0 * std::numbers::pi / 180.0, false);
    const model::MeshedBody leaked = model::meshBody(body, "b1", "f1", "key");
    CHECK(leaked.block != before.block);
}

TEST_CASE("analysis.edgeComb: a circle edge has constant curvature, evenly spaced samples and teeth towards its centre") {
    Client c;
    REQUIRE(c.sync(document(true)).header["outcome"] == "ok");
    const Reply r = c.comb(Json::array({{{"body", "b1"}, {"edge", "f2:start:c1"}}}), 40);
    INFO(r.header.dump().substr(0, 400));
    REQUIRE(r.header["type"] == "edgeCombResult");
    const Json& curve = r.header["curves"][0];
    CHECK(curve["closed"] == true);
    CHECK(curve["length"].get<double>() == doctest::Approx(2 * std::numbers::pi * 5).epsilon(1e-9));
    CHECK(r.header["spacing"].get<double>() == doctest::Approx(2 * std::numbers::pi * 5 / 40).epsilon(1e-9));
    REQUIRE(curve["sampleCount"] == 41);
    CHECK(curve["estimatedSamples"] == 0);
    const auto P = buffer<float>(r, r.header["samples"]["points"]);
    const auto D = buffer<float>(r, r.header["samples"]["directions"]);
    const auto K = buffer<float>(r, r.header["samples"]["curvature"]);
    REQUIRE(K.size() == 41);
    const double chord = 2 * 5 * std::sin(std::numbers::pi / 40);
    for (std::size_t i = 0; i < 41; ++i) {
        INFO("sample " << i);
        CHECK(K[i] == doctest::Approx(0.2).epsilon(1e-6));
        // Unit vector from the point to the axis of the circle (the centre lies at the origin of the start plane, z = 0).
        CHECK(D[3 * i] == doctest::Approx(-P[3 * i] / 5).epsilon(1e-5).scale(1.0));
        CHECK(D[3 * i + 1] == doctest::Approx(-P[3 * i + 1] / 5).epsilon(1e-5).scale(1.0));
        CHECK(D[3 * i + 2] == doctest::Approx(0).scale(1.0));
        if (i > 0) CHECK(std::hypot(P[3 * i] - P[3 * i - 3], P[3 * i + 1] - P[3 * i - 2], P[3 * i + 2] - P[3 * i - 1]) == doctest::Approx(chord).epsilon(1e-5));
    }
    // A closed edge ends where it starts.
    CHECK(P[0] == doctest::Approx(P[120]).scale(1.0));
    CHECK(P[1] == doctest::Approx(P[121]).scale(1.0));
}

TEST_CASE("analysis.edgeComb: one spacing for all edges, straight edges have no curvature, missing edges are named") {
    Client c;
    REQUIRE(c.sync(document(false)).header["outcome"] == "ok");
    const Json edges = Json::array({{{"body", "b1"}, {"edge", "f2:start:l1"}}, {{"body", "b1"}, {"edge", "f2:start:c1"}},
                                    {{"body", "b1"}, {"edge", "f2:none"}}, {{"body", "b7"}, {"edge", "f2:start:l1"}}});
    const Reply r = c.comb(edges, 33);
    REQUIRE(r.header["type"] == "edgeCombResult");
    const double total = 20 + 2 * std::numbers::pi * 2;
    CHECK(r.header["totalLength"].get<double>() == doctest::Approx(total).epsilon(1e-9));
    CHECK(r.header["spacing"].get<double>() == doctest::Approx(total / 33).epsilon(1e-9));
    REQUIRE(r.header["curves"].size() == 2);
    REQUIRE(r.header["missing"].size() == 2);
    CHECK(r.header["missing"][0]["edge"] == "f2:none");
    CHECK(r.header["missing"][1]["body"] == "b7");
    const Json& l1 = r.header["curves"][0];
    const Json& c1 = r.header["curves"][1];
    CHECK(l1["closed"] == false);
    CHECK(l1["sampleCount"] == 20 + 1);  // round(20 / 0.987) = 20 intervals
    CHECK(c1["sampleCount"] == 13 + 1);  // round(12.57 / 0.987) = 13 intervals
    CHECK(c1["sampleStart"] == 21);
    CHECK(l1["start"]["x"].get<double>() == doctest::Approx(0).scale(1.0));
    CHECK(l1["end"]["x"].get<double>() == doctest::Approx(20));
    const auto P = buffer<float>(r, r.header["samples"]["points"]);
    const auto D = buffer<float>(r, r.header["samples"]["directions"]);
    const auto K = buffer<float>(r, r.header["samples"]["curvature"]);
    for (std::size_t i = 0; i < 21; ++i) {
        CHECK(K[i] == 0.0f);
        CHECK(D[3 * i] == 0.0f);
        CHECK(D[3 * i + 1] == 0.0f);
        CHECK(D[3 * i + 2] == 0.0f);
        CHECK(P[3 * i] == doctest::Approx(static_cast<double>(i)).epsilon(1e-6).scale(1.0));
    }
    for (std::size_t i = 21; i < 35; ++i) CHECK(K[i] == doctest::Approx(0.5).epsilon(1e-6));

    const Reply none = c.comb(Json::array({{{"body", "b1"}, {"edge", "f2:none"}}}), 10);
    CHECK(none.header["spacing"] == 0.0);
    CHECK(none.header["samples"]["sampleCount"] == 0);
}
