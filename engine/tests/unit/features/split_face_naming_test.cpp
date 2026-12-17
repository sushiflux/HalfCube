// The naming rules for the split face step: a step on a piece of the cut face or on a neighbour keeps it when a value
// before the split changes (survives), the whole name of a face cut in two is ambiguous for a single reference and names its pieces
// (pieces), a piece is reference_lost when the split is gone and never replaced by the whole face (loss), and a rebuild gives the same bytes
// (determinism).
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json originPlane(const char* plane) { return Json{{"kind", "originPlane"}, {"plane", plane}}; }

Json offsetPlane(const std::string& id, const Json& plane, double distance) {
    return Json{{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true},
                {"definition", {{"kind", "offset"}, {"plane", plane}, {"distance", mm(distance)}}}};
}

Json splitStep(const std::string& id, const std::string& face, const std::string& planeStep) {
    return Json{{"id", id}, {"type", "splitFace"}, {"name", id}, {"component", "root"}, {"faces", Json::array({{{"body", "b1"}, {"face", face}}})},
                {"tool", {{"kind", "plane"}, {"plane", {{"kind", "construction"}, {"step", planeStep}}}}}};
}

// f3: the plane x = d, f4: the top face of the box split by it, then the given steps.
Json splitDocument(double d, const Json& after = Json::array()) {
    Json steps = Json::array({offsetPlane("f3", originPlane("yz"), d), splitStep("f4", "f2:end", "f3")});
    for (const Json& s : after) steps.push_back(s);
    return boxDocument(steps);
}

// The piece of the top face whose plane point lies at x > d.
std::string pieceBeyond(const Reply& r, double d) {
    for (const std::string& n : faceNames(r, "b1"))
        if (n.rfind("f2:end#", 0) == 0 && facePlaneOf(r, "b1", n).point.X() > d) return n;
    FAIL("no piece of f2:end beyond x = " << d);
    return {};
}

} // namespace

TEST_CASE("split face naming: steps on a piece and on a neighbour survive a move of the plane and a higher box") {
    Client c;
    const Reply first = c.sync(splitDocument(25));
    REQUIRE(first.header["outcome"] == "ok");
    const std::string right = pieceBeyond(first, 25);
    // f5 raises the right piece by 5; in another document f5 grows the front face (a neighbour whose edge got a new vertex) by 2.
    Json raised = splitDocument(25, Json::array({faceExtrude("f5", "b1", right, 5)}));
    Json grown = splitDocument(25, Json::array({faceExtrude("f5", "b1", "f2:side:l1", 2)}));
    const Reply raisedBefore = c.sync(raised);
    checkResolved(raisedBefore, "f5");
    CHECK(volumeOf(raisedBefore, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 + 35.0 * 40.0 * 5.0).epsilon(1e-9));
    const Reply grownBefore = c.sync(grown);
    checkResolved(grownBefore, "f5");
    CHECK(volumeOf(grownBefore, "b1") == doctest::Approx(60.0 * 40.0 * 10.0 + 60.0 * 2.0 * 10.0).epsilon(1e-9));

    for (Json* doc : {&raised, &grown}) {
        stepOf(*doc, "f3")["definition"]["distance"] = mm(40);
        stepOf(*doc, "f2")["distance"] = mm(14);
    }
    const Reply raisedAfter = c.sync(raised);
    checkResolved(raisedAfter, "f5");
    // The same piece by position: still the one beyond the plane, now 20 wide.
    CHECK(volumeOf(raisedAfter, "b1") == doctest::Approx(60.0 * 40.0 * 14.0 + 20.0 * 40.0 * 5.0).epsilon(1e-9));
    const Reply grownAfter = c.sync(grown);
    checkResolved(grownAfter, "f5");
    CHECK(volumeOf(grownAfter, "b1") == doctest::Approx(60.0 * 40.0 * 14.0 + 60.0 * 2.0 * 14.0).epsilon(1e-9));
}

TEST_CASE("split face naming: the whole name of the cut face is ambiguous for a sketch on it, a fillet-like set takes both pieces") {
    Client c;
    const Reply r = c.sync(splitDocument(25, Json::array({faceSketchStep("f5", "b1", "f2:end", disc("1", 40, 20, 3))})));
    checkLost(r, "f5", "plane.face", "reference_ambiguous");
    // A split of the same face again (faces are a set): both pieces are cut by the second plane.
    const Reply again = c.sync(splitDocument(25, Json::array({offsetPlane("f5", originPlane("xz"), -20), splitStep("f6", "f2:end", "f5")})));
    REQUIRE(again.header["outcome"] == "ok");
    CHECK(stateOf(again, "f6") == "ok");
    std::size_t pieces = 0;
    for (const std::string& n : faceNames(again, "b1")) pieces += n.rfind("f2:end#", 0) == 0 ? 1U : 0U;
    CHECK(pieces == 4);
}

TEST_CASE("split face naming: a piece is reference_lost when the split is gone, never replaced by the whole face") {
    Client c;
    const Reply first = c.sync(splitDocument(25));
    const std::string right = pieceBeyond(first, 25);
    Json doc = splitDocument(25, Json::array({faceExtrude("f5", "b1", right, 5)}));
    REQUIRE(stateOf(c.sync(doc), "f5") == "ok");
    // Without the split step the piece name does not exist.
    Json without = doc;
    without["timeline"].erase(3);
    const Reply lost = c.sync(without);
    checkLost(lost, "f5", "face");
}

TEST_CASE("split face naming: a rebuild gives the same bytes, in a fresh engine and from the cache") {
    const Json doc = splitDocument(25);
    Client a;
    const Reply first = a.sync(doc);
    REQUIRE(first.header["outcome"] == "ok");
    const Reply cached = a.sync(doc);
    CHECK(cached.payload == first.payload);
    Client b;
    const Reply fresh = b.sync(doc);
    CHECK(fresh.payload == first.payload);
    CHECK(meshKeyOf(fresh, "b1") == meshKeyOf(first, "b1"));
    CHECK(faceNames(fresh, "b1") == faceNames(first, "b1"));
    CHECK(edgeNames(fresh, "b1") == edgeNames(first, "b1"));
    const Reply plain = a.sync(boxDocument());
    CHECK(meshKeyOf(plain, "b1") == "a65a41728724317f32191811029094c94e02514e74a0d2b0a1f0020c7ee793df");
}
