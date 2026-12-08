// The sketch format of protocol 9: the curve lists arcs, ellipses, splines, conics, texts and patterns, the line
// role centerline and the new constraint and dimension kinds.
// - A sketch without them is read and written byte for byte as before: the step keys of the recorded sketches
//   (tests/fixtures/engine/solve-*.json) are the SHA-256 values they had with the protocol 8 reader and writer.
// - Every reading rule refuses with bad_document (or limit_exceeded) and names the path.
// - The solver solves every new curve and kind (status, degrees of freedom and the geometric result are checked); only
//   what says nothing, such as a line collinear with itself, is refused as bad_document naming the sketch path.
#include "core/engine.hpp"
#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/document.hpp"
#include "sketch/sketch_solver.hpp"

#include <boost/hash2/sha2.hpp>
#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <optional>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <functional>
#include <map>
#include <numbers>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

using namespace hc;

namespace {

// ------------------------------------------------------------------------------------------------ engine client

class CaptureOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>* /*payload*/) override { replies.push_back(Json::parse(header)); }
    std::vector<Json> replies;
};

class Client {
public:
    Client() : engine_(out_, EngineOptions{}) {
        call(Json{{"type", "hello"}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}});
    }
    Json call(Json msg) {
        msg["id"] = ++id_;
        engine_.receive(msg.dump(), {});
        while (engine_.runNext(false)) {
        }
        REQUIRE_FALSE(out_.replies.empty());
        return out_.replies.back();
    }
    Json solve(const Json& sketch) {
        return call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}});
    }
    Json sync(const Json& document) {
        return call(Json{{"type", "model.sync"}, {"revision", ++revision_}, {"document", document}, {"purpose", "commit"}});
    }

private:
    CaptureOutput out_;
    Engine engine_;
    std::int64_t id_ = 0;
    std::int64_t revision_ = 0;
};

// A document with one sketch step on the xy plane and nothing else.
Json sketchDocument(const Json& sketch) {
    return Json{{"format", protocol::kDocumentFormat},
                {"documentId", "doc-format"},
                {"settings", {{"lengthUnit", "mm"}}},
                {"nextId", 500},
                {"parameters", Json::array()},
                {"components", Json::array({{{"id", "root"}, {"name", "Teil"}, {"bodies", Json::array()}}})},
                {"timeline", Json::array({{{"id", "f1"},
                                           {"type", "sketch"},
                                           {"name", "Skizze1"},
                                           {"component", "root"},
                                           {"visible", true},
                                           {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                                           {"sketch", sketch}}})}};
}

// ------------------------------------------------------------------------------------------------ sketch builders

Json mm(double v) { return Json{{"value", v}, {"unit", "mm"}}; }
Json deg(double v) { return Json{{"value", v}, {"unit", "deg"}}; }
Json point(const std::string& id, double x, double y) { return Json{{"id", id}, {"x", x}, {"y", y}}; }
Json line(const std::string& id, const std::string& a, const std::string& b, bool construction = false) {
    return Json{{"id", id}, {"p1", a}, {"p2", b}, {"construction", construction}};
}
Json circle(const std::string& id, const std::string& center, double r) { return Json{{"id", id}, {"center", center}, {"radius", r}, {"construction", false}}; }
Json arc(const std::string& id, const std::string& c, const std::string& s, const std::string& e) {
    return Json{{"id", id}, {"center", c}, {"start", s}, {"end", e}, {"construction", false}};
}
Json constraint(const std::string& id, const std::string& kind, std::vector<std::string> refs) { return Json{{"id", id}, {"kind", kind}, {"refs", refs}}; }
Json dimension(const std::string& id, const std::string& kind, std::vector<std::string> refs, Json value, bool driving = true) {
    return Json{{"id", id}, {"kind", kind}, {"refs", refs}, {"value", value}, {"driving", driving}, {"label", {{"x", 0.0}, {"y", 0.0}}}};
}
Json plain(Json points, Json lines = Json::array(), Json circles = Json::array(), Json constraints = Json::array()) {
    return Json{{"points", std::move(points)}, {"lines", std::move(lines)}, {"circles", std::move(circles)}, {"constraints", std::move(constraints)}};
}

// A sketch that uses every list of protocol 9 once, valid by every reading rule:
// line l1 (p1-p2), centre line l2 (p1-p3), circle c1 at p4 and its pattern copy c2 at p5, arc r1 (center a0, a1 -> a2),
// ellipse e1 (e0, e2, e3), control point spline n1 (degree 3, poles s1..s4), fit point spline n2 (degree 3, fit points z1, z2,
// z3 at the knots 0, 10, 20, poles z1, g1, g2, g3, z3), periodic spline n3 (poles h1..h4), conic o1 (q1, q2, q3, rho 0.4),
// text t1 (anchor ta, direction td, one square outline), rectangular pattern m1 (c1 -> c2) and circular pattern m2 (point w1
// -> w2 about the origin, the third copy suppressed).
Json fullSketch() {
    Json points = Json::array({point("p1", 0, 0),       point("p2", 40, 0),   point("p3", 0, 40),   point("p4", 100, 100), point("p5", 110, 100),
                               point("a0", 200, 0),     point("a1", 210, 0),  point("a2", 200, 10), point("e0", 300, 0),   point("e2", 320, 0),
                               point("e3", 300, 10),    point("s1", 0, 200),  point("s2", 10, 210), point("s3", 20, 190),  point("s4", 30, 200),
                               point("z1", 0, 300),     point("g1", 3, 303),  point("z2", 10, 310), point("g2", 15, 305),  point("g3", 18, 302),
                               point("z3", 20, 300),    point("h1", 100, 300), point("h2", 110, 300), point("h3", 110, 310), point("h4", 100, 310),
                               point("q1", 200, 200),   point("q2", 210, 220), point("q3", 220, 200), point("ta", 300, 300), point("td", 310, 300),
                               point("w1", 50, 0),      point("w2", -25, 43.30127018922193)});
    Json lines = Json::array({line("l1", "p1", "p2"), line("l2", "p1", "p3", true)});
    lines[1]["role"] = "centerline";
    Json s = plain(points, lines, Json::array({circle("c1", "p4", 3), circle("c2", "p5", 3)}), Json::array());
    s["arcs"] = Json::array({arc("r1", "a0", "a1", "a2")});
    s["ellipses"] = Json::array({{{"id", "e1"}, {"center", "e0"}, {"majorEnd", "e2"}, {"minorEnd", "e3"}, {"construction", false}}});
    s["splines"] = Json::array({{{"id", "n1"},
                                 {"degree", 3},
                                 {"poles", {"s1", "s2", "s3", "s4"}},
                                 {"knots", {0.0, 1.0}},
                                 {"mults", {4, 4}},
                                 {"construction", false}},
                                {{"id", "n2"},
                                 {"degree", 3},
                                 {"poles", {"z1", "g1", "g2", "g3", "z3"}},
                                 {"knots", {0.0, 10.0, 20.0}},
                                 {"mults", {4, 1, 4}},
                                 {"fit", Json::array({{{"point", "z1"}, {"knot", 0}}, {{"point", "z2"}, {"knot", 1}}, {{"point", "z3"}, {"knot", 2}}})},
                                 {"construction", false}},
                                {{"id", "n3"},
                                 {"degree", 3},
                                 {"poles", {"h1", "h2", "h3", "h4"}},
                                 {"knots", {0.0, 1.0, 2.0, 3.0, 4.0}},
                                 {"mults", {1, 1, 1, 1, 1}},
                                 {"periodic", true},
                                 {"construction", false}}});
    s["conics"] = Json::array({{{"id", "o1"}, {"start", "q1"}, {"apex", "q2"}, {"end", "q3"}, {"rho", {{"value", 0.4}}}, {"construction", false}}});
    s["texts"] = Json::array({{{"id", "t1"},
                               {"text", "I"},
                               {"font", "Geist"},
                               {"weight", 400},
                               {"height", mm(5)},
                               {"anchor", "ta"},
                               {"direction", "td"},
                               {"advance", 10.0},
                               {"contours", Json::array({{{"path", {0, 1, 0, 1, 2, 0, 1, 2, 5, 1, 1, 5, 3, 1.5, 3, 1, 2, 1, 0}}}})},
                               {"construction", false}}});
    s["patterns"] = Json::array({{{"id", "m1"},
                                  {"kind", "rectangular"},
                                  {"sources", {"c1"}},
                                  {"count1", 2},
                                  {"direction1", deg(0)},
                                  {"spacing1", mm(10)},
                                  {"instances", Json::array({{{"index", {1, 0}}, {"copies", {"c2"}}}})}},
                                 {{"id", "m2"},
                                  {"kind", "circular"},
                                  {"sources", {"w1"}},
                                  {"count1", 3},
                                  {"center", "@origin"},
                                  {"angle", deg(360)},
                                  {"instances", Json::array({{{"index", {1}}, {"copies", {"w2"}}}, {{"index", {2}}, {"copies", Json::array()}, {"suppressed", true}}})}}});
    return s;
}

protocol::SketchData data(const Json& sketch) {
    protocol::SketchData d;
    protocol::read(sketch, d, "test", "sketch");
    return d;
}

// The EngineError of reading the sketch; fails the test when it reads.
EngineError refusal(const Json& sketch) {
    const protocol::SketchData d = data(sketch);
    try {
        model::toSketch(d, "sketch");
    } catch (const EngineError& e) {
        return e;
    }
    FAIL("the sketch was read, but a refusal was expected");
    return EngineError("none", "");
}

bool contains(const std::string& text, const std::string& part) { return text.find(part) != std::string::npos; }

std::string sha256(const std::string& text) {
    boost::hash2::sha2_256 h;
    h.update(text.data(), text.size());
    const auto digest = h.result();
    std::string hex;
    char buf[3];
    for (const auto byte : digest) {
        std::snprintf(buf, sizeof buf, "%02x", static_cast<unsigned>(byte));
        hex += buf;
    }
    return hex;
}

Json readFixture(const std::filesystem::path& file) {
    std::ifstream in(file, std::ios::binary);
    REQUIRE(in.good());
    std::stringstream text;
    text << in.rdbuf();
    return Json::parse(text.str());
}

} // namespace

// ------------------------------------------------------------------------------------------------ keys

TEST_CASE("sketch format: the recorded sketches keep their step keys byte for byte (protocol 8 values)") {
    // SHA-256 of protocol::toJsonValue(sketch).dump() for command.sketch of every recorded sketch.solve, computed with the
    // reader and writer of protocol 8 (engine/src/generated/protocol.hpp of protocol 8, 2026-12-01). This text is the
    // sketch part of the step key (features/sketch.cpp, SketchKind::key), so equal values mean equal step and mesh keys. A
    // new or re-recorded fixture whose sketch input changes needs its value here; a value that changes for an unchanged
    // sketch means the format of old sketches changed.
    const std::map<std::string, std::string> expected = {
        {"solve-conflict.json", "3906e2d6966ab51a04f64404c7b654ef27fba8341e95f307a687060fc708068e"},
        {"solve-drag-fixed.json", "6b5130dc1a229dd5c9a027794a1e8ceb4658e60899d8238994424255678cdfe4"},
        {"solve-drag-free.json", "f9c17f8a0ed05ab6662302ebfa1fea53d11a894abdc6225ecb1c405ebc652d5a"},
        {"solve-drag-sizes.json", "86984c193e34a04c2cdaef6cdbd9799e59967ee83662663a107414bd60eeeb6d"},
        {"solve-face-frame.json", "e4b3b6d8d5121b7a4b1d475e33fb9c3ae57b963e63f106c5194ba67b60942a04"},
        {"solve-face-split.json", "db0fe6eb25e78c13d3c5060587628b3a310b8960b2655039e5f8837648763a3d"},
        {"solve-mixed.json", "6b9e270eb78781303e8177bd7e91226af1cc926b3d202a8d45947508ea305f8a"},
        {"solve-profiles-hole.json", "37b652088d39713acf1da9b9fa7dc62921d5b35438b583d44e1a02cdccabe25a"},
        {"solve-profiles-rectangle-xz.json", "6b5130dc1a229dd5c9a027794a1e8ceb4658e60899d8238994424255678cdfe4"},
        {"solve-rectangle-0.json", "a4f0cd995f2d979c9902d38b3efc03743751ae707554382f49ee9478f1a70fe4"},
        {"solve-rectangle-1.json", "f9c17f8a0ed05ab6662302ebfa1fea53d11a894abdc6225ecb1c405ebc652d5a"},
        {"solve-rectangle-2.json", "86984c193e34a04c2cdaef6cdbd9799e59967ee83662663a107414bd60eeeb6d"},
        {"solve-rectangle-3.json", "6b5130dc1a229dd5c9a027794a1e8ceb4658e60899d8238994424255678cdfe4"},
        {"solve-reference.json", "9f04a4f783e23f0ce2baff2d1ddf0e0c95131a79932201038c5f191495b39fae"},
    };
    std::map<std::string, std::string> found;
    for (const auto& entry : std::filesystem::directory_iterator(HC_ENGINE_FIXTURES_DIR)) {
        const std::string name = entry.path().filename().string();
        if (name.rfind("solve-", 0) != 0 || entry.path().extension() != ".json") continue;
        const Json fixture = readFixture(entry.path());
        const protocol::SketchData d = data(fixture.at("command").at("sketch"));
        const std::string text = protocol::toJsonValue(d).dump();
        found[name] = sha256(text);
        // Nothing of protocol 9 is written for a sketch that does not use it.
        for (const char* key : {"\"arcs\"", "\"ellipses\"", "\"splines\"", "\"conics\"", "\"texts\"", "\"patterns\"", "\"role\""}) {
            INFO(name, " ", key);
            CHECK_FALSE(contains(text, key));
        }
        // And it reads into a sketch without any of the new lists.
        const sketch::Sketch s = model::toSketch(d, "sketch");
        CHECK(s.arcs.empty());
        CHECK(s.ellipses.empty());
        CHECK(s.patterns.empty());
    }
    CHECK(found.size() == 14);
    for (const auto& [name, hash] : expected) {
        INFO(name);
        REQUIRE(found.count(name) == 1);
        CHECK(found.at(name) == hash);
    }
    for (const auto& [name, hash] : found) {
        INFO("fixture without an expected key: ", name);
        CHECK(expected.count(name) == 1);
    }
}

TEST_CASE("sketch format: the new lists and the role are written only when present, and read back unchanged") {
    const Json full = fullSketch();
    const std::string once = protocol::toJsonValue(data(full)).dump();
    const std::string twice = protocol::toJsonValue(data(Json::parse(once))).dump();
    CHECK(once == twice);
    for (const char* key : {"\"arcs\"", "\"ellipses\"", "\"splines\"", "\"conics\"", "\"texts\"", "\"patterns\"", "\"role\":\"centerline\""}) {
        INFO(key);
        CHECK(contains(once, key));
    }
    // An absent optional field stays absent (the application removes empty lists instead of writing [], see the plan).
    Json withoutRole = full;
    withoutRole["lines"][1].erase("role");
    CHECK_FALSE(contains(protocol::toJsonValue(data(withoutRole)).dump(), "\"role\""));
}

// ------------------------------------------------------------------------------------------------ reading

TEST_CASE("sketch format: a sketch with every new list is read into the engine's model") {
    const sketch::Sketch s = model::toSketch(data(fullSketch()), "sketch");
    REQUIRE(s.lines.size() == 2);
    CHECK_FALSE(s.lines[0].centerline);
    CHECK(s.lines[1].centerline);
    CHECK(s.lines[1].construction);

    REQUIRE(s.arcs.size() == 1);
    CHECK(s.arcs[0].radius == doctest::Approx(10.0));
    CHECK_FALSE(s.arcs[0].construction);
    CHECK_FALSE(s.arcs[0].fixed);

    REQUIRE(s.ellipses.size() == 1);
    CHECK(s.ellipses[0].majorEnd == "e2");

    REQUIRE(s.splines.size() == 3);
    CHECK_FALSE(s.splines[0].isFit());
    CHECK(s.splines[1].isFit());
    REQUIRE(s.splines[1].fit.size() == 3);
    CHECK(s.splines[1].fit[1].point == "z2");
    CHECK(s.splines[1].fit[1].knot == 1);
    CHECK(s.splines[1].mults == std::vector<int>{4, 1, 4});
    CHECK_FALSE(s.splines[1].freeStart);
    CHECK(s.splines[2].periodic);

    REQUIRE(s.conics.size() == 1);
    CHECK(s.conics[0].rho == doctest::Approx(0.4));

    REQUIRE(s.texts.size() == 1);
    REQUIRE(s.texts[0].contours.size() == 1);
    const sketch::TextContour& outline = s.texts[0].contours[0];
    CHECK(outline.startX == 1.0);
    CHECK(outline.startY == 0.0);
    REQUIRE(outline.segments.size() == 4);
    CHECK(outline.segments[0].kind == sketch::SegmentKind::Line);
    CHECK(outline.segments[2].kind == sketch::SegmentKind::Line);
    CHECK(outline.segments[3].kind == sketch::SegmentKind::Cubic);
    CHECK(outline.segments[3].c1x == 1.5);
    CHECK(outline.segments[3].x == 1.0);
    CHECK(outline.segments[3].y == 0.0);

    REQUIRE(s.patterns.size() == 2);
    CHECK(s.patterns[0].kind == sketch::PatternKind::Rectangular);
    CHECK(s.patterns[0].spacing1 == 10.0);
    CHECK(s.patterns[0].count2 == 1);
    CHECK(s.patterns[1].kind == sketch::PatternKind::Circular);
    CHECK(s.patterns[1].center == "@origin");
    CHECK(s.patterns[1].angle == doctest::Approx(2.0 * 3.141592653589793));
    REQUIRE(s.patterns[1].instances.size() == 2);
    CHECK(s.patterns[1].instances[1].suppressed);
}

TEST_CASE("sketch format: the new constraint and dimension kinds map onto the engine's types") {
    using T = sketch::ConstraintType;
    const auto mapped = [](Json entry) {
        Json s = fullSketch();
        s["constraints"].push_back(std::move(entry));
        const sketch::Sketch read = model::toSketch(data(s), "sketch");
        REQUIRE(read.constraints.size() == 1);
        return read.constraints[0];
    };
    const sketch::Constraint tangent = mapped(constraint("k1", "tangent", {"r1", "l1"}));
    CHECK(tangent.type == T::Tangent);
    CHECK(tangent.refs == std::vector<std::string>{"l1", "r1"});  // the line first
    CHECK(mapped(constraint("k1", "tangent", {"e1", "n1"})).type == T::Tangent);
    CHECK(mapped(constraint("k1", "midpoint", {"p4", "l1"})).type == T::Midpoint);
    CHECK(mapped(constraint("k1", "midpoint", {"p4", "r1"})).type == T::MidpointArc);
    CHECK(mapped(constraint("k1", "concentric", {"c1", "e1"})).type == T::Concentric);
    CHECK(mapped(constraint("k1", "collinear", {"l1", "l2"})).type == T::Collinear);
    CHECK(mapped(constraint("k1", "symmetric", {"p4", "p5", "l2"})).type == T::Symmetric);
    CHECK(mapped(constraint("k1", "symmetric", {"p4", "p5", "p1"})).type == T::SymmetricPoint);
    CHECK(mapped(constraint("k1", "symmetric", {"c1", "c2", "l2"})).type == T::SymmetricCurves);
    CHECK(mapped(constraint("k1", "equal", {"r1", "c1"})).type == T::EqualArc);
    CHECK(mapped(constraint("k1", "equal", {"c1", "c2"})).type == T::EqualRadius);
    CHECK(mapped(constraint("k1", "pointOnCurve", {"p4", "r1"})).type == T::PointOnArc);
    CHECK(mapped(constraint("k1", "pointOnCurve", {"p4", "e1"})).type == T::PointOnEllipse);
    CHECK(mapped(constraint("k1", "pointOnCurve", {"p4", "n2"})).type == T::PointOnSpline);
    CHECK(mapped(constraint("k1", "pointOnCurve", {"p4", "o1"})).type == T::PointOnSpline);
    CHECK(mapped(dimension("d1", "radius", {"r1"}, mm(10))).type == T::Radius);
    CHECK(mapped(dimension("d1", "diameter", {"r1"}, mm(20))).type == T::Diameter);
    CHECK(mapped(dimension("d1", "arcLength", {"r1"}, mm(15))).type == T::ArcLength);
    CHECK(mapped(dimension("d1", "majorRadius", {"e1"}, mm(20))).type == T::MajorRadius);
    CHECK(mapped(dimension("d1", "minorRadius", {"e1"}, mm(10))).type == T::MinorRadius);
    const sketch::Constraint rim = mapped(dimension("d1", "distance", {"r1", "p4"}, mm(5)));
    CHECK(rim.type == T::DistancePointCircle);
    CHECK(rim.refs == std::vector<std::string>{"p4", "r1"});
    CHECK(mapped(constraint("k1", "symmetric", {"e1", "e1", "l2"})).type == T::SymmetricCurves);
}

TEST_CASE("sketch format: every reading rule refuses with bad_document and names the path") {
    struct Case {
        const char* name;
        std::function<void(Json&)> change;
        const char* message;  // a part of the message (the path or the rule)
    };
    const auto spline = [](Json& s, int i) -> Json& { return s["splines"][static_cast<std::size_t>(i)]; };
    const std::vector<Case> cases = {
        // ids and points
        {"curve id used by a line", [](Json& s) { s["ellipses"][0]["id"] = "l1"; }, "sketch.ellipses[0] (l1) has the id \"l1\", which another element"},
        {"curve id used twice", [](Json& s) { s["conics"][0]["id"] = "r1"; }, "sketch.conics[0] (r1) has the id \"r1\""},
        {"curve id reserved", [](Json& s) { s["arcs"][0]["id"] = "@arc"; }, "starts with @"},
        {"arc point missing", [](Json& s) { s["arcs"][0]["center"] = "zz"; }, "sketch.arcs[0] (r1) has its center at \"zz\", which is no point"},
        {"arc on a fixed reference", [](Json& s) { s["arcs"][0]["center"] = "@origin"; }, "curves use points of their own sketch"},
        // arcs
        {"arc points not different", [](Json& s) { s["arcs"][0]["end"] = "a1"; }, "sketch.arcs[0] (r1) needs three different points"},
        {"arc without radius", [](Json& s) { s["points"][6]["x"] = 200; }, "sketch.arcs[0] (r1): start lies on the centre"},
        // centre lines
        {"centre line not construction", [](Json& s) { s["lines"][1]["construction"] = false; }, "sketch.lines[1] (l2) is a centre line"},
        // ellipses
        {"ellipse points not different", [](Json& s) { s["ellipses"][0]["minorEnd"] = "e2"; }, "sketch.ellipses[0] (e1) needs three different points"},
        {"ellipse major not greater", [](Json& s) { s["points"][10]["y"] = 20; }, "must be greater than the minor radius"},
        {"ellipse equal radii", [](Json& s) { s["points"][10]["y"] = 20.0; s["points"][9]["x"] = 320.0; }, "must be greater than the minor radius"},
        {"ellipse minor zero", [](Json& s) { s["points"][10]["y"] = 0.0; }, "the minor radius must be greater than 0 mm"},
        // splines
        {"spline one pole", [spline](Json& s) { spline(s, 0)["poles"] = {"s1"}; }, "sketch.splines[0] (n1) has 1 poles"},
        {"spline pole missing", [spline](Json& s) { spline(s, 0)["poles"][2] = "zz"; }, "has its poles[2] at \"zz\""},
        {"spline knots and mults", [spline](Json& s) { spline(s, 0)["mults"] = {4, 4, 1}; }, "one multiplicity per knot"},
        {"spline knots not increasing", [spline](Json& s) { spline(s, 1)["knots"] = {0.0, 20.0, 20.0}; }, "knots must be strictly increasing"},
        {"spline open not clamped", [spline](Json& s) { spline(s, 0)["mults"] = {3, 4}; }, "sketch.splines[0] (n1).mults[0] is 3; an open spline is clamped"},
        {"spline inner multiplicity", [spline](Json& s) { spline(s, 1)["mults"] = {4, 4, 4}; }, "sketch.splines[1] (n2).mults[1] is 4"},
        {"spline open sum", [spline](Json& s) {
             spline(s, 0)["knots"] = {0.0, 1.0, 2.0};
             spline(s, 0)["mults"] = {4, 1, 4};
         }, "add up to poles + degree + 1 (8), got 9"},
        {"spline periodic ends", [spline](Json& s) { spline(s, 2)["mults"] = {2, 1, 1, 1, 1}; }, "the same first and last multiplicity"},
        {"spline periodic sum", [spline](Json& s) {
             spline(s, 2)["knots"] = {0.0, 1.0, 2.0, 3.0};
             spline(s, 2)["mults"] = {1, 1, 1, 1};
         }, "add up to the number of poles (4), got 3"},
        {"spline periodic multiplicity", [spline](Json& s) { spline(s, 2)["mults"] = {1, 4, 1, 1, 1}; }, "a multiplicity is 1 to the degree (3) in a periodic spline"},
        {"spline tangent without fit", [spline](Json& s) { spline(s, 0)["startTangent"] = "free"; }, "belong to an open fit point spline only"},
        {"spline tangent on a periodic one", [spline](Json& s) { spline(s, 2)["endTangent"] = "free"; }, "belong to an open fit point spline only"},
        {"fit spline of degree 2", [spline](Json& s) {
             spline(s, 1)["degree"] = 2;
             spline(s, 1)["mults"] = {3, 1, 3};
             spline(s, 1)["poles"] = {"z1", "g1", "g2", "z3"};
         }, "fit point splines have the degree 3"},
        {"fit point missing for a knot", [spline](Json& s) { spline(s, 1)["fit"].erase(1); }, "has no fit point at the knot 1"},
        {"fit point twice at a knot", [spline](Json& s) { spline(s, 1)["fit"][2]["knot"] = 1; }, "a second fit point at the knot 1"},
        {"fit point beyond the knots", [spline](Json& s) { spline(s, 1)["fit"][2]["knot"] = 5; }, "names the knot 5"},
        {"fit point not a point", [spline](Json& s) { spline(s, 1)["fit"][1]["point"] = "l1"; }, "sketch.splines[1] (n2).fit[1] has its point at \"l1\""},
        {"fit ends not the end poles", [spline](Json& s) { spline(s, 1)["fit"][0]["point"] = "g1"; }, "are its first and last pole"},
        // conics
        {"conic points not different", [](Json& s) { s["conics"][0]["end"] = "q1"; }, "sketch.conics[0] (o1) needs three different points"},
        {"conic rho 1", [](Json& s) { s["conics"][0]["rho"]["value"] = 1.0; }, "sketch.conics[0] (o1).rho.value is 1; rho lies between 0 and 1"},
        {"conic rho 0", [](Json& s) { s["conics"][0]["rho"]["value"] = 0.0; }, "rho lies between 0 and 1"},
        // texts
        {"text anchor is direction", [](Json& s) { s["texts"][0]["direction"] = "ta"; }, "sketch.texts[0] (t1) needs two different points as anchor and direction"},
        {"text anchor missing", [](Json& s) { s["texts"][0]["anchor"] = "zz"; }, "has its anchor at \"zz\""},
        {"text advance 0", [](Json& s) { s["texts"][0]["advance"] = 0.0; }, "sketch.texts[0] (t1).advance is 0"},
        {"text height 0", [](Json& s) { s["texts"][0]["height"]["value"] = 0.0; }, "sketch.texts[0] (t1).height.value must be greater than 0 mm"},
        {"text height not mm", [](Json& s) { s["texts"][0]["height"] = deg(5); }, "needs the unit mm"},
        {"text without outlines", [](Json& s) { s["texts"][0]["contours"] = Json::array(); }, "has no outline"},
        {"outline without start", [](Json& s) { s["texts"][0]["contours"][0]["path"] = {1, 1, 0, 1, 2, 0}; }, "contours[0].path must start with the code 0"},
        {"outline with an unknown code", [](Json& s) { s["texts"][0]["contours"][0]["path"] = {0, 1, 0, 4, 2, 0}; }, "contours[0].path[3] is 4"},
        {"outline with a second start", [](Json& s) { s["texts"][0]["contours"][0]["path"] = {0, 1, 0, 0, 2, 0}; }, "contours[0].path[3] is 0"},
        {"outline cut short", [](Json& s) { s["texts"][0]["contours"][0]["path"] = {0, 1, 0, 3, 2, 0, 2}; }, "needs 6 numbers, the path ends before"},
        {"outline without a segment", [](Json& s) { s["texts"][0]["contours"][0]["path"] = {0, 1, 0}; }, "has a start point but no segment"},
        // patterns
        {"pattern without sources", [](Json& s) { s["patterns"][0]["sources"] = Json::array(); }, "sketch.patterns[0] (m1) has no sources"},
        {"pattern source missing", [](Json& s) { s["patterns"][0]["sources"][0] = "zz"; }, "sketch.patterns[0] (m1).sources[0] names \"zz\""},
        {"pattern source twice", [](Json& s) { s["patterns"][0]["sources"] = {"c1", "c1"}; }, "a second time"},
        {"pattern source is a copy", [](Json& s) { s["patterns"][1]["sources"][0] = "c2"; }, "which is a copy of the pattern \"m1\""},
        {"rectangular without spacing", [](Json& s) { s["patterns"][0].erase("spacing1"); }, "sketch.patterns[0] (m1).spacing1 is missing"},
        {"rectangular spacing not mm", [](Json& s) { s["patterns"][0]["spacing1"] = deg(10); }, "spacing1 is a length and needs the unit mm"},
        {"rectangular direction not deg", [](Json& s) { s["patterns"][0]["direction1"] = mm(10); }, "direction1 is an angle and needs the unit deg"},
        {"rectangular with a centre", [](Json& s) { s["patterns"][0]["center"] = "p1"; }, "sketch.patterns[0] (m1).center belongs to circular patterns only"},
        {"second direction missing", [](Json& s) { s["patterns"][0]["count2"] = 2; }, "direction2 is missing"},
        {"second direction without count2", [](Json& s) { s["patterns"][0]["direction2"] = deg(90); }, "direction2 belongs to rectangular patterns with count2 greater than 1 only"},
        {"circular with count2", [](Json& s) { s["patterns"][1]["count2"] = 2; }, "sketch.patterns[1] (m2).count2 belongs to rectangular patterns only"},
        {"circular without centre", [](Json& s) { s["patterns"][1].erase("center"); }, "sketch.patterns[1] (m2).center is missing"},
        {"circular centre not a point", [](Json& s) { s["patterns"][1]["center"] = "l1"; }, "has its center at \"l1\""},
        {"circular angle 0", [](Json& s) { s["patterns"][1]["angle"] = deg(0); }, "greater than 0 and at most 360 degrees"},
        {"circular angle beyond a turn", [](Json& s) { s["patterns"][1]["angle"] = deg(361); }, "greater than 0 and at most 360 degrees"},
        {"instance at the sources", [](Json& s) { s["patterns"][0]["instances"][0]["index"] = {0, 0}; }, "sketch.patterns[0] (m1).instances[0].index does not fit"},
        {"instance beyond count1", [](Json& s) { s["patterns"][1]["instances"][1]["index"] = {3}; }, "sketch.patterns[1] (m2).instances[1].index does not fit"},
        {"instance index twice", [](Json& s) { s["patterns"][1]["instances"][1]["index"] = {1}; }, "names a position a second time"},
        {"instance with too few copies", [](Json& s) { s["patterns"][0]["instances"][0]["copies"] = Json::array(); }, "one copy per source (1), got 0"},
        {"suppressed instance with copies", [](Json& s) { s["patterns"][1]["instances"][1]["copies"] = {"p3"}; }, "a suppressed instance has no copies"},
        {"copy of another kind", [](Json& s) { s["patterns"][0]["instances"][0]["copies"][0] = "r1"; }, "a copy is of the kind of its source"},
        {"copy in two instances", [](Json& s) {
             s["patterns"][1]["instances"][1]["copies"] = {"w2"};
             s["patterns"][1]["instances"][1].erase("suppressed");
         }, "which is already a copy"},
        {"copy of a centre line is none", [](Json& s) {
             s["patterns"][0]["sources"][0] = "l2";
             s["patterns"][0]["instances"][0]["copies"][0] = "l1";
         }, "the copy of a centre line is a centre line"},
        // constraints and dimensions
        {"text as a reference", [](Json& s) { s["constraints"].push_back(constraint("k1", "pointOnCurve", {"p4", "t1"})); }, "refers to the text \"t1\" (refs[1])"},
        {"tangent to a point", [](Json& s) { s["constraints"].push_back(constraint("k1", "tangent", {"p4", "l1"})); }, "sketch.constraints[0] (k1, tangent) needs two curves"},
        {"tangent to itself", [](Json& s) { s["constraints"].push_back(constraint("k1", "tangent", {"r1", "r1"})); }, "names \"r1\" twice"},
        {"midpoint of a circle", [](Json& s) { s["constraints"].push_back(constraint("k1", "midpoint", {"p4", "c1"})); }, "needs a point and a line or an arc"},
        {"concentric with one centre", [](Json& s) {
             s["circles"][1]["center"] = "p4";
             s["constraints"].push_back(constraint("k1", "concentric", {"c1", "c2"}));
         }, "they are concentric already"},
        {"concentric with a line", [](Json& s) { s["constraints"].push_back(constraint("k1", "concentric", {"c1", "l1"})); }, "needs two of circle, arc, ellipse and ellipse arc"},
        {"collinear with a circle", [](Json& s) { s["constraints"].push_back(constraint("k1", "collinear", {"l1", "c1"})); }, "(k1, collinear) needs two lines"},
        {"symmetric with two references", [](Json& s) { s["constraints"].push_back(constraint("k1", "symmetric", {"p4", "p5"})); }, "needs 3 references, got 2"},
        {"symmetric of two kinds", [](Json& s) { s["constraints"].push_back(constraint("k1", "symmetric", {"c1", "r1", "l1"})); }, "onto one of the same kind"},
        {"symmetric splines of other sizes", [](Json& s) { s["constraints"].push_back(constraint("k1", "symmetric", {"n1", "n2", "l1"})); }, "the same number of poles and of knots"},
        {"symmetric curves about a point", [](Json& s) { s["constraints"].push_back(constraint("k1", "symmetric", {"c1", "c2", "p1"})); }, "mirrors curves about a line"},
        {"symmetric point and curve", [](Json& s) { s["constraints"].push_back(constraint("k1", "symmetric", {"p4", "c1", "l1"})); }, "two points or two curves of the same kind"},
        {"equal ellipse and circle", [](Json& s) { s["constraints"].push_back(constraint("k1", "equal", {"e1", "c1"})); }, "needs two lines, two of circle and arc, or two of ellipse and ellipse arc"},
        {"arc length of a circle", [](Json& s) { s["constraints"].push_back(dimension("d1", "arcLength", {"c1"}, mm(5))); }, "(d1, arcLength) needs an arc"},
        {"major radius of a circle", [](Json& s) { s["constraints"].push_back(dimension("d1", "majorRadius", {"c1"}, mm(5))); }, "(d1, majorRadius) needs an ellipse"},
        {"radius of an ellipse", [](Json& s) { s["constraints"].push_back(dimension("d1", "radius", {"e1"}, mm(5))); }, "(d1, radius) needs a circle or an arc"},
        {"arc length in degrees", [](Json& s) { s["constraints"].push_back(dimension("d1", "arcLength", {"r1"}, deg(5))); }, "is a length and needs the unit mm"},
        // ids the engine could take for its own names of pieces, crossings and text outlines
        {"point id with a tilde", [](Json& s) { s["points"].push_back(point("p~9", 1, 1)); }, "has the id \"p~9\" with the character \"~\""},
        {"point id with a dot", [](Json& s) { s["points"].push_back(point("p.9", 1, 1)); }, "with the character \".\""},
        {"point id starting with @", [](Json& s) { s["points"].push_back(point("@p9", 1, 1)); }, "which starts with @"},
        {"line id with a comma", [](Json& s) { s["lines"].push_back(line("l,9", "p1", "p2")); }, "sketch.lines[2] has the id \"l,9\" with the character \",\""},
        {"circle id with a bracket", [](Json& s) { s["circles"][0]["id"] = "c[1"; }, "sketch.circles[0] has the id \"c[1\""},
        {"arc id with a star", [](Json& s) { s["arcs"][0]["id"] = "r*1"; }, "has the id \"r*1\" with the character \"*\""},
        {"ellipse id with a hash", [](Json& s) { s["ellipses"][0]["id"] = "e#1"; }, "with the character \"#\""},
        {"spline id with a bar", [spline](Json& s) { spline(s, 0)["id"] = "n|1"; }, "with the character \"|\""},
        {"text id with a plus", [](Json& s) { s["texts"][0]["id"] = "t+1"; }, "with the character \"+\""},
        {"pattern id with a closing bracket", [](Json& s) { s["patterns"][0]["id"] = "m]1"; }, "with the character \"]\""},
    };
    // The full sketch itself is valid.
    CHECK_NOTHROW(model::toSketch(data(fullSketch()), "sketch"));
    for (const Case& c : cases) {
        INFO(c.name);
        Json s = fullSketch();
        c.change(s);
        const EngineError e = refusal(s);
        CHECK(e.code() == protocol::err::kBadDocument);
        INFO(e.what());
        CHECK(contains(e.what(), c.message));
    }
}

TEST_CASE("sketch format: the generated reader refuses what the schema rules out") {
    const auto refused = [](const std::function<void(Json&)>& change) {
        Json s = fullSketch();
        change(s);
        CHECK_THROWS_AS(data(s), protocol::FieldError);
    };
    refused([](Json& s) { s["splines"][0]["degree"] = 6; });
    refused([](Json& s) { s["splines"][0]["degree"] = 1; });
    refused([](Json& s) { s["splines"][0]["periodic"] = false; });
    refused([](Json& s) { s["splines"][1]["startTangent"] = "fixed"; });
    refused([](Json& s) { s["texts"][0]["font"] = "Arial"; });
    refused([](Json& s) { s["texts"][0]["weight"] = 950; });
    refused([](Json& s) { s["lines"][1]["role"] = "axis"; });
    refused([](Json& s) { s["patterns"][0]["kind"] = "linear"; });
    refused([](Json& s) { s["patterns"][0]["count1"] = 0; });
    refused([](Json& s) { s["patterns"][1]["instances"][1]["suppressed"] = false; });
    refused([](Json& s) { s["arcs"][0]["radius"] = 5.0; });  // an arc stores no radius
}

TEST_CASE("sketch format: limits count every curve, text outline segments and pattern equations") {
    // A text whose outline has more segments than a sketch may have elements.
    Json big = fullSketch();
    Json path = Json::array({0, 0, 0});
    const std::size_t segments = protocol::kMaxSketchGeometry;
    for (std::size_t i = 0; i < segments; ++i) {
        path.push_back(1);
        path.push_back(static_cast<double>(i % 7) * 0.1);
        path.push_back(static_cast<double>(i % 5) * 0.1);
    }
    big["texts"][0]["contours"][0]["path"] = path;
    const EngineError geometry = refusal(big);
    CHECK(geometry.code() == protocol::err::kLimitExceeded);
    REQUIRE(geometry.limit());
    CHECK(geometry.limit()->what == "sketchGeometry");
    CHECK(contains(geometry.what(), "points, curves and text outline segments"));

    // A pattern with more places than protocol::kMaxPatternInstances, before anything else is counted: count1 x count2.
    Json wide = fullSketch();
    wide["patterns"][0]["count1"] = 26;
    wide["patterns"][0]["count2"] = 20;
    wide["patterns"][0]["direction2"] = deg(90);
    wide["patterns"][0]["spacing2"] = mm(10);
    const EngineError places = refusal(wide);
    CHECK(places.code() == protocol::err::kLimitExceeded);
    REQUIRE(places.limit());
    CHECK(places.limit()->what == "patternInstances");
    CHECK(places.limit()->actual == 520.0);
    CHECK(places.limit()->allowed == static_cast<double>(protocol::kMaxPatternInstances));
    CHECK(contains(places.what(), "sketch.patterns[0] (m1) has 520 places"));
    Json circular = fullSketch();
    circular["patterns"][1]["count1"] = 501;
    const EngineError turns = refusal(circular);
    REQUIRE(turns.limit());
    CHECK(turns.limit()->what == "patternInstances");
    CHECK(turns.limit()->actual == 501.0);

    // Patterns whose equations together pass the constraint limit, each within its places: a line source (2 points,
    // 4 equations) in 499 instances (1996 equations), six times.
    Json many = fullSketch();
    Json instances = Json::array();
    for (int i = 1; i < static_cast<int>(protocol::kMaxPatternInstances); ++i) instances.push_back({{"index", {i, 0}}, {"copies", {"c2"}}});
    Json one = many["patterns"][0];
    one["sources"] = {"l1"};
    one["count1"] = protocol::kMaxPatternInstances;
    one["instances"] = instances;
    many["patterns"] = Json::array();
    for (int k = 1; k <= 6; ++k) {
        one["id"] = "m" + std::to_string(k);
        many["patterns"].push_back(one);
    }
    const EngineError equations = refusal(many);
    CHECK(equations.code() == protocol::err::kLimitExceeded);
    REQUIRE(equations.limit());
    CHECK(equations.limit()->what == "sketchConstraints");
    CHECK(contains(equations.what(), "constraints, dimensions and pattern equations"));
    // Suppressed instances add nothing.
    for (auto& pattern : many["patterns"])
        for (auto& inst : pattern["instances"]) {
            inst["copies"] = Json::array();
            inst["suppressed"] = true;
        }
    CHECK_NOTHROW(model::toSketch(data(many), "sketch"));

    // Knots, outline coordinates and the reach of an outline around its anchor are held to the model extent.
    const double beyond = static_cast<double>(protocol::kMaxModelExtentMm) + 1.0;
    Json knot = fullSketch();
    knot["splines"][0]["knots"] = {0.0, beyond};
    CHECK(refusal(knot).code() == protocol::err::kLimitExceeded);
    Json coordinate = fullSketch();
    coordinate["texts"][0]["contours"][0]["path"][1] = beyond;
    const EngineError far = refusal(coordinate);
    CHECK(far.code() == protocol::err::kLimitExceeded);
    CHECK(contains(far.what(), "sketch.texts[0].contours[0].path[1] (t1)"));
    Json reach = fullSketch();
    reach["points"][28]["x"] = static_cast<double>(protocol::kMaxModelExtentMm) - 1.0;  // the anchor ta near the edge
    const EngineError around = refusal(reach);
    CHECK(around.code() == protocol::err::kLimitExceeded);
    CHECK(contains(around.what(), "its outlines around the anchor reach"));
}

// ------------------------------------------------------------------------------------------------ solver

TEST_CASE("sketch format: the solver solves every curve and kind of protocol 9; only a collinear line with itself is refused") {
    Client c;
    const Json full = c.solve(fullSketch());
    REQUIRE(full["type"] == "sketchSolveResult");
    CHECK(full["status"] == "solved");
    // Degrees of freedom: line l1 and centre line l2 with the shared point p1 6, circle c1 3 (its copy c2 0), arc r1 5,
    // ellipse e1 5, spline n1 8, fit point spline n2 6 (2 per fit point), periodic spline n3 8, conic o1 6, text t1 3, point
    // w1 2 (its copy w2 0).
    CHECK(full["dof"] == 52);
    CHECK(full["conflicting"].empty());
    CHECK(full["redundant"].empty());
    {
        // The pattern copies follow their sources: c2 10 mm right of c1 with the same radius, w2 at w1 turned by 120 degrees.
        std::map<std::string, std::pair<double, double>> at;
        for (const auto& p : full["points"]) at[p["id"].get<std::string>()] = {p["x"].get<double>(), p["y"].get<double>()};
        CHECK(std::abs(at["p5"].first - at["p4"].first - 10.0) < 1e-9);
        CHECK(std::abs(at["p5"].second - at["p4"].second) < 1e-9);
        const double turn = 2.0 * std::numbers::pi / 3.0;
        CHECK(std::abs(at["w2"].first - (at["w1"].first * std::cos(turn) - at["w1"].second * std::sin(turn))) < 1e-9);
        CHECK(std::abs(at["w2"].second - (at["w1"].first * std::sin(turn) + at["w1"].second * std::cos(turn))) < 1e-9);
        std::map<std::string, double> radius;
        for (const auto& k : full["circles"]) radius[k["id"].get<std::string>()] = k["radius"].get<double>();
        CHECK(std::abs(radius["c2"] - radius["c1"]) < 1e-9);
    }

    const Json synced = c.sync(sketchDocument(fullSketch()));
    CHECK(synced["type"] == "modelResult");

    // Only arcs and line l1, nothing constrained: 9 degrees of freedom (the arc 5, the line 4). Arc r1 has its centre a0 at
    // (0, 0), radius 10 and runs a quarter turn from a1 (10, 0) to a2 (0, 10); line l1 runs from p1 (20, 0) to p2 (20, 10).
    const auto onlyArcs = [] {
        Json s = plain(Json::array({point("a0", 0, 0), point("a1", 10, 0), point("a2", 0, 10), point("p1", 20, 0), point("p2", 20, 10)}),
                       Json::array({line("l1", "p1", "p2")}));
        s["arcs"] = Json::array({arc("r1", "a0", "a1", "a2")});
        return s;
    };
    using Points = std::map<std::string, std::pair<double, double>>;
    const auto solved = [&](const Json& s, std::int64_t dof) {
        const Json r = c.solve(s);
        REQUIRE(r["type"] == "sketchSolveResult");
        CHECK(r["status"] == "solved");
        CHECK(r["dof"] == dof);
        CHECK(r["conflicting"].empty());
        CHECK(r["redundant"].empty());
        Points at;
        for (const auto& p : r["points"]) at[p["id"].get<std::string>()] = {p["x"].get<double>(), p["y"].get<double>()};
        return std::pair{r, at};
    };
    const auto dist = [](const Points& at, const std::string& a, const std::string& b) {
        return std::hypot(at.at(a).first - at.at(b).first, at.at(a).second - at.at(b).second);
    };
    // The arc keeps both ends on its circle in every case.
    const auto onCircle = [&](const Points& at) { CHECK(std::abs(dist(at, "a0", "a1") - dist(at, "a0", "a2")) < 1e-9); };

    {
        INFO("unconstrained");
        const auto [r, at] = solved(onlyArcs(), 9);
        onCircle(at);
    }
    {
        INFO("midpoint a0 of l1");
        Json s = onlyArcs();
        s["constraints"].push_back(constraint("k1", "midpoint", {"a0", "l1"}));
        const auto [r, at] = solved(s, 7);
        onCircle(at);
        CHECK(std::abs(at.at("a0").first - (at.at("p1").first + at.at("p2").first) / 2) < 1e-9);
        CHECK(std::abs(at.at("a0").second - (at.at("p1").second + at.at("p2").second) / 2) < 1e-9);
    }
    {
        INFO("p1 on the arc's circle");
        Json s = onlyArcs();
        s["constraints"].push_back(constraint("k1", "pointOnCurve", {"p1", "r1"}));
        const auto [r, at] = solved(s, 8);
        onCircle(at);
        CHECK(std::abs(dist(at, "p1", "a0") - dist(at, "a1", "a0")) < 1e-9);
    }
    // The counter-clockwise sweep of the arc from a1 to a2, in (0, 2 pi].
    const auto sweep = [](const Points& at) {
        const double s = std::atan2(at.at("a1").second - at.at("a0").second, at.at("a1").first - at.at("a0").first);
        const double e = std::atan2(at.at("a2").second - at.at("a0").second, at.at("a2").first - at.at("a0").first);
        double d = e - s;
        while (d <= 0) d += 2 * std::numbers::pi;
        while (d > 2 * std::numbers::pi) d -= 2 * std::numbers::pi;
        return d;
    };
    {
        INFO("driving arc length 12");
        Json s = onlyArcs();
        s["constraints"].push_back(dimension("d1", "arcLength", {"r1"}, mm(12)));
        const auto [r, at] = solved(s, 8);
        onCircle(at);
        CHECK(std::abs(dist(at, "a0", "a1") * sweep(at) - 12.0) < 1e-9);
    }
    {
        INFO("reference arc length: measured, the arc stays as it is");
        Json s = onlyArcs();
        s["constraints"].push_back(dimension("d1", "arcLength", {"r1"}, mm(12), false));
        const auto [r, at] = solved(s, 9);
        CHECK(r["reference"]["d1"].get<double>() == doctest::Approx(5 * std::numbers::pi).epsilon(1e-12));
        CHECK(std::abs(at.at("a1").first - 10.0) < 1e-12);
        CHECK(std::abs(at.at("a2").second - 10.0) < 1e-12);
    }
    {
        INFO("distance of p1 to the arc's rim 5");
        Json s = onlyArcs();
        s["constraints"].push_back(dimension("d1", "distance", {"p1", "r1"}, mm(5)));
        const auto [r, at] = solved(s, 8);
        onCircle(at);
        CHECK(std::abs(std::abs(dist(at, "p1", "a0") - dist(at, "a1", "a0")) - 5.0) < 1e-9);
    }
    {
        // A tangency of two arcs: the centre distance is the sum or the difference of the radii.
        INFO("tangent arcs r1 and r2");
        Json s = onlyArcs();
        s["points"].push_back(point("b0", 30, 0));
        s["points"].push_back(point("b1", 40, 0));
        s["points"].push_back(point("b2", 30, 10));
        s["arcs"].push_back(arc("r2", "b0", "b1", "b2"));
        s["constraints"].push_back(constraint("k1", "tangent", {"r1", "r2"}));
        const auto [r, at] = solved(s, 13);
        onCircle(at);
        CHECK(std::abs(dist(at, "b0", "b1") - dist(at, "b0", "b2")) < 1e-9);
        const double centres = dist(at, "a0", "b0"), ra = dist(at, "a0", "a1"), rb = dist(at, "b0", "b1");
        CHECK(std::min(std::abs(centres - (ra + rb)), std::abs(centres - std::abs(ra - rb))) < 1e-9);
    }

    // A line collinear with itself says nothing and is refused, naming the constraint and the sketch path.
    Json self = onlyArcs();
    self["constraints"].push_back(constraint("k1", "collinear", {"l1", "l1"}));
    const Json refused = c.solve(self);
    CHECK(refused["type"] == "error");
    CHECK(refused["code"] == "bad_document");
    CHECK(contains(refused["message"].get<std::string>(), "Constraint \"k1\" (collinear)"));
    CHECK(contains(refused["message"].get<std::string>(), "needs two different lines"));
}

TEST_CASE("sketch format: own arcs, centre lines, the radius of an arc and a line tangent to an arc already solve") {
    Client c;
    // A line from the arc's start straight up, tangent to the arc there; the arc's radius dimensioned.
    Json s = plain(Json::array({point("a0", 0, 0), point("a1", 10, 0.3), point("a2", -0.2, 10), point("p2", 10.5, 20), point("q1", 0, -30), point("q2", 0, 30)}),
                   Json::array({line("l1", "a1", "p2"), line("l2", "q1", "q2", true)}));
    s["lines"][1]["role"] = "centerline";
    s["arcs"] = Json::array({arc("r1", "a0", "a1", "a2")});
    s["constraints"] = Json::array({constraint("k1", "fix", {"a0"}), constraint("k2", "tangent", {"r1", "l1"}), dimension("d1", "radius", {"r1"}, mm(12)),
                                    constraint("k3", "vertical", {"l2"})});
    const Json r = c.solve(s);
    REQUIRE(r["type"] == "sketchSolveResult");
    CHECK(r["status"] == "solved");
    std::map<std::string, std::pair<double, double>> at;
    for (const auto& p : r["points"]) at[p["id"].get<std::string>()] = {p["x"].get<double>(), p["y"].get<double>()};
    const auto dist = [&](const std::string& a, const std::string& b) { return std::hypot(at[a].first - at[b].first, at[a].second - at[b].second); };
    CHECK(dist("a0", "a1") == doctest::Approx(12.0).epsilon(1e-9));
    CHECK(dist("a0", "a2") == doctest::Approx(12.0).epsilon(1e-9));  // the end is kept on the circle
    // Tangent at the shared point a1: the line is perpendicular to the radius there.
    const double rx = at["a1"].first - at["a0"].first, ry = at["a1"].second - at["a0"].second;
    const double lx = at["p2"].first - at["a1"].first, ly = at["p2"].second - at["a1"].second;
    CHECK(std::abs(rx * lx + ry * ly) / (std::hypot(rx, ry) * std::hypot(lx, ly)) < 1e-9);
    CHECK(at["q1"].first == doctest::Approx(at["q2"].first));

    // The same through model.sync: the sketch step builds.
    const Json synced = c.sync(sketchDocument(s));
    REQUIRE(synced["type"] == "modelResult");
}

TEST_CASE("sketch format: curve ids are unique in the whole document") {
    Client c;
    Json s = plain(Json::array({point("a0", 0, 0), point("a1", 10, 0), point("a2", 0, 10)}));
    s["arcs"] = Json::array({arc("f1", "a0", "a1", "a2")});  // f1 is the sketch step's own id
    const Json r = c.sync(sketchDocument(s));
    CHECK(r["code"] == "bad_document");
    CHECK(contains(r["message"].get<std::string>(), "document.timeline[0].sketch.arcs uses the id \"f1\", which is already used elsewhere in the document."));
}

TEST_CASE("sketch format: the patterns of a sketch copy at most 800 values into the solver; the refusal says how many places fit") {
    // Rows of point copies of the points a and b, every copy a point of its own.
    const auto pointRow = [](Json& s, const std::string& id, const std::string& source, double y, int places) {
        Json instances = Json::array();
        for (int i = 1; i < places; ++i) {
            const std::string copy = id + "p" + std::to_string(i);
            s["points"].push_back(point(copy, 10.0 * i, y));
            instances.push_back({{"index", {i, 0}}, {"copies", {copy}}});
        }
        s["patterns"].push_back({{"id", id}, {"kind", "rectangular"}, {"sources", {source}}, {"count1", places}, {"direction1", deg(0)},
                                 {"spacing1", mm(10)}, {"instances", instances}});
    };
    const auto twoRows = [&](int second) {
        Json s = plain(Json::array({point("a", 0, 0), point("b", 0, 10)}));
        s["patterns"] = Json::array();
        pointRow(s, "m1", "a", 0, 301);
        pointRow(s, "m2", "b", 10, second);
        return s;
    };
    // 300 + 100 copies of a point: 800 values, exactly the limit; one copy more is 802.
    CHECK_NOTHROW(model::toSketch(data(twoRows(101)), "sketch"));
    CHECK(refusal(twoRows(102)).limit()->actual == 802.0);
    // 300 + 199 copies: 998 values. The second pattern is named; next to the first it may have 1 + (800 - 600) / 2 places.
    const EngineError e = refusal(twoRows(200));
    CHECK(e.code() == protocol::err::kLimitExceeded);
    REQUIRE(e.limit());
    CHECK(e.limit()->what == "patternValues");
    CHECK(e.limit()->actual == 998.0);
    CHECK(e.limit()->allowed == static_cast<double>(protocol::kMaxPatternCopiedValues));
    CHECK(e.limit()->pattern == std::optional<std::string>("m2"));
    CHECK(e.limit()->perPlace == std::optional<std::int64_t>(2));
    CHECK(e.limit()->maxPlaces == std::optional<std::int64_t>(101));
    CHECK(contains(e.what(), "sketch.patterns: The patterns of the sketch copy 998 values into the solver"));
}

// ------------------------------------------------------------------------------------------------ modify tools

namespace {

// fullSketch plus the ellipse arc u1: the whole ellipse with centre u0 (400, 0), majorEnd u2 (420, 0) and minorEnd
// u3 (400, 10), running counter-clockwise from u4 at t = 30 degrees to u5 at t = 150 degrees; and the lines l3 (b1 - b2) and l4
// (b3 - b4) parallel 5 mm apart, the circles c3 (centre b5, r 10) and c4 (centre b5, r 15) and the arc r2 (centre b5, b6 -> b7,
// r 20) for offset dimensions. The points u0 ... b7 follow the 32 points of fullSketch (u3 is points[34]).
Json modifySketch() {
    Json s = fullSketch();
    const double c30 = std::cos(std::numbers::pi / 6.0), s30 = std::sin(std::numbers::pi / 6.0);
    for (Json p : {point("u0", 400, 0), point("u2", 420, 0), point("u3", 400, 10), point("u4", 400 + 20 * c30, 10 * s30), point("u5", 400 - 20 * c30, 10 * s30),
                   point("b1", 0, -100), point("b2", 40, -100), point("b3", 0, -95), point("b4", 40, -95), point("b5", 100, -100), point("b6", 120, -100),
                   point("b7", 100, -80)})
        s["points"].push_back(p);
    s["lines"].push_back(line("l3", "b1", "b2"));
    s["lines"].push_back(line("l4", "b3", "b4"));
    s["circles"].push_back(circle("c3", "b5", 10));
    s["circles"].push_back(circle("c4", "b5", 15));
    s["arcs"].push_back(arc("r2", "b5", "b6", "b7"));
    s["ellipseArcs"] = Json::array({{{"id", "u1"}, {"center", "u0"}, {"majorEnd", "u2"}, {"minorEnd", "u3"}, {"start", "u4"}, {"end", "u5"}, {"construction", false}}});
    return s;
}

// The smallest sketch with one ellipse arc (nothing else), for the solver.
Json ellipseArcOnly() {
    Json s = plain(Json::array({point("u0", 0, 0), point("u2", 20, 0), point("u3", 0, 10), point("u4", 0, 10.5), point("u5", -20, 0.5)}));
    s["ellipseArcs"] = Json::array({{{"id", "u1"}, {"center", "u0"}, {"majorEnd", "u2"}, {"minorEnd", "u3"}, {"start", "u4"}, {"end", "u5"}, {"construction", false}}});
    return s;
}

// Two parallel lines 5 mm apart tied by an offset dimension of 5 mm (l1 the source, l2 the copy).
Json offsetOnly() {
    return plain(Json::array({point("p1", 0, 0), point("p2", 40, 0), point("p3", 0, 5), point("p4", 40, 5)}),
                 Json::array({line("l1", "p1", "p2"), line("l2", "p3", "p4")}), Json::array(),
                 Json::array({dimension("d1", "offset", {"l1", "l2"}, mm(5))}));
}

} // namespace

TEST_CASE("sketch format: ellipse arcs, the comment and favorite of a parameter and the new step kinds are written only when present") {
    const Json s = modifySketch();
    const std::string once = protocol::toJsonValue(data(s)).dump();
    CHECK(protocol::toJsonValue(data(Json::parse(once))).dump() == once);
    CHECK(contains(once, "\"ellipseArcs\""));
    CHECK_FALSE(contains(protocol::toJsonValue(data(fullSketch())).dump(), "ellipseArcs"));

    // Every step kind of the modify tools is a valid SketchStep (the engine never reads steps).
    Json steps = fullSketch();
    steps["steps"] = Json::array();
    for (const char* kind : {"trim", "extend", "break", "fillet", "chamfer", "blend", "offset", "copy", "ellipseArc"})
        steps["steps"].push_back({{"id", std::string("s_") + kind}, {"kind", kind}, {"members", Json::array()}, {"number", 1}});
    CHECK_NOTHROW(data(steps));
    steps["steps"][0]["kind"] = "scale";  // scaling adds no step
    CHECK_THROWS_AS(data(steps), protocol::FieldError);

    // A parameter keeps comment and favorite; without them it is written as before.
    Json p{{"id", "x1"}, {"name", "Breite"}, {"value", mm(40)}, {"comment", "Breite der Platte"}, {"favorite", true}};
    protocol::Parameter read;
    protocol::read(p, read, "test", "parameter");
    CHECK(read.comment == std::optional<std::string>("Breite der Platte"));
    CHECK(read.favorite == std::optional<bool>(true));
    CHECK(protocol::toJsonValue(read) == p);
    Json plainParameter{{"id", "x1"}, {"name", "Breite"}, {"value", mm(40)}};
    protocol::Parameter bare;
    protocol::read(plainParameter, bare, "test", "parameter");
    CHECK(protocol::toJsonValue(bare) == plainParameter);
    p["favorite"] = false;  // favorite is true or absent
    CHECK_THROWS_AS(protocol::read(p, read, "test", "parameter"), protocol::FieldError);
}

TEST_CASE("sketch format: an ellipse arc and the offset dimension are read into the engine's model") {
    using T = sketch::ConstraintType;
    const sketch::Sketch s = model::toSketch(data(modifySketch()), "sketch");
    REQUIRE(s.ellipseArcs.size() == 1);
    const sketch::EllipseArc& u = s.ellipseArcs[0];
    CHECK(u.id == "u1");
    CHECK(u.center == "u0");
    CHECK(u.majorEnd == "u2");
    CHECK(u.minorEnd == "u3");
    CHECK(u.start == "u4");
    CHECK(u.end == "u5");
    CHECK_FALSE(u.construction);
    CHECK(s.ellipseArc("u1") == &u);
    CHECK(s.ellipse("u1") == nullptr);

    const auto mapped = [](Json entry) {
        Json sk = modifySketch();
        sk["constraints"].push_back(std::move(entry));
        const sketch::Sketch read = model::toSketch(data(sk), "sketch");
        REQUIRE(read.constraints.size() == 1);
        return read.constraints[0];
    };
    // An ellipse arc is taken where an ellipse is (as its whole ellipse).
    CHECK(mapped(constraint("k1", "pointOnCurve", {"p4", "u1"})).type == T::PointOnEllipse);
    CHECK(mapped(constraint("k1", "equal", {"u1", "e1"})).type == T::EqualEllipse);
    CHECK(mapped(constraint("k1", "equal", {"e1", "u1"})).type == T::EqualEllipse);
    CHECK(mapped(constraint("k1", "concentric", {"u1", "c1"})).type == T::Concentric);
    CHECK(mapped(constraint("k1", "tangent", {"u1", "l1"})).type == T::Tangent);
    CHECK(mapped(constraint("k1", "fix", {"u1"})).type == T::Fix);
    CHECK(mapped(dimension("d1", "majorRadius", {"u1"}, mm(20))).type == T::MajorRadius);
    CHECK(mapped(dimension("d1", "minorRadius", {"u1"}, mm(10))).type == T::MinorRadius);

    // The offset dimension: pairs of source and copy, kept in their order.
    const sketch::Constraint lines = mapped(dimension("d1", "offset", {"l3", "l4"}, mm(5)));
    CHECK(lines.type == T::Offset);
    CHECK(lines.refs == std::vector<std::string>{"l3", "l4"});
    CHECK(lines.value == 5.0);
    CHECK(lines.driving);
    const sketch::Constraint chain = mapped(dimension("d1", "offset", {"c3", "c4", "l3", "l4", "@axisU", "l1"}, mm(5)));
    CHECK(chain.type == T::Offset);
    CHECK(chain.refs == std::vector<std::string>{"c3", "c4", "l3", "l4", "@axisU", "l1"});
    CHECK(mapped(dimension("d1", "offset", {"c3", "r2"}, mm(10))).type == T::Offset);
    CHECK(mapped(dimension("d1", "offset", {"r2", "c3"}, mm(10))).type == T::Offset);
    CHECK(mapped(dimension("d1", "offset", {"r1", "r2"}, mm(10))).type == T::Offset);
}

TEST_CASE("sketch format: the reading rules of ellipse arcs and offset dimensions refuse with bad_document and name the path") {
    struct Case {
        const char* name;
        std::function<void(Json&)> change;
        const char* message;
    };
    const auto ea = [](Json& s) -> Json& { return s["ellipseArcs"][0]; };
    const auto offset = [](std::vector<std::string> refs, Json value = mm(5), bool driving = true) {
        return [refs = std::move(refs), value = std::move(value), driving](Json& s) { s["constraints"].push_back(dimension("d1", "offset", refs, value, driving)); };
    };
    const std::vector<Case> cases = {
        // ellipse arcs
        {"ellipse arc id used by a line", [ea](Json& s) { ea(s)["id"] = "l1"; }, "sketch.ellipseArcs[0] (l1) has the id \"l1\", which another element"},
        {"ellipse arc id with a tilde", [ea](Json& s) { ea(s)["id"] = "u~1"; }, "has the id \"u~1\" with the character \"~\""},
        {"ellipse arc point missing", [ea](Json& s) { ea(s)["start"] = "zz"; }, "sketch.ellipseArcs[0] (u1) has its start at \"zz\", which is no point"},
        {"ellipse arc on a fixed reference", [ea](Json& s) { ea(s)["end"] = "@origin"; }, "sketch.ellipseArcs[0] (u1) has its end at \"@origin\"; curves use points of their own sketch"},
        {"ellipse arc start is end", [ea](Json& s) { ea(s)["end"] = "u4"; }, "sketch.ellipseArcs[0] (u1) starts and ends at the same point \"u4\""},
        {"ellipse arc start is majorEnd", [ea](Json& s) { ea(s)["start"] = "u2"; }, "sketch.ellipseArcs[0] (u1) needs five different points"},
        {"ellipse arc end is center", [ea](Json& s) { ea(s)["end"] = "u0"; }, "needs five different points"},
        {"ellipse arc major not greater", [](Json& s) { s["points"][34]["y"] = 20; }, "sketch.ellipseArcs[0] (u1): the major radius"},
        {"ellipse arc minor zero", [](Json& s) { s["points"][34]["y"] = 0; }, "sketch.ellipseArcs[0] (u1): minorEnd lies on the centre"},
        {"ellipse arc as a radius", [](Json& s) { s["constraints"].push_back(dimension("d1", "radius", {"u1"}, mm(5))); }, "(d1, radius) needs a circle or an arc"},
        {"ellipse arc equal to a circle", [](Json& s) { s["constraints"].push_back(constraint("k1", "equal", {"u1", "c1"})); }, "or two of ellipse and ellipse arc"},
        {"ellipse arc mirrored onto an ellipse", [](Json& s) { s["constraints"].push_back(constraint("k1", "symmetric", {"u1", "e1", "l1"})); }, "onto one of the same kind"},
        // offset dimensions
        {"offset with one reference", offset({"l3"}), "sketch.constraints[0] (d1, offset) needs pairs of source and copy (an even number of references, at least 2), got 1"},
        {"offset with three references", offset({"l3", "l4", "l1"}), "got 3"},
        {"offset of a line onto a circle", offset({"l3", "c3"}), "sketch.constraints[0] (d1, offset) pair 0 (refs[0], refs[1]) needs a line and a line, or two of circle and arc"},
        {"offset of a point", offset({"l3", "l4", "b1", "b2"}), "pair 1 (refs[2], refs[3]) needs a line and a line"},
        {"offset of an ellipse", offset({"e1", "u1"}), "needs a line and a line, or two of circle and arc, got an ellipse"},
        {"offset of a curve onto itself", offset({"l3", "l3"}), "names \"l3\" a second time"},
        {"offset curve in two pairs", offset({"l3", "l4", "l4", "l1"}), "names \"l4\" a second time"},
        {"offset copy is an axis", offset({"l3", "@axisU"}), "has the copy \"@axisU\", which is fixed"},
        {"offset of zero", offset({"l3", "l4"}, mm(0)), "has the value 0 mm; an offset is greater than 0 mm"},
        {"offset negative", offset({"l3", "l4"}, mm(-5)), "an offset is greater than 0 mm"},
        {"offset in degrees", offset({"l3", "l4"}, deg(5)), "is a length and needs the unit mm"},
        {"offset as a reference dimension", offset({"l3", "l4"}, mm(5), false), "is a reference dimension; an offset dimension is always driving"},
        {"offset with reverse", [](Json& s) {
             Json d = dimension("d1", "offset", {"l3", "l4"}, mm(5));
             d["reverse"] = {false, true};
             s["constraints"].push_back(d);
         }, "reverse (d1, offset) belongs to angle dimensions only"},
    };
    CHECK_NOTHROW(model::toSketch(data(modifySketch()), "sketch"));
    for (const Case& c : cases) {
        INFO(c.name);
        Json s = modifySketch();
        c.change(s);
        const EngineError e = refusal(s);
        CHECK(e.code() == protocol::err::kBadDocument);
        INFO(e.what());
        CHECK(contains(e.what(), c.message));
    }
}

TEST_CASE("sketch format: an offset dimension counts once per reference, an ellipse arc as a curve with five points") {
    // The counting comes before the references are read, so the refs need not make sense here: one offset dimension with
    // maxSketchConstraints + 1 references is beyond the limit on its own (copies that are circles: no ends, nothing more).
    // Without the patterns of fullSketch, whose equations would count too.
    Json many = modifySketch();
    many.erase("patterns");
    many["constraints"].push_back(dimension("d1", "offset", std::vector<std::string>(protocol::kMaxSketchConstraints + 1, "c3"), mm(5)));
    const EngineError refs = refusal(many);
    CHECK(refs.code() == protocol::err::kLimitExceeded);
    REQUIRE(refs.limit());
    CHECK(refs.limit()->what == "sketchConstraints");
    CHECK(refs.limit()->actual == static_cast<double>(protocol::kMaxSketchConstraints + 1));
    // Exactly at the limit it is counted as allowed (and then refused for its references, not for its size).
    Json full = modifySketch();
    full.erase("patterns");
    full["constraints"].push_back(dimension("d1", "offset", std::vector<std::string>(protocol::kMaxSketchConstraints, "c3"), mm(5)));
    CHECK(refusal(full).code() == protocol::err::kBadDocument);

    // A copy that is a line or an arc counts 2 more (a pair up to 4 rows: parallel or concentric, the value, a normal at each end of
    // the copy), as planOffset can give them. 2500 pairs with a line or arc copy are exactly at the limit, 2501 beyond it.
    const auto pairs = [](std::size_t n, const std::string& copy) {
        std::vector<std::string> pairList;
        for (std::size_t i = 0; i < n; ++i) {
            pairList.push_back("c3");
            pairList.push_back(copy);
        }
        return pairList;
    };
    for (const std::string copy : {"l4", "r2"}) {
        INFO(copy);
        Json atLimit = modifySketch();
        atLimit.erase("patterns");
        atLimit["constraints"].push_back(dimension("d1", "offset", pairs(protocol::kMaxSketchConstraints / 4, copy), mm(5)));
        CHECK(refusal(atLimit).code() == protocol::err::kBadDocument);
        Json beyond = modifySketch();
        beyond.erase("patterns");
        beyond["constraints"].push_back(dimension("d1", "offset", pairs(protocol::kMaxSketchConstraints / 4 + 1, copy), mm(5)));
        const EngineError rows = refusal(beyond);
        CHECK(rows.code() == protocol::err::kLimitExceeded);
        REQUIRE(rows.limit());
        CHECK(rows.limit()->actual == static_cast<double>(protocol::kMaxSketchConstraints + 4));
    }

    // Three patterns of the ellipse arc with 400 places each: 2 x 5 points x 399 instances x 3 = 11970 equations (a line source
    // would give 4788, below the limit).
    Json patterns = modifySketch();
    Json instances = Json::array();
    for (int i = 1; i < 400; ++i) instances.push_back({{"index", {i, 0}}, {"copies", {"u1"}}});
    patterns["patterns"] = Json::array();
    for (int k = 1; k <= 3; ++k)
        patterns["patterns"].push_back({{"id", "m" + std::to_string(k)}, {"kind", "rectangular"}, {"sources", {"u1"}}, {"count1", 400}, {"direction1", deg(0)},
                                        {"spacing1", mm(10)}, {"instances", instances}});
    const EngineError equations = refusal(patterns);
    CHECK(equations.code() == protocol::err::kLimitExceeded);
    REQUIRE(equations.limit());
    CHECK(equations.limit()->what == "sketchConstraints");
    CHECK(equations.limit()->actual == 11970.0);
}

TEST_CASE("sketch format: ellipse arcs and offset dimensions reach the solver when solving and syncing") {
    Client c;
    const Json arcSolve = c.solve(ellipseArcOnly());
    CHECK(arcSolve["status"] == "solved");
    CHECK(arcSolve["dof"] == 7);  // five points, focus, minor radius and two angles, minus eight equations of the curve
    CHECK(c.sync(sketchDocument(ellipseArcOnly()))["type"] == "modelResult");

    const Json offsetSolve = c.solve(offsetOnly());
    CHECK(offsetSolve["status"] == "solved");
    CHECK(offsetSolve["dof"] == 4);  // the source line is free, the copy follows it
    CHECK(c.sync(sketchDocument(offsetOnly()))["type"] == "modelResult");

    // The id of an ellipse arc is unique in the whole document, checked before anything is solved.
    Json clash = ellipseArcOnly();
    clash["ellipseArcs"][0]["id"] = "f1";  // the sketch step's own id
    CHECK(c.sync(sketchDocument(clash))["message"] == "document.timeline[0].sketch.ellipseArcs uses the id \"f1\", which is already used elsewhere in the document.");

    // A sketch without them still solves.
    CHECK(c.solve(plain(Json::array({point("p1", 0, 0)})))["status"] == "solved");
}

TEST_CASE("sketch format: the comment of a parameter has at most maxParameterCommentChars characters") {
    Client c;
    const auto withComment = [](const std::string& comment) {
        Json doc = sketchDocument(plain(Json::array({point("p1", 0, 0)})));
        doc["parameters"] = Json::array({{{"id", "x1"}, {"name", "Breite"}, {"value", mm(40)}, {"comment", comment}, {"favorite", true}}});
        return doc;
    };
    // 500 characters of two bytes each (1000 bytes of UTF-8) are allowed: characters are counted, not bytes.
    std::string umlauts;
    for (std::uint32_t i = 0; i < protocol::kMaxParameterCommentChars; ++i) umlauts += "\xC3\xA4";
    CHECK(c.sync(withComment(umlauts))["type"] == "modelResult");
    const Json tooLong = c.sync(withComment(umlauts + "a"));
    CHECK(tooLong["code"] == "bad_document");
    CHECK(tooLong["message"] == "document.parameters[0].comment (x1) has 501 characters; a comment has at most 500.");
}

TEST_CASE("sketch format: sketch.curveOps reads its sketch like sketch.solve and answers its ops") {
    Client c;
    const auto curveOps = [&](const Json& sketch, Json op) { return c.call(Json{{"type", "sketch.curveOps"}, {"sketch", sketch}, {"op", std::move(op)}}); };
    const Json cutsOp{{"op", "cuts"}};
    const Json offsetOp{{"op", "offsetApprox"}, {"curve", "e1"}, {"distance", 2.0}};

    // A broken sketch is bad_document naming the path below sketch, from the reading rules and from the generated reader.
    Json broken = modifySketch();
    broken["ellipseArcs"][0]["end"] = "u4";
    const Json rule = curveOps(broken, cutsOp);
    CHECK(rule["code"] == "bad_document");
    CHECK(contains(rule["message"].get<std::string>(), "sketch.ellipseArcs[0] (u1) starts and ends at the same point"));
    Json schema = modifySketch();
    schema["ellipseArcs"][0].erase("start");
    const Json field = curveOps(schema, cutsOp);
    CHECK(field["code"] == "bad_document");
    CHECK(contains(field["message"].get<std::string>(), "sketch.ellipseArcs[0]"));

    // The request itself: an unknown op, a tolerance of 0 and a missing distance are bad_message.
    CHECK(curveOps(modifySketch(), Json{{"op", "split"}})["code"] == "bad_message");
    Json zero = offsetOp;
    zero["tolerance"] = 0.0;
    CHECK(curveOps(modifySketch(), zero)["code"] == "bad_message");
    Json noDistance = offsetOp;
    noDistance.erase("distance");
    CHECK(curveOps(modifySketch(), noDistance)["code"] == "bad_message");
    Json zeroDistance = offsetOp;
    zeroDistance["distance"] = 0.0;
    const Json zd = curveOps(modifySketch(), zeroDistance);
    CHECK(zd["code"] == "bad_message");
    CHECK(zd["message"] == "The field \"op.distance\" is 0 mm; an offset is a finite length other than 0 mm, at most 500000 mm in absolute value.");
    Json farDistance = offsetOp;
    farDistance["distance"] = -500001.0;
    CHECK(curveOps(modifySketch(), farDistance)["code"] == "bad_message");

    // A valid request reaches the ops (sketch_ops_test.cpp tests them): the answer is a sketchCurveOpsResult of the op.
    for (const Json& op : {cutsOp, offsetOp}) {
        const Json r = curveOps(modifySketch(), op);
        CHECK(r["type"] == "sketchCurveOpsResult");
        CHECK(r["op"] == op["op"]);
    }
}

TEST_CASE("sketch format: a cut end of a fit point spline is read like a free one, and only free and cut are marks") {
    // The application marks an end "free" while a tangent holds it and "cut" where the curve was cut (the bend it had there stays); the solver leaves
    // the natural end condition out in both cases.
    for (const char* mark : {"free", "cut"}) {
        INFO(mark);
        Json s = fullSketch();
        s["splines"][1]["startTangent"] = mark;
        s["splines"][1]["endTangent"] = mark;
        const sketch::Sketch read = model::toSketch(data(s), "sketch");
        REQUIRE(read.splines.size() >= 2);
        CHECK(read.splines[1].freeStart);
        CHECK(read.splines[1].freeEnd);
    }
    const sketch::Sketch natural = model::toSketch(data(fullSketch()), "sketch");
    CHECK_FALSE(natural.splines[1].freeStart);
    CHECK_FALSE(natural.splines[1].freeEnd);
    Json bad = fullSketch();
    bad["splines"][1]["startTangent"] = "natural";
    CHECK_THROWS_AS(data(bad), protocol::FieldError);
}

// ------------------------------------------------------------------------------------------------ curvature and polygon

namespace {

// fullSketch plus an inscribed triangle: construction circle c9 at y0 (radius 10) and the sides x1 (y1 -> y2), x2 (y2 -> y3),
// x3 (y3 -> y1), a closed chain in order. The geometry need not be solved for reading.
Json polygonSketch() {
    Json s = fullSketch();
    const double h = 10.0 * std::sqrt(3.0) / 2.0;
    for (Json p : {point("y0", 500, 500), point("y1", 510, 500), point("y2", 495, 500 + h), point("y3", 495, 500 - h)}) s["points"].push_back(p);
    s["circles"].push_back(Json{{"id", "c9"}, {"center", "y0"}, {"radius", 10.0}, {"construction", true}});
    s["lines"].push_back(line("x1", "y1", "y2"));
    s["lines"].push_back(line("x2", "y2", "y3"));
    s["lines"].push_back(line("x3", "y3", "y1"));
    return s;
}

// The smallest sketches with one of the kinds: the triangle alone, and an arc (centre a0, a1 -> a2) that a line runs on from at
// its end a2.
Json polygonOnly() {
    const double h = 10.0 * std::sqrt(3.0) / 2.0;
    return plain(Json::array({point("y0", 0, 0), point("y1", 10, 0), point("y2", -5, h), point("y3", -5, -h)}),
                 Json::array({line("x1", "y1", "y2"), line("x2", "y2", "y3"), line("x3", "y3", "y1")}),
                 Json::array({Json{{"id", "c9"}, {"center", "y0"}, {"radius", 10.0}, {"construction", true}}}),
                 Json::array({constraint("k1", "polygon", {"c9", "x1", "x2", "x3"})}));
}

Json curvatureOnly() {
    Json s = plain(Json::array({point("a0", 0, 0), point("a1", 10, 0), point("a2", 0, 10), point("a3", -20, 10)}),
                   Json::array({line("l1", "a2", "a3")}), Json::array(), Json::array({constraint("k1", "curvature", {"r1", "l1"})}));
    s["arcs"] = Json::array({arc("r1", "a0", "a1", "a2")});
    return s;
}

} // namespace

TEST_CASE("sketch format: curvature and polygon map onto the engine's types and keep their references") {
    using T = sketch::ConstraintType;
    const auto mapped = [](Json entry) {
        Json s = polygonSketch();
        s["constraints"].push_back(std::move(entry));
        const sketch::Sketch read = model::toSketch(data(s), "sketch");
        REQUIRE(read.constraints.size() == 1);
        return read.constraints[0];
    };
    // Any two curves are read; whether they meet at an end point, and whether the solver can map them, is the solver's matter.
    const sketch::Constraint g2 = mapped(constraint("k1", "curvature", {"r1", "n1"}));
    CHECK(g2.type == T::Curvature);
    CHECK(g2.refs == std::vector<std::string>{"r1", "n1"});
    CHECK(mapped(constraint("k1", "curvature", {"n1", "l1"})).refs == std::vector<std::string>{"n1", "l1"});  // never reordered
    CHECK(mapped(constraint("k1", "curvature", {"l1", "r1"})).type == T::Curvature);  // taken; the solver reports its conflict
    CHECK(mapped(constraint("k1", "curvature", {"o1", "n2"})).type == T::Curvature);
    CHECK(mapped(constraint("k1", "curvature", {"c1", "n1"})).type == T::Curvature);  // no ends: sketch_unsupported when solved
    CHECK(mapped(constraint("k1", "curvature", {"e1", "n3"})).type == T::Curvature);
    const sketch::Constraint polygon = mapped(constraint("k1", "polygon", {"c9", "x1", "x2", "x3"}));
    CHECK(polygon.type == T::Polygon);
    CHECK(polygon.refs == std::vector<std::string>{"c9", "x1", "x2", "x3"});
    // The chain may start at any side.
    CHECK(mapped(constraint("k1", "polygon", {"c9", "x2", "x3", "x1"})).type == T::Polygon);
    CHECK(std::string(sketch::nameOf(T::Curvature)) == "curvature");
    CHECK(std::string(sketch::nameOf(T::Polygon)) == "polygon");
}

TEST_CASE("sketch format: curvature and polygon are written as read") {
    Json s = polygonSketch();
    s["constraints"].push_back(constraint("k1", "curvature", {"r1", "n1"}));
    s["constraints"].push_back(constraint("k2", "polygon", {"c9", "x1", "x2", "x3"}));
    const std::string once = protocol::toJsonValue(data(s)).dump();
    CHECK(protocol::toJsonValue(data(Json::parse(once))).dump() == once);
    CHECK(contains(once, R"({"id":"k1","kind":"curvature","refs":["r1","n1"]})"));
    CHECK(contains(once, R"({"id":"k2","kind":"polygon","refs":["c9","x1","x2","x3"]})"));
    // An unknown kind is still refused by the generated reader.
    Json unknown = polygonSketch();
    unknown["constraints"].push_back(constraint("k1", "curvatureG3", {"r1", "n1"}));
    CHECK_THROWS_AS(data(unknown), protocol::FieldError);
}

TEST_CASE("sketch format: the reading rules of curvature and polygon refuse with bad_document and name the path") {
    struct Case {
        const char* name;
        Json constraint;
        std::function<void(Json&)> change;
        const char* message;
    };
    const auto none = [](Json&) {};
    const std::vector<Case> cases = {
        // curvature
        {"curvature with one reference", constraint("k1", "curvature", {"r1"}), none, "sketch.constraints[0] (k1, curvature) needs two curves, got 1 references"},
        {"curvature with three references", constraint("k1", "curvature", {"r1", "n1", "n2"}), none, "needs two curves, got 3 references"},
        {"curvature of a point", constraint("k1", "curvature", {"r1", "p1"}), none,
         "(k1, curvature) needs two curves (line, arc, ellipse arc, spline, conic), got an arc (\"r1\") and a point"},
        {"curvature of a missing curve", constraint("k1", "curvature", {"r1", "zz"}), none, "got an arc (\"r1\") and nothing (\"zz\")"},
        {"curvature of a curve with itself", constraint("k1", "curvature", {"n1", "n1"}), none, "(k1, curvature) names \"n1\" twice; curvature continuity joins two curves"},
        {"curvature of two lines", constraint("k1", "curvature", {"l1", "x1"}), none, "(k1, curvature) joins two lines (\"l1\" and \"x1\"), which have no curvature"},
        {"curvature of a text", constraint("k1", "curvature", {"t1", "r1"}), none, "refers to the text \"t1\""},
        // polygon
        {"polygon with two lines", constraint("k1", "polygon", {"c9", "x1", "x2"}), none,
         "sketch.constraints[0] (k1, polygon) needs a circle and at least three lines, got 3 references"},
        {"polygon without lines", constraint("k1", "polygon", {"c9"}), none, "got 1 references"},
        {"polygon on an arc", constraint("k1", "polygon", {"r1", "x1", "x2", "x3"}), none,
         "(k1, polygon) needs the circle its corners lie on as reference 1, got \"r1\" (an arc)"},
        {"polygon on a line", constraint("k1", "polygon", {"x1", "x1", "x2", "x3"}), none, "got \"x1\" (a line)"},
        {"polygon side is an arc", constraint("k1", "polygon", {"c9", "x1", "r1", "x3"}), none,
         "(k1, polygon) refs[2] (\"r1\") is an arc; the sides of a polygon are own lines"},
        {"polygon side is an axis", constraint("k1", "polygon", {"c9", "x1", "@axisU", "x3"}), none, "refs[2] (\"@axisU\") is fixed geometry"},
        {"polygon side missing", constraint("k1", "polygon", {"c9", "x1", "x2", "zz"}), none, "refs[3] (\"zz\") is nothing"},
        {"polygon side twice", constraint("k1", "polygon", {"c9", "x1", "x2", "x3", "x1"}), none, "refs[4] (\"x1\") names a line a second time"},
        {"polygon chain open", constraint("k1", "polygon", {"c9", "x1", "x2", "l1"}), none,
         "(k1, polygon) is no closed chain: refs[2] (\"x2\") ends at \"y3\", but refs[3] (\"l1\") starts at \"p1\""},
        {"polygon chain out of order", constraint("k1", "polygon", {"c9", "x1", "x3", "x2"}), none,
         "refs[1] (\"x1\") ends at \"y2\", but refs[2] (\"x3\") starts at \"y3\""},
        {"polygon side reversed", constraint("k1", "polygon", {"c9", "x1", "x2", "x3"}), [](Json& s) { s["lines"][4] = line("x3", "y1", "y3"); },
         "is no closed chain"},
        {"polygon corner twice", constraint("k1", "polygon", {"c9", "x1", "w1", "w2", "w3"}),
         [](Json& s) {
             // y1 -> y2 -> y3 -> y2 -> y1: closed, but it passes y2 twice.
             s["lines"].push_back(line("w1", "y2", "y3"));
             s["lines"].push_back(line("w2", "y3", "y2"));
             s["lines"].push_back(line("w3", "y2", "y1"));
         },
         "refs[4] (\"w3\") starts at \"y2\", where another side starts too; a polygon passes each corner once"},
    };
    CHECK_NOTHROW(model::toSketch(data(polygonSketch()), "sketch"));
    for (const Case& c : cases) {
        INFO(c.name);
        Json s = polygonSketch();
        s["constraints"].push_back(c.constraint);
        c.change(s);
        const EngineError e = refusal(s);
        CHECK(e.code() == protocol::err::kBadDocument);
        INFO(e.what());
        CHECK(contains(e.what(), c.message));
    }
}

TEST_CASE("sketch format: curvature and polygon on projected geometry of another kind are left out, not refused") {
    // A polygon on a projected edge that is a line (a circle before) and a curvature constraint naming it: the face changed, so both
    // are lost like every constraint on changed projected geometry (projected_lost), never bad_document.
    protocol::ProjectedGeometry projected;
    protocol::ProjectedPoint v1;
    v1.id = "@vertex:V1";
    v1.x = 0.0;
    v1.y = 0.0;
    protocol::ProjectedPoint v2 = v1;
    v2.id = "@vertex:V2";
    v2.x = 50.0;
    projected.points = {v1, v2};
    protocol::ProjectedLine edge;
    edge.id = "@edge:E1";
    edge.p1 = "@vertex:V1";
    edge.p2 = "@vertex:V2";
    projected.lines = {edge};
    Json s = polygonSketch();
    s["constraints"].push_back(constraint("k1", "polygon", {"@edge:E1", "x1", "x2", "x3"}));
    const model::SketchInput read = model::readSketch(data(s), "sketch", &projected);
    CHECK(read.sketch.constraints.empty());
    CHECK(read.lostConstraints == std::vector<std::string>{"k1"});
}

TEST_CASE("sketch format: a polygon counts 2n - 1 constraints, a curvature constraint 2") {
    const auto withConstraints = [](Json constraints) {
        Json s = polygonSketch();
        s.erase("patterns");  // their equations would count too
        s["constraints"] = std::move(constraints);
        return s;
    };
    // Counted before the references are read: a polygon naming one line 5001 times stands for 2 x 5001 - 1 = 10001 rows.
    const auto polygonOf = [](std::size_t lines) {
        std::vector<std::string> refs{"c9"};
        refs.insert(refs.end(), lines, "x1");
        return constraint("k1", "polygon", refs);
    };
    const EngineError beyond = refusal(withConstraints(Json::array({polygonOf(5001)})));
    CHECK(beyond.code() == protocol::err::kLimitExceeded);
    REQUIRE(beyond.limit());
    CHECK(beyond.limit()->what == "sketchConstraints");
    CHECK(beyond.limit()->actual == 10001.0);
    CHECK(contains(beyond.what(), "sketch.constraints has 10001 constraints and dimensions"));
    // 5000 lines (9999 rows) and one more constraint are exactly at the limit: refused for the references, not for the size.
    const EngineError atLimit = refusal(withConstraints(Json::array({polygonOf(5000), constraint("k2", "horizontal", {"x1"})})));
    CHECK(atLimit.code() == protocol::err::kBadDocument);

    // 5000 curvature constraints are 10000 rows and are read; one more is beyond the limit with 10002.
    Json curvatures = Json::array();
    for (int i = 0; i < 5000; ++i) curvatures.push_back(constraint("k" + std::to_string(i), "curvature", {"r1", "n1"}));
    CHECK(model::toSketch(data(withConstraints(curvatures)), "sketch").constraints.size() == 5000);
    curvatures.push_back(constraint("k5000", "curvature", {"r1", "n1"}));
    const EngineError rows = refusal(withConstraints(curvatures));
    CHECK(rows.code() == protocol::err::kLimitExceeded);
    REQUIRE(rows.limit());
    CHECK(rows.limit()->actual == 10002.0);

    // The solver counts the same when it is called directly (validateCounts).
    sketch::Sketch direct;
    direct.constraints.push_back(sketch::Constraint{"k1", sketch::ConstraintType::Polygon, std::vector<std::string>(5002, "x1"), 0.0, true});
    bool limited = false;
    try {
        (void)sketch::solve(direct);
    } catch (const sketch::SketchLimitError& e) {
        limited = true;
        CHECK(e.which() == "sketchConstraints");
        CHECK(e.actual() == 10001.0);
    }
    CHECK(limited);
}

// The solver maps both kinds (no interim answer sketch_unsupported): the triangle solves, and a
// curvature constraint between a line and an arc (whose curvature is never 0) is named as conflicting, never an error.
TEST_CASE("sketch format: curvature and polygon reach the solver: a polygon solves, a line against an arc is conflicting") {
    Client c;
    const Json polygon = c.solve(polygonOnly());
    REQUIRE(polygon["type"] == "sketchSolveResult");
    CHECK(polygon["status"] == "solved");
    CHECK_FALSE(polygon.contains("problem"));
    CHECK(polygon["constraints"]["k1"] == "ok");
    const Json curvature = c.solve(curvatureOnly());
    REQUIRE(curvature["type"] == "sketchSolveResult");
    CHECK(curvature["status"] == "conflicting");
    CHECK(curvature["conflicting"] == Json::array({"k1"}));
    CHECK(curvature["problem"]["code"] == "sketch_conflicting");
    // The geometry comes back as sent.
    const Json input = curvatureOnly();
    REQUIRE(curvature["points"].size() == input["points"].size());
    for (std::size_t i = 0; i < input["points"].size(); ++i) {
        CHECK(curvature["points"][i]["x"] == input["points"][i]["x"]);
        CHECK(curvature["points"][i]["y"] == input["points"][i]["y"]);
    }
    const Json synced = c.sync(sketchDocument(curvatureOnly()));
    REQUIRE(synced["type"] == "modelResult");
    CHECK(synced["steps"][0]["state"] == "error");
    CHECK(synced["steps"][0]["problem"]["code"] == "sketch_conflicting");
    CHECK(c.sync(sketchDocument(polygonOnly()))["steps"][0]["state"] == "ok");
    // A drag of the polygon keeps it a regular triangle on its circle.
    const Json dragged = c.call(Json{{"type", "sketch.solve"},
                                     {"sketch", polygonOnly()},
                                     {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                                     {"drag", {{"points", Json::array({{{"id", "y1"}, {"x", 11.0}, {"y", 0.0}}})}}}});
    CHECK(dragged["status"] == "solved");
    CHECK_FALSE(dragged.contains("problem"));
}

TEST_CASE("sketch format: sketch.solve takes explain and proposals and checks the ids they name") {
    Client c;
    const Json plane{{"kind", "originPlane"}, {"plane", "xy"}};
    // A free line with a horizontal constraint and a length dimension.
    const Json s = plain(Json::array({point("p1", 0, 0), point("p2", 40, 1)}), Json::array({line("l1", "p1", "p2")}), Json::array(),
                         Json::array({constraint("k1", "horizontal", {"l1"}), dimension("d1", "distance", {"l1"}, mm(40))}));
    const auto solveWith = [&](const Json& extra) {
        Json msg{{"type", "sketch.solve"}, {"sketch", s}, {"plane", plane}};
        for (auto it = extra.begin(); it != extra.end(); ++it) msg[it.key()] = it.value();
        return c.call(msg);
    };

    // A solved sketch: explain changes nothing and adds nothing.
    const Json explained = solveWith(Json{{"explain", "k1"}});
    CHECK(explained["status"] == "solved");
    CHECK_FALSE(explained.contains("explained"));
    CHECK(solveWith(Json{{"explain", "d1"}})["status"] == "solved");
    // Proposals: dropped is present (empty: every one kept), proposalsCut only when the time ran out.
    const Json proposed = solveWith(Json{{"proposals", Json::array({"k1"})}});
    CHECK(proposed["status"] == "solved");
    CHECK(proposed["dropped"] == Json::array());
    CHECK_FALSE(proposed.contains("proposalsCut"));
    CHECK_FALSE(solveWith(Json::object()).contains("dropped"));

    // What the fields may name.
    const auto refused = [&](const Json& extra, const std::string& part) {
        const Json r = solveWith(extra);
        INFO(r.dump());
        CHECK(r["type"] == "error");
        CHECK(r["code"] == protocol::err::kBadMessage);
        CHECK(contains(r["message"].get<std::string>(), part));
    };
    refused(Json{{"explain", "zz"}}, "The field \"explain\" names \"zz\", which is no constraint or dimension of the sketch.");
    refused(Json{{"explain", "l1"}}, "names \"l1\", which is no constraint");
    refused(Json{{"proposals", Json::array({"zz"})}}, "The field \"proposals[0]\" names \"zz\", which is no constraint of the sketch.");
    refused(Json{{"proposals", Json::array({"d1"})}}, "The field \"proposals[0]\" names the dimension \"d1\"; only constraints without a value are proposals.");
    refused(Json{{"proposals", Json::array({"k1", "k1"})}}, "The field \"proposals[1]\" names \"k1\" a second time");
    refused(Json{{"proposals", Json::array({"k1"})}, {"drag", {{"points", Json::array({{{"id", "p2"}, {"x", 41.0}, {"y", 1.0}}})}}}},
            "The fields \"proposals\" and \"drag\" exclude each other");
    // The generated reader refuses the wrong types.
    refused(Json{{"explain", 3}}, "explain");
    refused(Json{{"proposals", "k1"}}, "proposals");
}
