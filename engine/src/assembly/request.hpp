// The request of assembly.solve, checked and sorted by id.
#pragma once

#include "assembly/joint_equations.hpp"
#include "generated/protocol.hpp"

#include <cstddef>
#include <optional>
#include <string>
#include <vector>

namespace hc::assembly {

struct Part {
    std::string id;
    bool fixed = false;
    Quat turn = Quat::Identity();
    Vec3 move = Vec3::Zero();
    protocol::OccurrencePlace place;  // as it was sent
};

struct Joint {
    std::string id;
    Link link;  // a and b count the parts below; the offsets are in the coordinates of the parts
    std::array<bool, 3> driven{};
    Values goal{};
    bool anyDriven() const { return driven[0] || driven[1] || driven[2]; }
};

struct Drag {
    std::size_t part = 0;
    Vec3 point = Vec3::Zero();
    Vec3 target = Vec3::Zero();
};

struct Request {
    std::vector<Part> parts;
    std::vector<Joint> joints;
    std::optional<Drag> drag;
};

// Throws EngineError (bad_message, limit_exceeded).
Request readRequest(const protocol::AssemblySolveCommand& command);

} // namespace hc::assembly
