// The component tree and the places of the bodies of a step in the document check: what is refused with bad_document, and that a document
// with several components gives the same bodies as one with a single component.
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;

namespace {

Json component(const std::string& id, const std::string& parent = "") {
    Json c{{"id", id}, {"name", id}, {"bodies", Json::array()}};
    if (!parent.empty()) c["parent"] = parent;
    return c;
}

Json placed(const std::string& id, const std::string& createdBy, int place) {
    Json b = body(id, createdBy);
    b["place"] = place;
    return b;
}

// The box b1 and three copies of it in a row along x, 100 mm apart: b2, b3, b4.
Json rowDocument(const Json& copies = Json::array({body("b2", "f3"), body("b3", "f3"), body("b4", "f3")})) {
    const Json pattern{{"id", "f3"}, {"type", "pattern"}, {"name", "f3"}, {"component", "root"}, {"source", "bodies"}, {"objects", {"b1"}}, {"layout", "rectangular"},
                       {"direction1", {{"kind", "originAxis"}, {"axis", "x"}}}, {"count1", {{"value", 4}}}, {"distribution", "spacing"}, {"spacing1", mm(100)},
                       {"operation", "newBody"}, {"body", "b2"}};
    return boxDocument(Json::array({pattern}), copies);
}

std::string refusal(const Json& doc) {
    const Reply r = Client().sync(doc);
    REQUIRE(r.header["type"] == "error");
    CHECK(r.header["code"] == "bad_document");
    return r.header["message"].get<std::string>();
}

bool holds(const std::string& text, const char* part) { return text.find(part) != std::string::npos; }

} // namespace

TEST_CASE("components: a tree of components is accepted and changes nothing about the bodies") {
    Json doc = rowDocument();
    const Reply plain = Client().sync(doc);
    REQUIRE(plain.header["outcome"] == "ok");
    doc["components"].push_back(component("h10"));
    doc["components"].push_back(component("h11", "h10"));
    doc["components"][1]["color"] = 5;
    doc["components"][2]["hidden"] = true;
    doc["timeline"][0]["component"] = "h11";
    const Reply tree = Client().sync(doc);
    REQUIRE(tree.header["outcome"] == "ok");
    CHECK(tree.payload == plain.payload);
    for (const char* id : {"b1", "b2", "b3", "b4"}) CHECK(bodyResult(tree, id)["meshKey"] == bodyResult(plain, id)["meshKey"]);
}

TEST_CASE("components: a tree that is none is refused and says why") {
    Json doc = boxDocument();
    SUBCASE("no root") {
        doc["components"][0]["id"] = "h1";
        CHECK(holds(refusal(doc), "no component \"root\""));
    }
    SUBCASE("root does not stand first") {
        doc["components"].insert(doc["components"].begin(), component("h1"));
        CHECK(holds(refusal(doc), "root stands first"));
    }
    SUBCASE("root with a parent") {
        doc["components"].push_back(component("h1"));
        doc["components"][0]["parent"] = "h1";
        CHECK(holds(refusal(doc), "is the top component"));
    }
    SUBCASE("an unknown parent") {
        doc["components"].push_back(component("h1", "h9"));
        CHECK(holds(refusal(doc), "\"h9\", which the document does not have"));
    }
    SUBCASE("a component in itself") {
        doc["components"].push_back(component("h1", "h1"));
        CHECK(holds(refusal(doc), "circle"));
    }
    SUBCASE("a circle of two, seen from a component outside it") {
        doc["components"].push_back(component("h3", "h1"));
        doc["components"].push_back(component("h1", "h2"));
        doc["components"].push_back(component("h2", "h1"));
        CHECK(holds(refusal(doc), "circle"));
    }
    SUBCASE("an id used twice") {
        doc["components"].push_back(component("h1"));
        doc["components"].push_back(component("h1"));
        CHECK(holds(refusal(doc), "h1"));
    }
    SUBCASE("a step of an unknown component") {
        doc["timeline"][1]["component"] = "h1";
        CHECK(holds(refusal(doc), "unknown component \"h1\""));
    }
}

TEST_CASE("components: 32 levels below root are accepted, 33 are refused") {
    Json doc = boxDocument();
    for (std::uint32_t i = 1; i <= protocol::kMaxComponentDepth; ++i) doc["components"].push_back(component("h" + std::to_string(i), i == 1 ? "" : "h" + std::to_string(i - 1)));
    CHECK(Client().sync(doc).header["outcome"] == "ok");
    doc["components"].push_back(component("h33", "h32"));
    CHECK(holds(refusal(doc), "33 levels below root"));
}

TEST_CASE("components: the places of the bodies of a step") {
    SUBCASE("in the order of the lists they are accepted, also across components") {
        Json doc = rowDocument(Json::array({placed("b2", "f3", 0)}));
        doc["components"].push_back(component("h1"));
        doc["components"][1]["bodies"] = Json::array({placed("b3", "f3", 1), placed("b4", "f3", 2)});
        const Reply r = Client().sync(doc);
        REQUIRE(r.header["outcome"] == "ok");
        const Reply plain = Client().sync(rowDocument());
        for (const char* id : {"b2", "b3", "b4"}) CHECK(bodyResult(r, id)["meshKey"] == bodyResult(plain, id)["meshKey"]);
    }
    SUBCASE("lists in another order than the places would swap bodies and are refused") {
        Json doc = rowDocument(Json::array({placed("b2", "f3", 0), placed("b4", "f3", 2)}));
        doc["components"].push_back(component("h1"));
        doc["components"][1]["bodies"] = Json::array({placed("b3", "f3", 1)});
        CHECK(holds(refusal(doc), "in the order of their places"));
    }
    SUBCASE("bodies in several components without places") {
        Json doc = rowDocument(Json::array({body("b2", "f3"), body("b4", "f3")}));
        doc["components"].push_back(component("h1"));
        doc["components"][1]["bodies"] = Json::array({body("b3", "f3")});
        CHECK(holds(refusal(doc), "lie in several components"));
    }
    SUBCASE("only some have a place") { CHECK(holds(refusal(rowDocument(Json::array({placed("b2", "f3", 0), body("b3", "f3"), body("b4", "f3")}))), "either all of them have it or none")); }
    SUBCASE("a place twice") {
        CHECK(holds(refusal(rowDocument(Json::array({placed("b2", "f3", 0), placed("b3", "f3", 0), placed("b4", "f3", 2)}))), "has already"));
    }
    SUBCASE("a place beyond the count") {
        CHECK(holds(refusal(rowDocument(Json::array({placed("b2", "f3", 0), placed("b3", "f3", 1), placed("b4", "f3", 3)}))), "the places count from 0"));
    }
}
