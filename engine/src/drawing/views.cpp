// drawing.views: the lines of bodies in parallel projection. What is asked is checked here and what comes out is judged and written; the lines themselves are made in
// views_hidden.cpp.
#include "drawing/commands.hpp"
#include "drawing/entries.hpp"
#include "drawing/views_curves.hpp"
#include "drawing/views_hidden.hpp"

#include "core/errors.hpp"
#include "core/progress.hpp"
#include "core/workers.hpp"
#include "model/payload.hpp"

#include <Standard_Failure.hxx>
#include <gp_Dir.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::drawing {

namespace {

namespace err = protocol::err;

[[noreturn]] void bad(const inspect::InspectContext& context, const std::string& message) { throw EngineError(err::kBadMessage, context.what() + ": " + message); }

using Clock = std::chrono::steady_clock;

double since(Clock::time_point start) { return std::chrono::duration<double, std::milli>(Clock::now() - start).count(); }

// So many views are calculated at the same time, and so many edges may be in the views of one moment together: a view of 70 000 edges takes about 1 GB.
constexpr std::size_t kViewsAtOnce = 3;
constexpr std::size_t kEdgesAtOnce = 150000;

Eye eyeOf(const protocol::DrawingViewRequest& v) {
    const gp_Dir towards(v.towards.x, v.towards.y, v.towards.z), up(v.up.x, v.up.y, v.up.z);
    return {towards, up.Crossed(towards)};
}

// One view while it is made.
struct View {
    std::vector<Piece> pieces;
    std::map<std::size_t, std::size_t> freeform, lost;
    std::vector<std::size_t> failed;           // entries the kernel could not read
    std::optional<std::string> gaveUp;         // the reason of the doubt when there are no lines
    std::int64_t reached = 1;                  // its count
    double ms = 0.0;
};

void makeView(const std::vector<PlacedBody>& bodies, const protocol::DrawingViewRequest& request, double limitMs, const std::atomic<bool>& cancelled, const std::function<void()>& finished,
              View& out) {
    const auto start = Clock::now();
    bool late = false;
    const StopCheck stop = [&] { return cancelled.load(std::memory_order_relaxed) || (late = late || since(start) >= limitMs); };
    const auto giveUp = [&](const char* reason, std::int64_t reached) {
        out.pieces.clear();
        out.gaveUp = reason;
        out.reached = reached;
    };
    try {
        Scene scene(bodies, eyeOf(request));
        Pieces found;
        const bool done = scene.load(stop, finished) && scene.hide(stop, finished) && scene.read(request.hidden, request.smooth, protocol::kMaxDrawingCurves, found, stop) &&
                          (!request.hidden || dropCovered(found.list, stop));
        if (done) {
            out.pieces = std::move(found.list);
            out.lost = std::move(found.lost);
            out.freeform = std::move(found.freeform);
        } else if (late) {
            giveUp("timeLimit", std::max<std::int64_t>(1, std::llround(since(start))));
        } else if (!cancelled.load()) {
            giveUp("curveLimit", protocol::kMaxDrawingCurves);
        }
        out.failed = scene.failed();
    } catch (const Standard_Failure&) {
        giveUp("failed", 1);
    } catch (const std::exception&) {  // out of memory, too: the other views may still come
        giveUp("failed", 1);
    }
    out.ms = since(start);
}

// What is wrong with a view, in the order the reasons have in the protocol, and how far it can be trusted.
void judge(const View& view, std::vector<protocol::DrawingLeftOut> leftOut, protocol::DrawingViewResult& out) {
    for (const std::size_t entry : view.failed) leftOut.push_back({static_cast<std::int64_t>(entry), "failed"});
    std::sort(leftOut.begin(), leftOut.end(), [](const auto& a, const auto& b) { return a.entry < b.entry; });
    const auto doubt = [&](const char* reason, std::size_t count, const std::set<std::int64_t>& entries) {
        protocol::DrawingDoubt d;
        d.reason = reason;
        d.count = static_cast<std::int64_t>(count);
        d.entries.assign(entries.begin(), entries.end());
        out.doubts.push_back(std::move(d));
    };
    if (!leftOut.empty()) {
        std::set<std::int64_t> entries;
        for (const auto& l : leftOut) entries.insert(l.entry);
        doubt("bodyLeftOut", leftOut.size(), entries);
    }
    const auto doubtPerBody = [&](const char* reason, const std::map<std::size_t, std::size_t>& counts) {
        std::size_t all = 0;
        std::set<std::int64_t> entries;
        for (const auto& [entry, count] : counts) {
            all += count;
            entries.insert(static_cast<std::int64_t>(entry));
        }
        if (all > 0) doubt(reason, all, entries);
    };
    doubtPerBody("freeformOutline", view.freeform);
    doubtPerBody("lineLost", view.lost);
    if (view.gaveUp) doubt(view.gaveUp->c_str(), static_cast<std::size_t>(view.reached), {});
    out.trust = view.gaveUp || (view.pieces.empty() && !out.doubts.empty()) ? "none" : out.doubts.empty() ? "exact" : "doubtful";
    out.leftOut = std::move(leftOut);
}

} // namespace

model::Answer<protocol::DrawingViewsResult> views(const protocol::DrawingViewsCommand& command, const inspect::InspectContext& context) {
    if (command.bodies.empty()) bad(context, "bodies is empty.");
    if (command.views.empty() || command.views.size() > protocol::kMaxDrawingViews)
        bad(context, "views has " + std::to_string(command.views.size()) + " entries; from 1 to " + std::to_string(protocol::kMaxDrawingViews) + " are allowed.");
    for (std::size_t i = 0; i < command.views.size(); ++i) checkSight(command.views[i].towards, command.views[i].up, "views[" + std::to_string(i) + "]", context);
    const std::vector<Entry> entries = entriesOf(command.bodies, command.at, context);

    const auto start = Clock::now();
    model::Answer<protocol::DrawingViewsResult> answer;
    answer.message.revision = context.revision();
    answer.message.bodies = stampsOf(entries);

    // The bodies that can be drawn. What is the same for every view is worked out once per body, however often it is placed.
    std::map<const inspect::BuiltBody*, std::unique_ptr<BodyNames>> names;
    std::vector<PlacedBody> bodies;
    std::vector<protocol::DrawingLeftOut> leftOut;
    std::size_t faces = 0, edges = 0;
    for (std::size_t i = 0; i < entries.size(); ++i) {
        const Entry& e = entries[i];
        if (!e.solid()) {
            leftOut.push_back({static_cast<std::int64_t>(i), e.built() ? "mesh" : "notBuilt"});
            continue;
        }
        faces += e.body->shape->faces.size();
        edges += e.body->shape->edges.size();
        if (faces > protocol::kMaxDrawingFaces) continue;
        context.stopIfCancelled();
        std::unique_ptr<BodyNames>& of = names[e.body];
        if (!of) of = std::make_unique<BodyNames>(*e.body->shape);
        bodies.push_back({i, e.shape(), e.place, of.get()});
    }

    std::vector<View> made(command.views.size());
    if (faces > protocol::kMaxDrawingFaces) {
        for (View& v : made) {
            v.gaveUp = "faceLimit";
            v.reached = static_cast<std::int64_t>(faces);
        }
    } else if (!bodies.empty()) {
        const double limit = static_cast<double>(command.timeLimitMs.value_or(protocol::kMaxDrawingMs));
        // Loading and hiding a body are one piece each.
        const std::size_t total = 2 * bodies.size() * made.size();
        std::atomic<std::size_t> done{0};
        std::atomic<bool> cancelled{false};
        const auto make = [&](std::size_t i, const std::function<void()>& finished) { makeView(bodies, command.views[i], limit, cancelled, finished, made[i]); };
        const std::size_t threads = std::min({workersFor(made.size()), kViewsAtOnce, std::max<std::size_t>(1, kEdgesAtOnce / std::max<std::size_t>(1, edges))});
        std::size_t told = total;
        const auto look = [&] {
            if (context.cancelled() && context.cancelled()()) cancelled = true;
            if (const std::size_t now = done.load(); now != told && now < total) reportProgress(context.progress(), "bodies", told = now, total);
        };
        if (workersFor(2) > 1) {
            // Also a single view goes to another thread: this one keeps asking whether to stop, however long the kernel is at one face.
            runOnWorkers(made.size(), threads, [&](std::size_t i) { make(i, [&] { ++done; }); }, look);
        } else {
            for (std::size_t i = 0; i < made.size() && !cancelled; ++i)
                make(i, [&] {
                    ++done;
                    look();
                });
        }
        context.stopIfCancelled();
    }

    model::PayloadWriter payload;
    std::map<std::string, std::uint32_t> known;
    const auto nameIndex = [&](const std::string* name) {
        const auto [it, fresh] = known.try_emplace(name ? *name : std::string(), static_cast<std::uint32_t>(known.size()));
        if (fresh) answer.message.names.push_back(it->first);
        return it->second;
    };
    for (const View& v : made) {
        protocol::DrawingViewResult result;
        judge(v, leftOut, result);
        std::vector<std::uint32_t> table;
        std::vector<double> numbers;
        table.reserve(v.pieces.size() * 7);
        for (const Piece& p : v.pieces) {
            const std::size_t from = numbers.size();
            writeNumbers(p.curve, numbers);
            table.insert(table.end(), {static_cast<std::uint32_t>(p.curve.kind), static_cast<std::uint32_t>(p.kind), p.visible ? 1U : 0U, static_cast<std::uint32_t>(p.entry), nameIndex(p.name),
                                       static_cast<std::uint32_t>(from), static_cast<std::uint32_t>(numbers.size() - from)});
        }
        result.box = boxAround(v.pieces);
        result.count = static_cast<std::int64_t>(v.pieces.size());
        result.table = payload.add(table);
        result.numbers = payload.add(numbers);
        result.timeMs = v.ms;
        answer.message.views.push_back(std::move(result));
    }
    answer.payload = std::move(payload.bytes());
    answer.message.timeMs = since(start);
    return answer;
}

} // namespace hc::drawing
