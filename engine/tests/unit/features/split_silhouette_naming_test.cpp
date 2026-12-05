// The naming rules for the split along the silhouette step: a step on a piece of the cut face keeps it when the body
// before changes (survives), the whole name of the cut face is ambiguous for a single reference (pieces), a piece is reference_lost when the
// direction changes so that the face is no longer cut (loss: never replaced by the whole face), and a rebuild gives the same bytes.
#include "features/naming_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;

namespace {

Json originPlane(const char* plane) { return Json{{"kind", "originPlane"}, {"plane", plane}}; }
Json originAxis(const char* axis) { return Json{{"kind", "originAxis"}, {"axis", axis}}; }

// f1: a cylinder d 20 x 60 lying along X (standing on the YZ plane), b1; f2: its side cut along the silhouette seen from the direction.
Json cylinderDocument(const Json& direction, const Json& after = Json::array(), double height = 60.0) {
    Json cylinder{{"id", "f1"}, {"type", "cylinder"}, {"name", "f1"}, {"component", "root"}, {"plane", originPlane("yz")}, {"center", {{"x", 0.0}, {"y", 0.0}}},
                  {"diameter", mm(20)}, {"height", mm(height)}, {"operation", "newBody"}, {"body", "b1"}};
    Json split{{"id", "f2"}, {"type", "splitSilhouette"}, {"name", "f2"}, {"component", "root"}, {"body", "b1"}, {"direction", direction}};
    Json timeline = Json::array({cylinder, split});
    for (const Json& s : after) timeline.push_back(s);
    return document(timeline, Json::array({body("b1", "f1")}));
}

// The pieces of the cylinder's side (the face that is neither end): every name with a #.
std::vector<std::string> sidePieces(const Reply& r) {
    std::vector<std::string> out;
    for (const std::string& n : faceNames(r, "b1"))
        if (n.find('#') != std::string::npos) out.push_back(n);
    return out;
}

} // namespace

TEST_CASE("split silhouette naming: a step on a piece of the side survives a longer cylinder") {
    Client c;
    const Reply first = c.sync(cylinderDocument(originPlane("xy")));
    REQUIRE(first.header["outcome"] == "ok");
    const auto pieces = sidePieces(first);
    REQUIRE(pieces.size() >= 2);
    // A piece is curved, so the step that stands on it is another silhouette split of that piece alone (seen from the side).
    Json doc = cylinderDocument(originPlane("xy"), Json::array({Json{{"id", "f3"}, {"type", "splitSilhouette"}, {"name", "f3"}, {"component", "root"},
                                                                      {"faces", Json::array({{{"body", "b1"}, {"face", pieces.front()}}})}, {"direction", originAxis("y")}}}));
    const Reply before = c.sync(doc);
    checkResolved(before, "f3");
    stepOf(doc, "f1")["height"] = mm(80);
    const Reply longer = c.sync(doc);
    REQUIRE(longer.header["outcome"] == "ok");
    checkResolved(longer, "f3");
    CHECK(sidePieces(longer).size() > pieces.size());
}

TEST_CASE("split silhouette naming: the whole name of the cut side is ambiguous for a single reference") {
    Client c;
    const Reply first = c.sync(cylinderDocument(originPlane("xy")));
    REQUIRE(first.header["outcome"] == "ok");
    const std::string piece = sidePieces(first).front();
    const std::string whole = piece.substr(0, piece.find('#'));
    // An axis through the whole side face (a single reference) names its pieces.
    Json axis{{"id", "f3"}, {"type", "constructionAxis"}, {"name", "f3"}, {"component", "root"}, {"visible", true},
              {"definition", {{"kind", "faceAxis"}, {"face", {{"body", "b1"}, {"face", whole}}}}}};
    const Reply r = c.sync(cylinderDocument(originPlane("xy"), Json::array({axis})));
    checkLost(r, "f3", "definition.face", "reference_ambiguous");
}

TEST_CASE("split silhouette naming: a piece is reference_lost when the side is no longer cut, never replaced by the whole face") {
    Client c;
    const Reply first = c.sync(cylinderDocument(originPlane("xy")));
    const std::string piece = sidePieces(first).front();
    Json axis{{"id", "f3"}, {"type", "constructionAxis"}, {"name", "f3"}, {"component", "root"}, {"visible", true},
              {"definition", {{"kind", "faceAxis"}, {"face", {{"body", "b1"}, {"face", piece}}}}}};
    Json doc = cylinderDocument(originPlane("xy"), Json::array({axis}));
    checkResolved(c.sync(doc), "f3");
    // Seen along the axis nothing is cut (silhouette_none): the piece is gone.
    stepOf(doc, "f2")["direction"] = originAxis("x");
    const Reply r = c.sync(doc);
    CHECK(problemOf(r, "f2") == "silhouette_none");
    const Json& s = stepResult(r, "f3");
    INFO(s.dump());
    CHECK(s["state"] == "error");
    CHECK((s["problem"]["code"] == "reference_lost" || s["problem"]["code"] == "upstream_failed"));
}

TEST_CASE("split silhouette naming: a rebuild gives the same bytes, in a fresh engine and from the cache") {
    const Json doc = cylinderDocument(originPlane("xy"));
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
}
