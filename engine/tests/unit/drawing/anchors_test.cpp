// drawing.anchors: every reference of a stored drawing is found where it lies, also after the part has changed; what is gone is lost and what was cut is split,
// and neither is ever replaced by something near it. Also: places, how far bodies reach, bodies that are not there, limits and cancelling.
#include "anchors_fixture.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepBuilderAPI_Transform.hxx>
#include <BRepOffsetAPI_ThruSections.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCone.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <BRepPrimAPI_MakeTorus.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <Geom_BSplineCurve.hxx>
#include <NCollection_HArray1.hxx>
#include <gp_Ax1.hxx>
#include <gp_Ax2.hxx>
#include <gp_Trsf.hxx>

#include <array>
#include <chrono>
#include <numbers>
#include <set>

using namespace hc;
using namespace hc::testing;

namespace {

constexpr double kPi = std::numbers::pi;

// The worktop of the stored answers with other places of its right end and of its second opening.
Json longerWorktop(double by) {
    Json doc = storedAnswers("worktop")["document"];
    for (Json& p : stepOf(doc, "f1")["sketch"]["points"])
        if (p["x"] == 2460) p["x"] = 2460 + by;
    for (Json& p : stepOf(doc, "f6")["sketch"]["points"]) p["x"] = p["x"].get<double>() + by;
    return doc;
}

Json without(Json doc, const std::set<std::string>& steps) {
    Json left = Json::array();
    for (const Json& s : doc["timeline"])
        if (!steps.count(s["id"].get<std::string>())) left.push_back(s);
    doc["timeline"] = left;
    return doc;
}

// A second sketch and a cut that takes the rectangle x0..x1, y0..y1 out of the box of 60 x 40 x 10, all the way through.
Json notched(double x0, double x1, double y0, double y1) {
    const Json sketch{{"points", Json::array({point("q1", x0, y0), point("q2", x1, y0), point("q3", x1, y1), point("q4", x0, y1)})},
                      {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
                      {"circles", Json::array()},
                      {"constraints", Json::array({constraint("k11", "fix", {"q1"}), constraint("k12", "fix", {"q2"}), constraint("k13", "fix", {"q3"}), constraint("k14", "fix", {"q4"})})}};
    return boxDocument(Json::array({sketchStep("f3", sketch), profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "cut", "b1")}));
}

Json place(double x, double y, double z, double turnZ = 0.0) {
    return Json{{"move", {{"x", x}, {"y", y}, {"z", z}}}, {"turn", {{"x", 0.0}, {"y", 0.0}, {"z", std::sin(0.5 * turnZ)}, {"w", std::cos(0.5 * turnZ)}}}};
}

} // namespace

TEST_CASE("drawing.anchors answers for the stored drawings what is stored") {
    for (const char* model : {"worktop", "bracket", "small-table"}) {
        CAPTURE(model);
        const Json stored = storedAnswers(model);
        Client client;
        REQUIRE(client.sync(stored["document"]).header["type"] == "modelResult");
        Json answer = client.call(stored["requests"]["anchors"]).header;
        answer.erase("replyTo");
        std::string where;
        const bool same = sameAnswer(answer, stored["answers"]["anchors"], where);
        INFO(where);
        CHECK(same);
    }
}

TEST_CASE("drawing.anchors finds every reference of a worktop again after it was made longer") {
    const Json stored = storedAnswers("worktop");
    Part part(stored["document"]);
    part.change(longerWorktop(340));
    const Json now = jsonOf(part.anchors(stored["requests"]["anchors"]))["anchors"];
    const Json& before = stored["answers"]["anchors"]["anchors"];
    REQUIRE(now.size() == before.size());
    for (std::size_t i = 0; i < now.size(); ++i) {
        CAPTURE(stored["requests"]["anchors"]["anchors"][i].dump());
        CHECK(now[i]["state"] == "ok");
        CHECK(now[i]["shape"]["kind"] == before[i]["shape"]["kind"]);
    }
    // The left side of the second opening went along, the first opening stayed.
    CHECK(part.edge("b900", "f7:end:l313")["shape"]["start"]["x"].get<double>() == doctest::Approx(1740).epsilon(1e-12));
    CHECK(part.edge("b900", "f4:end:l213")["shape"]["start"]["x"].get<double>() == doctest::Approx(200).epsilon(1e-12));
    CHECK(part.extent("b900", "x").second == doctest::Approx(2800).epsilon(1e-12));
}

TEST_CASE("drawing.anchors loses exactly the references to an opening that was taken away, and finds them again when it is back") {
    const Json stored = storedAnswers("worktop");
    const Json& request = stored["requests"]["anchors"];
    const Json& before = stored["answers"]["anchors"]["anchors"];
    Part part(stored["document"]);
    part.change(without(stored["document"], {"f6", "f7", "f8"}));
    const Json now = jsonOf(part.anchors(request))["anchors"];
    std::size_t lost = 0;
    for (std::size_t i = 0; i < now.size(); ++i) {
        const Json& r = request["anchors"][i];
        CAPTURE(r.dump());
        // The names of the steps that are gone, and of what was made from them.
        const std::string name = r["kind"] == "extent" ? "" : r[r["kind"].get<std::string>()].get<std::string>();
        const bool ofOpening = name.find("f7:") != std::string::npos || name.find("f8:") != std::string::npos;
        lost += ofOpening;
        CHECK(now[i]["state"] == (ofOpening ? "lost" : "ok"));
        std::string where;
        if (!ofOpening) CHECK(sameAnswer(now[i], before[i], where));
    }
    CHECK(lost == 8 + 8 + 8 + 16 + 8);  // the edges of the upper and the lower side, those along the four rounds, the corners, the walls with the rounds
    part.change(stored["document"]);
    std::string where;
    CHECK(sameAnswer(jsonOf(part.anchors(request))["anchors"], before, where));
}

TEST_CASE("drawing.anchors calls an edge split when it lies in several pieces, and found when one piece is left") {
    Part part(boxDocument());
    const std::string bottom = "f2:end:l1", face = "f2:side:l1";
    CHECK(part.edge("b1", bottom)["state"] == "ok");
    part.change(notched(20, 30, -5, 10));
    Json cut = part.edge("b1", bottom);
    REQUIRE(cut["state"] == "split");
    CHECK(names(Json::array({{{"name", cut["pieces"][0]}}, {{"name", cut["pieces"][1]}}})) == std::set<std::string>{bottom + "#1", bottom + "#2"});
    CHECK(part.face("b1", face)["state"] == "split");
    // A piece has a name of its own, and an edge the cut did not touch keeps its own.
    CHECK(part.edge("b1", bottom + "#1")["state"] == "ok");
    CHECK(part.edge("b1", "f2:end:l3")["state"] == "ok");
    // Cut off at one end: shorter, but still the one edge.
    part.change(notched(-5, 15, -5, 10));
    const Json shorter = part.edge("b1", bottom);
    REQUIRE(shorter["state"] == "ok");
    const double from = shorter["shape"]["start"]["x"], to = shorter["shape"]["end"]["x"];
    CHECK(std::min(from, to) == doctest::Approx(15));
    CHECK(std::max(from, to) == doctest::Approx(60));
    part.change(boxDocument());
    CHECK(part.edge("b1", bottom)["state"] == "ok");
}

TEST_CASE("drawing.anchors never takes something else for a lost edge") {
    const Json round = {{"id", "f3"}, {"type", "fillet"}, {"name", "f3"}, {"component", "root"}, {"sets", Json::array({{{"edges", Json::array({{{"body", "b1"}, {"edge", "f2:end:l1"}}})}, {"radius", mm(2)}}})}};
    Part part(boxDocument(Json::array({round})));
    // The rounded edge is gone; the two edges beside the round and the faces around it are there, and none of them is handed out.
    CHECK(part.edge("b1", "f2:end:l1") == Json{{"state", "lost"}});
    CHECK(part.edge("b1", "f2:end:l2")["state"] == "ok");
    CHECK(part.face("b1", "f2:end")["state"] == "ok");
    // A name is only looked for among the parts of its own kind.
    CHECK(part.edge("b1", "f2:end")["state"] == "lost");
    CHECK(part.face("b1", "f2:end:l2")["state"] == "lost");
    CHECK(part.anchor("b1", Json{{"kind", "vertex"}, {"vertex", "f2:end:l2"}})["state"] == "lost");
    for (const char* name : {"", "#", "#1", "f2:end:l2#1", "f2:end:l", "F2:END:L2"}) CHECK(part.edge("b1", name)["state"] == "lost");
}

TEST_CASE("drawing.anchors cannot say anything about a body that is not built") {
    Json doc = notched(20, 30, 5, 10);
    Part part(doc);
    const Json list = Json::array({Json{{"kind", "edge"}, {"entry", 1}, {"edge", "f2:end:l1"}}, Json{{"kind", "vertex"}, {"entry", 1}, {"vertex", "x"}}, Json{{"kind", "face"}, {"entry", 1}, {"face", "f2:end"}},
                                   Json{{"kind", "extent"}, {"axis", "x"}}, Json{{"kind", "extent"}, {"axis", "x"}, {"entries", Json::array({1})}}, Json{{"kind", "extent"}, {"axis", "x"}, {"entries", Json::array({0})}}});
    const Json now = jsonOf(part.anchors(Json{{"bodies", Json::array({"b1", "b7"})}, {"anchors", list}}))["anchors"];
    for (std::size_t i = 0; i < 5; ++i) CHECK(now[i] == Json{{"state", "notBuilt"}});
    CHECK(now[5]["state"] == "ok");
}

TEST_CASE("drawing.anchors places one body at many places") {
    Part part(boxDocument());
    Json at = Json::array(), bodies = Json::array(), list = Json::array();
    for (int i = 0; i < 60; ++i) {
        bodies.push_back("b1");
        at.push_back(place(100.0 * i, 5.0, 0.0, i % 2 ? 0.5 * kPi : 0.0));
        list.push_back(Json{{"kind", "face"}, {"entry", i}, {"face", "f2:side:l2"}});
        list.push_back(Json{{"kind", "extent"}, {"entries", Json::array({i})}, {"axis", "x"}});
    }
    list.push_back(Json{{"kind", "extent"}, {"axis", "x"}});
    const Json now = jsonOf(part.anchors(Json{{"bodies", bodies}, {"at", at}, {"anchors", list}}))["anchors"];
    for (std::size_t i = 0; i < 60; ++i) {
        const Json &side = now[2 * i]["shape"], &reach = now[2 * i + 1]["shape"];
        const double x = 100.0 * static_cast<double>(i);
        // Straight the face x = 60 looks along x and the box covers 0 to 60; turned by 90 degrees the face looks along y and the box covers -40 to 0.
        CHECK(side["normal"][i % 2 ? "y" : "x"].get<double>() == doctest::Approx(1.0));
        CHECK(reach["low"].get<double>() == doctest::Approx(i % 2 ? x - 40.0 : x).epsilon(1e-12));
        CHECK(reach["high"].get<double>() == doctest::Approx(i % 2 ? x : x + 60.0).epsilon(1e-12));
    }
    CHECK(now[120]["shape"]["low"].get<double>() == doctest::Approx(0.0));
    CHECK(now[120]["shape"]["high"].get<double>() == doctest::Approx(5900.0).epsilon(1e-12));
}

TEST_CASE("the extent of a body ends where its exact faces end") {
    const auto check = [](const TopoDS_Shape& shape, std::array<double, 6> expected, double tolerance = 1e-9) {
        const Loose body(shape);
        for (std::size_t a = 0; a < 3; ++a) {
            const auto [low, high] = body.extent("b1", std::array{"x", "y", "z"}[a]);
            CAPTURE(a);
            CHECK(std::abs(low - expected[2 * a]) <= tolerance);
            CHECK(std::abs(high - expected[2 * a + 1]) <= tolerance);
        }
    };
    const auto turned = [](const TopoDS_Shape& shape, double angle) {
        gp_Trsf t;
        t.SetRotation(gp_Ax1(gp_Pnt(0, 0, 0), gp_Dir(0, 1, 0)), angle);
        return BRepBuilderAPI_Transform(shape, t, true).Shape();
    };
    check(BRepPrimAPI_MakeSphere(gp_Pnt(1, 2, 3), 10).Shape(), {-9, 11, -8, 12, -7, 13});
    check(BRepPrimAPI_MakeTorus(20, 5).Shape(), {-25, 25, -25, 25, -5, 5});
    const double c = std::cos(0.3), s = std::sin(0.3);
    // A torus reaches R times the sine of the angle to its axis, and its tube, in every direction.
    check(turned(BRepPrimAPI_MakeTorus(20, 5).Shape(), 0.3), {-20 * c - 5, 20 * c + 5, -25, 25, -20 * s - 5, 20 * s + 5});
    check(turned(BRepPrimAPI_MakeCylinder(10, 40).Shape(), 0.3), {-10 * c, 10 * c + 40 * s, -10, 10, -10 * s, 40 * c + 10 * s});
    check(turned(BRepPrimAPI_MakeCone(10, 0, 40).Shape(), 0.3), {-10 * c, 40 * s, -10, 10, -10 * s, 40 * c});
    // Only a part of the round face is left, and its farthest points with it or not.
    const TopoDS_Shape right = BRepPrimAPI_MakeBox(gp_Pnt(-50, -50, -50), gp_Pnt(6, 50, 50)).Shape();
    check(BRepAlgoAPI_Cut(BRepPrimAPI_MakeSphere(10).Shape(), right).Shape(), {6, 10, -8, 8, -8, 8});
    check(BRepAlgoAPI_Cut(BRepPrimAPI_MakeTorus(20, 5).Shape(), right).Shape(), {6, 25, -std::sqrt(625.0 - 36.0), std::sqrt(625.0 - 36.0), -5, 5});
}

TEST_CASE("the extent of a free-form body is where its curve turns, not where its control points lie") {
    // Two equal closed curves above each other through the points of a circle that is pushed out at the right.
    const auto ring = [](double z) {
        occ::handle<NCollection_HArray1<gp_Pnt>> points = new NCollection_HArray1<gp_Pnt>(1, 12);
        for (int i = 0; i < 12; ++i) {
            const double t = 2.0 * kPi * i / 12, r = i == 0 ? 26.0 : 20.0;
            points->SetValue(i + 1, gp_Pnt(r * std::cos(t), r * std::sin(t), z));
        }
        GeomAPI_Interpolate through(points, true, 1e-9);
        through.Perform();
        REQUIRE(through.IsDone());
        return through.Curve();
    };
    const occ::handle<Geom_BSplineCurve> curve = ring(0);
    double high = -1e9, low = 1e9;
    for (int i = 0; i <= 200000; ++i) {
        const double x = curve->Value(curve->FirstParameter() + (curve->LastParameter() - curve->FirstParameter()) * i / 200000.0).X();
        high = std::max(high, x), low = std::min(low, x);
    }
    BRepOffsetAPI_ThruSections loft(true, false);
    for (const double z : {0.0, 30.0}) loft.AddWire(BRepBuilderAPI_MakeWire(BRepBuilderAPI_MakeEdge(ring(z)).Edge()).Wire());
    loft.Build();
    const auto [from, to] = Loose(loft.Shape()).extent("b1", "x");
    CHECK(to == doctest::Approx(high).epsilon(1e-8));
    CHECK(from == doctest::Approx(low).epsilon(1e-8));
    CHECK(high > 26.0 - 1e-9);
}

TEST_CASE("drawing.anchors: a mesh body reaches as far as its points, and nothing on it is exact") {
    auto mesh = std::make_shared<mesh::TriangleMesh>();
    mesh->points = {{0, 0, 0}, {10, 0, 0}, {0, 20, 0}, {0, 0, 30}};
    mesh->triangles = {{0, 2, 1}, {0, 1, 3}, {1, 2, 3}, {2, 0, 3}};
    const Loose body{std::shared_ptr<const mesh::TriangleMesh>(mesh)};
    CHECK(body.extent("b1", "y") == std::pair(0.0, 20.0));
    CHECK(body.face("b1", "f1:mesh")["shape"]["kind"] == "other");
    CHECK(body.face("b1", "f1:other")["state"] == "lost");
    CHECK(body.edge("b1", "E1")["state"] == "lost");
}

TEST_CASE("drawing.anchors calls an edge without a simple form other") {
    const Loose cone(BRepPrimAPI_MakeCone(10, 0, 40).Shape());
    std::map<std::string, int> kinds;
    for (int i = 1; i <= 3; ++i) ++kinds[cone.edge("b1", "E" + std::to_string(i))["shape"]["kind"].get<std::string>()];
    CHECK(kinds == std::map<std::string, int>{{"circle", 1}, {"line", 1}, {"other", 1}});  // the rim, the seam, and the tip, which has no length
}

TEST_CASE("drawing.anchors answers the most it may be asked for, and refuses an answer nobody could send") {
    const Json stored = storedAnswers("bracket");
    Part part(stored["document"]);
    Json list = Json::array();
    const Json& known = stored["requests"]["anchors"]["anchors"];
    for (std::size_t i = 0; i < protocol::kMaxDrawingAnchors; ++i) list.push_back(known[i % known.size()]);
    const auto start = std::chrono::steady_clock::now();
    const auto answer = part.anchors(Json{{"bodies", stored["requests"]["anchors"]["bodies"]}, {"anchors", list}});
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
    CHECK(answer.anchors.size() == protocol::kMaxDrawingAnchors);
    MESSAGE("4000 references: " << ms << " ms");
    CHECK(ms < 2000.0);

    // An edge in a thousand pieces with names of a hundred characters, asked for 4000 times: 400 MB.
    model::BodyShape cut;
    cut.shape = BRepPrimAPI_MakeBox(10, 10, 10).Shape();
    model::detail::ShapeMap edges;
    TopExp::MapShapes(cut.shape, TopAbs_EDGE, edges);
    const std::string name(100, 'e');
    for (int i = 1; i <= 1000; ++i) cut.edges.push_back({name + "#" + std::to_string(i), edges(1 + i % 12)});
    model::MeshedBody display;
    std::map<std::string, inspect::BuiltBody> bodies;
    bodies.emplace("b1", inspect::BuiltBody{"b1", &cut, &display});
    const inspect::InspectContext context("drawing.anchors", bodies, 1, model::DisplayAccuracy::Normal, {});
    protocol::DrawingAnchorsCommand command;
    protocol::parse(Json{{"bodies", Json::array({"b1"})}, {"anchors", Json(protocol::kMaxDrawingAnchors, Json{{"kind", "edge"}, {"entry", 0}, {"edge", name}})}}, command);
    CHECK(codeOfError([&] { drawing::anchors(command, context); }) == "answer_too_large");
    command.anchors.resize(3);
    CHECK(std::get<protocol::DrawingAnchorSplit>(drawing::anchors(command, context).message.anchors[2]).pieces.size() == 1000);
}

TEST_CASE("drawing.anchors stops when it is cancelled, also while it looks how far a body reaches") {
    const Json stored = storedAnswers("bracket");
    const Part part(stored["document"]);
    CHECK(codeOfError([&] { part.anchors(stored["requests"]["anchors"], [] { return true; }); }) == "cancelled");
    const Json extent{{"bodies", stored["requests"]["anchors"]["bodies"]}, {"anchors", Json::array({Json{{"kind", "extent"}, {"axis", "x"}}})}};
    int asked = 0;
    part.anchors(extent, [&] { return ++asked, false; });
    CHECK(asked >= 3);
    for (int stop = 1; stop <= asked; ++stop) {
        int now = 0;
        CHECK(codeOfError([&] { part.anchors(extent, [&] { return ++now >= stop; }); }) == "cancelled");
    }
}
