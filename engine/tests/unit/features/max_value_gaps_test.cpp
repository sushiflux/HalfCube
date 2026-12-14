// Gaps below the largest value: model.maxValue halves an interval, which finds THE limit only when the values that build form one
// stretch from 0 up to it. This test builds a grid of values for a few models and each kind of value the dialogs search (fillet radius, chamfer
// distances and angle, wall thickness, draft angles, offset, taper of both sides) and looks for a value that fails while a larger one builds.
//
// What the grids showed (on 2026-12-13, OCCT 8.0.2; the checks below keep it, so a change of the kernel or of a step that opens a gap shows up here):
//   - box 60 x 40 x 10, cylinder, L-shaped block, block with a 4 mm step, box with a hole: fillet of one edge, of the four top edges, of three edges of a
//     corner, a vertical edge, a re-entrant edge; linear and support-point radii; chamfer with equal distances, the second distance and the angle; shell wall;
//     draft angle (inward, outward, second angle); offset inward; taper of one side and of both sides of an extrusion: every value from 0 up to the
//     largest one builds, nothing above it builds again (grids of 0.1 to 0.5, 0.01 near a limit, and up to the diagonal of the model);
//   - the one gap: a fillet whose arc just touches a neighbouring edge (a hole 1.5 from the rim rounded with exactly 1.5) is an invalid solid for that
//     single value while the values on both sides build.
// So the search finds THE limit, and a value below it can fail at such a coincidence. The words of the dialog say "largest value found", and the manual
// says that a value below it can still fail at a coincidence (the preview then names the failure).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <cmath>
#include <optional>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
const Json kXy{{"kind", "originPlane"}, {"plane", "xy"}};

Json edgeRefs(const std::vector<std::string>& names) {
    Json out = Json::array();
    for (const std::string& n : names) out.push_back(Json{{"body", "b1"}, {"edge", n}});
    return out;
}

Json filletStep(const std::vector<std::string>& edges, double r) {
    return Json{{"id", "f3"}, {"type", "fillet"}, {"name", "f3"}, {"component", "root"}, {"sets", Json::array({Json{{"edges", edgeRefs(edges)}, {"radius", mm(r)}}})}};
}

Json chamferStep(const std::vector<std::string>& edges, const std::string& kind, double distance, double second) {
    Json set{{"edges", edgeRefs(edges)}, {"kind", kind}, {"distance", mm(distance)}};
    if (kind == "twoDistances") set["distance2"] = mm(second);
    if (kind == "distanceAngle") set["angle"] = deg(second);
    return Json{{"id", "f3"}, {"type", "chamfer"}, {"name", "f3"}, {"component", "root"}, {"sets", Json::array({set})}};
}

Json shellStep(double t) {
    return Json{{"id", "f3"}, {"type", "shell"}, {"name", "f3"}, {"component", "root"}, {"body", "b1"},
                {"openFaces", Json::array({Json{{"body", "b1"}, {"face", "f2:end"}}})}, {"thickness", mm(t)}, {"side", "inside"}};
}

Json draftStep(const std::vector<std::string>& faces, double angle, std::optional<double> angle2) {
    Json refs = Json::array();
    for (const std::string& f : faces) refs.push_back(Json{{"body", "b1"}, {"face", f}});
    Json step{{"id", "f3"}, {"type", "draft"}, {"name", "f3"}, {"component", "root"}, {"faces", refs}, {"pull", kXy}, {"angle", deg(angle)}, {"neutral", kXy}};
    if (angle2) step["twoSided"] = Json{{"angle2", deg(*angle2)}};
    return step;
}

Json offsetStep(double d) {
    return Json{{"id", "f3"}, {"type", "offsetFace"}, {"name", "f3"}, {"component", "root"}, {"faces", Json::array({Json{{"body", "b1"}, {"face", "f2:end"}}})},
                {"distance", mm(d)}, {"tool", "offsetFace"}};
}

// An L-shaped block (60 x 40 with the corner 30 x 20 cut away), six fixed points, region "l1,...,l6".
Json lSketch() {
    const double xs[6] = {0, 60, 60, 30, 30, 0}, ys[6] = {0, 0, 20, 20, 40, 40};
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (int i = 0; i < 6; ++i) {
        const std::string p = "p" + std::to_string(i + 1);
        s["points"].push_back(point(p, xs[i], ys[i]));
        s["constraints"].push_back(constraint("k" + std::to_string(i + 1), "fix", {p}));
    }
    for (int i = 0; i < 6; ++i) s["lines"].push_back(line("l" + std::to_string(i + 1), "p" + std::to_string(i + 1), "p" + std::to_string((i + 1) % 6 + 1)));
    return s;
}

Json lDocument(const Json& steps) {
    Json timeline = Json::array({sketchStep("f1", lSketch()), profileExtrude("f2", "f1", "l1,l2,l3,l4,l5,l6", 10, "newBody", "b1")});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

Json cylinderDocument(const Json& steps) {
    Json timeline = Json::array({sketchStep("f1", disc("1", 0, 0, 10)), profileExtrude("f2", "f1", "c1", 30, "newBody", "b1")});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

// What a grid of values showed: which of them build.
struct Scan {
    std::vector<double> values;
    std::vector<bool> builds;
    double largest = 0.0;          // the largest value that builds (0: none)
    std::vector<double> gaps;      // values that fail although a larger one builds
    std::vector<double> islands;   // values that build above the first failing value, i.e. the end of every stretch of building values after a gap
};

// Builds the document at every value of the grid (build(v) gives the document for the value v) and notes which step f3 builds.
template <class Build>
Scan scan(Client& c, double from, double to, double stepBy, Build build, const char* step = "f3") {
    Scan s;
    for (double v = from; v <= to + 1e-9; v += stepBy) {
        const Reply r = c.sync(build(v));
        s.values.push_back(v);
        s.builds.push_back(stateOf(r, step) != "error");
    }
    for (std::size_t i = 0; i < s.values.size(); ++i)
        if (s.builds[i]) s.largest = s.values[i];
    bool failed = false;
    for (std::size_t i = 0; i < s.values.size(); ++i) {
        if (!s.builds[i]) failed = true;
        else if (failed) s.islands.push_back(s.values[i]);
        if (!s.builds[i] && s.values[i] < s.largest) s.gaps.push_back(s.values[i]);
    }
    return s;
}

// A case that has no gap: some value builds, and no value below the largest one that builds fails.
void noGaps(const char* name, const Scan& s) {
    CHECK_MESSAGE(s.largest > 0.0, name << ": no value of the grid builds");
    CHECK_MESSAGE(s.gaps.empty(), name << ": " << s.gaps.size() << " failing values below the largest building one (" << s.largest << "), the first at " << (s.gaps.empty() ? 0.0 : s.gaps[0]));
}

} // namespace

TEST_CASE("max value gaps: fillets of a box, a cylinder and an L-shaped block") {
    Client c;
    const Scan one = scan(c, 0.1, 14.0, 0.1, [&](double r) { return boxDocument(Json::array({filletStep({"f2:end:l1"}, r)})); });
    noGaps("box, one top edge", one);
    const Scan ring = scan(c, 0.1, 14.0, 0.1, [&](double r) { return boxDocument(Json::array({filletStep({"f2:end:l1", "f2:end:l2", "f2:end:l3", "f2:end:l4"}, r)})); });
    noGaps("box, the four top edges", ring);
    const Scan vertical = scan(c, 0.1, 45.0, 0.5, [&](double r) { return boxDocument(Json::array({filletStep({"f2:lateral:p3"}, r)})); });
    noGaps("box, one vertical edge", vertical);
    const Scan cyl = scan(c, 0.1, 14.0, 0.1, [&](double r) { return cylinderDocument(Json::array({filletStep({"f2:end:c1"}, r)})); });
    noGaps("cylinder, top edge", cyl);
    const Scan inner = scan(c, 0.1, 45.0, 0.5, [&](double r) { return lDocument(Json::array({filletStep({"f2:lateral:p4"}, r)})); });
    noGaps("L block, re-entrant vertical edge", inner);
    const Scan outer = scan(c, 0.1, 14.0, 0.1, [&](double r) { return lDocument(Json::array({filletStep({"f2:end:l4"}, r)})); });
    noGaps("L block, top edge of the re-entrant wall", outer);
}

TEST_CASE("max value gaps: chamfers") {
    Client c;
    const std::vector<std::string> top{"f2:end:l1"};
    const Scan equal = scan(c, 0.1, 14.0, 0.1, [&](double d) { return boxDocument(Json::array({chamferStep(top, "equal", d, 0)})); });
    noGaps("chamfer equal, one top edge", equal);
    const Scan second = scan(c, 0.1, 45.0, 0.5, [&](double d) { return boxDocument(Json::array({chamferStep(top, "twoDistances", 3, d)})); });
    noGaps("chamfer second distance (first 3)", second);
    const Scan angle = scan(c, 1.0, 89.5, 0.5, [&](double a) { return boxDocument(Json::array({chamferStep(top, "distanceAngle", 3, a)})); });
    noGaps("chamfer angle (first distance 3)", angle);
}

TEST_CASE("max value gaps: shell, draft, offset and taper") {
    Client c;
    const Scan shell = scan(c, 0.1, 14.0, 0.1, [&](double t) { return boxDocument(Json::array({shellStep(t)})); });
    noGaps("shell wall, top open", shell);
    const std::vector<std::string> sides{"f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4"};
    const auto tall = [](Json doc) {
        stepOf(doc, "f2")["distance"] = mm(30);
        return doc;
    };
    const Scan draft = scan(c, 0.5, 89.5, 0.5, [&](double a) { return tall(boxDocument(Json::array({draftStep(sides, a, std::nullopt)}))); });
    noGaps("draft angle, four sides", draft);
    const Scan draftOut = scan(c, 0.5, 89.5, 0.5, [&](double a) { return tall(boxDocument(Json::array({draftStep(sides, -a, std::nullopt)}))); });
    noGaps("draft angle outward, four sides", draftOut);
    const Scan draft2 = scan(c, 0.5, 89.5, 0.5, [&](double a) { return tall(boxDocument(Json::array({draftStep(sides, 3, a)}))); });
    noGaps("draft second angle (first 3)", draft2);
    const Scan offsetIn = scan(c, 0.1, 14.0, 0.1, [&](double d) { return boxDocument(Json::array({offsetStep(-d)})); });
    noGaps("offset of the top face inward", offsetIn);
    const auto tapered = [](double t1, double t2) {
        Json doc = boxDocument();
        Json& f2 = stepOf(doc, "f2");
        f2["extent"] = "twoSides";
        f2["distance"] = mm(10);
        f2["distance2"] = mm(10);
        f2["taper"] = deg(t1);
        f2["taper2"] = deg(t2);
        return doc;
    };
    const Scan taper = scan(c, 0.5, 89.5, 0.5, [&](double a) {
        Json doc = boxDocument();
        stepOf(doc, "f2")["taper"] = deg(a);
        return doc;
    }, "f2");
    noGaps("taper of a one-sided extrusion", taper);
    const Scan taperIn1 = scan(c, 0.5, 89.5, 0.5, [&](double a) { return tapered(a, 0); }, "f2");
    noGaps("two sides: taper of side 1 (side 2 straight)", taperIn1);
    const Scan taperIn2 = scan(c, 0.5, 89.5, 0.5, [&](double a) { return tapered(3, a); }, "f2");
    noGaps("two sides: taper of side 2 (side 1 is 3)", taperIn2);
    const Scan taperOut = scan(c, 0.5, 89.5, 0.5, [&](double a) { return tapered(-a, 0); }, "f2");
    noGaps("two sides: taper outward of side 1", taperOut);
}

namespace {

Json filletVariable(const std::vector<std::string>& edges, double r, const Json& variable) {
    Json step = filletStep(edges, r);
    step["sets"][0]["variable"] = variable;
    return step;
}

// The box with a hole of radius 5 at (45, 20), cut through the body from the base plane (sketch f3, cut f4).
Json holeDocument(const Json& steps) {
    Json timeline = Json::array({sketchStep("f1", rectangle()), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"), sketchStep("f3h", disc("1", 45, 20, 5)),
                                 profileExtrude("f4", "f3h", "c1", 10, "cut", "b1")});
    for (const Json& s : steps) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f2")}));
}

} // namespace

TEST_CASE("max value gaps: corners with three edges, a hole near an edge, variable radii, and a fine grid at the limit") {
    Client c;
    // Two top edges and the vertical edge between them meet in one corner: the vertex blend asks more than the edges alone.
    const std::vector<std::string> corner{"f2:end:l1", "f2:end:l2", "f2:lateral:p2"};
    const Scan three = scan(c, 0.1, 14.0, 0.1, [&](double r) { return boxDocument(Json::array({filletStep(corner, r)})); });
    noGaps("box, three edges of one corner", three);
    // Fine grid around the limit of one top edge (10 high).
    const Scan fine = scan(c, 9.0, 10.5, 0.01, [&](double r) { return boxDocument(Json::array({filletStep({"f2:end:l1"}, r)})); });
    noGaps("box, one top edge, grid 0.01 near 10", fine);
    const Scan fineRing = scan(c, 9.0, 10.5, 0.01, [&](double r) { return boxDocument(Json::array({filletStep({"f2:end:l1", "f2:end:l2", "f2:end:l3", "f2:end:l4"}, r)})); });
    noGaps("box, four top edges, grid 0.01 near 10", fineRing);
    // Variable radius: the start 2, the end grows; the end of the set 4 with a point in the middle.
    const Scan linear = scan(c, 0.1, 14.0, 0.1, [&](double e) {
        return boxDocument(Json::array({filletVariable({"f2:end:l1"}, 2, Json{{"kind", "linear"}, {"end", mm(e)}})}));
    });
    noGaps("linear radius, end grows (start 2)", linear);
    const Scan point = scan(c, 0.1, 14.0, 0.1, [&](double e) {
        return boxDocument(Json::array({filletVariable({"f2:end:l1"}, 2, Json{{"kind", "points"}, {"points", Json::array({Json{{"at", 0.5}, {"radius", mm(e)}}})}})}));
    });
    noGaps("support point in the middle grows (ends 2)", point);
    // The hole near the edge: its names come from the answer.
    const Reply held = c.sync(holeDocument(Json::array()));
    std::string holeEdge;
    for (const std::string& n : edgeNames(held, "b1"))
        if (n.find(":end:") != std::string::npos && n.find("c1") != std::string::npos) holeEdge = n;
    if (!holeEdge.empty()) {
        const Scan hole = scan(c, 0.1, 14.0, 0.1, [&](double r) { return holeDocument(Json::array({filletStep({holeEdge}, r)})); });
        noGaps("box with a hole, the hole's top edge", hole);
    }
}

namespace {

// A block with a narrow step: 60 x 40, the corner 4 x 20 taken out (the step's top edge l3 is 4 long).
Json stepDocument(const Json& steps) {
    const double xs[6] = {0, 60, 60, 56, 56, 0}, ys[6] = {0, 0, 20, 20, 40, 40};
    Json s{{"points", Json::array()}, {"lines", Json::array()}, {"circles", Json::array()}, {"constraints", Json::array()}};
    for (int i = 0; i < 6; ++i) {
        const std::string p = "p" + std::to_string(i + 1);
        s["points"].push_back(point(p, xs[i], ys[i]));
        s["constraints"].push_back(constraint("k" + std::to_string(i + 1), "fix", {p}));
    }
    for (int i = 0; i < 6; ++i) s["lines"].push_back(line("l" + std::to_string(i + 1), "p" + std::to_string(i + 1), "p" + std::to_string((i + 1) % 6 + 1)));
    Json timeline = Json::array({sketchStep("f1", s), profileExtrude("f2", "f1", "l1,l2,l3,l4,l5,l6", 10, "newBody", "b1")});
    for (const Json& st : steps) timeline.push_back(st);
    return document(timeline, Json::array({body("b1", "f2")}));
}

} // namespace

TEST_CASE("max value gaps: short edges and a hole near the rim") {
    Client c;
    // The short step edge (4 long) is rounded alone: the arc swallows its neighbours at some radius.
    const Scan shortEdge = scan(c, 0.05, 14.0, 0.05, [&](double r) { return stepDocument(Json::array({filletStep({"f2:end:l3"}, r)})); });
    noGaps("block with a 4 mm step, the step's top edge", shortEdge);
    const Scan wall = scan(c, 0.05, 14.0, 0.05, [&](double r) { return stepDocument(Json::array({filletStep({"f2:end:l4"}, r)})); });
    noGaps("block with a 4 mm step, the long wall's top edge", wall);
    const Scan stepCorner = scan(c, 0.05, 25.0, 0.05, [&](double r) { return stepDocument(Json::array({filletStep({"f2:lateral:p4"}, r)})); });
    noGaps("block with a 4 mm step, the vertical re-entrant edge", stepCorner);
}

TEST_CASE("max value gaps: far above the limit (up to the diagonal of the model) nothing builds again") {
    Client c;
    // 60 x 40 x 10: the diagonal is 72.4. A search that starts at the diagonal and halves is right only if nothing above the first failing value builds.
    const Scan topEdge = scan(c, 0.5, 75.0, 0.5, [&](double r) { return boxDocument(Json::array({filletStep({"f2:end:l1"}, r)})); });
    noGaps("box, one top edge, up to 75", topEdge);
    const Scan ring = scan(c, 0.5, 75.0, 0.5, [&](double r) { return boxDocument(Json::array({filletStep({"f2:end:l1", "f2:end:l2", "f2:end:l3", "f2:end:l4"}, r)})); });
    noGaps("box, four top edges, up to 75", ring);
    const Scan shell = scan(c, 0.5, 75.0, 0.5, [&](double t) { return boxDocument(Json::array({shellStep(t)})); });
    noGaps("shell wall, up to 75", shell);
    const Scan chamfer = scan(c, 0.5, 75.0, 0.5, [&](double d) { return boxDocument(Json::array({chamferStep({"f2:end:l1"}, "equal", d, 0)})); });
    noGaps("chamfer equal, up to 75", chamfer);
    const Scan lVertical = scan(c, 0.5, 75.0, 0.5, [&](double r) { return lDocument(Json::array({filletStep({"f2:lateral:p4"}, r)})); });
    noGaps("L block, re-entrant vertical edge, up to 75", lVertical);
}

TEST_CASE("max value gaps: the one gap found is a single value, where the arc just touches a neighbouring edge") {
    Client c;
    // A hole of radius 4.5 whose edge is 1.5 from the rim of the plate: rounding it with exactly 1.5 puts the arc's end on the rim edge, which the kernel
    // answers with an invalid solid (BRepCheck_IntersectingWires); every smaller radius and every larger one builds. So "builds below the maximum" is
    // true for every value except such coincidences; a value that falls on one is reported by the preview with its own message.
    Json timeline = Json::array({sketchStep("f1", rectangle()), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"), sketchStep("f3h", disc("1", 54, 20, 4.5)),
                                 profileExtrude("f4", "f3h", "c1", 10, "cut", "b1")});
    const Json base = document(timeline, Json::array({body("b1", "f2")}));
    const auto at = [&](double r) {
        Json d = base;
        d["timeline"].push_back(filletStep({"f4:end:c1"}, r));
        return c.sync(d);
    };
    for (double r : {1.0, 1.49, 1.4999, 1.5001, 1.51, 2.0}) CHECK_MESSAGE(stateOf(at(r), "f3") != "error", "radius " << r);
    const Reply touching = at(1.5);
    CHECK(stateOf(touching, "f3") == "error");
    CHECK(problemOf(touching, "f3") == "result_invalid");
    // The grid of 0.005 around it (which does not hit 1.5 exactly) shows no gap: the failing set is that one value.
    const Scan fine = scan(c, 1.3, 1.7, 0.005, [&](double r) {
        Json d = base;
        d["timeline"].push_back(filletStep({"f4:end:c1"}, r));
        return d;
    });
    noGaps("hole 1.5 from the rim, grid 0.005 around 1.5", fine);
}
