// model.sync.heldMeshes and omitHeldBodies: a body whose mesh the application holds comes without its buffers (and its description), and only then. For a solid and a mesh body.
#include "file/checksum.hpp"
#include "inspect/inspect_fixture.hpp"
#include "mesh/mesh_files.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cstdint>
#include <map>
#include <string>
#include <utility>
#include <vector>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::meshfiles;

namespace {

const char* const kBuffers[] = {"positions", "normals", "indices", "triangleFace", "edgePoints"};

// A box (b1) and a mesh body (b3) beside it.
struct TwoKinds {
    Bytes file = binaryStl(boxTriangles(20, 10, 5));
    Json document(double height = 10.0) const {
        const Json step{{"id", "f3"}, {"type", "meshImport"}, {"name", "f3"}, {"component", "root"}, {"checksum", file::sha256Hex(file)}, {"format", "stl"}, {"unit", "mm"},
                        {"placement", {{"x", mm(height)}, {"y", mm(0)}, {"z", mm(0)}}}, {"body", "b3"}};
        return boxDocument(Json::array({step}), Json::array({body("b3", "f3")}));
    }
    void load(InspectClient& c) const {
        REQUIRE(c.call(Json{{"type", "mesh.load"}, {"format", "stl"}, {"file", {{"offset", 0}, {"byteLength", file.size()}}}}, file).header["type"] == "meshLoadResult");
    }
};

Json held(const Reply& r, const char* id, std::int64_t revision) { return Json{{"meshKey", bodyResult(r, id)["meshKey"]}, {"revision", revision}}; }
Json named(Json list) { return Json{{"heldMeshes", std::move(list)}}; }
std::int64_t revisionOf(const Reply& r) { return r.header["revision"].get<std::int64_t>(); }

bool isHeld(const Reply& r, const char* id) {
    const Json b = bodyResult(r, id), mesh = b["mesh"];
    const bool is = mesh.contains("held");
    if (is) CHECK(mesh["held"] == true);
    for (const char* name : kBuffers) {
        CAPTURE(name);
        if (is) CHECK(mesh[name] == Json{{"offset", 0}, {"byteLength", 0}});
        CHECK(mesh[name]["offset"].get<std::size_t>() + mesh[name]["byteLength"].get<std::size_t>() <= r.payload.size());
    }
    if (!is) CHECK(mesh["positions"]["byteLength"] == 12 * mesh["vertexCount"].get<std::int64_t>());
    return is;
}

std::vector<std::uint8_t> bufferOf(const Reply& r, const char* id, const char* name) {
    const Json b = bodyResult(r, id), ref = b["mesh"][name];
    const auto from = r.payload.begin() + ref["offset"].get<std::ptrdiff_t>();
    return {from, from + ref["byteLength"].get<std::ptrdiff_t>()};
}

// The body without what the payload has to do with it.
Json withoutBuffers(const Reply& r, const char* id) {
    Json b = bodyResult(r, id);
    for (const char* name : kBuffers) b["mesh"].erase(name);
    b["mesh"].erase("held");
    return b;
}

} // namespace

TEST_CASE("held meshes: a body the application holds comes without its buffers, everything else of it as always") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply full = c.sync(two.document());
    REQUIRE_MESSAGE(full.header["outcome"] == "ok", full.header.dump());
    CHECK_FALSE(isHeld(full, "b1"));
    CHECK_FALSE(isHeld(full, "b3"));

    const Reply both = c.sync(two.document(), named(Json::array({held(full, "b1", 1), held(full, "b3", 1)})));
    CHECK(isHeld(both, "b1"));
    CHECK(isHeld(both, "b3"));
    CHECK(both.payload.empty());
    for (const char* id : {"b1", "b3"}) CHECK(withoutBuffers(both, id) == withoutBuffers(full, id));

    // Only one of them: the other one's buffers are whole, and stand where the answer says.
    for (const char* one : {"b1", "b3"}) {
        CAPTURE(one);
        const char* other = std::string(one) == "b1" ? "b3" : "b1";
        const Reply r = c.sync(two.document(), named(Json::array({held(full, one, 1)})));
        CHECK(isHeld(r, one));
        REQUIRE_FALSE(isHeld(r, other));
        for (const char* name : kBuffers) CHECK(bufferOf(r, other, name) == bufferOf(full, other, name));
    }
    // An answer that named the mesh as held is as good as the one that sent it.
    const Reply later = c.sync(two.document(), named(Json::array({held(both, "b1", revisionOf(both))})));
    CHECK(isHeld(later, "b1"));
    // Without the field everything comes, as before.
    const Reply plain = c.sync(two.document());
    CHECK(plain.payload == full.payload);
    CHECK(plain.header["bodies"] == full.header["bodies"]);
    CHECK(c.sync(two.document(), named(Json::array())).payload == full.payload);
}

TEST_CASE("held meshes: an entry that does not fit is no error and brings the mesh") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply first = c.sync(two.document());
    const auto comesInFull = [&](const Json& list) {
        const Reply r = c.sync(two.document(), named(list));
        REQUIRE_MESSAGE(r.header["type"] == "modelResult", r.header.dump());
        return !isHeld(r, "b1") && r.payload == first.payload;
    };
    CHECK(comesInFull(Json::array({Json{{"meshKey", "0123456789abcdef"}, {"revision", 1}}, Json{{"meshKey", ""}, {"revision", 1}}})));
    // A revision that is still to come, or is this one.
    CHECK(comesInFull(Json::array({held(first, "b1", 1000)})));
    const std::int64_t next = revisionOf(c.sync(two.document())) + 1;
    CHECK(comesInFull(Json::array({held(first, "b1", next)})));
    // Twice, with the same revision and with another.
    CHECK(comesInFull(Json::array({held(first, "b1", 1), held(first, "b1", 1)})));
    CHECK(comesInFull(Json::array({held(first, "b1", 1), held(first, "b1", 2)})));
    // What is no entry at all is refused like every wrong field.
    CHECK(c.sync(two.document(), named(Json::array({Json{{"meshKey", "x"}}}))).header["code"] == "bad_message");
}

TEST_CASE("held meshes: a mesh that was made again is sent again, although its key is the same") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply first = c.sync(two.document());
    const Json holds = Json::array({held(first, "b1", 1), held(first, "b3", 1)});

    // Built from scratch.
    Json extra = named(holds);
    extra["noCache"] = true;
    const Reply fresh = c.sync(two.document(), extra);
    for (const char* id : {"b1", "b3"}) {
        CHECK(bodyResult(fresh, id)["meshKey"] == bodyResult(first, id)["meshKey"]);
        CHECK_FALSE(isHeld(fresh, id));
    }
    // The application that dropped that answer still names the old one; the one that kept it names the new one.
    CHECK_FALSE(isHeld(c.sync(two.document(), named(holds)), "b1"));
    CHECK(isHeld(c.sync(two.document(), named(Json::array({held(fresh, "b1", revisionOf(fresh))}))), "b1"));

    // Another engine, as after a restart: the application keeps counting its revisions.
    InspectClient second;
    two.load(second);
    Json restarted = named(holds);
    restarted["revision"] = 100;
    const Reply after = second.sync(two.document(), restarted);
    REQUIRE(after.header["type"] == "modelResult");
    CHECK_FALSE(isHeld(after, "b1"));
    CHECK_FALSE(isHeld(after, "b3"));
}

TEST_CASE("held meshes: another shape and another display accuracy have another key") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply first = c.sync(two.document());
    const Json holds = Json::array({held(first, "b1", 1), held(first, "b3", 1)});
    // Only the mesh body moves.
    const Reply moved = c.sync(two.document(25.0), named(holds));
    CHECK(isHeld(moved, "b1"));
    CHECK_FALSE(isHeld(moved, "b3"));
    Json fine = named(holds);
    fine["displayAccuracy"] = "fine";
    const Reply finer = c.sync(two.document(), fine);
    CHECK_FALSE(isHeld(finer, "b1"));
    CHECK_FALSE(isHeld(finer, "b3"));
    fine["heldMeshes"] = Json::array({held(finer, "b1", revisionOf(finer)), held(finer, "b3", revisionOf(finer))});
    const Reply same = c.sync(two.document(), fine);
    CHECK(isHeld(same, "b1"));
    CHECK(isHeld(same, "b3"));
    CHECK(same.payload.empty());
}

// ------------------------------------------------------------------------------------------------ omitHeldBodies

namespace {

// What the application does with the answers: it names what it holds, keeps mesh and description together and fills in the bodies that were
// left out. The bodies of an answer as it then has them: the whole body without its buffer places, and the bytes of the buffers.
class Holder {
public:
    struct Whole {
        Json body;
        std::vector<std::vector<std::uint8_t>> buffers;
        bool operator==(const Whole&) const = default;
    };

    std::vector<Whole> sync(InspectClient& c, const Json& document, Json extra = Json::object()) {
        Json list = Json::array();
        for (const auto& [key, kept] : kept_) list.push_back(Json{{"meshKey", key}, {"revision", kept.second}});
        extra["heldMeshes"] = list;
        extra["omitHeldBodies"] = true;
        last = c.sync(document, extra);
        return take(last);
    }
    std::vector<Whole> take(const Reply& r) {
        REQUIRE_MESSAGE(r.header.value("type", "") == "modelResult", r.header.dump());
        std::map<std::string, std::pair<Whole, std::int64_t>> next;
        std::vector<Whole> bodies;
        left = 0;
        for (const Json& b : r.header["bodies"]) {
            const std::string id = b["bodyId"].get<std::string>(), key = b["meshKey"].get<std::string>();
            Whole whole;
            if (b.contains("held")) {
                ++left;
                CHECK(b["mesh"]["held"] == true);
                CHECK(b["faces"].empty());
                CHECK(b["edges"].empty());
                for (const char* absent : {"vertices", "kind", "mass"}) CHECK_FALSE(b.contains(absent));
                REQUIRE(kept_.count(key) == 1);
                whole = kept_.at(key).first;
                // What comes with a body that was left out says the same as what is held.
                for (const char* same : {"bodyId", "featureId", "meshKey"}) CHECK(whole.body[same] == b[same]);
                for (const char* same : {"vertexCount", "triangleCount", "edgePointCount", "origin"}) CHECK(whole.body["mesh"][same] == b["mesh"][same]);
                whole.body["preview"] = b["preview"];
            } else {
                CHECK_FALSE(isHeld(r, id.c_str()));
                whole.body = withoutBuffers(r, id.c_str());
                for (const char* name : kBuffers) whole.buffers.push_back(bufferOf(r, id.c_str(), name));
            }
            next.insert_or_assign(key, std::pair{whole, revisionOf(r)});
            bodies.push_back(std::move(whole));
        }
        kept_ = std::move(next);
        return bodies;
    }

    Reply last;
    int left = 0;  // how many bodies the last answer left out

private:
    std::map<std::string, std::pair<Whole, std::int64_t>> kept_;
};

} // namespace

TEST_CASE("held bodies: with omitHeldBodies a held body comes without its names and values, and only a held one") {
    const TwoKinds two;
    InspectClient c;
    two.load(c);
    const Reply full = c.sync(two.document());
    Json omit = named(Json::array({held(full, "b1", 1)}));
    omit["omitHeldBodies"] = true;
    omit["previewFeatures"] = Json::array({"f2"});
    const Reply r = c.sync(two.document(), omit);
    const Json b1 = bodyResult(r, "b1");
    CHECK(b1["held"] == true);
    CHECK(isHeld(r, "b1"));
    CHECK(b1["featureId"] == "f2");
    CHECK(b1["preview"] == true);
    CHECK(b1["faces"].empty());
    CHECK(b1["edges"].empty());
    CHECK_FALSE(b1.contains("vertices"));
    CHECK_FALSE(b1.contains("mass"));
    CHECK(b1["mesh"]["vertexCount"] == bodyResult(full, "b1")["mesh"]["vertexCount"]);
    CHECK(b1["mesh"]["origin"] == bodyResult(full, "b1")["mesh"]["origin"]);
    CHECK_FALSE(bodyResult(r, "b3").contains("held"));
    CHECK(withoutBuffers(r, "b3") == withoutBuffers(full, "b3"));
    // Without a list nothing is left out; false is the same as absent.
    CHECK(c.sync(two.document(), Json{{"omitHeldBodies", true}}).header["bodies"] == full.header["bodies"]);
    Json no = named(Json::array({held(full, "b1", 1)}));
    no["omitHeldBodies"] = false;
    CHECK(withoutBuffers(c.sync(two.document(), no), "b1") == withoutBuffers(full, "b1"));
}

TEST_CASE("held bodies: two results of a step with the same mesh key are not taken for each other") {
    // The cosmetic thread of a hole is not part of the mesh key, but each thread has a result with a mesh of its own.
    InspectClient c;
    const auto withThread = [](const char* size, double pitch) {
        Json step{{"id", "f4"}, {"type", "hole"}, {"name", "f4"}, {"component", "root"}, {"holeType", "simple"}, {"diameter", mm(5)}, {"depth", mm(8)}, {"body", "b1"},
                  {"placement", {{"kind", "points"}, {"points", Json::array({{{"kind", "sketchPoint"}, {"sketch", "f3"}, {"point", "pc1"}}})}}}};
        step["thread"] = {{"standard", "ISO metric"}, {"size", size}, {"pitch", mm(pitch)}, {"fit", "6H"}, {"length", mm(6)}};
        return boxDocument(Json::array({faceSketchStep("f3", "b1", "f2:end", disc("1", 30, 20, 1)), step}));
    };
    const Json m6 = withThread("M6", 1), m5 = withThread("M5", 0.8);
    const Reply first = c.sync(m6);
    REQUIRE_MESSAGE(first.header["outcome"] == "ok", first.header.dump());
    const Reply second = c.sync(m5);
    REQUIRE(bodyResult(second, "b1")["meshKey"] == bodyResult(first, "b1")["meshKey"]);
    const Json holdsSecond = named(Json::array({held(second, "b1", 2)}));
    CHECK(isHeld(c.sync(m5, holdsSecond), "b1"));
    // Back to the first thread: its result is older than what the application holds, and still another one.
    const Reply back = c.sync(m6, holdsSecond);
    CHECK_FALSE(isHeld(back, "b1"));
    CHECK(isHeld(c.sync(m6, named(Json::array({held(back, "b1", revisionOf(back))}))), "b1"));
}

TEST_CASE("held bodies: filled in by the application, every answer of a row of changes is the one that comes with everything") {
    const TwoKinds two;
    InspectClient whole, sparing;
    two.load(whole);
    two.load(sparing);
    Holder full, holder;
    int most = 0;
    const auto same = [&](const char* what, const Json& document, const Json& extra = Json::object()) {
        CAPTURE(what);
        const std::vector<Holder::Whole> expected = full.take(whole.sync(document, extra));
        const std::vector<Holder::Whole> got = holder.sync(sparing, document, extra);
        REQUIRE(got.size() == expected.size());
        for (std::size_t i = 0; i < got.size(); ++i) {
            CAPTURE(i);
            CHECK(got[i].body == expected[i].body);
            CHECK(got[i].buffers == expected[i].buffers);
        }
        most = std::max(most, holder.left);
        return holder.left;
    };

    // Two boxes of the same shape (b1, b2) and the mesh body b3. The sketch of the second box has ids of its own; `bottom` is that of its first line.
    const auto second = [](const std::string& bottom) {
        Json sketch = rectangle();
        const auto own = [&](const std::string& id) { return id == "l1" ? bottom : id[0] == '@' ? id : id + "0"; };
        for (const char* list : {"points", "lines", "constraints"})
            for (Json& e : sketch[list]) {
                e["id"] = own(e["id"].get<std::string>());
                for (const char* end : {"p1", "p2"})
                    if (e.contains(end)) e[end] = own(e[end].get<std::string>());
                if (e.contains("refs"))
                    for (Json& ref : e["refs"]) ref = own(ref.get<std::string>());
            }
        return sketch;
    };
    const auto document = [&](const std::string& bottom = "l10", const char* step = "f5", const char* body2 = "b2") {
        Json doc = two.document();
        doc["timeline"].push_back(sketchStep("f4", second(bottom)));
        std::vector<std::string> loop{bottom, "l20", "l30", "l40"};
        std::sort(loop.begin(), loop.end());
        doc["timeline"].push_back(profileExtrude(step, "f4", loop[0] + "," + loop[1] + "," + loop[2] + "," + loop[3], 10, "newBody", body2));
        doc["components"][0]["bodies"].push_back(body(body2, step));
        return doc;
    };
    const Json base = document();
    CHECK(same("first", base) == 0);
    CHECK(same("unchanged", base) == 3);

    Json renamed = base;
    for (Json& s : renamed["timeline"]) s["name"] = s["name"].get<std::string>() + " renamed";
    for (Json& b : renamed["components"][0]["bodies"]) b["name"] = "other";
    CHECK(same("steps and bodies renamed: names of the user are no names of faces", renamed) == 3);

    // The same geometry under other names: another line, another step, another body.
    CHECK(same("a line drawn again", document("l70")) == 2);
    CHECK(names(bodyResult(holder.last, "b2")["faces"]).count("f5:side:l70") == 1);
    CHECK(same("a step made again", document("l10", "f8")) == 2);
    CHECK(same("another body of the same step", document("l10", "f5", "b9")) == 2);
    CHECK(same("back", base) == 2);

    // Other order, other links.
    Json order = base;
    std::swap(order["timeline"][2], order["timeline"][4]);
    std::swap(order["timeline"][2], order["timeline"][3]);
    CHECK(same("steps in another order", order) == 3);
    Json linked = base;
    linked["timeline"].push_back(faceExtrude("f6", "b1", "f2:end", 5));
    CHECK(same("a face pulled", linked) == 2);
    linked["timeline"].back() = faceExtrude("f6", "b1", "f2:start", 5);
    CHECK(same("linked to the opposite face", linked) == 2);
    linked["timeline"].back() = faceExtrude("f6", "b2", "f5:end", 5, "join", "b2");
    CHECK(same("linked to the other body", linked) == 1);
    CHECK(same("a preview", linked, Json{{"purpose", "preview"}, {"previewFeatures", Json::array({"f6"})}}) == 3);
    stepOf(linked, "f6")["suppressed"] = true;
    CHECK(same("switched off", linked) == 2);
    linked["rollbackBefore"] = "f5";
    CHECK(same("rolled back", linked) == 2);

    CHECK(same("finer", base, Json{{"displayAccuracy", "fine"}}) == 0);
    CHECK(same("normal again", base) == 0);
    CHECK(same("everything anew", base, Json{{"noCache", true}}) == 0);
    CHECK(same("after that", base) == 3);
    CHECK(most == 3);
}
