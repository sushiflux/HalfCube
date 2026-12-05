// The shell step (features/shell.cpp, kernel side features/shell_ops.cpp) through a whole rebuild, as a client sends it. The cases are
// the ones below with their numbers as formulas, so every volume here is exact to the relative 1e-9 (plane
// faces) or 1e-7 (round faces, an integration), not a "plausible" number:
//
//   S1   box 60 x 40 x 30, top open, 2 inside                  abc - (a - 2t)(b - 2t)(c - t)          = 15552
//   S1c  top and the side x = 0 open                            abc - (a - t)(b - 2t)(c - t)           = 13536 (no bar at their edge)
//   S2   top open, 2 outside                                    (a + 2t)(b + 2t)(c + t) - abc          = 18112
//   S3b  closed hollow, 2 inside                                abc - (a - 2t)(b - 2t)(c - 2t)         = 19584
//   S4   top open, both sides (1 out, 1 in)                     the walls end in the plane of the open face (the kernel's
//                                                               thick solid would leave them 1 mm above it): 62 * 42 * 31 - 58 * 38 * 29
//   S5b  box with every edge rounded r = 5, top open, 2 inside  rounded box (r 5) - rounded box (r 3) - the lid 50 * 30 * 2 (the lid cut away as a prism)
//   S6   rounded with r = 2, a wall of 3                        shell_too_thick naming the radius 2
//   S8   cylinder R 20, h 30, top open, 2 inside                pi R^2 h - pi (R - t)^2 (h - t)
//   S8c  the side of the cylinder open                          shell_splits (top and bottom fall apart)
//   S9a  a wall of 25 in a box 40 wide                          shell_failed naming the two faces and the depth 40
//   S9b  every face open                                        shell_failed
//   S9c  a wall of 0                                            bad_document
//   S10  plate 100 x 60 x 10 with 20 holes r = 3, top open, 1.5 V0 - ((a - 2t)(b - 2t) - 20 pi (r + t)^2)(c - t), and its time
// and what the step does on top of the kernel: tilted walls (a tapered extrusion) stay tilted, a top whose long edges are rounded is cut as a
// prism whose rims in the end walls merge into them, an opening that would reach another part of the body is refused, the cache, the cancel
// check, the document check, and 24 random boxes against the formula of two boxes.
#include "features/shell_ops.hpp"
#include "features/naming_fixture.hpp"
#include "kernel/shape_check.hpp"
#include "model/shape_tools.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <gp_Ax2.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <numbers>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

constexpr double kPi = std::numbers::pi;
// Plane faces: the volume is exact. Round faces: it comes from an integration, a few digits less.
constexpr double kTight = 1e-9;
constexpr double kRound = 1e-7;

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }

Json shellStep(const std::string& id, const std::vector<std::string>& open, double thickness, const std::string& side, const std::string& bodyId = "b1") {
    Json faces = Json::array();
    for (const std::string& f : open) faces.push_back(Json{{"body", bodyId}, {"face", f}});
    return Json{{"id", id},         {"type", "shell"},         {"name", id},    {"component", "root"}, {"body", bodyId},
                {"openFaces", faces}, {"thickness", mm(thickness)}, {"side", side}};
}

// A box [0, a] x [0, b] x [0, c] (sketch f1, extrusion f2 into body b1): faces f2:start (z = 0), f2:end (z = c), f2:side:l1 (y = 0),
// l2 (x = a), l3 (y = b), l4 (x = 0); then the given steps.
Json boxOf(double a, double b, double c, const Json& steps = Json::array(), const Json& extrude = Json::object()) {
    Json e = profileExtrude("f2", "f1", "l1,l2,l3,l4", c, "newBody", "b1");
    for (const auto& [k, v] : extrude.items()) e[k] = v;
    Json timeline = Json::array({sketchStep("f1", rectangle(a, b)), e});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

Json edgeRefs(const std::vector<std::string>& names) {
    Json edges = Json::array();
    for (const std::string& n : names) edges.push_back(Json{{"body", "b1"}, {"edge", n}});
    return edges;
}

Json filletStep(const std::string& id, const std::vector<std::string>& edges, double radius) {
    return Json{{"id", id}, {"type", "fillet"}, {"name", id}, {"component", "root"}, {"sets", Json::array({{{"edges", edgeRefs(edges)}, {"radius", mm(radius)}}})}};
}

// The twelve edges of the extruded box.
std::vector<std::string> allBoxEdges() {
    std::vector<std::string> out;
    for (const char* l : {"l1", "l2", "l3", "l4"}) {
        out.push_back(std::string("f2:end:") + l);
        out.push_back(std::string("f2:start:") + l);
    }
    for (const char* p : {"p1", "p2", "p3", "p4"}) out.push_back(std::string("f2:lateral:") + p);
    return out;
}

// A box a x b x c with every edge rounded with r: the inner box swept by a ball (Steiner).
double roundedBox(double a, double b, double c, double r) {
    const double A = a - 2 * r, B = b - 2 * r, C = c - 2 * r;
    return A * B * C + 2 * r * (A * B + B * C + C * A) + kPi * r * r * (A + B + C) + 4.0 / 3.0 * kPi * r * r * r;
}

std::set<std::string> withPrefix(const std::set<std::string>& names, const std::string& prefix) {
    std::set<std::string> out;
    for (const auto& n : names)
        if (n.starts_with(prefix)) out.insert(n);
    return out;
}

void requireOk(const Reply& r, const std::string& step) {
    INFO(r.header.dump());
    REQUIRE_MESSAGE(stateOf(r, step) == "ok", stepResult(r, step).dump());
    CHECK(stepResult(r, step)["check"]["valid"] == true);
}

// A sketch of fixed points joined by lines in order (a closed polygon), ids with the prefix p: points <p>q1.., lines <p>1.., region
// "<p>1,<p>2,...".
Json polygon(const std::string& p, const std::vector<std::pair<double, double>>& corners) {
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (std::size_t i = 0; i < corners.size(); ++i) {
        s["points"].push_back(point(p + "q" + std::to_string(i + 1), corners[i].first, corners[i].second));
        s["constraints"].push_back(constraint(p + "k" + std::to_string(i + 1), "fix", {p + "q" + std::to_string(i + 1)}));
    }
    for (std::size_t i = 0; i < corners.size(); ++i)
        s["lines"].push_back(line(p + std::to_string(i + 1), p + "q" + std::to_string(i + 1), p + "q" + std::to_string((i + 1) % corners.size() + 1)));
    return s;
}

std::string regionOf(const std::string& p, std::size_t n) {
    std::string out;
    for (std::size_t i = 1; i <= n; ++i) out += (out.empty() ? "" : ",") + p + std::to_string(i);
    return out;
}

// Simpson's rule over [z0, z1]: exact for a quadratic, as the area of a tapered rectangle is.
template <class F>
double integrate(F f, double z0, double z1) {
    return (z1 - z0) / 6.0 * (f(z0) + 4.0 * f((z0 + z1) / 2.0) + f(z1));
}

} // namespace

// ------------------------------------------------------------------------------------------------ the cases on the box

TEST_CASE("shell: a box with its top open, 2 inside: abc - (a - 2t)(b - 2t)(c - t), the outside keeps its names (S1)") {
    Client c;
    const Reply r = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, 2, "inside")})));
    requireOk(r, "f3");
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40 * 30 - 56.0 * 36 * 28).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    // Five walls outside with their names, the top cut into a ring that keeps its name, five faces of the cavity.
    CHECK(faces.size() == 11);
    for (const char* kept : {"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"}) CHECK(faces.count(kept) == 1);
    for (const char* inner : {"f3:inner:f2:start", "f3:inner:f2:side:l1", "f3:inner:f2:side:l2", "f3:inner:f2:side:l3", "f3:inner:f2:side:l4"})
        CHECK(faces.count(inner) == 1);
    CHECK(withPrefix(faces, "f3:face").empty());
    // The floor of the cavity lies 2 above the bottom and looks up (into the cavity); the inner wall at x = 2 looks to +x.
    const FacePlane floor = facePlaneOf(r, "b1", "f3:inner:f2:start");
    CHECK(floor.point.Z() == doctest::Approx(2.0));
    CHECK(floor.normal.Z() == doctest::Approx(1.0));
    const FacePlane wall = facePlaneOf(r, "b1", "f3:inner:f2:side:l4");
    CHECK(wall.point.X() == doctest::Approx(2.0));
    CHECK(wall.normal.X() == doctest::Approx(1.0));
    // The ring lies where the top was.
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(30.0));
    // The body keeps its id; the original edges of the outside keep their names.
    const auto edges = edgeNames(r, "b1");
    for (const char* kept : {"f2:end:l1", "f2:start:l1", "f2:lateral:p1"}) CHECK(edges.count(kept) == 1);
}

TEST_CASE("shell: two open faces side by side leave no bar at their common edge (S1c)") {
    Client c;
    const Reply r = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end", "f2:side:l4"}, 2, "inside")})));
    requireOk(r, "f3");
    CHECK(volumeOf(r, "b1") == doctest::Approx(60.0 * 40 * 30 - 58.0 * 36 * 28).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f3:inner:f2:side:l4") == 0);
    CHECK(faces.count("f3:inner:f2:side:l2") == 1);
}

TEST_CASE("shell: walls outside grow out of the body, the cavity is the body itself (S2)") {
    Client c;
    const Reply r = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, 2, "outside")})));
    requireOk(r, "f3");
    CHECK(volumeOf(r, "b1") == doctest::Approx(64.0 * 44 * 32 - 60.0 * 40 * 30).epsilon(kTight));
    const auto faces = faceNames(r, "b1");
    // The outside keeps the names of the body's faces (the offset images), the cavity is named after them as well.
    for (const char* kept : {"f2:start", "f2:end", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4", "f3:inner:f2:start", "f3:inner:f2:side:l2"})
        CHECK(faces.count(kept) == 1);
    CHECK(facePlaneOf(r, "b1", "f2:side:l2").point.X() == doctest::Approx(62.0));
    CHECK(facePlaneOf(r, "b1", "f3:inner:f2:side:l2").point.X() == doctest::Approx(60.0));
    CHECK(facePlaneOf(r, "b1", "f2:start").point.Z() == doctest::Approx(-2.0));
    // The walls end in the plane of the open face.
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(30.0));
}

TEST_CASE("shell: no open face makes a closed hollow body, one solid with a cavity (S3b), on every side") {
    Client c;
    const Reply inside = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {}, 2, "inside")})));
    requireOk(inside, "f3");
    CHECK(volumeOf(inside, "b1") == doctest::Approx(60.0 * 40 * 30 - 56.0 * 36 * 26).epsilon(kTight));
    CHECK(faceNames(inside, "b1").size() == 12);
    CHECK(stepResult(inside, "f3")["check"]["solids"] == 1);

    const Reply outside = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {}, 2, "outside")})));
    requireOk(outside, "f3");
    CHECK(volumeOf(outside, "b1") == doctest::Approx(64.0 * 44 * 34 - 60.0 * 40 * 30).epsilon(kTight));

    const Reply both = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {}, 2, "both")})));
    requireOk(both, "f3");
    CHECK(volumeOf(both, "b1") == doctest::Approx(62.0 * 42 * 32 - 58.0 * 38 * 28).epsilon(kTight));
}

TEST_CASE("shell: both sides put half the wall outside and half inside, ending in the plane of the open face (S4)") {
    Client c;
    const Reply r = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, 2, "both")})));
    requireOk(r, "f3");
    CHECK(volumeOf(r, "b1") == doctest::Approx(62.0 * 42 * 31 - 58.0 * 38 * 29).epsilon(kTight));
    CHECK(facePlaneOf(r, "b1", "f2:side:l2").point.X() == doctest::Approx(61.0));
    CHECK(facePlaneOf(r, "b1", "f3:inner:f2:side:l2").point.X() == doctest::Approx(59.0));
    CHECK(facePlaneOf(r, "b1", "f2:end").point.Z() == doctest::Approx(30.0));
}

TEST_CASE("shell: a rounded box with its top open is hollowed with the lid cut away as a prism (S5b)") {
    Client c;
    const Reply r = c.sync(boxOf(60, 40, 30, Json::array({filletStep("f3", allBoxEdges(), 5), shellStep("f4", {"f2:end"}, 2, "inside")})));
    requireOk(r, "f4");
    CHECK(volumeOf(r, "b1") == doctest::Approx(roundedBox(60, 40, 30, 5) - roundedBox(56, 36, 26, 3) - 50.0 * 30 * 2).epsilon(kRound));
    const auto faces = faceNames(r, "b1");
    // The open face is gone (the opening is the whole flat top), its four edges carry the rims of the opening.
    CHECK(faces.count("f2:end") == 0);
    CHECK(withPrefix(faces, "f4:rim:").size() == 4);
    CHECK(faces.count("f4:inner:f2:start") == 1);
    CHECK(faces.count("f4:inner:f3:fillet:f2:end:l1") == 1);
    CHECK(withPrefix(faces, "f4:face").empty());
}

TEST_CASE("shell: a wall thicker than a rounding is refused beforehand with shell_too_thick naming the radius (S6)") {
    Client c;
    for (const bool open : {false, true}) {
        INFO("open top: " << open);
        const Reply r = c.sync(boxOf(60, 40, 30, Json::array({filletStep("f3", allBoxEdges(), 2), shellStep("f4", open ? std::vector<std::string>{"f2:end"} : std::vector<std::string>{}, 3, "inside")})));
        REQUIRE(stateOf(r, "f4") == "error");
        CHECK(problemOf(r, "f4") == "shell_too_thick");
        const Json& p = stepResult(r, "f4")["problem"];
        CHECK(p["values"]["radius"].get<double>() == doctest::Approx(2.0).epsilon(1e-6));
        CHECK(p["values"]["thickness"].get<double>() == doctest::Approx(3.0));
        CHECK(p["refs"].size() == 1);
        CHECK(p["refs"][0].get<std::string>().starts_with("f3:"));
        CHECK(p["message"].get<std::string>().find("radius of 2") != std::string::npos);
        // The body stays as the fillet left it.
        CHECK(volumeOf(r, "b1") == doctest::Approx(roundedBox(60, 40, 30, 2)).epsilon(kRound));
    }
    // A wall thinner than the rounding works; outside, the rounding grows and never limits the wall.
    const Reply thin = c.sync(boxOf(60, 40, 30, Json::array({filletStep("f3", allBoxEdges(), 2), shellStep("f4", {}, 1.5, "inside")})));
    requireOk(thin, "f4");
    CHECK(volumeOf(thin, "b1") == doctest::Approx(roundedBox(60, 40, 30, 2) - roundedBox(57, 37, 27, 0.5)).epsilon(kRound));
    const Reply outside = c.sync(boxOf(60, 40, 30, Json::array({filletStep("f3", allBoxEdges(), 2), shellStep("f4", {}, 3, "outside")})));
    requireOk(outside, "f4");
    CHECK(volumeOf(outside, "b1") == doctest::Approx(roundedBox(66, 46, 36, 5) - roundedBox(60, 40, 30, 2)).epsilon(kRound));
}

TEST_CASE("shell: a cylinder with its top open, 2 inside: pi R^2 h - pi (R - t)^2 (h - t) (S8)") {
    Client c;
    const double R = 20, h = 30, t = 2;
    const Json doc = document(Json::array({sketchStep("f1", disc("1", 0, 0, R)), profileExtrude("f2", "f1", "c1", h, "newBody", "b1"), shellStep("f3", {"f2:end"}, t, "inside")}),
                              Json::array({body("b1", "f2")}));
    const Reply r = c.sync(doc);
    requireOk(r, "f3");
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * R * R * h - kPi * (R - t) * (R - t) * (h - t)).epsilon(kRound));
    const auto faces = faceNames(r, "b1");
    CHECK(faces.count("f3:inner:f2:side:c1") == 1);
    CHECK(faces.count("f3:inner:f2:start") == 1);
    CHECK(faces.count("f2:end") == 1);
}

TEST_CASE("shell: the side of a cylinder open leaves top and bottom apart: shell_splits (S8c)") {
    Client c;
    const Json doc = document(Json::array({sketchStep("f1", disc("1", 0, 0, 20)), profileExtrude("f2", "f1", "c1", 30, "newBody", "b1"), shellStep("f3", {"f2:side:c1"}, 2, "inside")}),
                              Json::array({body("b1", "f2")}));
    const Reply r = c.sync(doc);
    REQUIRE(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "shell_splits");
    CHECK(stepResult(r, "f3")["problem"]["refs"] == Json::array({"f3"}));
    CHECK(volumeOf(r, "b1") == doctest::Approx(kPi * 400.0 * 30.0).epsilon(kRound));
}

TEST_CASE("shell: walls that do not fit into the body, every face open and a wall of 0 are refused (S9a to S9c)") {
    Client c;
    // 25 inside a box 40 wide: the walls from y = 0 and y = 40 would overlap.
    const Reply thick = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, 25, "inside")})));
    REQUIRE(stateOf(thick, "f3") == "error");
    CHECK(problemOf(thick, "f3") == "shell_failed");
    const Json& p = stepResult(thick, "f3")["problem"];
    CHECK(p["values"]["depth"].get<double>() == doctest::Approx(40.0));
    const std::set<std::string> refs{p["refs"][0].get<std::string>(), p["refs"][1].get<std::string>()};
    CHECK(refs == std::set<std::string>{"f2:side:l1", "f2:side:l3"});
    CHECK(volumeOf(thick, "b1") == doctest::Approx(72000.0).epsilon(kTight));

    // Every face open: no wall is left.
    const Reply all = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end", "f2:start", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"}, 2, "inside")})));
    REQUIRE(stateOf(all, "f3") == "error");
    CHECK(problemOf(all, "f3") == "shell_failed");

    // A wall of 0 (and one below the smallest the kernel builds) is no document.
    for (const double t : {0.0, 0.0005, -2.0}) {
        INFO("thickness " << t);
        const Reply r = c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, t, "inside")})));
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find("a shell needs a wall of at least 0.001 mm") != std::string::npos);
    }
}

TEST_CASE("shell: a plate with 20 holes, top open: every hole becomes a tube; the time it takes (S10)") {
    Client c;
    const double a = 100, b = 60, h = 10, r = 3, t = 1.5;
    Json holes{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    Json regions = Json::array();
    int n = 0;
    for (int i = 0; i < 5; ++i)
        for (int j = 0; j < 4; ++j) {
            const Json one = disc(std::to_string(++n), 15 + i * 17.5, 12 + j * 12, r);
            for (const char* list : {"points", "circles", "constraints"})
                for (const Json& e : one[list]) holes[list].push_back(e);
            if (n > 1) regions.push_back("c" + std::to_string(n));
        }
    Json cut = profileExtrude("f4", "f3", "c1", h, "cut", "b1");
    cut["regions"] = regions;
    Json doc = boxOf(a, b, h, Json::array({sketchStep("f3", holes), cut}));
    const double plate = a * b * h - 20 * kPi * r * r * h;
    const auto plateStart = std::chrono::steady_clock::now();
    REQUIRE(volumeOf(c.sync(doc), "b1") == doctest::Approx(plate).epsilon(kRound));
    const double plateMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - plateStart).count();

    // The sync with the shell rebuilds only the shell step (the plate comes from the cache), then checks, names and meshes the result.
    doc["timeline"].push_back(shellStep("f5", {"f2:end"}, t, "inside"));
    const auto start = std::chrono::steady_clock::now();
    const Reply shelled = c.sync(doc);
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
    requireOk(shelled, "f5");
    const double cavity = ((a - 2 * t) * (b - 2 * t) - 20 * kPi * (r + t) * (r + t)) * (h - t);
    CHECK(volumeOf(shelled, "b1") == doctest::Approx(plate - cavity).epsilon(kRound));
    MESSAGE("S10 plate with 20 holes shelled in " << ms << " ms (the plate itself: " << plateMs << " ms)");
    CHECK(ms < 5000.0);
}

// ------------------------------------------------------------------------------------------------ what the step adds

TEST_CASE("shell: tilted walls stay tilted: a tapered box with its top open, inside and outside") {
    Client c;
    const double a = 60, b = 40, h = 30, t = 2, angle = 10.0;
    const double tanA = std::tan(angle * kPi / 180.0), shift = t / std::cos(angle * kPi / 180.0);
    const Json taper{{"taper", deg(angle)}};
    // The cross-section of the body at height z narrows by tan(angle) on every side.
    const auto section = [&](double z, double grow) { return (a - 2 * z * tanA + 2 * grow) * (b - 2 * z * tanA + 2 * grow); };
    const double body = integrate([&](double z) { return section(z, 0.0); }, 0.0, h);
    REQUIRE(volumeOf(c.sync(boxOf(a, b, h, Json::array(), taper)), "b1") == doctest::Approx(body).epsilon(kTight));

    // Inside: the walls lie t inside the tilted faces (t / cos(angle) across), the floor t above the bottom, up to the open top.
    const Reply inside = c.sync(boxOf(a, b, h, Json::array({shellStep("f3", {"f2:end"}, t, "inside")}), taper));
    requireOk(inside, "f3");
    CHECK(volumeOf(inside, "b1") == doctest::Approx(body - integrate([&](double z) { return section(z, -shift); }, t, h)).epsilon(kTight));

    // Outside: the walls lie t outside of them, the floor t below; they end in the plane of the open top.
    const Reply outside = c.sync(boxOf(a, b, h, Json::array({shellStep("f3", {"f2:end"}, t, "outside")}), taper));
    requireOk(outside, "f3");
    CHECK(volumeOf(outside, "b1") == doctest::Approx(integrate([&](double z) { return section(z, shift); }, -t, h) - body).epsilon(kTight));
}

TEST_CASE("shell: a top whose long edges are rounded is cut as a prism; its rims in the end walls merge into them") {
    Client c;
    const double a = 60, b = 40, h = 30, r = 5, t = 2;
    const Reply made = c.sync(boxOf(a, b, h, Json::array({filletStep("f3", {"f2:end:l1", "f2:end:l3"}, r), shellStep("f4", {"f2:end"}, t, "inside")})));
    requireOk(made, "f4");
    const double corner = (1.0 - kPi / 4.0);
    const double bodyVolume = a * (b * h - 2 * corner * r * r);
    const double cavity = (a - 2 * t) * ((b - 2 * t) * (h - 2 * t) - 2 * corner * (r - t) * (r - t) + (b - 2 * r) * t);
    CHECK(volumeOf(made, "b1") == doctest::Approx(bodyVolume - cavity).epsilon(kRound));
    const auto faces = faceNames(made, "b1");
    // The two rims along the rounded edges stay faces of their own; the two in the end walls are part of those walls.
    CHECK(withPrefix(faces, "f4:rim:").size() == 2);
    CHECK(faces.count("f4:inner:f2:side:l2") == 1);
    CHECK(faces.count("f4:inner:f2:side:l4") == 1);
    CHECK(facePlaneOf(made, "b1", "f4:inner:f2:side:l4").point.X() == doctest::Approx(t));
    CHECK(withPrefix(faces, "f4:face").empty());

    // With tilted end walls the prism would leave a lip: refused, naming the open face and the wall.
    const Reply tilted = c.sync(boxOf(a, b, h, Json::array({filletStep("f3", {"f2:end:l1", "f2:end:l3"}, r), shellStep("f4", {"f2:end"}, t, "inside")}),
                                      Json{{"taper", deg(5)}}));
    if (stateOf(tilted, "f3") == "ok") {
        REQUIRE(stateOf(tilted, "f4") == "error");
        CHECK(problemOf(tilted, "f4") == "shell_failed");
        CHECK(stepResult(tilted, "f4")["problem"]["message"].get<std::string>().find("not a right angle") != std::string::npos);
    }
}

TEST_CASE("shell: an opening that the cavity would push into another part of the body is refused") {
    Client c;
    // A U seen from above: a slot 2 wide (x 29 .. 31) from y = 10 to the side y = 40, 30 high. Opening the slot's wall x = 29 with a wall of
    // 3 would push the cavity through the slot into the other prong.
    const Json u = polygon("u", {{0, 0}, {60, 0}, {60, 40}, {31, 40}, {31, 10}, {29, 10}, {29, 40}, {0, 40}});
    const Json doc = document(Json::array({sketchStep("f1", u), profileExtrude("f2", "f1", regionOf("u", 8), 30, "newBody", "b1"), shellStep("f3", {"f2:side:u6"}, 3, "inside")}),
                              Json::array({body("b1", "f2")}));
    const Reply r = c.sync(doc);
    REQUIRE(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "shell_failed");
    const Json& p = stepResult(r, "f3")["problem"];
    CHECK(p["values"]["depth"].get<double>() == doctest::Approx(2.0));
    CHECK(p["refs"][0] == "f2:side:u6");
    CHECK(p["refs"][1] == "f2:side:u4");
    // A thinner wall fits: open at the top, the U's walls 1 thick.
    Json fits = doc;
    stepOf(fits, "f3")["openFaces"] = Json::array({Json{{"body", "b1"}, {"face", "f2:end"}}});
    stepOf(fits, "f3")["thickness"] = mm(0.5);
    requireOk(c.sync(fits), "f3");
}

TEST_CASE("shell: a body an earlier cut left in two pieces is refused by name, never as an implausible result") {
    Client c;
    // A slot x 20..30 through the whole box leaves b1 as two solids; a shell hollows out one solid, so it says so and changes nothing.
    const Json doc = boxOf(60, 40, 30,
                           Json::array({sketchStep("f3", polygon("s", {{20, -5}, {30, -5}, {30, 45}, {20, 45}})), profileExtrude("f4", "f3", regionOf("s", 4), 30, "cut", "b1"),
                                        shellStep("f5", {"f2:end#1"}, 2, "inside")}));
    const Reply r = c.sync(doc);
    REQUIRE(stateOf(r, "f4") == "ok");
    CHECK(stepResult(r, "f4")["check"]["solids"] == 2);
    REQUIRE(stateOf(r, "f5") == "error");
    CHECK(problemOf(r, "f5") == "shell_failed");
    CHECK(stepResult(r, "f5")["problem"]["message"].get<std::string>().find("2 solids") != std::string::npos);
    CHECK(volumeOf(r, "b1") == doctest::Approx(50.0 * 40.0 * 30.0).epsilon(kTight));
}

TEST_CASE("shell: an unchanged step comes from the cache, a changed thickness or side does not") {
    Client c;
    Json doc = boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, 2, "inside")}));
    const Reply first = c.sync(doc);
    requireOk(first, "f3");
    const Reply again = c.sync(doc);
    CHECK(stepResult(again, "f3")["cached"] == true);
    CHECK(meshKeyOf(again, "b1") == meshKeyOf(first, "b1"));
    stepOf(doc, "f3")["name"] = "Anders benannt";
    CHECK(stepResult(c.sync(doc), "f3")["cached"] == true);
    stepOf(doc, "f3")["thickness"] = mm(3);
    const Reply thicker = c.sync(doc);
    CHECK(stepResult(thicker, "f3")["cached"] == false);
    CHECK(volumeOf(thicker, "b1") == doctest::Approx(72000.0 - 54.0 * 34 * 27).epsilon(kTight));
    stepOf(doc, "f3")["side"] = "outside";
    const Reply outside = c.sync(doc);
    CHECK(stepResult(outside, "f3")["cached"] == false);
    CHECK(volumeOf(outside, "b1") == doctest::Approx(66.0 * 46 * 33 - 72000.0).epsilon(kTight));
    // Suppressed: the body is the box again.
    stepOf(doc, "f3")["suppressed"] = true;
    CHECK(volumeOf(c.sync(doc), "b1") == doctest::Approx(72000.0).epsilon(kTight));
}

TEST_CASE("shell: the document check refuses what no shell can be, with the path") {
    Client c;
    const auto refused = [&](const Json& doc, const std::string& text) {
        INFO(text);
        const Reply r = c.sync(doc);
        CHECK(r.header["type"] == "error");
        CHECK(r.header["code"] == "bad_document");
        CHECK(r.header["message"].get<std::string>().find(text) != std::string::npos);
    };
    const Json valid = boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, 2, "inside")}));
    requireOk(c.sync(valid), "f3");

    Json twice = valid;
    stepOf(twice, "f3")["openFaces"].push_back(Json{{"body", "b1"}, {"face", "f2:end"}});
    refused(twice, "names \"f2:end\" of body b1 a second time");

    Json otherBody = valid;
    stepOf(otherBody, "f3")["openFaces"][0]["body"] = "b9";
    CHECK(c.sync(otherBody).header["code"] == "bad_document");

    Json unit = valid;
    stepOf(unit, "f3")["thickness"] = deg(2);
    refused(unit, "needs the unit mm");

    Json side = valid;
    stepOf(side, "f3")["side"] = "middle";
    CHECK(c.sync(side).header["code"] == "bad_document");

    Json noBody = valid;
    stepOf(noBody, "f3")["body"] = "b9";
    CHECK(c.sync(noBody).header["code"] == "bad_document");
}

TEST_CASE("shell: a face that is gone is reference_lost; a failed step before it gives upstream_failed") {
    Client c;
    checkLost(c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:side:l9"}, 2, "inside")}))), "f3", "openFaces[0]");
    // The extrusion that makes the body finds no region: the shell names it as the step it waits for.
    Json noBody = boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, 2, "inside")}));
    stepOf(noBody, "f2")["profile"]["region"] = "l1,l2,l3";
    const Reply r = c.sync(noBody);
    CHECK(stateOf(r, "f3") == "error");
    CHECK(problemOf(r, "f3") == "upstream_failed");
}

TEST_CASE("shell: the cancel check stops the kernel work") {
    const model::BodyShape box = namedBox("f1", gp_Pnt(0, 0, 0), gp_Pnt(60, 40, 30));
    const model::Named* top = nullptr;
    for (const model::Named& n : box.faces)
        if (n.name == "f1:z1") top = &n;
    REQUIRE(top);
    features::shell::Params p;
    p.step = "f5";
    p.bodyId = "b1";
    p.thickness = 2;
    p.side = "inside";
    p.cancelled = [] { return true; };
    CHECK_THROWS_AS(features::shell::shellBody(box, {top}, p, "Shell f5"), EngineError);
    // Without the cancel the same call makes the shell, its expectation the walls' volume.
    p.cancelled = {};
    const features::KernelStep k = features::shell::shellBody(box, {top}, p, "Shell f5");
    REQUIRE(k.shape);
    CHECK(*k.expect.volume == doctest::Approx(60.0 * 40 * 30 - 56.0 * 36 * 28).epsilon(1e-2));
}

TEST_CASE("shell: the kernel call alone on the plate with 20 holes (S10)") {
    // The plate built directly in the kernel, every part named by its index.
    TopoDS_Shape plate = BRepPrimAPI_MakeBox(100, 60, 10).Shape();
    for (int i = 0; i < 5; ++i)
        for (int j = 0; j < 4; ++j)
            plate = BRepAlgoAPI_Cut(plate, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(15 + i * 17.5, 12 + j * 12, -1), gp_Dir(0, 0, 1)), 3, 12).Shape()).Shape();
    model::BodyShape body;
    body.shape = model::detail::singleSolid(plate);
    body.history.step = "f1";
    model::detail::ShapeMap faces, edges, vertices;
    TopExp::MapShapes(body.shape, TopAbs_FACE, faces);
    TopExp::MapShapes(body.shape, TopAbs_EDGE, edges);
    TopExp::MapShapes(body.shape, TopAbs_VERTEX, vertices);
    const model::Named* top = nullptr;
    for (int i = 1; i <= faces.Extent(); ++i) body.faces.push_back({"f1:f" + std::to_string(i), faces(i)});
    for (int i = 1; i <= edges.Extent(); ++i) body.edges.push_back({"f1:e" + std::to_string(i), edges(i)});
    for (int i = 1; i <= vertices.Extent(); ++i) body.vertices.push_back({"f1:v" + std::to_string(i), vertices(i)});
    for (const model::Named& n : body.faces)
        if (std::abs(model::detail::centreOf(n.shape).Z() - 10.0) < 1e-9) top = &n;
    REQUIRE(top);
    features::shell::Params p;
    p.step = "f5";
    p.bodyId = "b1";
    p.thickness = 1.5;
    p.side = "inside";
    const auto start = std::chrono::steady_clock::now();
    const features::KernelStep k = features::shell::shellBody(body, {top}, p, "Shell f5");
    const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
    REQUIRE(k.shape);
    const double v0 = 60000 - 20 * kPi * 9 * 10;
    const double cavity = ((100 - 3.0) * (60 - 3.0) - 20 * kPi * 4.5 * 4.5) * 8.5;
    CHECK(kernel::measureVolume(*k.shape) == doctest::Approx(v0 - cavity).epsilon(kRound));
    MESSAGE("S10 kernel call alone: " << ms << " ms");
}

TEST_CASE("shell: 24 random boxes against the formula of two boxes, or a clean problem") {
    Client c;
    // A fixed seed (a linear congruential generator): the same 24 inputs on every run (21 shells, 3 refused).
    std::uint64_t seed = 20261204;
    const auto next = [&seed] {
        seed = seed * 6364136223846793005ULL + 1442695040888963407ULL;
        return static_cast<double>(seed >> 33) / static_cast<double>(1ULL << 31);
    };
    const std::vector<std::string> sides = {"inside", "outside", "both"};
    // The faces of the box: x0, x1, y0, y1, z0, z1.
    const std::vector<std::string> names = {"f2:side:l4", "f2:side:l2", "f2:side:l1", "f2:side:l3", "f2:start", "f2:end"};
    int ok = 0, refused = 0;
    for (int i = 0; i < 24; ++i) {
        const double a = 4 + std::round(next() * 60), b = 4 + std::round(next() * 60), h = 4 + std::round(next() * 30);
        // Up to one and a half times the smallest extent, in steps of 0.05: walls that fit and walls that fill the box.
        const double t = 0.5 + std::round(next() * 30 * std::min({a, b, h})) / 20.0;
        const std::string side = sides[static_cast<std::size_t>(next() * 3) % 3];
        std::vector<bool> open(6);
        std::vector<std::string> openNames;
        for (std::size_t f = 0; f < 6; ++f) {
            open[f] = next() < 0.4;
            if (open[f]) openNames.push_back(names[f]);
        }
        INFO("input " << i << ": " << a << " x " << b << " x " << h << ", wall " << t << " " << side << ", " << openNames.size() << " open");
        // The formula: per axis the outer interval (walls grow out by `out`, open faces stay), the inner one (walls come in by `in`, open faces
        // are pushed out by t inside and both, or stay outside); the shell is the outer box minus the common part of the two.
        const double out = side == "inside" ? 0.0 : side == "outside" ? t : t / 2;
        const double in = side == "outside" ? 0.0 : side == "inside" ? t : t / 2;
        const double push = side == "outside" ? 0.0 : t;
        const double extent[3] = {a, b, h};
        double outer = 1.0, common = 1.0;
        bool fits = true;
        int walls = 0;
        for (int axis = 0; axis < 3; ++axis) {
            const bool o0 = open[static_cast<std::size_t>(2 * axis)], o1 = open[static_cast<std::size_t>(2 * axis + 1)];
            const double lo = o0 ? 0.0 : -out, hi = extent[axis] + (o1 ? 0.0 : out);
            const double ilo = o0 ? -push : in, ihi = extent[axis] - (o1 ? -push : in);
            outer *= hi - lo;
            common *= std::max(0.0, std::min(hi, ihi) - std::max(lo, ilo));
            // Walls from both ends (or one wall up to an opening) that fill the extent: refused before the kernel.
            if (!o0 && !o1 && 2 * in >= extent[axis] - 1e-4) fits = false;
            if (o0 != o1 && in >= extent[axis] - 1e-4) fits = false;
            walls += (o0 ? 0 : 1) + (o1 ? 0 : 1);
        }
        // Only two opposite walls left: they fall apart.
        bool splits = false;
        if (walls == 2)
            for (int axis = 0; axis < 3; ++axis)
                if (!open[static_cast<std::size_t>(2 * axis)] && !open[static_cast<std::size_t>(2 * axis + 1)]) splits = true;
        const Reply r = c.sync(boxOf(a, b, h, Json::array({shellStep("f3", openNames, t, side)})));
        REQUIRE(r.header["type"] == "modelResult");
        const std::string state = stateOf(r, "f3");
        if (walls == 0 || !fits) {
            CHECK(state == "error");
            CHECK(problemOf(r, "f3") == "shell_failed");
            ++refused;
        } else if (splits) {
            CHECK(state == "error");
            CHECK(problemOf(r, "f3") == "shell_splits");
            ++refused;
        } else {
            CHECK_MESSAGE(state == "ok", stepResult(r, "f3").dump());
            if (state == "ok") {
                ++ok;
                CHECK(volumeOf(r, "b1") == doctest::Approx(outer - common).epsilon(kTight));
            }
        }
    }
    MESSAGE(ok << " shells, " << refused << " refused");
    CHECK(ok >= 15);
    CHECK(refused >= 3);
    // The engine still answers a plain shell after all of them.
    requireOk(c.sync(boxOf(60, 40, 30, Json::array({shellStep("f3", {"f2:end"}, 2, "inside")}))), "f3");
}
