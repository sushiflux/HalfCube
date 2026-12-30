// drawing.parts: which bodies are equal, and the true size of each.
//
// Every body is read once, several at the same time; then each is held against the first of every group there is so far. Equal bodies get the size of the first of
// them, so a list never shows two sizes for one part because of the last digits.
#include "drawing/commands.hpp"
#include "drawing/entries.hpp"
#include "drawing/parts_equal.hpp"
#include "drawing/parts_size.hpp"

#include "core/errors.hpp"
#include "core/progress.hpp"
#include "core/workers.hpp"

#include <Standard_Failure.hxx>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <exception>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::drawing {

namespace {

namespace err = protocol::err;

[[noreturn]] void bad(const inspect::InspectContext& context, const std::string& message) { throw EngineError(err::kBadMessage, context.what() + ": " + message); }

// So many bodies are read before they are compared: what is known of a body that is equal to an earlier one is not needed any longer.
constexpr std::size_t kReadAtOnce = 256;

// What is known of a body; empty when the kernel cannot read it. Such a body is equal to no other and has no size.
struct Read {
    PartForm form;
    std::optional<protocol::DrawingPartSize> size;
};

struct Stopped {};

Read readBody(const TopoDS_Shape& shape, const std::atomic<bool>& stop) {
    const auto checkpoint = [&] {
        if (stop.load(std::memory_order_relaxed)) throw Stopped{};
    };
    Read out;
    try {
        out.form = partFormOf(shape, checkpoint);
        out.size = sizeOf(out.form, checkpoint);
    } catch (const Stopped&) {
    } catch (const Standard_Failure&) {
        out.size.reset();
    } catch (const std::exception&) {
        out.size.reset();
    }
    if (out.form.shape.IsNull()) out.form.shape = shape;
    return out;
}

// False as well when the kernel gives up: it is not proved then.
bool provedSame(const PartForm& a, const PartForm& b, const inspect::InspectContext& context) {
    try {
        return ontoEqual(a, b, [&] { context.stopIfCancelled(); }).has_value();
    } catch (const Standard_Failure&) {
        return false;
    }
}

} // namespace

model::Answer<protocol::DrawingPartsResult> parts(const protocol::DrawingPartsCommand& command, const inspect::InspectContext& context) {
    if (command.bodies.empty() || command.bodies.size() > protocol::kMaxDrawingPartBodies)
        bad(context, "bodies has " + std::to_string(command.bodies.size()) + " entries; from 1 to " + std::to_string(protocol::kMaxDrawingPartBodies) + " are allowed.");
    std::set<std::string> seen;
    for (const std::string& id : command.bodies)
        if (!seen.insert(id).second) bad(context, "bodies names \"" + id + "\" twice.");

    const auto start = std::chrono::steady_clock::now();
    model::Answer<protocol::DrawingPartsResult> answer;
    answer.message.revision = context.revision();
    std::vector<std::pair<std::size_t, const inspect::BuiltBody*>> bodies;  // the place in the request
    for (std::size_t i = 0; i < command.bodies.size(); ++i)
        if (const inspect::BuiltBody* body = context.find(command.bodies[i]); body && !body->isMesh() && !body->shape->shape.IsNull()) bodies.emplace_back(i, body);

    struct First {
        std::size_t place = 0;
        Read read;
    };
    std::map<std::pair<std::size_t, std::size_t>, std::vector<First>> groups;  // by how many faces and edges they have
    for (std::size_t from = 0; from < bodies.size(); from += kReadAtOnce) {
        const std::size_t count = std::min(kReadAtOnce, bodies.size() - from);
        std::vector<Read> read(count);
        std::atomic<std::size_t> done{0};
        std::atomic<bool> stop{false};
        std::size_t told = count;
        const auto look = [&] {
            if (context.cancelled() && context.cancelled()()) stop = true;
            if (const std::size_t now = done.load(); now != told && now < count) reportProgress(context.progress(), "bodies", from + (told = now), bodies.size());
        };
        const auto work = [&](std::size_t i) {
            if (!stop) read[i] = readBody(bodies[from + i].second->shape->shape, stop);
            ++done;
        };
        if (const std::size_t threads = workersFor(count); threads > 1) {
            runOnWorkers(count, threads, work, look);
        } else {
            for (std::size_t i = 0; i < count && !stop; ++i) look(), work(i);
        }
        context.stopIfCancelled();
        for (std::size_t i = 0; i < count; ++i) {
            context.stopIfCancelled();
            const auto [place, body] = bodies[from + i];
            std::vector<First>& alike = groups[{body->shape->faces.size(), body->shape->edges.size()}];
            auto first = std::find_if(alike.begin(), alike.end(), [&](const First& f) { return provedSame(f.read.form, read[i].form, context); });
            if (first == alike.end()) {
                alike.push_back({place, std::move(read[i])});
                first = std::prev(alike.end());
            }
            protocol::DrawingEqualBody out;
            out.body = body->id;
            out.meshKey = body->meshKey();
            out.same = static_cast<std::int64_t>(first->place);
            out.size = first->read.size;
            answer.message.bodies.push_back(std::move(out));
        }
    }
    answer.message.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
    return answer;
}

} // namespace hc::drawing
