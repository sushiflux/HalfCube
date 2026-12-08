// The naming rules for the coordinate system step: on corners and edges of a body it follows them when a value before it changes
// (survives), and the sketch and the body on it go along; when a part it names is gone it reports reference_lost at that field and takes
// no other one (loss); and a coordinate system nothing uses leaves the mesh keys of the bodies as they were.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <utility>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json corner(const char* v) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", "b1"}, {"vertex", v}}}}; }
Json edge(const char* e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", "b1"}, {"edge", e}}}}; }

Json system(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "coordinateSystem"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
Json onAxes(const std::string& id, const char* origin, const char* xAxis, const char* secondAxis) {
    return system(id, {{"kind", "axes"}, {"origin", corner(origin)}, {"xAxis", edge(xAxis)}, {"second", "z"}, {"secondAxis", edge(secondAxis)}});
}
Json onPoints(const std::string& id, const char* origin, const char* xPoint, const char* planePoint) {
    return system(id, {{"kind", "threePoints"}, {"origin", corner(origin)}, {"xPoint", corner(xPoint)}, {"planePoint", corner(planePoint)}});
}

// A rectangle from (50, 30) to (70, 50) with fixed corners (q1..q4, m1..m4): cut out of the box it takes the corner p3 away.
Json cornerBlock() {
    Json s{{"points", Json::array({point("q1", 50, 30), point("q2", 70, 30), point("q3", 70, 50), point("q4", 50, 50)})},
           {"lines", Json::array({line("m1", "q1", "q2"), line("m2", "q2", "q3"), line("m3", "q3", "q4"), line("m4", "q4", "q1")})},
           {"circles", Json::array()},
           {"constraints", Json::array()}};
    for (const std::string i : {"1", "2", "3", "4"}) s["constraints"].push_back(constraint("kq" + i, "fix", {"q" + i}));
    return s;
}

void checkOrigin(const Reply& r, std::string_view step, double x, double y, double z) {
    const Json& s = stepResult(r, step);
    INFO(s.dump());
    REQUIRE(s["state"] == "ok");
    const Json& o = s["frame"]["origin"];
    CHECK(o["x"].get<double>() == doctest::Approx(x));
    CHECK(o["y"].get<double>() == doctest::Approx(y));
    CHECK(o["z"].get<double>() == doctest::Approx(z));
}

} // namespace

TEST_CASE("coordinate system naming: it survives changes of the box, and the body on it goes along") {
    Client c;
    Json sketch = sketchStep("f5", suffixed(rectangle(8, 6), "a"));
    sketch["plane"] = {{"kind", "coordinateSystem"}, {"step", "f4"}, {"part", "xy"}};
    Json doc = boxDocument(Json::array({onAxes("f3", "f2:end:p3", "f2:end:l3", "f2:lateral:p3"), onPoints("f4", "f2:end:p3", "f2:end:p4", "f2:end:p2"), sketch,
                                        profileExtrude("f6", "f5", "l1a,l2a,l3a,l4a", 5, "newBody", "b2")}),
                           Json::array({body("b2", "f6")}));
    const Reply before = c.sync(doc);
    REQUIRE_MESSAGE(before.header["outcome"] == "ok", before.header["steps"].dump());
    checkOrigin(before, "f3", 60, 40, 10);
    checkOrigin(before, "f4", 60, 40, 10);
    const Json axes = stepResult(before, "f3")["frame"];
    CHECK(facePlaneOf(before, "b2", "f6:end").point.Z() == doctest::Approx(15.0));

    // Width 60 to 90, depth 40 to 25, height 10 to 30: the corner moves, the directions stay.
    stepOf(doc, "f1")["sketch"] = rectangle(90, 25);
    stepOf(doc, "f2")["distance"] = mm(30.0);
    const Reply after = c.sync(doc);
    REQUIRE_MESSAGE(after.header["outcome"] == "ok", after.header["steps"].dump());
    checkOrigin(after, "f3", 90, 25, 30);
    checkOrigin(after, "f4", 90, 25, 30);
    for (const char* direction : {"u", "v", "normal"})
        for (const char* k : {"x", "y", "z"}) {
            INFO(direction << "." << k);
            CHECK(stepResult(after, "f3")["frame"][direction][k].get<double>() == doctest::Approx(axes[direction][k].get<double>()));
        }
    CHECK(facePlaneOf(after, "b2", "f6:end").point.Z() == doctest::Approx(35.0));
    CHECK(volumeOf(after, "b2") == doctest::Approx(240.0));
}

TEST_CASE("coordinate system naming: a name the body does not have is lost at its own field") {
    const std::pair<const char*, Json> cases[] = {{"definition.origin", onAxes("f3", "f2:end:p9", "f2:end:l3", "f2:lateral:p3")},
                                                  {"definition.xAxis", onAxes("f3", "f2:end:p3", "f2:end:l9", "f2:lateral:p3")},
                                                  {"definition.secondAxis", onAxes("f3", "f2:end:p3", "f2:end:l3", "f2:lateral:p9")},
                                                  {"definition.xPoint", onPoints("f3", "f2:end:p3", "f2:end:p9", "f2:end:p2")},
                                                  {"definition.planePoint", onPoints("f3", "f2:end:p3", "f2:end:p4", "f2:end:p9")}};
    Client c;
    for (const auto& [field, s] : cases) {
        INFO(field);
        const Reply r = c.sync(boxDocument(Json::array({s})));
        checkLost(r, "f3", field);
        CHECK_FALSE(stepResult(r, "f3").contains("frame"));
    }
}

TEST_CASE("coordinate system naming: a cut that takes the corner away loses it, and the corner coming back brings the system back") {
    Client c;
    Json doc = boxDocument(Json::array({sketchStep("f3", cornerBlock()), profileExtrude("f4", "f3", "m1,m2,m3,m4", 10, "cut", "b1"),
                                        onPoints("f5", "f2:end:p3", "f2:end:p4", "f2:end:p2"), onPoints("f6", "f2:end:p1", "f2:end:p2", "f2:end:p4")}));
    const Reply gone = c.sync(doc);
    REQUIRE(volumeOf(gone, "b1") == doctest::Approx(23000.0));
    checkLost(gone, "f5", "definition.origin");
    // The corners the cut does not touch are still there.
    checkOrigin(gone, "f6", 0, 0, 10);
    stepOf(doc, "f4")["suppressed"] = true;
    checkOrigin(c.sync(doc), "f5", 60, 40, 10);
}

TEST_CASE("coordinate system naming: one that nothing uses leaves the bodies byte for byte as they were") {
    Client plain, with;
    const Reply a = plain.sync(boxDocument());
    const Reply b = with.sync(boxDocument(Json::array({onAxes("f3", "f2:end:p3", "f2:end:l3", "f2:lateral:p3")})));
    REQUIRE(stateOf(b, "f3") == "ok");
    CHECK(meshKeyOf(a, "b1") == meshKeyOf(b, "b1"));
    CHECK(a.payload == b.payload);
    CHECK(faceNames(a, "b1") == faceNames(b, "b1"));
    CHECK(edgeNames(a, "b1") == edgeNames(b, "b1"));
}
