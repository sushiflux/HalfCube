// Occurrences (one component at several places) in the document check: the list of documents shared with the application, through model.sync exactly as a
// client sends them, and what they mean for the rebuild and the project file.
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <fstream>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

Json caseList() {
    std::ifstream in(std::string(HC_ENGINE_FIXTURES_DIR) + "/occurrence-cases.json", std::ios::binary);
    REQUIRE(in.good());
    return Json::parse(in);
}

// {n} and {n-1} in every text of the value replaced by the number.
Json numbered(Json value, int n) {
    if (value.is_structured()) {
        for (auto& v : value) v = numbered(v, n);
        return value;
    }
    if (!value.is_string()) return value;
    auto text = value.get<std::string>();
    for (const auto& [mark, number] : {std::pair<std::string, int>{"{n}", n}, {"{n-1}", n - 1}})
        for (std::size_t at = text.find(mark); at != std::string::npos; at = text.find(mark)) text.replace(at, mark.size(), std::to_string(number));
    return text;
}

Json documentOf(const Json& base, const Json& c) {
    Json doc = c.contains("patch") ? base.patch(c["patch"]) : base;
    if (c.contains("repeat"))
        for (const Json& r : c["repeat"]) {
            Json& list = doc[Json::json_pointer(r["list"].get<std::string>())];
            for (int n = r["from"].get<int>(); n <= r["to"].get<int>(); ++n) list.push_back(numbered(r["entry"], n));
        }
    return doc;
}

} // namespace

TEST_CASE("occurrences: the list of documents shared with the app") {
    const Json list = caseList();
    REQUIRE(list["cases"].size() >= 30);
    Client client;
    for (const Json& c : list["cases"]) {
        INFO(c["name"].get<std::string>());
        const Reply r = client.sync(documentOf(list["base"], c));
        if (c["expected"].is_null()) {
            INFO(r.header.dump().substr(0, 600));
            CHECK(r.header["type"] == "modelResult");
            continue;
        }
        REQUIRE(r.header["type"] == "error");
        const auto message = r.header["message"].get<std::string>();
        INFO(message);
        CHECK(r.header["code"] == c.value("code", "bad_document"));
        CHECK(message.find(c["expected"].get<std::string>()) != std::string::npos);
    }
}

TEST_CASE("occurrences are no input of the rebuild: the same keys with and without them, nothing computed again") {
    const Json list = caseList();
    const Json with = list["base"];
    Json without = with;
    without.erase("occurrences");
    without["format"] = protocol::kDocumentFormatPlain;
    Client client;
    const Reply first = client.sync(without);
    const Reply second = client.sync(with);
    REQUIRE(second.header["type"] == "modelResult");
    REQUIRE(first.header["bodies"].size() == 4);
    for (std::size_t i = 0; i < first.header["bodies"].size(); ++i) CHECK(first.header["bodies"][i]["meshKey"] == second.header["bodies"][i]["meshKey"]);
    for (const Json& s : second.header["steps"]) CHECK(s["cached"] == true);
}
