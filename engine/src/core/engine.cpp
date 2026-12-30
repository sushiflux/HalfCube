#include "core/engine.hpp"

#include "assembly/solve.hpp"
#include "core/errors.hpp"
#include "core/thread_priority.hpp"
#include "diagnostics/test_commands.hpp"
#include "exchange/cad_import.hpp"
#include "exchange/fault_guard.hpp"
#include "export/export.hpp"
#include "file/project_file.hpp"
#include "generated/branding.hpp"
#include "drawing/commands.hpp"
#include "inspect/commands.hpp"
#include "kernel/kernel_selftest.hpp"
#include "model/max_value.hpp"
#include "model/model.hpp"
#include "model/payload.hpp"
#include "halfcube/build_info.hpp"
#include "sketch/sketch_solver.hpp"
#include "sketch/solver_selftest.hpp"
#include "sketch_ops/sketch_ops.hpp"

#include <Standard_Version.hxx>

#include <charconv>
#include <cstdio>
#include <optional>
#include <span>

#ifndef HC_BUILD_TYPE
#define HC_BUILD_TYPE "unknown"
#endif

namespace hc {

namespace err = protocol::err;
namespace cmd = protocol::cmd;

namespace {

const protocol::CommandInfo* findCommand(const std::string& type) {
    for (const auto& c : protocol::kCommands)
        if (type == c.type) return &c;
    return nullptr;
}

std::string knownCommandList() {
    std::string s;
    for (const auto& c : protocol::kCommands) {
        if (c.testOnly && !build::kTestCommands) continue;
        s += (s.empty() ? "" : ", ") + std::string(c.type);
    }
    return s;
}

// Parses the fields of a queued command once at arrival, so a malformed command is refused at once instead of
// waiting in the queue. Throws protocol::FieldError.
template <class Command>
void validateAs(const Json& msg) {
    Command c;
    protocol::parse(msg, c);
}

// A malformed field inside the document or sketch is a bad_document (the message names the path); everything else
// in a command is a bad_message.
const char* fieldErrorCode(const std::string& type, const protocol::FieldError& e) {
    const std::string& path = e.path();
    const auto under = [&](std::string_view root) {
        return path.compare(0, root.size(), root) == 0 && (path.size() == root.size() || path[root.size()] == '.' || path[root.size()] == '[');
    };
    if ((type == cmd::kModelSync || type == cmd::kModelMaxValue) && under("document")) return err::kBadDocument;
    if (type == cmd::kSketchSolve && under("sketch")) return err::kBadDocument;
    if (type == cmd::kSketchCurveOps && under("sketch")) return err::kBadDocument;
    return err::kBadMessage;
}

// A document from a newer version of the program is refused before its fields are read, so the user learns the real reason
// instead of a field error about something this engine does not know yet.
void checkDocumentFormat(const std::string& type, const Json& msg) {
    if (type != cmd::kModelSync && type != cmd::kModelMaxValue) return;
    const Json* doc = protocol::findField(msg, "document");
    if (!doc || !doc->is_object()) return;
    const Json* format = protocol::findField(*doc, "format");
    if (!format || !format->is_number_integer()) return;
    const auto value = format->get<std::int64_t>();
    if (value > static_cast<std::int64_t>(protocol::kDocumentFormat))
        throw EngineError(err::kUnsupportedDocument,
                          "The document has format version " + std::to_string(value) + ", this engine reads up to version " +
                              std::to_string(protocol::kDocumentFormat) + ". It was saved by a newer " + std::string(branding::kName) + "; update " + std::string(branding::kName) + " to open it.");
}

// The bytes a BufferRef of a payload command names. Checked here and not at arrival, so the message can name the field.
std::span<const std::uint8_t> payloadPart(const std::vector<std::uint8_t>& payload, const protocol::BufferRef& ref, const std::string& type,
                                          const char* field) {
    if (ref.offset % protocol::kPayloadAlignment != 0)
        throw EngineError(err::kBadMessage, "Command \"" + type + "\": field \"" + field + "\" starts at offset " + std::to_string(ref.offset) +
                                                ", which is not a multiple of " + std::to_string(protocol::kPayloadAlignment) + ".");
    const auto size = static_cast<std::uint64_t>(payload.size());
    if (static_cast<std::uint64_t>(ref.offset) > size || static_cast<std::uint64_t>(ref.byteLength) > size - static_cast<std::uint64_t>(ref.offset))
        throw EngineError(err::kBadMessage, "Command \"" + type + "\": field \"" + field + "\" names bytes " + std::to_string(ref.offset) + " to " +
                                                std::to_string(ref.offset + ref.byteLength) + ", past the end of the " + std::to_string(payload.size()) +
                                                "-byte payload.");
    return std::span<const std::uint8_t>(payload).subspan(static_cast<std::size_t>(ref.offset), static_cast<std::size_t>(ref.byteLength));
}

// The id of a header that is not valid JSON, so that whoever sent it does not wait for an answer for ever: the application writes the id last, so it stands
// before the last brace. Nothing when it does not.
std::optional<std::int64_t> idAtEnd(std::string_view header) {
    constexpr std::string_view kField = "\"id\":";
    const std::size_t last = header.find_last_not_of(" \t\r\n");
    if (last == std::string_view::npos || header[last] != '}') return std::nullopt;
    std::size_t from = last;
    while (from > 0 && header[from - 1] >= '0' && header[from - 1] <= '9') --from;
    std::int64_t id = 0;
    const auto read = std::from_chars(header.data() + from, header.data() + last, id);
    if (read.ec != std::errc() || read.ptr != header.data() + last || id < 1 || id > protocol::kMaxRequestId) return std::nullopt;
    if (from < kField.size() || header.substr(from - kField.size(), kField.size()) != kField) return std::nullopt;
    return id;
}

std::string compilerText() {
    return build::kCompiler;
}

std::string jsonLibraryVersion() {
    return std::to_string(NLOHMANN_JSON_VERSION_MAJOR) + "." + std::to_string(NLOHMANN_JSON_VERSION_MINOR) + "." +
           std::to_string(NLOHMANN_JSON_VERSION_PATCH);
}

} // namespace

Engine::Engine(Output& out, EngineOptions options) : out_(out), opt_(std::move(options)) {}

void Engine::sendJson(const Json& j, const std::vector<std::uint8_t>* payload) {
    const std::string header = j.dump(-1, ' ', false, Json::error_handler_t::replace);
    const auto check = [&](const char* part, const char* what, std::size_t bytes, std::size_t allowed) {
        if (bytes <= allowed) return;
        const auto type = j.find("type");
        throw EngineError(err::kAnswerTooLarge, "The answer \"" + (type != j.end() && type->is_string() ? type->get<std::string>() : std::string("?")) + "\" has " +
                                                    std::to_string(bytes) + " bytes of " + what + "; one message may carry at most " + std::to_string(allowed) +
                                                    " bytes. The command was carried out, its answer was not sent.")
            .withAnswer({part, static_cast<double>(bytes), static_cast<double>(allowed)});
    };
    check("header", "text", header.size(), opt_.maxAnswerHeaderBytes);
    check("payload", "binary data", payload ? payload->size() : 0, opt_.maxAnswerPayloadBytes);
    out_.send(header, payload && !payload->empty() ? payload : nullptr);
}

// An error always gets through: one whose own text is too long (it can quote names of the document) is cut, never refused again.
void Engine::sendErrorMessage(protocol::ErrorMessage m, std::optional<std::int64_t> replyTo) {
    constexpr std::size_t kLongestText = 256 * 1024;
    const auto cut = [](std::string& text) {
        if (text.size() <= kLongestText) return;
        std::size_t end = kLongestText;
        while (end > 0 && (static_cast<unsigned char>(text[end]) & 0xC0) == 0x80) --end;  // not inside a UTF-8 character
        text.resize(end);
        text += " [...]";
    };
    cut(m.message);
    if (m.detail) cut(*m.detail);
    sendJson(protocol::messageJson(m, replyTo));
}

void Engine::sendError(std::optional<std::int64_t> replyTo, const char* code, const std::string& message,
                       const std::string& detail, const std::string& command) {
    protocol::ErrorMessage e;
    e.code = code;
    e.message = message;
    if (!detail.empty()) e.detail = detail;
    if (!command.empty()) e.command = command;
    sendErrorMessage(std::move(e), replyTo);
}

void Engine::sendEngineError(std::optional<std::int64_t> replyTo, const EngineError& e, const std::string& command) {
    protocol::ErrorMessage m;
    m.code = e.code();
    m.message = e.what();
    if (!e.detail().empty()) m.detail = e.detail();
    if (!command.empty()) m.command = command;
    if (e.limit()) {
        protocol::LimitDetail l;
        l.what = e.limit()->what;
        l.actual = e.limit()->actual;
        l.allowed = e.limit()->allowed;
        l.pattern = e.limit()->pattern;
        l.perPlace = e.limit()->perPlace;
        l.maxPlaces = e.limit()->maxPlaces;
        m.limit = l;
    }
    if (e.answer()) {
        protocol::AnswerSize a;
        a.part = e.answer()->part;
        a.bytes = e.answer()->bytes;
        a.allowed = e.answer()->allowed;
        m.answer = a;
    }
    if (e.fileFormat()) m.fileFormat = *e.fileFormat();
    if (e.reason()) m.reason = *e.reason();
    sendErrorMessage(std::move(m), replyTo);
}

void Engine::receive(std::string_view header, std::vector<std::uint8_t> payload) {
    if (stop_) return;
    Json msg;
    try {
        msg = Json::parse(header);
    } catch (const Json::exception& e) {
        sendError(idAtEnd(header), err::kBadMessage, "The engine received a message header that is not valid JSON.", e.what());
        return;
    }
    if (!msg.is_object()) {
        sendError(std::nullopt, err::kBadMessage, "The engine received a message header that is not a JSON object.");
        return;
    }
    std::int64_t id = 0;
    try {
        const Json* idField = protocol::findField(msg, "id");
        if (!idField) throw protocol::FieldError("The message field \"id\" is missing.");
        id = protocol::readInteger(*idField, {}, "id", 1, protocol::kMaxRequestId);
    } catch (const protocol::FieldError& e) {
        sendError(std::nullopt, err::kBadMessage, e.what());
        return;
    }
    const Json* typeField = protocol::findField(msg, "type");
    if (!typeField || !typeField->is_string()) {
        sendError(id, err::kBadMessage, "The message field \"type\" is missing or not a string.");
        return;
    }
    const std::string type = typeField->get<std::string>();
    const protocol::CommandInfo* info = findCommand(type);
    if (!info) {
        sendError(id, err::kUnknownCommand, "Unknown command \"" + type + "\". This engine knows: " + knownCommandList() + ".", {}, type);
        return;
    }
    if (!info->payloadIn && !payload.empty()) {
        sendError(id, err::kBadMessage,
                  "Command \"" + type + "\" takes no binary payload, but " + std::to_string(payload.size()) + " bytes arrived.", {}, type);
        return;
    }
    if (info->payloadIn && payload.empty()) {
        sendError(id, err::kBadMessage, "Command \"" + type + "\" needs a binary payload, but none arrived.", {}, type);
        return;
    }
    if (type == cmd::kHello) {
        handleHello(id, msg);
        return;
    }
    if (!hello_) {
        sendError(id, err::kNotInitialized, "Command \"" + type + "\" arrived before the hello handshake; send \"hello\" first.", {}, type);
        return;
    }
    if (info->testOnly && !build::kTestCommands) {
        sendError(id, err::kTestCommandsDisabled,
                  "Command \"" + type + "\" is a test command; this engine was built without test commands "
                  "(CMake option HALFCUBE_TEST_COMMANDS=ON enables them).", {}, type);
        return;
    }
    try {
        if (type == cmd::kPing) {
            validateAs<protocol::PingCommand>(msg);
            protocol::Pong pong;
            {
                std::lock_guard<std::mutex> lk(m_);
                if (runningId_) pong.busyWith = runningId_;
                pong.queued = static_cast<std::int64_t>(queue_.size());
            }
            reply(id, pong);
            return;
        }
        if (type == cmd::kCancel) {
            handleCancel(id, msg);
            return;
        }
        checkDocumentFormat(type, msg);
        protocol::validateCommand(type, msg);
    } catch (const protocol::FieldError& e) {
        sendError(id, fieldErrorCode(type, e), e.what(), {}, type);
        return;
    } catch (const EngineError& e) {
        sendEngineError(id, e, type);
        return;
    }
    {
        std::lock_guard<std::mutex> lk(m_);
        queue_.push_back(Pending{id, type, std::move(msg), false, std::move(payload)});
        queued_ = queue_.size();
    }
    cv_.notify_one();
}

void Engine::handleHello(std::int64_t id, const Json& msg) {
    protocol::HelloCommand c;
    try {
        protocol::parse(msg, c);
    } catch (const protocol::FieldError& e) {
        sendError(id, err::kBadMessage, e.what(), {}, cmd::kHello);
        return;
    }
    if (c.protocol != protocol::kVersion) {
        sendError(id, err::kProtocolMismatch,
                  "The engine speaks protocol version " + std::to_string(protocol::kVersion) + ", the client \"" + c.client +
                      "\" asked for version " + std::to_string(c.protocol) +
                      ". User interface and engine come from different builds; reinstall " + std::string(branding::kName) + ".",
                  {}, cmd::kHello);
        return;
    }
    // The version number is the same in unrelated builds; the protocol id says that both sides mean the same messages.
    if (!c.protocolId || *c.protocolId != protocol::kProtocolId) {
        sendError(id, err::kProtocolMismatch,
                  "The engine speaks protocol \"" + std::string(protocol::kProtocolId) + "\" (version " + std::to_string(protocol::kVersion) +
                      "), the client \"" + c.client + "\" named protocol " +
                      (c.protocolId ? "\"" + *c.protocolId + "\"" : std::string("nothing (no protocolId in hello)")) + " (version " +
                      std::to_string(c.protocol) + "). User interface and engine come from different builds; reinstall " + std::string(branding::kName) + ".",
                  {}, cmd::kHello);
        return;
    }
    protocol::HelloResult r;
    r.protocol = protocol::kVersion;
    r.protocolId = std::string(protocol::kProtocolId);
    r.engine.version = build::kVersion;
    r.engine.versionFull = build::kVersionFull;
    r.engine.buildType = HC_BUILD_TYPE;
    r.engine.platform = build::kPlatform;
    r.engine.os = build::kOs;
    r.engine.compiler = compilerText();
    r.engine.testCommands = build::kTestCommands;
    r.components.occt = OCC_VERSION_COMPLETE;
    r.components.planegcs.source = build::kPlanegcsSource;
    r.components.planegcs.commit = build::kPlanegcsCommit;
    r.components.eigen = sketch::eigenVersion();
    r.components.boost = sketch::boostVersion();
    r.components.nlohmannJson = jsonLibraryVersion();
    r.capabilities.pingWhileBusy = opt_.pingWhileBusy;
    r.capabilities.cancelWhileBusy = opt_.cancelWhileBusy;
    r.limits.maxHeaderBytes = protocol::kMaxHeaderBytes;
    r.limits.maxPayloadBytes = protocol::kMaxPayloadBytes;
    r.limits.payloadAlignment = protocol::kPayloadAlignment;
    r.limits.maxRequestId = protocol::kMaxRequestId;
    r.documentFormat = protocol::kDocumentFormat;
    hello_ = true;
    reply(id, r);
}

void Engine::handleCancel(std::int64_t id, const Json& msg) {
    protocol::CancelCommand c;
    protocol::parse(msg, c);
    protocol::CancelResult r;
    r.target = c.target;
    r.state = "notFound";
    {
        std::lock_guard<std::mutex> lk(m_);
        for (auto& q : queue_) {
            if (q.id == c.target && !q.cancelledWhileQueued) {
                q.cancelledWhileQueued = true;
                r.state = "queued";
            }
        }
        if (runningId_ == c.target) {
            const auto now = std::chrono::steady_clock::now();
            // The first cancel counts; a repeated one does not move the time the stop is measured from.
            if (cancelTarget_ != c.target) cancelledAt_ = now;
            cancelTarget_ = c.target;
            r.state = "running";
            // Diagnostic line for the problem report: a command that does not stop after this line hangs in work that cannot
            // be interrupted (one solver phase or one kernel operation), and the desktop supervisor ends the engine.
            std::fprintf(stderr, "halfcube-engine: cancel requested for command \"%s\" (id %lld), running for %.0f ms\n",
                         runningType_.c_str(), static_cast<long long>(c.target),
                         std::chrono::duration<double, std::milli>(now - runningSince_).count());
            std::fflush(stderr);
        }
    }
    reply(id, r);
}

bool Engine::isCancelled(std::int64_t id) const {
    return stop_ || cancelTarget_.load() == id;
}

void Engine::requestStop() {
    stop_ = true;
    {
        std::lock_guard<std::mutex> lk(m_);
        queue_.clear();
        queued_ = 0;
    }
    cv_.notify_all();
}

std::string Engine::unfinishedWork() {
    std::lock_guard<std::mutex> lk(m_);
    std::string work;
    if (runningId_ && runningType_ == cmd::kShutdown) return work;
    for (const Pending& q : queue_)
        if (q.type == cmd::kShutdown) return work;
    if (runningId_) {
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - runningSince_).count();
        work = "command \"" + runningType_ + "\" (id " + std::to_string(runningId_) + ") running for " + std::to_string(static_cast<long long>(ms)) + " ms";
    }
    if (!queue_.empty()) work += (work.empty() ? "" : ", ") + std::to_string(queue_.size()) + " waiting";
    return work;
}

bool Engine::runNext(bool wait) {
    Pending p;
    {
        std::unique_lock<std::mutex> lk(m_);
        if (wait) cv_.wait(lk, [&] { return stop_.load() || !queue_.empty(); });
        if (stop_ || queue_.empty()) return false;
        p = std::move(queue_.front());
        queue_.pop_front();
        queued_ = queue_.size();
        runningId_ = p.id;
        runningType_ = p.type;
        runningSince_ = std::chrono::steady_clock::now();
    }
    try {
        execute(p);
    } catch (const EngineError& e) {
        sendEngineError(p.id, e, p.type);
    } catch (const protocol::FieldError& e) {
        sendError(p.id, fieldErrorCode(p.type, e), e.what(), {}, p.type);
    } catch (...) {
        const std::string detail = describeCurrentException();
        std::fprintf(stderr, "halfcube-engine: command \"%s\" (id %lld) failed: %s\n", p.type.c_str(),
                     static_cast<long long>(p.id), detail.c_str());
        std::fflush(stderr);
        sendError(p.id, err::kInternal,
                  "Command \"" + p.type + "\" failed inside the engine because of an unexpected error. The engine keeps "
                  "running; the technical details name the cause.",
                  detail, p.type);
    }
    if (exchange::kernelFaulted()) {
        // A reader of the kernel faulted on a file (exchange/fault_guard.hpp); its answer is sent, the memory is no longer trusted.
        std::fprintf(stderr, "halfcube-engine: a reader of the kernel faulted on the file of command \"%s\" (id %lld); the engine ends so it can be started anew\n",
                     p.type.c_str(), static_cast<long long>(p.id));
        std::fflush(stderr);
        requestStop();
    }
    {
        std::lock_guard<std::mutex> lk(m_);
        runningId_ = 0;
        if (cancelTarget_ == p.id) {
            // How long the command needed to stop: the measure of how quickly a cancel takes effect.
            std::fprintf(stderr, "halfcube-engine: command \"%s\" (id %lld) ended %.0f ms after its cancel\n", p.type.c_str(),
                         static_cast<long long>(p.id), std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - cancelledAt_).count());
            std::fflush(stderr);
            cancelTarget_ = 0;
        }
    }
    return true;
}

void Engine::execute(const Pending& p) {
    if (p.cancelledWhileQueued)
        throw EngineError(err::kCancelled, "Command \"" + p.type + "\" (id " + std::to_string(p.id) + ") was cancelled before it started.");
    const std::int64_t id = p.id;
    const CancelCheck cancelled = [this, id] { return isCancelled(id); };
    // Work that is done quickly answers with one message; only a command that takes a while says how far it is.
    const ProgressSink progress = [this, id, since = std::chrono::steady_clock::now()](const char* phase, std::int64_t done, std::int64_t total) {
        if (std::chrono::steady_clock::now() - since < std::chrono::milliseconds(protocol::kProgressAfterMs)) return;
        protocol::Progress m;
        m.phase = phase;
        m.done = done;
        m.total = total;
        reply(id, m);
    };

    if (p.type == cmd::kShutdown) {
        reply(id, protocol::Bye{});
        stop_ = true;
        cv_.notify_all();
        return;
    }
    if (p.type == cmd::kDiagnosticsKernelSelftest) {
        reply(id, kernel::runSelftest(cancelled));
        return;
    }
    if (p.type == cmd::kDiagnosticsSolverSelftest) {
        reply(id, sketch::runSelftest(cancelled));
        return;
    }
    if (p.type == cmd::kSketchSolve) {
        protocol::SketchSolveCommand c;
        protocol::parse(p.msg, c);
        const auto answer = model::solveSketch(c, cancelled);
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kSketchCurveOps) {
        protocol::SketchCurveOpsCommand c;
        protocol::parse(p.msg, c);
        reply(id, sketch_ops::run(c, cancelled));
        return;
    }
    if (p.type == cmd::kModelSync) {
        protocol::ModelSyncCommand c;
        protocol::parse(p.msg, c);
        if (c.revision <= lastRevision_)
            throw EngineError(err::kStaleRevision, "model.sync revision " + std::to_string(c.revision) + " is not newer than revision " +
                                                       std::to_string(lastRevision_) + ", which this engine already accepted; the document was not rebuilt.");
        lastRevision_ = c.revision;
        const auto answer = model_.sync(c, cancelled, progress);
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kModelMaxValue) {
        protocol::ModelMaxValueCommand c;
        protocol::parse(p.msg, c);
        // The raw step, so the search can set its value at any path (parse has checked the document already).
        const Json* step = nullptr;
        for (const Json& s : p.msg["document"]["timeline"])
            if (const Json* sid = protocol::findField(s, "id"); sid && sid->is_string() && sid->get<std::string>() == c.step) step = &s;
        if (!step) throw EngineError(err::kBadMessage, "The document has no step \"" + c.step + "\" in its timeline.");
        // Nobody waits for the search: it runs below the normal priority and gives way to every command that comes after it.
        const LowerPriority lower;
        const CancelCheck newer = [this] { return queued_.load() > 0; };
        reply(id, model::maxValue(model_, c, *step, cancelled, newer));
        return;
    }
    if (p.type == cmd::kAnalysisSurfaceCurvature) {
        protocol::AnalysisSurfaceCurvatureCommand c;
        protocol::parse(p.msg, c);
        const auto answer = model_.surfaceCurvature(c, cancelled);
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kAnalysisEdgeComb) {
        protocol::AnalysisEdgeCombCommand c;
        protocol::parse(p.msg, c);
        const auto answer = model_.edgeComb(c, cancelled);
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kAssemblySolve) {
        protocol::AssemblySolveCommand c;
        protocol::parse(p.msg, c);
        reply(id, assembly::solve(c, cancelled));
        return;
    }
    if (p.type == cmd::kInspectMeasure) {
        protocol::InspectMeasureCommand c;
        protocol::parse(p.msg, c);
        const auto answer = inspect::measure(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kInspectSectionProperties) {
        protocol::InspectSectionPropertiesCommand c;
        protocol::parse(p.msg, c);
        const auto answer = inspect::sectionProperties(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kInspectInterference) {
        protocol::InspectInterferenceCommand c;
        protocol::parse(p.msg, c);
        const auto answer = inspect::interference(c, model_.inspectContext(p.type, cancelled, progress));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kDrawingViews) {
        protocol::DrawingViewsCommand c;
        protocol::parse(p.msg, c);
        const auto answer = drawing::views(c, model_.inspectContext(p.type, cancelled, progress));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kDrawingAnchors) {
        protocol::DrawingAnchorsCommand c;
        protocol::parse(p.msg, c);
        const auto answer = drawing::anchors(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kDrawingFacts) {
        protocol::DrawingFactsCommand c;
        protocol::parse(p.msg, c);
        const auto answer = drawing::facts(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kDrawingSection) {
        protocol::DrawingSectionCommand c;
        protocol::parse(p.msg, c);
        const auto answer = drawing::section(c, model_.inspectContext(p.type, cancelled, progress));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kDrawingParts) {
        protocol::DrawingPartsCommand c;
        protocol::parse(p.msg, c);
        const auto answer = drawing::parts(c, model_.inspectContext(p.type, cancelled, progress));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kDrawingSpots) {
        protocol::DrawingSpotsCommand c;
        protocol::parse(p.msg, c);
        const auto answer = drawing::spots(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kDrawingThickness) {
        protocol::DrawingThicknessCommand c;
        protocol::parse(p.msg, c);
        const auto answer = drawing::thickness(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kInspectMinRadius) {
        protocol::InspectMinRadiusCommand c;
        protocol::parse(p.msg, c);
        const auto answer = inspect::minRadius(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kAnalysisIsocurves) {
        protocol::AnalysisIsocurvesCommand c;
        protocol::parse(p.msg, c);
        const auto answer = inspect::isocurves(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kAnalysisAccessibility) {
        protocol::AnalysisAccessibilityCommand c;
        protocol::parse(p.msg, c);
        const auto answer = inspect::accessibility(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kRenderMesh) {
        protocol::RenderMeshCommand c;
        protocol::parse(p.msg, c);
        const auto answer = inspect::renderMesh(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kAnalysisMeshFaceGroups) {
        protocol::AnalysisMeshFaceGroupsCommand c;
        protocol::parse(p.msg, c);
        const auto answer = inspect::meshFaceGroups(c, model_.inspectContext(p.type, cancelled));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kExportBodies) {
        protocol::ExportBodiesCommand c;
        protocol::parse(p.msg, c);
        const auto answer = exporting::exportBodies(c, model_.inspectContext(p.type, cancelled, progress));
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kExportSketch) {
        protocol::ExportSketchCommand c;
        protocol::parse(p.msg, c);
        const auto answer = exporting::exportSketch(c, model_.builtSketch(c.sketch), model_.revision(), cancelled);
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kMeshLoad) {
        protocol::MeshLoadCommand c;
        protocol::parse(p.msg, c);
        // The size limit comes before anything of the file is looked at.
        if (c.file.byteLength > static_cast<std::int64_t>(protocol::kMaxMeshBytes))
            throw EngineError(err::kLimitExceeded, "The mesh file is " + std::to_string(c.file.byteLength) + " bytes long; mesh files may have at most " +
                                                       std::to_string(protocol::kMaxMeshBytes) + " bytes.")
                .withLimit(LimitInfo{"meshBytes", static_cast<double>(c.file.byteLength), static_cast<double>(protocol::kMaxMeshBytes)});
        reply(id, inspect::loadMesh(c, payloadPart(p.payload, c.file, p.type, "file"), model_.meshes(), cancelled));
        return;
    }
    if (p.type == cmd::kCadRead) {
        protocol::CadReadCommand c;
        protocol::parse(p.msg, c);
        // The size limit comes before anything of the file is looked at.
        if (c.file.byteLength > static_cast<std::int64_t>(protocol::kMaxCadFileBytes))
            throw EngineError(err::kLimitExceeded, "The file is " + std::to_string(c.file.byteLength) + " bytes long; STEP and IGES files may have at most " +
                                                       std::to_string(protocol::kMaxCadFileBytes) + " bytes.")
                .withLimit(LimitInfo{"cadBytes", static_cast<double>(c.file.byteLength), static_cast<double>(protocol::kMaxCadFileBytes)});
        const auto answer = exchange::readCadCommand(payloadPart(p.payload, c.file, p.type, "file"), model_.shapes(), cancelled, c.places);
        replyWithPayload(id, answer.message, answer.payload);
        return;
    }
    if (p.type == cmd::kShapeLoad) {
        protocol::ShapeLoadCommand c;
        protocol::parse(p.msg, c);
        if (c.file.byteLength > static_cast<std::int64_t>(protocol::kMaxShapeBytes))
            throw EngineError(err::kLimitExceeded, "The shape file is " + std::to_string(c.file.byteLength) + " bytes long; shape files may have at most " +
                                                       std::to_string(protocol::kMaxShapeBytes) + " bytes.")
                .withLimit(LimitInfo{"shapeBytes", static_cast<double>(c.file.byteLength), static_cast<double>(protocol::kMaxShapeBytes)});
        reply(id, exchange::loadShapeCommand(c, payloadPart(p.payload, c.file, p.type, "file"), model_.shapes(), cancelled));
        return;
    }
    if (p.type == cmd::kModelSaveSteps) {
        // Nobody waits for it: it gives way to every command that comes after it.
        const CancelCheck newer = [&] { return cancelled() || queued_.load() > 0; };
        const auto t0 = std::chrono::steady_clock::now();
        std::size_t steps = 0;
        const std::vector<std::uint8_t> bytes = model_.saveSteps(newer, steps);
        if (bytes.size() > protocol::kMaxSavedStepsBytes)
            throw EngineError(err::kLimitExceeded, "The steps take " + std::to_string(bytes.size()) + " bytes; saved steps may have at most " +
                                                       std::to_string(protocol::kMaxSavedStepsBytes) + " bytes.")
                .withLimit(LimitInfo{"savedStepsBytes", static_cast<double>(bytes.size()), static_cast<double>(protocol::kMaxSavedStepsBytes)});
        protocol::SaveStepsResult r;
        r.file.offset = 0;
        r.file.byteLength = static_cast<std::int64_t>(bytes.size());
        r.revision = model_.revision();
        r.steps = static_cast<std::int64_t>(steps);
        r.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        replyWithPayload(id, r, bytes);
        return;
    }
    if (p.type == cmd::kModelLoadSteps) {
        protocol::ModelLoadStepsCommand c;
        protocol::parse(p.msg, c);
        if (c.file.byteLength > static_cast<std::int64_t>(protocol::kMaxSavedStepsBytes))
            throw EngineError(err::kLimitExceeded, "The saved steps are " + std::to_string(c.file.byteLength) + " bytes long; they may have at most " +
                                                       std::to_string(protocol::kMaxSavedStepsBytes) + " bytes.")
                .withLimit(LimitInfo{"savedStepsBytes", static_cast<double>(c.file.byteLength), static_cast<double>(protocol::kMaxSavedStepsBytes)});
        const auto t0 = std::chrono::steady_clock::now();
        protocol::LoadStepsResult r;
        r.steps = static_cast<std::int64_t>(model_.loadSteps(payloadPart(p.payload, c.file, p.type, "file"), cancelled));
        r.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
        reply(id, r);
        return;
    }
    if (p.type == cmd::kDocumentPack) {
        protocol::DocumentPackCommand c;
        protocol::parse(p.msg, c);
        const auto history = payloadPart(p.payload, c.history, p.type, "history");
        std::optional<std::span<const std::uint8_t>> thumbnail;
        if (c.thumbnail) thumbnail = payloadPart(p.payload, *c.thumbnail, p.type, "thumbnail");
        std::vector<file::MeshFile> meshes;
        if (c.meshes)
            for (std::size_t i = 0; i < c.meshes->size(); ++i) {
                const protocol::ProjectMesh& m = (*c.meshes)[i];
                const std::string field = "meshes[" + std::to_string(i) + "].data";
                meshes.push_back(file::MeshFile{m.checksum, payloadPart(p.payload, m.data, p.type, field.c_str())});
            }
        std::vector<file::PictureFile> pictures;
        if (c.pictures)
            for (std::size_t i = 0; i < c.pictures->size(); ++i) {
                const protocol::ProjectPicture& picture = (*c.pictures)[i];
                const std::string field = "pictures[" + std::to_string(i) + "].data";
                pictures.push_back({picture, payloadPart(p.payload, picture.data, p.type, field.c_str())});
            }
        const file::PackedProject packed = file::packProject(history, thumbnail, meshes, pictures);
        model::PayloadWriter payload;
        protocol::DocumentPackResult r;
        r.file = payload.add(packed.file);
        r.formatVersion = packed.formatVersion;
        r.historyDigest = packed.historyDigest;
        replyWithPayload(id, r, payload.bytes());
        return;
    }
    if (p.type == cmd::kDocumentUnpack) {
        protocol::DocumentUnpackCommand c;
        protocol::parse(p.msg, c);
        // The size limit comes before anything of the file is looked at.
        if (c.file.byteLength > static_cast<std::int64_t>(protocol::kMaxProjectFileBytes))
            throw EngineError(err::kLimitExceeded, "The file is " + std::to_string(c.file.byteLength) + " bytes long; project files may have at most " +
                                                       std::to_string(protocol::kMaxProjectFileBytes) + " bytes.")
                .withLimit(LimitInfo{"fileBytes", static_cast<double>(c.file.byteLength), static_cast<double>(protocol::kMaxProjectFileBytes)});
        const file::UnpackedProject project = file::unpackProject(payloadPart(p.payload, c.file, p.type, "file"));
        model::PayloadWriter payload;
        protocol::DocumentUnpackResult r;
        r.formatVersion = project.formatVersion;
        r.writtenBy = project.writtenBy;
        r.savedAt = project.savedAt;
        r.historyDigest = project.historyDigest;
        r.history = payload.add(project.history);
        if (project.thumbnail) r.thumbnail = payload.add(*project.thumbnail);
        if (!project.meshes.empty()) {
            std::vector<protocol::ProjectMesh> meshes;
            for (const auto& [checksum, data] : project.meshes) {
                protocol::ProjectMesh m;
                m.checksum = checksum;
                m.data = payload.add(data);
                meshes.push_back(std::move(m));
            }
            r.meshes = std::move(meshes);
        }
        if (!project.pictures.empty()) {
            r.pictures.emplace();
            for (const auto& [facts, data] : project.pictures) {
                r.pictures->push_back(facts);
                r.pictures->back().data = payload.add(data);
            }
        }
        replyWithPayload(id, r, payload.bytes());
        return;
    }
#if defined(HALFCUBE_TEST_COMMANDS)
    if (p.type == cmd::kDiagnosticsCrash) {
        protocol::DiagnosticsCrashCommand c;
        protocol::parse(p.msg, c);
        testing::crash(c.mode, id);  // returns only by throwing crash_not_triggered
        return;
    }
    if (p.type == cmd::kDiagnosticsHang) {
        protocol::DiagnosticsHangCommand c;
        protocol::parse(p.msg, c);
        reply(id, testing::hang(c, cancelled, m_));
        return;
    }
#endif
    throw EngineError(err::kInternal, "Command \"" + p.type + "\" was accepted but has no handler in this engine build.");
}

} // namespace hc
