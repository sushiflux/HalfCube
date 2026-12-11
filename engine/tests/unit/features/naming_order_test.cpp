// Names that only the order of a body's lists decides (naming::decidedByOrder). A step that combines its tools together gives every part the name it
// would have had with one tool after the other, but can leave the lists in another order. Where a later step lets parts grow together, that
// order says whose name stays. Every document is therefore built in three ways: each tool in turn (the names documents were made with), as the
// engine does it, and fast without the second look. The kernel's own order lost names in these documents that way; since combineInTurn puts
// every body in one order (features::putInOrder), the fast way keeps them too, and the second look stays for the bodies that order leaves alone.
#include "model/shape_tools.hpp"
#include "naming/copy.hpp"
#include "naming/resolve.hpp"
#include "timeline_support.hpp"

#include <BRepPrimAPI_MakeBox.hxx>
#include <TopExp_Explorer.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>
#include <gp_Vec.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <map>
#include <random>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using InTurn = model::Model::InTurn;

namespace {

Json solid(const std::string& id, const std::string& type, const std::string& plane, double x, double y, const Json& size, const std::string& operation) {
    Json j{{"id", id}, {"type", type}, {"name", id}, {"component", "root"}, {"plane", {{"kind", "originPlane"}, {"plane", plane}}}, {"center", {{"x", x}, {"y", y}}},
           {"operation", operation}, {"body", "b2"}};
    for (auto it = size.begin(); it != size.end(); ++it) j[it.key()] = it.value();
    return j;
}
Json cylinder(const std::string& id, const std::string& plane, double x, double y, double diameter, double height, const std::string& operation) {
    return solid(id, "cylinder", plane, x, y, {{"diameter", mm(diameter)}, {"height", mm(height)}}, operation);
}
Json box(const std::string& id, const std::string& plane, double x, double y, double width, double depth, double height, const std::string& operation) {
    return solid(id, "box", plane, x, y, {{"width", mm(width)}, {"depth", mm(depth)}, {"height", mm(height)}}, operation);
}
Json pattern(const std::string& id, const std::string& source, const std::string& axis, int count, double spacing, const std::string& operation) {
    return {{"id", id}, {"type", "pattern"}, {"name", id}, {"component", "root"}, {"source", "steps"}, {"objects", {source}}, {"layout", "rectangular"},
            {"direction1", {{"kind", "originAxis"}, {"axis", axis}}}, {"count1", {{"value", count}}}, {"distribution", "spacing"}, {"spacing1", mm(spacing)},
            {"operation", operation}, {"body", "b2"}};
}
Json axisThrough(const std::string& id, const std::string& face) {
    return {{"id", id}, {"type", "constructionAxis"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", {{"kind", "faceAxis"}, {"face", {{"body", "b2"}, {"face", face}}}}}};
}
Json documentOf(const Json& steps) { return document(steps, Json::array({body("b2", "f3")})); }

// A rod with a row of holes across it, some of which cut its wall into pieces, then a thin sheet along the rod that closes some of the gaps.
Json rodWithSheet(int count) {
    return Json::array({cylinder("f3", "xy", -2, 0, 24, 15.0 * count, "newBody"), cylinder("f4", "xz", 4, 7.5, 2, 12, "cut"), pattern("f5", "f4", "z", count, 15, "cut"),
                        box("f6", "yz", 0, 0, 48, 300, 1, "join")});
}

struct Built {
    Reply reply;
    std::string states;
    // What a reference can find: every part of the bodies by its name, and where it is.
    std::map<std::string, std::vector<double>> parts;
};

Built build(const Json& doc, InTurn when) {
    model::Model m;
    m.combineInTurn(when);
    Built out{syncModel(m, doc, 1), {}, {}};
    for (const Json& s : out.reply.header["steps"])
        out.states += s["featureId"].get<std::string>() + " " + s["state"].get<std::string>() + (s.contains("problem") ? " " + s["problem"]["code"].get<std::string>() : "") + "\n";
    const inspect::InspectContext context = m.inspectContext("test", [] { return false; });
    for (const Json& b : out.reply.header["bodies"]) {
        const std::string id = b["bodyId"].get<std::string>();
        const model::BodyShape& shape = *context.solid(id).shape;
        for (const auto& [kind, list] : {std::pair{"face", &shape.faces}, std::pair{"edge", &shape.edges}, std::pair{"vertex", &shape.vertices}})
            for (const model::Named& n : *list) {
                const gp_Pnt at = model::detail::centreOf(n.shape);
                out.parts[id + " " + kind + " " + n.name] = {at.X(), at.Y(), at.Z()};
            }
    }
    return out;
}

// Empty when a has the states of b and the same names in the same places.
std::string difference(const Built& a, const Built& b) {
    if (a.states != b.states) return a.states + "instead of\n" + b.states;
    for (const auto& [name, at] : b.parts) {
        const auto it = a.parts.find(name);
        if (it == a.parts.end()) return name + " is missing";
        for (std::size_t i = 0; i < at.size(); ++i)
            if (std::abs(at[i] - it->second[i]) > 1e-5) return name + " is elsewhere";
    }
    return a.parts.size() == b.parts.size() ? std::string() : "there are more parts";
}

} // namespace

TEST_CASE("naming order: a reference to a piece stays when a later step lets other pieces grow together") {
    for (const int count : {5, 6, 7, 8}) {
        CAPTURE(count);
        Json steps = rodWithSheet(count);
        const Built inTurn = build(documentOf(steps), InTurn::Always);
        // Every face the wall of the rod is left in, referred to by the name one tool after the other gives it.
        int referred = 0;
        for (const Json& face : bodyResult(inTurn.reply, "b2")["faces"]) {
            const std::string name = face["name"].get<std::string>();
            if (name.rfind("f3:side", 0) != 0) continue;
            steps.push_back(axisThrough("f" + std::to_string(7 + referred++), name));
        }
        REQUIRE(referred >= 2);
        const Built asIs = build(documentOf(steps), InTurn::WhereNeeded);
        CHECK_MESSAGE(asIs.reply.header["outcome"] == "ok", asIs.states);
        CHECK(difference(asIs, build(documentOf(steps), InTurn::Always)) == "");
    }
    // Built fast without the second look the document had other names in the kernel's order; in the order of the parts it has the same.
    CHECK(difference(build(documentOf(rodWithSheet(7)), InTurn::Never), build(documentOf(rodWithSheet(7)), InTurn::Always)) == "");
}

TEST_CASE("naming order: random bodies with holes and pins in rows and later steps that let their parts grow together") {
    int lost = 0, documents = 0;
    for (unsigned seed = 1; seed <= 24; ++seed) {
        CAPTURE(seed);
        std::mt19937 random(seed * 101u + 7u);
        const auto die = [&](int n) { return static_cast<int>(random() % static_cast<unsigned>(n)); };
        const int count = 3 + die(5);
        const double gap = 10.0 + 5.0 * die(3), across = 16.0 + 4.0 * die(4), length = count * gap, middle = die(2) ? 0.0 : -2.0;
        Json steps = Json::array({die(4) ? cylinder("f3", "xy", middle, 0, across, length, "newBody") : box("f3", "xy", middle, 0, across, across, length, "newBody")});
        if (die(3) == 0) steps.push_back(cylinder("f20", "xy", middle, 0, across - 6, length, "cut"));  // a pipe
        const std::string side = die(2) ? "xz" : "yz", operation = die(4) ? "cut" : "join";
        const double reach = operation == "join" ? across : 8.0 + 4.0 * die(6);
        if (die(3)) steps.push_back(cylinder("f4", side, 2.0 * die(5), gap / 2, 2.0 + die(3), reach, operation));
        else steps.push_back(box("f4", side, 2.0 * die(5), gap / 2, 2.0 + die(3), 2.0 + die(3), reach, operation));
        steps.push_back(pattern("f5", "f4", "z", count, gap, operation));
        if (die(4) == 0) {
            // A second row across the first one.
            steps.push_back(cylinder("f21", side == "xz" ? "yz" : "xz", 0, gap / 4, 2, 30, "cut"));
            steps.push_back(pattern("f22", "f21", "z", count, gap, "cut"));
        }
        // A sheet along the body or a block at it, which closes holes and lets the pieces of a wall grow together, sometimes cut again.
        steps.push_back(box("f6", "yz", 0, die(2) ? 0.0 : length / 2, across + 4 + 20.0 * die(2), die(2) ? 300.0 : length, 1.0 + die(6), "join"));
        if (die(3) == 0) steps.push_back(box("f23", "xz", 0, length / 2, across + 8, gap, 1.0 + die(4), die(2) ? "join" : "cut"));
        const Json doc = documentOf(steps);
        const Built inTurn = build(doc, InTurn::Always);
        CHECK(difference(build(doc, InTurn::WhereNeeded), inTurn) == "");
        if (!difference(build(doc, InTurn::Never), inTurn).empty()) ++lost;
        ++documents;
    }
    MESSAGE(lost << " of " << documents << " documents have other names without the second look");
    // In the kernel's order some of them had; in the order of the parts none has.
    CHECK(lost == 0);
}

TEST_CASE("naming order: a name that went into another part is found after the exact name and the pieces, and never guessed") {
    using hc::naming::NameIndex;
    using hc::naming::RefUse;
    using Status = hc::naming::Resolution::Status;
    std::vector<model::Named> parts(4);
    parts[0].name = "f1:side#1";
    parts[0].absorbed = {"f1:side#2", "f1:end#3"};
    parts[1].name = "f1:side#3";
    parts[1].absorbed = {"f2:top#1"};
    parts[2].name = "f1:cap";
    parts[2].absorbed = {"f2:top#2", "f1:end#3"};
    parts[3].name = "f2:wall";
    parts[3].absorbed = {"f1:cap"};  // the name is carried by another part again
    const NameIndex index(parts);
    const auto found = [&](const std::string& name, RefUse use) {
        std::string out;
        for (const model::Named* p : index.resolve(name, use).parts) out += (out.empty() ? "" : " ") + p->name;
        return out;
    };
    CHECK(found("f1:side#2", RefUse::Single) == "f1:side#1");
    CHECK(found("f1:cap", RefUse::Single) == "f1:cap");  // the exact name first
    CHECK(found("f1:side", RefUse::Set) == "f1:side#1 f1:side#3");  // the pieces second
    CHECK(index.resolve("f1:side", RefUse::Single).status == Status::Ambiguous);
    // Taken up by two parts: a single reference is not decided, a set takes both.
    for (const std::string name : {"f1:end#3", "f1:end", "f2:top"}) {
        CAPTURE(name);
        const auto single = index.resolve(name, RefUse::Single);
        CHECK(single.status == Status::Ambiguous);
        CHECK(single.pieces == std::vector<std::string>{"f1:cap", name == "f2:top" ? "f1:side#3" : "f1:side#1"});
        CHECK(index.resolve(name, RefUse::Set).parts.size() == 2);
    }
    CHECK(found("f2:top#1", RefUse::Single) == "f1:side#3");
    CHECK(index.resolve("f1:side#2#1", RefUse::Single).status == Status::Lost);
    CHECK(index.resolve("f1:sid", RefUse::Set).status == Status::Lost);
    // What a new reference stores does not change by it.
    CHECK(index.shortestName(parts[2]) == "f1:cap");
    CHECK(index.shortestName(parts[0]) == "f1:side#1");
}

TEST_CASE("naming order: every piece of a wall is still found after some of them grew together, also by later steps and in copies") {
    // The sheet cuts the wall of the rod into three pieces and lets two of them grow together again; which two depends on the number of holes. A
    // reference to each of the three, made with any number, finds its face with every number.
    int tookUp = 0;
    for (const int count : {4, 5, 6, 7, 8}) {
        CAPTURE(count);
        Json steps = rodWithSheet(count);
        // A notch after the sheet: the names are carried on.
        steps.push_back(box("f30", "xy", -2, 0, 4, 40, 1, "cut"));
        for (int piece = 1; piece <= 3; ++piece) steps.push_back(axisThrough("f" + std::to_string(40 + piece), "f3:side#" + std::to_string(piece)));
        const Built built = build(documentOf(steps), InTurn::WhereNeeded);
        for (int piece = 1; piece <= 3; ++piece) {
            const std::string name = "f3:side#" + std::to_string(piece);
            CAPTURE(name);
            const Json& status = stepResult(built.reply, "f" + std::to_string(40 + piece));
            REQUIRE_MESSAGE(status["state"] == "ok", status.dump());
            // The wall is one surface: whichever face took the piece up, its axis is that of the rod.
            CHECK(std::abs(status["datum"]["origin"]["x"].get<double>() + 2.0) < 1e-6);
            CHECK(std::abs(status["datum"]["origin"]["y"].get<double>()) < 1e-6);
            tookUp += built.parts.count("b2 face " + name) == 0;
        }
    }
    CHECK(tookUp == 5);
    // A copy has the names of the source with its copy word, the absorbed ones too.
    model::BodyShape cube;
    cube.shape = BRepPrimAPI_MakeBox(1.0, 1.0, 1.0).Shape();
    int k = 0;
    for (TopExp_Explorer f(cube.shape, TopAbs_FACE); f.More(); f.Next()) cube.faces.push_back({"f1:face" + std::to_string(++k), f.Current()});
    cube.faces[2].absorbed = {"f1:old#2"};
    gp_Trsf move;
    move.SetTranslation(gp_Vec(5, 0, 0));
    const model::BodyShape copy = hc::naming::transformedCopy(cube, move, "3", "f9");
    CHECK(copy.faces[2].absorbed == std::vector<std::string>{"f1:old#2@3"});
    CHECK(hc::naming::NameIndex(copy.faces).resolve("f1:old#2@3", hc::naming::RefUse::Single).part() == &copy.faces[2]);
}

TEST_CASE("naming order: a face of the display mesh lists the names that went into it, so the app can show what a reference finds through them") {
    // The sheet lets pieces of the rod's wall grow together: the face that stays carries the names of the others.
    const Json doc = documentOf(rodWithSheet(7));
    model::Model m;
    const Reply r = syncModel(m, doc, 1);
    REQUIRE(r.header["outcome"] == "ok");
    const inspect::InspectContext context = m.inspectContext("test", [] { return false; });
    const model::BodyShape& shape = *context.solid("b2").shape;
    std::map<std::string, std::vector<std::string>> absorbed;
    for (const model::Named& f : shape.faces) {
        std::vector<std::string> names = f.absorbed;
        std::sort(names.begin(), names.end());
        names.erase(std::unique(names.begin(), names.end()), names.end());
        absorbed[f.name] = names;
    }
    int listed = 0;
    for (const Json& face : bodyResult(r, "b2")["faces"]) {
        const std::string name = face["name"].get<std::string>();
        CAPTURE(name);
        REQUIRE(absorbed.count(name) == 1);
        if (absorbed[name].empty()) {
            CHECK_FALSE(face.contains("absorbed"));
            continue;
        }
        ++listed;
        REQUIRE(face.contains("absorbed"));
        CHECK(face["absorbed"].get<std::vector<std::string>>() == absorbed[name]);
        // Each of them finds this face where no face has that name or is a piece of it.
        for (const std::string& gone : absorbed[name]) {
            CAPTURE(gone);
            if (std::any_of(shape.faces.begin(), shape.faces.end(), [&](const model::Named& f) { return f.name == gone || hc::naming::isPieceOf(f.name, gone); })) continue;
            const auto found = hc::naming::NameIndex(shape.faces).resolve(gone, hc::naming::RefUse::Set);
            CHECK(std::any_of(found.parts.begin(), found.parts.end(), [&](const model::Named* p) { return p->name == name; }));
        }
    }
    CHECK(listed > 0);
}
