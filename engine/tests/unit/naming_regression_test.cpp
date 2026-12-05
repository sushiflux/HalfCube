// Regression set of persistent names: each case builds a model, changes something before the named parts, and expects
// the same names afterwards (every face and edge of every body), or a named failure of the step whose reference is gone
// (reference_lost, reference_ambiguous, upstream_suppressed), never a reference that silently moves to another part. A
// frame that grows with every step kind: each new kind adds its cases here (a box with a hole, a fillet, a chamfer; then a
// changed sketch dimension, a step inserted before, a step suppressed, the rollback marker moved).
#include "naming/resolve.hpp"
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <functional>
#include <map>
#include <set>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

struct NamingCase {
    const char* name;
    std::function<Json()> before;
    std::function<Json()> after;  // the same model after the change
};

// body id -> all face and edge names of the body.
std::map<std::string, std::set<std::string>> namesOf(const Reply& r) {
    std::map<std::string, std::set<std::string>> out;
    for (const Json& b : r.header["bodies"]) {
        auto& s = out[b["bodyId"].get<std::string>()];
        for (const Json& f : b["faces"]) s.insert("face " + f["name"].get<std::string>());
        for (const Json& e : b["edges"]) s.insert("edge " + e["name"].get<std::string>());
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ the chain of references
//
// A box (f1, f2), its top face extruded and joined (f3: the face f2:end), a sketch on the new top face (f4: f3:end) and its
// disc joined (f5). `inserted` goes between the box and f3: the steps a user adds before the references.

Json barSketch(const std::string& id, double x0, double y0, double x1, double y1, const std::string& tag) {
    const auto p = [&](int i) { return "p" + tag + std::to_string(i); };
    const auto l = [&](int i) { return "l" + tag + std::to_string(i); };
    Json sketch{{"points", Json::array({point(p(1), x0, y0), point(p(2), x1, y0), point(p(3), x1, y1), point(p(4), x0, y1)})},
                {"lines", Json::array({line(l(1), p(1), p(2)), line(l(2), p(2), p(3)), line(l(3), p(3), p(4)), line(l(4), p(4), p(1))})},
                {"circles", Json::array()},
                {"constraints", Json::array()}};
    return sketchStep(id, sketch);
}

std::string barRegion(const std::string& tag) { return "l" + tag + "1,l" + tag + "2,l" + tag + "3,l" + tag + "4"; }

// A bar across the box top, x 22 to 32 over the whole depth and 3 mm higher: it cuts the top face f2:end in two pieces. Its
// faces stay clear of the planes of f3 (x = 20 is no side of it, z = 15 no top), so no face of f3 merges with one of the bar.
Json splitTop() { return Json::array({barSketch("f6", 22, -5, 32, 45, "1"), profileExtrude("f7", "f6", barRegion("1"), 13, "join", "b1")}); }
// A block around the whole box, higher than it: the top face f2:end ends up inside and is gone.
Json coverAll() { return Json::array({barSketch("f6", -5, -5, 65, 45, "1"), profileExtrude("f7", "f6", barRegion("1"), 12, "join", "b1")}); }
// The bar, then a block over everything right of x = 27: of the two pieces of f2:end only the left one (x 0 to 22) is left.
Json oneTopPieceLeft() {
    Json steps = splitTop();
    steps.push_back(barSketch("f8", 27, -10, 70, 50, "2"));
    steps.push_back(profileExtrude("f9", "f8", barRegion("2"), 20, "join", "b1"));
    return steps;
}
// A boss under the box: changes the bottom face only.
Json bossBelow() { return Json::array({sketchStep("f6", disc("6", 30, 20, 4)), profileExtrude("f7", "f6", "c6", -3, "join", "b1")}); }

Json chainDocument(const Json& inserted = Json::array(), const Json& boxSketch = rectangle(), bool withReferences = true) {
    Json timeline = Json::array({sketchStep("f1", boxSketch), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1")});
    for (const Json& s : inserted) timeline.push_back(s);
    if (withReferences) {
        timeline.push_back(faceExtrude("f3", "b1", "f2:end", 5));
        timeline.push_back(faceSketchStep("f4", "b1", "f3:end", disc("4", 10, 20, 5)));
        timeline.push_back(profileExtrude("f5", "f4", "c4", 3, "join", "b1"));
    }
    return document(timeline, Json::array({body("b1", "f2")}));
}

const std::vector<NamingCase>& cases() {
    static const std::vector<NamingCase> all = {
        {"box from a sketch, the width dimension changed", [] { return boxDocument(); }, [] { return boxDocument(Json::array(), Json::array(), rectangle(80, 40)); }},
        {"face extrusion and face sketch, the box width changed", [] { return chainDocument(); },
         [] { return chainDocument(Json::array(), rectangle(80, 40)); }},
    };
    return all;
}

bool contains(const std::set<std::string>& all, const std::set<std::string>& part) {
    for (const std::string& s : part)
        if (!all.count(s)) return false;
    return true;
}

} // namespace

TEST_CASE("naming regression: a change before the named parts keeps every name") {
    for (const NamingCase& c : cases()) {
        INFO(c.name);
        Client client;
        const Reply before = client.sync(c.before());
        REQUIRE(before.header["outcome"] == "ok");
        const Reply after = client.sync(c.after());
        REQUIRE(after.header["outcome"] == "ok");
        const auto a = namesOf(before);
        const auto b = namesOf(after);
        CHECK_FALSE(a.empty());
        CHECK(a == b);
        // The change really happened: the geometry is different.
        CHECK(after.header["bodies"][0]["meshKey"] != before.header["bodies"][0]["meshKey"]);
    }
}

TEST_CASE("naming regression: references of a face extrusion and a face sketch keep their parts or fail by name") {
    Client client;
    const Reply base = client.sync(chainDocument());
    REQUIRE(base.header["outcome"] == "ok");
    const auto baseNames = namesOf(base).at("b1");
    const Json baseFrame = stepResult(base, "f4")["frame"];

    SUBCASE("a step inserted before that leaves the referenced faces whole: same names, same plane") {
        const Reply r = client.sync(chainDocument(bossBelow()));
        REQUIRE(r.header["outcome"] == "ok");
        for (const char* id : {"f3", "f4", "f5"}) CHECK(stepResult(r, id)["state"] == "ok");
        CHECK(stepResult(r, "f4")["frame"] == baseFrame);
        // Every name of the model without the boss is still there; the boss only adds its own.
        CHECK(contains(namesOf(r).at("b1"), baseNames));
    }

    SUBCASE("a step inserted before that cuts the referenced face in two: reference_ambiguous, nothing moves") {
        const Reply r = client.sync(chainDocument(splitTop()));
        const Json& f3 = stepResult(r, "f3");
        CHECK(f3["state"] == "error");
        CHECK(f3["problem"]["code"] == "reference_ambiguous");
        CHECK(f3["problem"]["refs"] == Json::array({"b1", "f2:end"}));
        CHECK(f3["problem"]["reference"] == Json{{"step", "f3"},
                                                {"field", "face"},
                                                {"kind", "face"},
                                                {"body", "b1"},
                                                {"name", "f2:end"},
                                                {"pieces", Json::array({"f2:end#1", "f2:end#2"})}});
        CHECK(f3["problem"]["message"].get<std::string>().find("f2:end#1, f2:end#2") != std::string::npos);
        CHECK_FALSE(f3.contains("inputPlane"));
        // The sketch on the top face of f3 names f3 as the cause; its extrusion its sketch. The body stays as f7 left it.
        CHECK(stepResult(r, "f4")["problem"]["code"] == "upstream_failed");
        CHECK(stepResult(r, "f4")["problem"]["refs"] == Json::array({"f3"}));
        CHECK_FALSE(stepResult(r, "f4").contains("frame"));
        CHECK(stepResult(r, "f5")["problem"]["code"] == "upstream_failed");
        CHECK(bodyResult(r, "b1")["featureId"] == "f7");
        const auto now = namesOf(r).at("b1");
        CHECK(now.count("face f2:end#1") == 1);
        CHECK(now.count("face f2:end#2") == 1);
        CHECK(now.count("face f2:end") == 0);
    }

    SUBCASE("the cutting step suppressed: the face is whole again and every name comes back") {
        Json doc = chainDocument(splitTop());
        stepOf(doc, "f7")["suppressed"] = true;
        const Reply r = client.sync(doc);
        REQUIRE(r.header["outcome"] == "ok");
        CHECK(stepResult(r, "f7")["state"] == "suppressed");
        for (const char* id : {"f3", "f4", "f5"}) CHECK(stepResult(r, id)["state"] == "ok");
        CHECK(namesOf(r).at("b1") == baseNames);
        CHECK(stepResult(r, "f4")["frame"] == baseFrame);
    }

    SUBCASE("a step inserted before that swallows the referenced face: reference_lost") {
        const Reply r = client.sync(chainDocument(coverAll()));
        const Json& f3 = stepResult(r, "f3");
        CHECK(f3["problem"]["code"] == "reference_lost");
        CHECK(f3["problem"]["refs"] == Json::array({"b1", "f2:end"}));
        CHECK(f3["problem"]["reference"] == Json{{"step", "f3"}, {"field", "face"}, {"kind", "face"}, {"body", "b1"}, {"name", "f2:end"}});
        CHECK(stepResult(r, "f4")["problem"]["code"] == "upstream_failed");
        CHECK(bodyResult(r, "b1")["featureId"] == "f7");
        CHECK(namesOf(r).at("b1").count("face f2:end") == 0);
    }

    SUBCASE("only one piece of the referenced face left: the step takes that piece, the only part of the face there is") {
        const Reply r = client.sync(chainDocument(oneTopPieceLeft()));
        REQUIRE(r.header["outcome"] == "ok");
        for (const char* id : {"f3", "f4", "f5"}) CHECK(stepResult(r, id)["state"] == "ok");
        // The extrusion grew from the left piece (x 0 to 22) only: its start face is that piece's plane at z = 10.
        CHECK(stepResult(r, "f3")["inputPlane"]["normal"]["z"].get<double>() == doctest::Approx(1.0).epsilon(1e-12));
        CHECK(stepResult(r, "f3")["inputPlane"]["point"]["x"].get<double>() < 20.0);
        CHECK(stepResult(r, "f4")["frame"] == baseFrame);
    }

    SUBCASE("the referenced step suppressed: what needs it is suppressed and names it") {
        Json doc = chainDocument();
        stepOf(doc, "f3")["suppressed"] = true;
        const Reply r = client.sync(doc);
        CHECK(r.header["outcome"] == "ok");
        CHECK(stepResult(r, "f3")["state"] == "suppressed");
        for (const char* id : {"f4", "f5"}) {
            CHECK(stepResult(r, id)["state"] == "suppressed");
            CHECK(stepResult(r, id)["problem"]["code"] == "upstream_suppressed");
            CHECK(stepResult(r, id)["problem"]["refs"] == Json::array({"f3"}));
        }
        // The box is left as f2 made it, with the names it always had.
        CHECK(namesOf(r).at("b1") == namesOf(client.sync(boxDocument())).at("b1"));
    }

    SUBCASE("rolled back before the sketch: the steps before it keep their names") {
        Json doc = chainDocument();
        doc["rollbackBefore"] = "f4";
        const Reply r = client.sync(doc);
        CHECK(r.header["outcome"] == "ok");
        CHECK(stepResult(r, "f3")["state"] == "ok");
        CHECK(stepResult(r, "f4")["state"] == "rolledBack");
        CHECK(stepResult(r, "f5")["state"] == "rolledBack");
        Json upToF3 = chainDocument();
        upToF3["timeline"].erase(4);
        upToF3["timeline"].erase(3);
        CHECK(namesOf(r) == namesOf(client.sync(upToF3)));
    }
}

TEST_CASE("naming regression: the mesh names the shortest unique name a new reference stores") {
    Client client;
    SUBCASE("whole faces and edges: no refName, the name is stored as it is") {
        const Reply r = client.sync(chainDocument());
        for (const Json& f : bodyResult(r, "b1")["faces"]) CHECK_FALSE(f.contains("refName"));
        for (const Json& e : bodyResult(r, "b1")["edges"]) CHECK_FALSE(e.contains("refName"));
    }
    SUBCASE("two pieces of the top face: each keeps its piece number") {
        const Reply r = client.sync(chainDocument(splitTop(), rectangle(), false));
        REQUIRE(r.header["outcome"] == "ok");
        int pieces = 0;
        for (const Json& f : bodyResult(r, "b1")["faces"]) {
            if (f["name"].get<std::string>().rfind("f2:end#", 0) == 0) ++pieces;
            if (f["name"].get<std::string>().rfind("f2:end#", 0) == 0) CHECK_FALSE(f.contains("refName"));
        }
        CHECK(pieces == 2);
    }
    SUBCASE("one piece of the top face left: it is stored without its piece number, and that name finds it") {
        const Reply r = client.sync(chainDocument(oneTopPieceLeft(), rectangle(), false));
        REQUIRE(r.header["outcome"] == "ok");
        const Json* piece = nullptr;
        for (const Json& f : bodyResult(r, "b1")["faces"])
            if (f["name"] == "f2:end#1") piece = &f;
        REQUIRE(piece != nullptr);
        CHECK((*piece)["refName"] == "f2:end");
        for (const Json& f : bodyResult(r, "b1")["faces"]) CHECK(f["name"] != "f2:end#2");
        // Every refName stands for its own part only: no two parts share one, and no part carries it as its name.
        for (const char* list : {"faces", "edges"}) {
            std::set<std::string> stored, plain;
            for (const Json& x : bodyResult(r, "b1")[list]) plain.insert(x["name"].get<std::string>());
            for (const Json& x : bodyResult(r, "b1")[list]) {
                const std::string s = x.value("refName", x["name"].get<std::string>());
                CHECK(stored.insert(s).second);
                if (x.contains("refName")) CHECK(plain.count(s) == 0);
            }
        }
    }
}

TEST_CASE("naming regression: edge names cut into pieces, resolved as a set and as a single reference") {
    // The front top edge of the box (f2:end:l1, y = 0, z = 10) runs under the bar: two pieces are left.
    Client client;
    const Reply r = client.sync(chainDocument(splitTop(), rectangle(), false));
    REQUIRE(r.header["outcome"] == "ok");
    std::vector<model::Named> edges;
    for (const Json& e : bodyResult(r, "b1")["edges"]) edges.push_back({e["name"].get<std::string>(), {}});
    const naming::NameIndex index(edges);
    const naming::Resolution set = index.resolve("f2:end:l1", naming::RefUse::Set);
    REQUIRE(set.found());
    CHECK(set.throughPieces);
    REQUIRE(set.parts.size() == 2);
    CHECK(set.parts[0]->name == "f2:end:l1#1");
    CHECK(set.parts[1]->name == "f2:end:l1#2");
    const naming::Resolution single = index.resolve("f2:end:l1", naming::RefUse::Single);
    CHECK(single.status == naming::Resolution::Status::Ambiguous);
    CHECK(single.pieces == std::vector<std::string>{"f2:end:l1#1", "f2:end:l1#2"});
    // An edge the bar left alone is found by its exact name either way.
    CHECK(index.resolve("f2:end:l2", naming::RefUse::Single).part() != nullptr);
}

// ------------------------------------------------------------------------------------------------ the three rules on names

namespace {

std::vector<model::Named> namedList(std::initializer_list<const char*> names) {
    std::vector<model::Named> out;
    for (const char* n : names) out.push_back({n, {}});
    return out;
}

std::vector<std::string> partNames(const naming::Resolution& r) {
    std::vector<std::string> out;
    for (const model::Named* p : r.parts) out.push_back(p->name);
    return out;
}

} // namespace

TEST_CASE("resolve: a piece is the name followed by groups of # and a number") {
    CHECK(naming::isPieceOf("f2:end#1", "f2:end"));
    CHECK(naming::isPieceOf("f2:end#1#2", "f2:end"));
    CHECK(naming::isPieceOf("f2:end#1#2", "f2:end#1"));
    CHECK(naming::isPieceOf("f2:end#12", "f2:end"));
    CHECK_FALSE(naming::isPieceOf("f2:end", "f2:end"));
    CHECK_FALSE(naming::isPieceOf("f2:end1", "f2:end"));
    CHECK_FALSE(naming::isPieceOf("f2:end#", "f2:end"));
    CHECK_FALSE(naming::isPieceOf("f2:end#a", "f2:end"));
    CHECK_FALSE(naming::isPieceOf("f2:end#1:l3", "f2:end"));
    CHECK_FALSE(naming::isPieceOf("f2:end:l1#1", "f2:end"));
    CHECK_FALSE(naming::isPieceOf("f2:en", "f2:end"));
}

TEST_CASE("resolve: rule 1, the exact name wins") {
    const auto parts = namedList({"f2:end#1", "f2:end", "f2:end#2"});
    const naming::NameIndex index(parts);
    for (const auto use : {naming::RefUse::Single, naming::RefUse::Set}) {
        const naming::Resolution r = index.resolve("f2:end", use);
        REQUIRE(r.found());
        CHECK_FALSE(r.throughPieces);
        CHECK(partNames(r) == std::vector<std::string>{"f2:end"});
    }
}

TEST_CASE("resolve: rule 2, only pieces left") {
    // Listed out of order and with a two-digit number: pieces come by their numbers, also pieces of pieces.
    const auto parts = namedList({"f2:end#10", "f2:end#2", "f2:side:l1", "f2:end#1#2", "f2:end#1#1", "f2:endx#1"});
    const naming::NameIndex index(parts);
    SUBCASE("a set takes every piece") {
        const naming::Resolution r = index.resolve("f2:end", naming::RefUse::Set);
        REQUIRE(r.found());
        CHECK(r.throughPieces);
        CHECK(partNames(r) == std::vector<std::string>{"f2:end#1#1", "f2:end#1#2", "f2:end#2", "f2:end#10"});
    }
    SUBCASE("a single reference fails and names the pieces") {
        const naming::Resolution r = index.resolve("f2:end", naming::RefUse::Single);
        CHECK(r.status == naming::Resolution::Status::Ambiguous);
        CHECK(r.parts.empty());
        CHECK(r.part() == nullptr);
        CHECK(r.pieces == std::vector<std::string>{"f2:end#1#1", "f2:end#1#2", "f2:end#2", "f2:end#10"});
        const auto p = naming::referenceProblem(r, {"Extrusion f3", "f3", "face", naming::RefKind::Face, "b1", "f2:end", "Choose the face again."});
        REQUIRE(p.has_value());
        CHECK(p->code == "reference_ambiguous");
        CHECK(p->refs == std::vector<std::string>{"b1", "f2:end"});
        REQUIRE(p->reference.has_value());
        CHECK(p->reference->pieces == r.pieces);
        CHECK(p->message.find("Choose the face again.") != std::string::npos);
    }
    SUBCASE("a piece that was cut again: its own pieces") {
        const naming::Resolution r = index.resolve("f2:end#1", naming::RefUse::Set);
        REQUIRE(r.found());
        CHECK(partNames(r) == std::vector<std::string>{"f2:end#1#1", "f2:end#1#2"});
    }
    SUBCASE("one piece left is the part") {
        const auto one = namedList({"f2:side:l1", "f2:end#2"});
        const naming::Resolution r = naming::NameIndex(one).resolve("f2:end", naming::RefUse::Single);
        REQUIRE(r.found());
        CHECK(r.throughPieces);
        CHECK(r.part()->name == "f2:end#2");
        CHECK_FALSE(naming::referenceProblem(r, {}).has_value());
    }
}

TEST_CASE("resolve: rule 3, nothing of the name is left") {
    const auto parts = namedList({"f2:end1", "f2:end:l1#1", "f2:endx#1", "f3:end"});
    const naming::NameIndex index(parts);
    for (const auto use : {naming::RefUse::Single, naming::RefUse::Set}) {
        const naming::Resolution r = index.resolve("f2:end", use);
        CHECK(r.status == naming::Resolution::Status::Lost);
        CHECK(r.parts.empty());
        CHECK(r.pieces.empty());
    }
    const auto p = naming::referenceProblem(index.resolve("f2:end", naming::RefUse::Single),
                                            {"Sketch f4", "f4", "plane.face", naming::RefKind::Face, "b1", "f2:end", "Choose the sketch plane again."});
    REQUIRE(p.has_value());
    CHECK(p->code == "reference_lost");
    REQUIRE(p->reference.has_value());
    CHECK(p->reference->field == "plane.face");
    CHECK_FALSE(p->reference->pieces.has_value());
    // Nothing is offered in place of the lost face, not even the one face that is left on a similar name.
    CHECK(p->message.find("f3:end") == std::string::npos);
}

TEST_CASE("resolve: the shortest unique name of a part, and it finds that part again") {
    const auto parts = namedList({"f2:end#2", "f2:side:l1#1", "f2:side:l1#2", "f5:top#1#2", "f5:top#2", "f6:cap", "f6:cap#1",
                                  "f14:side:f2:end:l3#1", "f9:x#3#1"});
    const naming::NameIndex index(parts);
    const std::map<std::string, std::string> expected = {
        {"f2:end#2", "f2:end"},                          // the only piece left
        {"f2:side:l1#1", "f2:side:l1#1"},                // two pieces: the number is needed
        {"f2:side:l1#2", "f2:side:l1#2"},
        {"f5:top#1#2", "f5:top#1"},                      // f5:top has two pieces, f5:top#1 only this one
        {"f5:top#2", "f5:top#2"},
        {"f6:cap", "f6:cap"},
        {"f6:cap#1", "f6:cap#1"},                        // f6:cap is another face: rule 1 would take that one
        {"f14:side:f2:end:l3#1", "f14:side:f2:end:l3"},  // a number from the name of its origin edge counts the same way
        {"f9:x#3#1", "f9:x"},
    };
    for (const model::Named& p : parts) {
        INFO(p.name);
        const std::string s = index.shortestName(p);
        CHECK(s == expected.at(p.name));
        CHECK(index.resolve(s, naming::RefUse::Single).part() == &p);
    }
}

// ------------------------------------------------------------------------------------------------ analyses

namespace {

Reply analyseFaces(Client& client, const std::vector<std::string>& faces) {
    return client.call(Json{{"type", "analysis.surfaceCurvature"}, {"body", "b1"}, {"faces", faces}, {"accuracy", "fine"}});
}

Reply combOf(Client& client, const std::vector<std::string>& edges) {
    Json list = Json::array();
    for (const std::string& e : edges) list.push_back(Json{{"body", "b1"}, {"edge", e}});
    return client.call(Json{{"type", "analysis.edgeComb"}, {"edges", list}, {"teeth", 20}});
}

std::vector<std::string> namesIn(const Json& list, const char* key) {
    std::vector<std::string> out;
    for (const Json& x : list) out.push_back(x[key].get<std::string>());
    return out;
}

} // namespace

TEST_CASE("naming regression: the faces of a surface analysis resolve like the face of a step") {
    Client client;
    SUBCASE("the only piece left of a face: its shorter name finds it, and it is the same face as its own name") {
        REQUIRE(client.sync(chainDocument(oneTopPieceLeft(), rectangle(), false)).header["outcome"] == "ok");
        const Reply r = analyseFaces(client, {"f2:end"});
        REQUIRE(r.header["type"] == "surfaceCurvatureResult");
        CHECK(namesIn(r.header["faces"], "name") == std::vector<std::string>{"f2:end#1"});
        CHECK(r.header["missingFaces"].empty());
        // Both names of the one face give it once, in the order of the request.
        const Reply both = analyseFaces(client, {"f2:end#1", "f2:end", "f2:start"});
        CHECK(namesIn(both.header["faces"], "name") == std::vector<std::string>{"f2:end#1", "f2:start"});
        CHECK(both.header["missingFaces"].empty());
    }
    SUBCASE("a face cut into several pieces is missing, and no piece is taken for it") {
        REQUIRE(client.sync(chainDocument(splitTop(), rectangle(), false)).header["outcome"] == "ok");
        const Reply r = analyseFaces(client, {"f2:end", "f2:start"});
        REQUIRE(r.header["type"] == "surfaceCurvatureResult");
        CHECK(namesIn(r.header["faces"], "name") == std::vector<std::string>{"f2:start"});
        CHECK(r.header["missingFaces"] == Json::array({"f2:end"}));
        // Each piece is found by its own name.
        const Reply pieces = analyseFaces(client, {"f2:end#1", "f2:end#2"});
        CHECK(namesIn(pieces.header["faces"], "name") == std::vector<std::string>{"f2:end#1", "f2:end#2"});
        CHECK(pieces.header["missingFaces"].empty());
    }
    SUBCASE("a face an earlier step swallowed is missing") {
        REQUIRE(client.sync(chainDocument(coverAll(), rectangle(), false)).header["outcome"] == "ok");
        const Reply r = analyseFaces(client, {"f2:end", "f2:start"});
        REQUIRE(r.header["type"] == "surfaceCurvatureResult");
        CHECK(namesIn(r.header["faces"], "name") == std::vector<std::string>{"f2:start"});
        CHECK(r.header["missingFaces"] == Json::array({"f2:end"}));
    }
}

TEST_CASE("naming regression: the edges of a curvature comb resolve like the edge of a step") {
    Client client;
    SUBCASE("an edge cut into two pieces is missing; each piece is found by its own name") {
        REQUIRE(client.sync(chainDocument(splitTop(), rectangle(), false)).header["outcome"] == "ok");
        const Reply whole = combOf(client, {"f2:end:l1", "f2:end:l2"});
        REQUIRE(whole.header["type"] == "edgeCombResult");
        CHECK(namesIn(whole.header["curves"], "edge") == std::vector<std::string>{"f2:end:l2"});
        REQUIRE(whole.header["missing"].size() == 1);
        CHECK(whole.header["missing"][0] == Json{{"body", "b1"}, {"edge", "f2:end:l1"}});
        const Reply pieces = combOf(client, {"f2:end:l1#1", "f2:end:l1#2"});
        CHECK(namesIn(pieces.header["curves"], "edge") == std::vector<std::string>{"f2:end:l1#1", "f2:end:l1#2"});
        CHECK(pieces.header["missing"].empty());
    }
    SUBCASE("the only piece left of an edge: its shorter name finds it once, with the edge's own name in the answer") {
        const Reply sync = client.sync(chainDocument(oneTopPieceLeft(), rectangle(), false));
        REQUIRE(sync.header["outcome"] == "ok");
        std::string piece;
        for (const Json& e : bodyResult(sync, "b1")["edges"])
            if (e["name"].get<std::string>().rfind("f2:end:l1#", 0) == 0) {
                piece = e["name"].get<std::string>();
                CHECK(e["refName"] == "f2:end:l1");
            }
        REQUIRE_FALSE(piece.empty());
        const Reply r = combOf(client, {"f2:end:l1", piece});
        REQUIRE(r.header["type"] == "edgeCombResult");
        CHECK(namesIn(r.header["curves"], "edge") == std::vector<std::string>{piece});
        CHECK(r.header["missing"].empty());
    }
    SUBCASE("an edge an earlier step swallowed is missing") {
        const Reply sync = client.sync(chainDocument(coverAll(), rectangle(), false));
        REQUIRE(sync.header["outcome"] == "ok");
        // Any edge the block left alone (its own name is still there) is found next to the swallowed one.
        const std::vector<std::string> left = namesIn(bodyResult(sync, "b1")["edges"], "name");
        REQUIRE_FALSE(left.empty());
        CHECK(std::find(left.begin(), left.end(), "f2:end:l1") == left.end());
        const Reply r = combOf(client, {"f2:end:l1", left.front()});
        REQUIRE(r.header["type"] == "edgeCombResult");
        CHECK(namesIn(r.header["curves"], "edge") == std::vector<std::string>{left.front()});
        CHECK(r.header["missing"] == Json::array({Json{{"body", "b1"}, {"edge", "f2:end:l1"}}}));
    }
}
