#include "model/max_value.hpp"

#include "core/crash_note.hpp"
#include "features/feature.hpp"
#include "naming/resolve.hpp"

#include <BOPTools_AlgoTools3D.hxx>
#include <BRepAdaptor_Curve.hxx>
#include <BRepBndLib.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <IntTools_Context.hxx>
#include <TopoDS.hxx>
#include <gp_Pnt2d.hxx>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <set>

namespace hc::model {

namespace {

using Clock = std::chrono::steady_clock;
using Json = protocol::Json;

// Just under a right angle: a draft or a taper of 90 degrees turns a wall into its own plane, and no kind builds that.
constexpr double kAngleBound = 89.9;
// The trials of single places (MaxValueLimit.element) are at most this many builds.
constexpr std::size_t kMaxIsolate = 16;

// Problems that do not depend on the value: the step fails at every value, so there is nothing to search. taper_unsupported is none of them: a curved
// wall that cannot be built accurately enough at one angle can be at a smaller one.
bool independentOfValue(const std::string& code) {
    static const std::set<std::string> codes = {
        protocol::problem::kReferenceLost,       protocol::problem::kReferenceAmbiguous, protocol::problem::kReferenceUnsuitable,
        protocol::problem::kUpstreamFailed,      protocol::problem::kUpstreamSuppressed, protocol::problem::kBodyEnded,
        protocol::problem::kFaceNotFound,        protocol::problem::kStepCrashed,        protocol::problem::kUnsupportedFeature,
        protocol::problem::kMeshMissing,         protocol::problem::kProfileNotFound,    protocol::problem::kProfileOpen,
        protocol::problem::kFilletChainShared,   protocol::problem::kChamferChainShared, protocol::problem::kFilletEdgeUnsuitable,
        protocol::problem::kOffsetFaceTangent,   protocol::problem::kDraftUnsupported,
    };
    return codes.count(code) > 0;
}

// Why the search stopped early. The first reason wins and stays (the kernel's Interrupt latches the first true too).
enum class Stop { None, Cancel, Yield, Time };

struct Try {
    bool builds = false;
    bool stopped = false;
    std::optional<protocol::Problem> problem;
};

double valueOf(const std::map<std::string, double>* values, const char* name) {
    if (!values) return NAN;
    const auto it = values->find(name);
    return it == values->end() ? NAN : it->second;
}

} // namespace

Json* jsonAtPath(Json& root, const std::string& path, const char* what) {
    const auto bad = [&](const std::string& why) {
        return EngineError(protocol::err::kBadMessage, std::string("The field \"") + what + "\" (\"" + path + "\") " + why);
    };
    if (path.empty()) throw bad("is empty; it names a field of the step, e.g. \"sets[0].radius\".");
    Json* at = &root;
    std::size_t i = 0;
    while (i < path.size()) {
        // A name up to the next '.' or '['.
        std::size_t end = i;
        while (end < path.size() && path[end] != '.' && path[end] != '[') ++end;
        if (end == i) throw bad("is not a path of field names and indexes, e.g. \"sets[0].radius\".");
        const std::string name = path.substr(i, end - i);
        if (!at->is_object()) return nullptr;
        const auto field = at->find(name);
        if (field == at->end()) return nullptr;
        at = &*field;
        i = end;
        // Indexes after it: [0][2] ...
        while (i < path.size() && path[i] == '[') {
            const std::size_t close = path.find(']', i);
            if (close == std::string::npos || close == i + 1) throw bad("has a '[' without an index and ']'.");
            std::size_t index = 0;
            for (std::size_t k = i + 1; k < close; ++k) {
                if (path[k] < '0' || path[k] > '9') throw bad("has an index that is no whole number.");
                index = index * 10 + static_cast<std::size_t>(path[k] - '0');
                if (index > 1'000'000) throw bad("has an index that is too large.");
            }
            if (!at->is_array() || index >= at->size()) return nullptr;
            at = &(*at)[index];
            i = close + 1;
        }
        if (i < path.size()) {
            if (path[i] != '.' || i + 1 == path.size()) throw bad("is not a path of field names and indexes, e.g. \"sets[0].radius\".");
            ++i;
        }
    }
    return at;
}

protocol::MaxValueResult maxValue(Model& model, const protocol::ModelMaxValueCommand& command, const Json& stepJson, const CancelCheck& cancelled,
                                  const CancelCheck& yield) {
    const auto t0 = Clock::now();
    const auto deadline = t0 + std::chrono::milliseconds(command.timeLimitMs);
    protocol::MaxValueResult r;
    r.step = command.step;
    r.field = command.field;
    r.direction = command.direction;
    const double sign = command.direction == "down" ? -1.0 : 1.0;
    const double tolerance = command.tolerance;

    // The quantity at the path, checked once on a copy.
    Json probeJson = stepJson;
    const Json* quantity = jsonAtPath(probeJson, command.field, "field");
    if (!quantity || !quantity->is_object() || !quantity->contains("value") || !(*quantity)["value"].is_number() || !quantity->contains("unit") ||
        !(*quantity)["unit"].is_string())
        throw EngineError(protocol::err::kBadMessage, "The field \"field\" (\"" + command.field + "\") names no quantity (an object with value and unit) of step " + command.step + ".");
    const bool angle = (*quantity)["unit"].get<std::string>() == "deg";
    if (command.isolate) {
        const Json* list = jsonAtPath(probeJson, *command.isolate, "isolate");
        if (!list || !list->is_array())
            throw EngineError(protocol::err::kBadMessage, "The field \"isolate\" (\"" + *command.isolate + "\") names no list of step " + command.step + ".");
    }

    // The kernel may call the check from its worker threads while this one reads the reason: atomic, and the first reason wins.
    std::atomic<Stop> stop{Stop::None};
    const auto stopFor = [&stop](Stop reason) {
        Stop none = Stop::None;
        stop.compare_exchange_strong(none, reason);
    };
    const CancelCheck check = [&] {
        if (stop.load() != Stop::None) return true;
        if (cancelled && cancelled()) stopFor(Stop::Cancel);
        else if (yield && yield()) stopFor(Stop::Yield);
        else if (Clock::now() >= deadline) stopFor(Stop::Time);
        return stop.load() != Stop::None;
    };

    std::int64_t tries = 0;
    bool walked = false;
    try {
        walked = model.probe(command.document, displayAccuracyOf(command.displayAccuracy), command.step, check,
                             [&](const protocol::Feature&, std::size_t index, const features::FeatureKind& kind, const features::StepContext& ctx) {
            const std::string path = "document.timeline[" + std::to_string(index) + "]";

            // One build of the step with the magnitude m, and the isolate list cut down to its entry `only` when given.
            const auto build = [&](double m, std::optional<std::size_t> only) -> Try {
                Try out;
                if (check()) {
                    out.stopped = true;
                    return out;
                }
                Json j = stepJson;
                (*jsonAtPath(j, command.field, "field"))["value"] = sign * m;
                if (only) {
                    Json& list = *jsonAtPath(j, *command.isolate, "isolate");
                    Json one = Json::array();
                    one.push_back(list[*only]);
                    list = std::move(one);
                }
                ++tries;
                try {
                    protocol::Feature f;
                    protocol::read(j, f, protocol::cmd::kModelMaxValue, path);
                    // The note the crash handler writes when trying this step ends the engine (core/crash_note.hpp).
                    const crash_note::Scope note(features::idOf(f), "trying a value of it");
                    features::StepKey key = kind.key(f, ctx);
                    features::StepOutcome built = kind.build(f, ctx, key.resolved.get());
                    // A kernel call stopped by the check looks like an ordinary failure: never taken as one.
                    if (check()) {
                        out.stopped = true;
                        return out;
                    }
                    out.builds = built.status.state != "error";
                    out.problem = built.status.problem;
                } catch (const EngineError& e) {
                    if (e.code() == std::string(protocol::err::kCancelled) || check()) {
                        out.stopped = true;
                        return out;
                    }
                    // A value the step refuses outright (beyond the model extent, a check of its own) fails like any other.
                    out.builds = false;
                } catch (const protocol::FieldError&) {
                    out.builds = false;
                }
                return out;
            };

            // The upper end: just under a right angle, or the diagonal of every body the step can read.
            double bound = kAngleBound;
            if (!angle) {
                Bnd_Box box;
                for (const auto& c : command.document.components)
                    for (const auto& b : c.bodies)
                        if (const auto state = ctx.body(b.id)) BRepBndLib::Add(state->shape.shape, box);
                bound = box.IsVoid() ? 1000.0 : std::sqrt(box.SquareExtent());
                bound = std::clamp(bound, 1.0, static_cast<double>(protocol::kMaxModelExtentMm));
            }
            double lo = std::clamp(command.knownValid.value_or(0.0), 0.0, bound);
            std::optional<double> hi;
            if (command.knownInvalid && *command.knownInvalid > lo) hi = std::min(*command.knownInvalid, bound);
            std::optional<protocol::Problem> failure;  // what the step reported at hi
            std::optional<double> jump;                // a value a failing try named as the next one to try

            const auto failedAt = [&](double m, const Try& t) {
                hi = m;
                failure = t.problem;
                if (!t.problem) return;
                const auto* values = t.problem->values ? &*t.problem->values : nullptr;
                if (t.problem->code == protocol::problem::kOffsetFaceThrough) {
                    // The largest distance the step checks as safe in this direction: the next value to try.
                    const double allowed = valueOf(values, "allowed");
                    if (std::isfinite(allowed) && allowed > lo && allowed < m) {
                        jump = allowed;
                        // Every distance beyond it is refused by that same check before any kernel call: just above it fails.
                        hi = std::min(m, allowed + tolerance / 2.0);
                    }
                } else if (t.problem->code == protocol::problem::kShellTooThick) {
                    // The wall must stay thinner than the tightest curvature: that radius fails too.
                    const double radius = valueOf(values, "radius");
                    if (std::isfinite(radius) && radius > lo && radius < m) {
                        hi = radius;
                        bound = std::min(bound, radius);
                    }
                }
            };

            bool unbounded = lo >= bound;
            bool none = false;
            std::int64_t searched = 0;
            while (!unbounded && searched < command.maxTries) {
                if (hi && *hi - lo <= tolerance) break;
                // Without a failing value yet the top is tried first: when it builds, there is no limit below it.
                double m = jump ? *jump : hi ? (lo + *hi) / 2.0 : bound;
                jump.reset();
                const Try t = build(m, std::nullopt);
                ++searched;
                if (t.stopped) break;
                if (t.builds) {
                    lo = m;
                    if (!hi && m >= bound) unbounded = true;
                    continue;
                }
                if (t.problem && independentOfValue(t.problem->code)) {
                    failure = t.problem;
                    none = true;
                    break;
                }
                failedAt(m, t);
            }

            r.bound = bound;
            r.valid = lo;
            if (hi) r.invalid = *hi;
            if (stop == Stop::Cancel) throw EngineError(protocol::err::kCancelled, "Command \"model.maxValue\" was cancelled.");
            if (unbounded) r.state = "unbounded";
            else if (none) r.state = "none";
            else if (stop == Stop::Yield) r.state = "interrupted";
            else if (stop == Stop::Time) r.state = "timeLimit";
            else if (hi && *hi - lo <= tolerance) r.state = lo > 0.0 ? "found" : "none";
            else r.state = "timeLimit";  // the tries ran out first

            // What fails at hi, and where: only for a finished search (an interrupted one finds it when it goes on).
            if (r.state != "found" && r.state != "none") return;
            if (!failure && hi && !none) {
                const Try t = build(*hi, std::nullopt);
                if (t.stopped) return;
                failure = t.problem;
            }
            if (!failure) return;
            protocol::MaxValueLimit limit;
            limit.problem = failure->code;

            // The place: the entry of the isolate list that fails alone at hi, else a face or edge the problem names.
            const auto placeOf = [&](const std::string& body, const std::string& name, bool edge) -> bool {
                const auto state = ctx.body(body);
                if (!state) return false;
                const naming::NameIndex names(edge ? state->shape.edges : state->shape.faces);
                const Named* part = names.resolve(name, naming::RefUse::Single).part();
                if (!part) {
                    // A set reference of an edge that became pieces: the first piece stands for it.
                    const auto set = names.resolve(name, naming::RefUse::Set);
                    if (!set.found() || set.parts.empty()) return false;
                    part = set.parts.front();
                }
                limit.body = body;
                limit.kind = edge ? "edge" : "face";
                limit.name = part->name;
                protocol::Vec3 p;
                if (edge) {
                    const TopoDS_Edge& e = TopoDS::Edge(part->shape);
                    if (BRep_Tool::Degenerated(e)) return true;
                    const BRepAdaptor_Curve curve(e);
                    const gp_Pnt mid = curve.Value((curve.FirstParameter() + curve.LastParameter()) / 2.0);
                    p = {mid.X(), mid.Y(), mid.Z()};
                } else {
                    gp_Pnt inside;
                    gp_Pnt2d uv;
                    const occ::handle<IntTools_Context> context = new IntTools_Context();
                    if (BOPTools_AlgoTools3D::PointInFace(TopoDS::Face(part->shape), inside, uv, context) != 0) return true;
                    p = {inside.X(), inside.Y(), inside.Z()};
                }
                limit.point = p;
                return true;
            };
            const auto placeOfEntry = [&](const Json& entry) {
                if (!entry.is_object() || !entry.contains("body") || !entry["body"].is_string()) return false;
                const std::string body = entry["body"].get<std::string>();
                if (entry.contains("edge") && entry["edge"].is_string()) return placeOf(body, entry["edge"].get<std::string>(), true);
                if (entry.contains("face") && entry["face"].is_string()) return placeOf(body, entry["face"].get<std::string>(), false);
                return false;
            };
            bool placed = false;
            if (command.isolate && hi && !none) {
                Json copy = stepJson;
                const Json& list = *jsonAtPath(copy, *command.isolate, "isolate");
                const std::size_t n = std::min(list.size(), kMaxIsolate);
                for (std::size_t k = 0; k < n && !placed; ++k) {
                    // One entry is the place without a try.
                    if (list.size() > 1) {
                        const Try t = build(*hi, k);
                        if (t.stopped) break;
                        if (t.builds) continue;
                    }
                    // The entry is the place; its name and point are added when it resolves on the body before the step.
                    limit.element = static_cast<std::int64_t>(k);
                    placeOfEntry(list[k]);
                    placed = true;
                }
            }
            if (!placed && failure->refs) {
                // A name of a face or edge of a body the step reads (shell_too_thick names the face with the tightest curvature).
                std::vector<std::string> bodies;
                for (const auto& c : command.document.components)
                    for (const auto& b : c.bodies)
                        if (ctx.body(b.id)) bodies.push_back(b.id);
                for (const std::string& ref : *failure->refs) {
                    for (const std::string& body : bodies)
                        if ((placed = placeOf(body, ref, false) || placeOf(body, ref, true))) break;
                    if (placed) break;
                }
            }
            if (stop == Stop::Cancel) throw EngineError(protocol::err::kCancelled, "Command \"model.maxValue\" was cancelled.");
            r.limit = std::move(limit);
        });
    } catch (const EngineError& e) {
        // Stopped while the steps before were looked up: nothing is known yet.
        if (e.code() != std::string(protocol::err::kCancelled) || (stop != Stop::Yield && stop != Stop::Time)) throw;
        r.state = stop == Stop::Yield ? "interrupted" : "timeLimit";
        r.valid = command.knownValid.value_or(0.0);
        if (command.knownInvalid) r.invalid = *command.knownInvalid;
        walked = true;
    }
    if (!walked) {
        // A step before is not in the cache: nothing was tried.
        r.state = "none";
        r.valid = 0.0;
        r.bound = 0.0;
    }
    r.tries = tries;
    r.timeMs = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    return r;
}

} // namespace hc::model
