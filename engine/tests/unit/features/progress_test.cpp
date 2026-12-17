// What model.sync says while it works (protocol message progress): one report before every step it has to build and every body it has to
// mesh, again for each tool body a step goes on to, nothing for what comes from the cache. The application's hang watchdog relies on it:
// a rebuild may take any time as long as these reports come.
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

struct Seen {
    std::string phase;
    std::int64_t done = 0;
    std::int64_t total = 0;
    bool operator==(const Seen&) const = default;
};

std::ostream& operator<<(std::ostream& out, const Seen& s) { return out << s.phase << " " << s.done << "/" << s.total; }

// A plate b1 (f1, f2) and two pins b2 (f3, f4) and b3 (f5, f6), joined into the plate by f7.
Json joinedPins() {
    return document(Json::array({sketchStep("f1", rectangle()), profileExtrude("f2", "f1", "l1,l2,l3,l4", 10, "newBody", "b1"), sketchStep("f3", disc("1", 10, 10, 3)),
                                 profileExtrude("f4", "f3", "c1", 20, "newBody", "b2"), sketchStep("f5", disc("2", 30, 10, 3)),
                                 profileExtrude("f6", "f5", "c2", 20, "newBody", "b3"),
                                 Json{{"id", "f7"}, {"type", "combine"}, {"name", "f7"}, {"component", "root"}, {"target", "b1"}, {"tools", {"b2", "b3"}}, {"operation", "join"}, {"keepTools", false}}}),
                    Json::array({body("b1", "f2"), body("b2", "f4"), body("b3", "f6")}));
}

std::vector<Seen> syncAndWatch(model::Model& model, const Json& doc, std::int64_t revision) {
    protocol::ModelSyncCommand command;
    protocol::parse(Json{{"type", "model.sync"}, {"id", 1}, {"revision", revision}, {"document", doc}, {"purpose", "commit"}}, command);
    std::vector<Seen> seen;
    const auto answer = model.sync(command, {}, [&](const char* phase, std::int64_t done, std::int64_t total) { seen.push_back({phase, done, total}); });
    REQUIRE(answer.message.outcome == "ok");
    return seen;
}

} // namespace

TEST_CASE("progress: every step that is built and every body that is meshed is announced, a step with several tools once more for each") {
    model::Model model;
    Json doc = joinedPins();
    const std::vector<Seen> first = syncAndWatch(model, doc, 1);
    const std::vector<Seen> expected{{"steps", 0, 7}, {"steps", 1, 7}, {"steps", 2, 7}, {"steps", 3, 7}, {"steps", 4, 7}, {"steps", 5, 7},
                                     {"steps", 6, 7}, {"steps", 6, 7}, {"steps", 6, 7}, {"bodies", 0, 1}};
    CHECK(first == expected);

    SUBCASE("what comes from the cache says nothing") { CHECK(syncAndWatch(model, doc, 2).empty()); }
    SUBCASE("only the changed step and what follows from it are announced, with their place in the whole timeline") {
        stepOf(doc, "f6")["distance"] = mm(25);
        const std::vector<Seen> again = syncAndWatch(model, doc, 2);
        CHECK(again == std::vector<Seen>{{"steps", 5, 7}, {"steps", 6, 7}, {"steps", 6, 7}, {"steps", 6, 7}, {"bodies", 0, 1}});
    }
    SUBCASE("the steps behind the rollback marker do not count") {
        doc["rollbackBefore"] = "f3";
        model::Model fresh;
        CHECK(syncAndWatch(fresh, doc, 1) == std::vector<Seen>{{"steps", 0, 2}, {"steps", 1, 2}, {"bodies", 0, 1}});
    }
}
