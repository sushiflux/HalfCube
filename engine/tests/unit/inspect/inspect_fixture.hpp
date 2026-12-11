// Shared pieces of the tests of the inspecting commands (one <name>_test.cpp per command): a client that can send a payload.
#pragma once

#include "features/naming_fixture.hpp"
#include "timeline_support.hpp"

#include <doctest/doctest.h>

#include <cstdint>
#include <string>
#include <utility>
#include <vector>

namespace hc::testing {

// The engine core, spoken to as a client does, also with commands that carry a payload.
class InspectClient {
public:
    InspectClient() : engine_(out_, EngineOptions{}) {
        call(Json{{"type", "hello"}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}});
    }
    Reply call(Json msg, std::vector<std::uint8_t> payload = {}) {
        msg["id"] = ++id_;
        engine_.receive(msg.dump(), std::move(payload));
        while (engine_.runNext(false)) {
        }
        REQUIRE_FALSE(out_.replies.empty());
        return out_.replies.back();
    }
    Reply sync(const Json& document, Json extra = Json::object()) {
        Json msg{{"type", "model.sync"}, {"revision", ++revision_}, {"document", document}, {"purpose", "commit"}};
        for (auto it = extra.begin(); it != extra.end(); ++it) msg[it.key()] = it.value();
        return call(msg);
    }

private:
    CaptureOutput out_;
    Engine engine_;
    std::int64_t id_ = 0;
    std::int64_t revision_ = 0;
};

} // namespace hc::testing
