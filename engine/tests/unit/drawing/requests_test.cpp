// What the drawing commands refuse before anything is calculated (drawing/commands.hpp): lists that are too long or do not belong together, directions that are none,
// and references to entries that are not there. A body that is not built is no such fault.
#include "drawing/entries.hpp"
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;

namespace {

// A box of 60 x 40 x 10, body b1.
Json plate() { return boxDocument(); }

Json vec(double x, double y, double z) { return Json{{"x", x}, {"y", y}, {"z", z}}; }
Json view(const Json& towards, const Json& up) { return Json{{"towards", towards}, {"up", up}, {"hidden", false}, {"smooth", false}}; }
const Json kTop = view(vec(0, 0, 1), vec(0, 1, 0));
Json place(double x) { return Json{{"move", vec(x, 0, 0)}, {"turn", {{"x", 0}, {"y", 0}, {"z", 0}, {"w", 1}}}}; }

// The error code of a command, "" when it was answered.
std::string codeOf(Client& client, Json command) {
    const Reply r = client.call(std::move(command));
    INFO(r.header.dump().substr(0, 400));
    return r.header["type"] == "error" ? r.header["code"].get<std::string>() : std::string();
}

Json views(const Json& bodies, const Json& list, const Json& at = nullptr) {
    Json c{{"type", "drawing.views"}, {"bodies", bodies}, {"views", list}};
    if (!at.is_null()) c["at"] = at;
    return c;
}

Json anchors(const Json& bodies, const Json& list) { return Json{{"type", "drawing.anchors"}, {"bodies", bodies}, {"anchors", list}}; }

} // namespace

TEST_CASE("drawing.views refuses a request that makes no sense") {
    Client client;
    REQUIRE(client.sync(plate()).header["type"] == "modelResult");
    const Json b1 = Json::array({"b1"});
    CHECK(codeOf(client, views(Json::array(), Json::array({kTop}))) == "bad_message");
    CHECK(codeOf(client, views(b1, Json::array())) == "bad_message");
    CHECK(codeOf(client, views(b1, Json(protocol::kMaxDrawingViews + 1, kTop))) == "bad_message");
    CHECK(codeOf(client, views(Json::array({"b1", "b1"}), Json::array({kTop}))) == "bad_message");
    CHECK(codeOf(client, views(b1, Json::array({kTop}), Json::array())) == "bad_message");
    CHECK(codeOf(client, views(Json(protocol::kMaxDrawingFaces + 1, "b1"), Json::array({kTop}))) == "bad_message");
    for (const Json& bad : {view(vec(0, 0, 0), vec(0, 1, 0)), view(vec(0, 0, 1), vec(0, 0, 0)), view(vec(0, 0, 1), vec(0, 0, -5)), view(vec(1e300, 1e300, 0), vec(0, 0, 1))})
        CHECK(codeOf(client, views(b1, Json::array({bad}))) == "bad_message");
    Json late = views(b1, Json::array({kTop}));
    for (const int ms : {0, 60001}) {
        late["timeLimitMs"] = ms;
        CHECK(codeOf(client, late) == "bad_message");
    }
}

TEST_CASE("drawing.anchors refuses references to entries that are not there") {
    Client client;
    REQUIRE(client.sync(plate()).header["type"] == "modelResult");
    const Json b1 = Json::array({"b1"});
    const auto edge = [](int entry) { return Json{{"kind", "edge"}, {"entry", entry}, {"edge", "f2:end:l1"}}; };
    CHECK(codeOf(client, anchors(b1, Json::array({edge(1)}))) == "bad_message");
    CHECK(codeOf(client, anchors(b1, Json::array({edge(-1)}))) == "bad_message");
    CHECK(codeOf(client, anchors(b1, Json::array({Json{{"kind", "extent"}, {"axis", "x"}, {"entries", Json::array()}}}))) == "bad_message");
    CHECK(codeOf(client, anchors(b1, Json::array({Json{{"kind", "extent"}, {"axis", "x"}, {"entries", Json::array({0, 1})}}}))) == "bad_message");
    CHECK(codeOf(client, anchors(Json::array(), Json::array({Json{{"kind", "extent"}, {"axis", "x"}}}))) == "bad_message");
    CHECK(codeOf(client, anchors(b1, Json(protocol::kMaxDrawingAnchors + 1, edge(0)))) == "bad_message");
}

TEST_CASE("drawing.facts refuses a body that is not there") {
    Client client;
    REQUIRE(client.sync(plate()).header["type"] == "modelResult");
    CHECK(codeOf(client, Json{{"type", "drawing.facts"}, {"body", "b9"}}) == "unknown_body");
}

TEST_CASE("drawing.section refuses a cut that makes no sense") {
    Client client;
    REQUIRE(client.sync(plate()).header["type"] == "modelResult");
    const Json b1 = Json::array({"b1"});
    const Json straight = Json::array({Json{{"at", 5}}});
    const Json good{{"type", "drawing.section"}, {"bodies", b1}, {"view", view(vec(0, -1, 0), vec(0, 0, 1))}, {"along", vec(1, 0, 0)}, {"legs", straight}};
    const auto with = [&](const char* field, const Json& value) {
        Json c = good;
        c[field] = value;
        return c;
    };
    // Everything in order, also a stepped cut that leaves a body whole, and a body that is not built.
    CHECK(codeOf(client, good) == "");
    Json stepped = with("legs", Json::array({Json{{"at", 5}, {"to", 0}}, Json{{"at", -5}, {"to", 10}}, Json{{"at", 5}}}));
    stepped["whole"] = Json::array({0});
    CHECK(codeOf(client, stepped) == "");
    CHECK(codeOf(client, with("bodies", Json::array({"b9"}))) == "");

    CHECK(codeOf(client, with("bodies", Json::array())) == "bad_message");
    CHECK(codeOf(client, with("view", view(vec(0, 0, 0), vec(0, 0, 1)))) == "bad_message");
    for (const Json& along : {vec(0, 0, 0), vec(0, 1, 0), vec(1, 1, 0)}) CHECK(codeOf(client, with("along", along)) == "bad_message");
    CHECK(codeOf(client, with("legs", Json::array())) == "bad_message");
    CHECK(codeOf(client, with("legs", Json::array({Json{{"at", 5}, {"to", 1}}}))) == "bad_message");
    CHECK(codeOf(client, with("legs", Json::array({Json{{"at", 5}}, Json{{"at", 1}}}))) == "bad_message");
    CHECK(codeOf(client, with("legs", Json::array({Json{{"at", 5}, {"to", 1}}, Json{{"at", 1}, {"to", 1}}, Json{{"at", 1}}}))) == "bad_message");
    Json many = Json::array();
    for (std::uint32_t i = 0; i < protocol::kMaxDrawingCutLegs; ++i) many.push_back(Json{{"at", 0}, {"to", i}});
    many.push_back(Json{{"at", 0}});
    CHECK(codeOf(client, with("legs", many)) == "bad_message");
    for (const Json& whole : {Json::array({1}), Json::array({-1}), Json::array({0, 0})}) CHECK(codeOf(client, with("whole", whole)) == "bad_message");
    for (const int ms : {0, 60001}) CHECK(codeOf(client, with("timeLimitMs", ms)) == "bad_message");
}

TEST_CASE("drawing.section opens bodies at pockets, and refuses outlines and pockets that do not hold") {
    Client client;
    REQUIRE(client.sync(plate()).header["type"] == "modelResult");
    const auto corners = [](const std::vector<std::pair<double, double>>& points) {
        Json out = Json::array();
        for (const auto& [u, v] : points) out.push_back(Json{{"u", u}, {"v", v}});
        return out;
    };
    const auto square = [&](double u, double size) { return corners({{u, 0}, {u + size, 0}, {u + size, size}, {u, size}}); };
    const auto pocket = [](const Json& outline, double at = 5) { return Json{{"outline", outline}, {"at", at}}; };
    const auto request = [&](const Json& pockets, const Json& legs = Json::array()) {
        return codeOf(client, Json{{"type", "drawing.section"}, {"bodies", Json::array({"b1"})}, {"view", kTop}, {"along", vec(1, 0, 0)}, {"legs", legs}, {"pockets", pockets}});
    };
    // In the C of the last one another one has room.
    const Json c = corners({{0, 0}, {30, 0}, {30, 10}, {10, 10}, {10, 20}, {30, 20}, {30, 30}, {0, 30}});
    CHECK(request(Json::array({pocket(square(0, 10))})) == "");
    CHECK(request(Json::array({pocket(square(0, 10)), pocket(square(11, 10), -3)})) == "");
    CHECK(request(Json::array({pocket(c), pocket(corners({{15, 12}, {25, 12}, {25, 18}, {15, 18}}))})) == "");
    Json many = Json::array();
    for (std::uint32_t i = 0; i < protocol::kMaxDrawingBrokenOuts; ++i) many.push_back(pocket(square(20.0 * i, 10)));
    CHECK(request(many) == "");

    many.push_back(pocket(square(1000, 10)));
    CHECK(request(many) == "bad_message");
    CHECK(request(Json::array()) == "bad_message");
    CHECK(request(Json::array({pocket(square(0, 10))}), Json::array({Json{{"at", 5}}})) == "bad_message");
    for (const Json& outline : {Json::array(), corners({{0, 0}, {1, 0}}), corners({{0, 0}, {10, 10}, {10, 0}, {0, 10}}), corners({{0, 0}, {5, 5}, {9, 9}}), corners({{0, 0}, {1e8, 0}, {0, 5}}),
                                corners({{0, 0}, {10, 0}, {5, 0}, {5, 9}})})
        CHECK(request(Json::array({pocket(outline)})) == "bad_message");
    CHECK(request(Json::array({pocket(square(0, 10), 1e8)})) == "bad_message");
    // Two that overlap, touch each other, lie in each other or are the same.
    for (const Json& other : {square(5, 10), square(10, 10), square(-5, 40), square(0, 10)}) CHECK(request(Json::array({pocket(square(0, 10)), pocket(other)})) == "bad_message");
    CHECK(request(Json::array({pocket(corners({{-5, -5}, {40, -5}, {40, 40}, {-5, 40}})), pocket(square(0, 10))})) == "bad_message");
    Json corner = Json::array();
    for (int i = 0; i < 61; ++i) corner.push_back(Json{{"u", i}, {"v", i * i}});
    CHECK(request(Json::array({pocket(corner)})) == "bad_message");
    corner.erase(corner.end() - 1);
    CHECK(request(Json::array({pocket(corner)})) == "");
    // The engine goes on as before.
    CHECK(codeOf(client, views(Json::array({"b1"}), Json::array({kTop}))) == "");
}

TEST_CASE("drawing.parts and drawing.spots refuse lists that do not belong together") {
    Client client;
    REQUIRE(client.sync(plate()).header["type"] == "modelResult");
    const auto parts = [](const Json& bodies) { return Json{{"type", "drawing.parts"}, {"bodies", bodies}}; };
    CHECK(codeOf(client, parts(Json::array({"b1", "b9"}))) == "");
    CHECK(codeOf(client, parts(Json::array())) == "bad_message");
    CHECK(codeOf(client, parts(Json::array({"b1", "b1"}))) == "bad_message");
    CHECK(codeOf(client, parts(Json(protocol::kMaxDrawingPartBodies + 1, "b1"))) == "bad_message");

    const auto spots = [](const Json& bodies, const Json& of, const Json& up) {
        return Json{{"type", "drawing.spots"}, {"bodies", bodies}, {"towards", vec(0, 0, 1)}, {"up", up}, {"of", of}};
    };
    const Json b1 = Json::array({"b1"}), up = vec(0, 1, 0);
    CHECK(codeOf(client, spots(b1, Json::array({0}), up)) == "");
    CHECK(codeOf(client, spots(Json::array(), Json::array(), up)) == "bad_message");
    CHECK(codeOf(client, spots(b1, Json::array({1}), up)) == "bad_message");
    CHECK(codeOf(client, spots(b1, Json(protocol::kMaxDrawingBalloons + 1, 0), up)) == "bad_message");
    CHECK(codeOf(client, spots(b1, Json::array({0}), vec(0, 0, 2))) == "bad_message");
}

TEST_CASE("the entries of a drawing command: one per name, at its place, also for a body that is not built") {
    model::Model m;
    protocol::ModelSyncCommand sync;
    protocol::parse(Json{{"revision", 1}, {"document", plate()}, {"purpose", "commit"}}, sync);
    m.sync(sync, {});
    const auto context = m.inspectContext("drawing.views", {});
    std::vector<protocol::OccurrencePlace> at(3);
    protocol::read(place(100.0), at[1], "test", "at");
    protocol::read(place(100.0), at[0], "test", "at");
    protocol::read(place(0.0), at[2], "test", "at");
    const auto entries = drawing::entriesOf({"b1", "b1", "b9"}, at, context);
    REQUIRE(entries.size() == 3);
    REQUIRE(entries[0].solid());
    CHECK(entries[0].place.IsEqual(entries[1].place));
    CHECK(entries[0].shape().IsPartner(entries[0].body->shape->shape));
    CHECK_FALSE(entries[2].built());
    CHECK_FALSE(entries[2].solid());
    CHECK(drawing::stampsOf(entries).size() == 2);
    CHECK(drawing::entriesOf({"b1"}, std::nullopt, context)[0].place.IsIdentity());
}
