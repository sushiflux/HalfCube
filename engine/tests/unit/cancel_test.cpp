// Cancelling a sketch solve: the solver checks the cancel request between the phases of planegcs (build, diagnosis, solve,
// second diagnosis, every drag step) and between two large iterations of a solve (solver_work_test.cpp), sketch.solve and
// model.sync hand the engine's cancel check down to it, and a cancel that reaches the engine while sketch.solve runs on the
// compute thread ends it with "cancelled" before the solve is finished.
#include "core/engine.hpp"
#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/model.hpp"
#include "sketch/sketch_solver.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <functional>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

using namespace hc;

namespace {

// A connected staircase of n lines: each line horizontal or vertical with a length, the first point fixed. Fully determined,
// every element in one connected group (one planegcs subsystem), so the solver phases grow with n. The points start a little
// off their solution so the solver has to iterate.
sketch::Sketch staircase(int n) {
    sketch::Sketch s;
    double x = 0.0, y = 0.0;
    for (int i = 0; i <= n; ++i) {
        s.points.push_back(sketch::Point{"p" + std::to_string(i), x + 0.3 * (i % 3), y - 0.2 * (i % 2), false});
        if (i % 2 == 0) x += 5.0;
        else y += 5.0;
    }
    for (int i = 0; i < n; ++i) {
        const std::string l = "l" + std::to_string(i);
        s.lines.push_back(sketch::Line{l, "p" + std::to_string(i), "p" + std::to_string(i + 1), false, false});
        sketch::Constraint direction;
        direction.id = "h" + std::to_string(i);
        direction.type = i % 2 == 0 ? sketch::ConstraintType::Horizontal : sketch::ConstraintType::Vertical;
        direction.refs = {l};
        s.constraints.push_back(direction);
        sketch::Constraint length;
        length.id = "d" + std::to_string(i);
        length.type = sketch::ConstraintType::Distance;
        length.refs = {l};
        length.value = 5.0;
        s.constraints.push_back(length);
    }
    sketch::Constraint fix;
    fix.id = "f";
    fix.type = sketch::ConstraintType::Fix;
    fix.refs = {"p0"};
    s.constraints.push_back(fix);
    return s;
}

// The same staircase as a protocol sketch (sketch.solve and the document of model.sync).
Json staircaseJson(int n) {
    Json points = Json::array(), lines = Json::array(), constraints = Json::array();
    for (const auto& p : staircase(n).points) points.push_back(Json{{"id", p.id}, {"x", p.x}, {"y", p.y}});
    for (int i = 0; i < n; ++i) {
        const std::string l = "l" + std::to_string(i);
        lines.push_back(Json{{"id", l}, {"p1", "p" + std::to_string(i)}, {"p2", "p" + std::to_string(i + 1)}, {"construction", false}});
        constraints.push_back(Json{{"id", "h" + std::to_string(i)}, {"kind", i % 2 == 0 ? "horizontal" : "vertical"}, {"refs", {l}}});
        constraints.push_back(Json{{"id", "d" + std::to_string(i)},
                                   {"kind", "distance"},
                                   {"refs", {l}},
                                   {"value", {{"value", 5.0}, {"unit", "mm"}}},
                                   {"driving", true},
                                   {"label", {{"x", 0.0}, {"y", 0.0}}}});
    }
    constraints.push_back(Json{{"id", "f"}, {"kind", "fix"}, {"refs", {"p0"}}});
    return Json{{"points", points}, {"lines", lines}, {"circles", Json::array()}, {"constraints", constraints}};
}

// Runs solve with a cancel check that answers false until its call number `stopAt` (1-based), then true. Returns the number of
// calls; *cancelled tells whether solve ended with the "cancelled" error.
int solveCancelledAt(const sketch::Sketch& s, sketch::SolveOptions options, int stopAt, bool* cancelled, sketch::SolveResult* result = nullptr) {
    int calls = 0;
    options.cancelled = [&calls, stopAt] { return ++calls == stopAt; };
    *cancelled = false;
    try {
        const sketch::SolveResult r = sketch::solve(s, options);
        if (result) *result = r;
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kCancelled);
        CHECK(std::string(e.what()) == "Solving the sketch was cancelled.");
        *cancelled = true;
    }
    return calls;
}

bool samePoints(const sketch::Sketch& a, const sketch::Sketch& b) {
    if (a.points.size() != b.points.size()) return false;
    for (std::size_t i = 0; i < a.points.size(); ++i)
        if (a.points[i].x != b.points[i].x || a.points[i].y != b.points[i].y) return false;
    return true;
}

// Engine output shared between the compute thread and the test thread.
class SharedOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>*) override {
        {
            std::lock_guard<std::mutex> lk(m_);
            messages_.push_back(Json::parse(header));
        }
        cv_.notify_all();
    }
    // The answer to request `id` (the progress messages before it are passed over); fails the test after `timeout`.
    Json waitForReply(std::int64_t id, std::chrono::milliseconds timeout) {
        std::unique_lock<std::mutex> lk(m_);
        Json found;
        const bool ok = cv_.wait_for(lk, timeout, [&] {
            for (const Json& m : messages_)
                if (m.contains("replyTo") && m["replyTo"] == id && m["type"] != "progress") {
                    found = m;
                    return true;
                }
            return false;
        });
        REQUIRE_MESSAGE(ok, "no answer to request " << id << " within " << timeout.count() << " ms");
        return found;
    }

private:
    std::mutex m_;
    std::condition_variable cv_;
    std::vector<Json> messages_;
};

} // namespace

TEST_CASE("solver cancel: every phase boundary is a cancel point, and a solve that is not cancelled is unchanged by the check") {
    const sketch::Sketch s = staircase(12);
    const sketch::SolveResult plain = sketch::solve(s);
    REQUIRE(plain.status == sketch::SolveStatus::Solved);

    // Never cancelled: the same result as without a check, and how many cancel points the way through has.
    bool cancelled = true;
    sketch::SolveResult checked;
    const int points = solveCancelledAt(s, {}, 0, &cancelled, &checked);
    CHECK_FALSE(cancelled);
    CHECK(checked.status == sketch::SolveStatus::Solved);
    CHECK(checked.dof == plain.dof);
    CHECK(samePoints(checked.geometry, plain.geometry));
    // Entry, after the validation, after building, after the diagnosis, after solving; then, because the lines start off their axes,
    // the solve from the turned start (turnedStart): before building it, after its initialisation, after solving it; after the second
    // build, at the end.
    CHECK(points == 10);

    // A cancel at any of them ends the solve with the error and no result; nothing of planegcs is left half-done (the next
    // solve gives the same bits).
    for (int k = 1; k <= points; ++k) {
        CAPTURE(k);
        CHECK(solveCancelledAt(s, {}, k, &cancelled) == k);
        CHECK(cancelled);
    }
    const sketch::SolveResult again = sketch::solve(s);
    CHECK(samePoints(again.geometry, plain.geometry));

    // Without the diagnosis the second system is never built: fewer cancel points.
    sketch::SolveOptions quick;
    quick.diagnose = false;
    CHECK(solveCancelledAt(s, quick, 0, &cancelled) == 9);
}

TEST_CASE("solver cancel: a drag is checked before every step") {
    sketch::Sketch s = staircase(4);
    // Free the end point of the chain, so it can be dragged: drop the last line's length.
    s.constraints.erase(std::remove_if(s.constraints.begin(), s.constraints.end(), [](const sketch::Constraint& c) { return c.id == "d3"; }),
                        s.constraints.end());
    sketch::SolveOptions drag;
    drag.diagnose = false;
    const sketch::Point* end = s.point("p4");
    REQUIRE(end != nullptr);
    drag.drag = {sketch::DragTarget{"p4", end->x, end->y + 100.0}};  // ten steps of 10 mm along the last line, which is vertical
    drag.maxDragStepMm = 10.0;

    bool cancelled = true;
    sketch::SolveResult r;
    const int points = solveCancelledAt(s, drag, 0, &cancelled, &r);
    CHECK_FALSE(cancelled);
    REQUIRE(r.drag);
    CHECK(r.drag->steps == 10);
    // Entry, after the validation, after building, after the diagnosis, then two per step (before setting its target and
    // before solving it).
    CHECK(points == 4 + 2 * 10);
    // Cancelled in the middle of the steps: no partial drag is returned.
    CHECK(solveCancelledAt(s, drag, 4 + 2 * 5, &cancelled) == 4 + 2 * 5);
    CHECK(cancelled);
}

TEST_CASE("solver cancel: model.sync hands its cancel check to the solver of a sketch step") {
    const Json msg{{"type", "model.sync"},
                   {"id", 1},
                   {"revision", 1},
                   {"purpose", "commit"},
                   {"document",
                    {{"format", 1},
                     {"documentId", "doc-cancel"},
                     {"settings", {{"lengthUnit", "mm"}}},
                     {"nextId", 100},
                     {"parameters", Json::array()},
                     {"components", Json::array({{{"id", "root"}, {"name", "Teil"}, {"bodies", Json::array()}}})},
                     {"timeline", Json::array({{{"id", "f1"},
                                                {"type", "sketch"},
                                                {"name", "f1"},
                                                {"component", "root"},
                                                {"visible", true},
                                                {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}},
                                                {"sketch", staircaseJson(6)}}})}}}};
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);

    // Call 1 is the rebuild's own check before the step; call 2 is the solver's first cancel point inside the step.
    int calls = 0;
    model::Model m;
    try {
        m.sync(command, [&calls] { return ++calls == 2; });
        FAIL("model.sync was not cancelled");
    } catch (const EngineError& e) {
        CHECK(e.code() == protocol::err::kCancelled);
        CHECK(std::string(e.what()) == "Solving the sketch was cancelled.");
    }
    CHECK(calls == 2);

    // The same model rebuilds the document afterwards.
    protocol::ModelSyncCommand next = command;
    next.revision = 2;
    const auto answer = m.sync(next, [] { return false; });
    REQUIRE(answer.message.steps.size() == 1);
    CHECK(answer.message.steps[0].state == "ok");
}

TEST_CASE("solver cancel: a cancel that reaches the engine while sketch.solve computes ends it with cancelled, and the engine goes on") {
    SharedOutput out;
    EngineOptions options;
    options.pingWhileBusy = true;
    options.cancelWhileBusy = true;
    Engine engine(out, options);
    engine.receive(Json{{"type", "hello"}, {"id", 1}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}}.dump(), {});
    REQUIRE(out.waitForReply(1, std::chrono::milliseconds(5000))["type"] == "helloResult");
    std::thread compute([&engine] {
        while (!engine.stopped()) engine.runNext(true);
    });

    // 1,001 constraints in one connected group: every solver phase takes a noticeable time (about 0.3 s each in a Release
    // build, measured 2026-11-30), the whole solve with its diagnosis well over half a second.
    const Json plane{{"kind", "originPlane"}, {"plane", "xy"}};
    engine.receive(Json{{"type", "sketch.solve"}, {"id", 2}, {"sketch", staircaseJson(500)}, {"plane", plane}}.dump(), {});
    // Wait until the compute thread has taken it.
    std::int64_t pingId = 100;
    for (;;) {
        const std::int64_t id = pingId++;
        engine.receive(Json{{"type", "ping"}, {"id", id}}.dump(), {});
        const Json pong = out.waitForReply(id, std::chrono::milliseconds(5000));
        if (pong["busyWith"] == 2) break;
        REQUIRE_MESSAGE(pingId < 5100, "sketch.solve never started");
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    // Building the system takes a few ms; 50 ms later the solver is inside its first diagnosis, so the cancel arrives in the
    // middle of a phase and takes effect at its end.
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    const auto cancelledAt = std::chrono::steady_clock::now();
    engine.receive(Json{{"type", "cancel"}, {"id", 3}, {"target", 2}}.dump(), {});
    const Json cancelResult = out.waitForReply(3, std::chrono::milliseconds(5000));
    CHECK(cancelResult["type"] == "cancelResult");
    CHECK(cancelResult["state"] == "running");

    // The solve stops at the next phase boundary instead of answering with a solved sketch.
    const Json answer = out.waitForReply(2, std::chrono::milliseconds(30000));
    const double stopMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - cancelledAt).count();
    CHECK(answer["type"] == "error");
    CHECK(answer["code"] == "cancelled");
    CHECK(answer["command"] == "sketch.solve");
    MESSAGE("sketch.solve stopped " << stopMs << " ms after the cancel");

    // The engine is idle again and solves the next sketch.
    engine.receive(Json{{"type", "ping"}, {"id", 9000}}.dump(), {});
    CHECK(out.waitForReply(9000, std::chrono::milliseconds(5000))["busyWith"].is_null());
    engine.receive(Json{{"type", "sketch.solve"}, {"id", 4}, {"sketch", staircaseJson(3)}, {"plane", plane}}.dump(), {});
    const Json small = out.waitForReply(4, std::chrono::milliseconds(10000));
    CHECK(small["type"] == "sketchSolveResult");
    CHECK(small["status"] == "solved");

    engine.receive(Json{{"type", "shutdown"}, {"id", 5}}.dump(), {});
    CHECK(out.waitForReply(5, std::chrono::milliseconds(5000))["type"] == "bye");
    compute.join();
}

#if defined(HALFCUBE_TEST_COMMANDS)
TEST_CASE("diagnostics.hang ignoreCancel: the cancel is accepted as running but never reaches the command, ping is still answered") {
    SharedOutput out;
    EngineOptions options;
    options.pingWhileBusy = true;
    options.cancelWhileBusy = true;
    Engine engine(out, options);
    engine.receive(Json{{"type", "hello"}, {"id", 1}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}}.dump(), {});
    REQUIRE(out.waitForReply(1, std::chrono::milliseconds(5000))["type"] == "helloResult");
    std::thread compute([&engine] {
        while (!engine.stopped()) engine.runNext(true);
    });

    engine.receive(Json{{"type", "diagnostics.hang"}, {"id", 2}, {"mode", "ignoreCancel"}, {"ms", 400}}.dump(), {});
    for (std::int64_t id = 100;; ++id) {
        engine.receive(Json{{"type", "ping"}, {"id", id}}.dump(), {});
        if (out.waitForReply(id, std::chrono::milliseconds(5000))["busyWith"] == 2) break;
        REQUIRE(id < 5100);
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
    engine.receive(Json{{"type", "cancel"}, {"id", 3}, {"target", 2}}.dump(), {});
    CHECK(out.waitForReply(3, std::chrono::milliseconds(5000))["state"] == "running");
    // Still busy and still answering pings after the cancel.
    engine.receive(Json{{"type", "ping"}, {"id", 9000}}.dump(), {});
    CHECK(out.waitForReply(9000, std::chrono::milliseconds(5000))["busyWith"] == 2);

    const Json answer = out.waitForReply(2, std::chrono::milliseconds(10000));
    CHECK(answer["type"] == "hangResult");
    CHECK(answer["mode"] == "ignoreCancel");
    CHECK(answer["ms"].get<double>() >= 400.0);

    engine.receive(Json{{"type", "shutdown"}, {"id", 4}}.dump(), {});
    CHECK(out.waitForReply(4, std::chrono::milliseconds(5000))["type"] == "bye");
    compute.join();
}
#endif
