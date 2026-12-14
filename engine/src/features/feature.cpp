#include "features/feature.hpp"
#include "features/imported_bodies.hpp"

#include <cstdio>
#include <stdexcept>

namespace hc::features {

// ------------------------------------------------------------------------------------------------ StepContext

std::string StepContext::stateKey(const std::string& body) const {
    if (const auto s = this->body(body)) return shortHash(s->stepKey);
    // A body that is not there: "-", with the step that ended it when one did. A step that needs the body then fails with
    // body_ended, reference_unsuitable or upstream_failed (missingBodyProblem), and its key must change when that cause changes, so the cache
    // never answers with the other problem.
    if (const auto by = endedBy(body)) return "- ended " + *by;
    if (isMeshBody(body)) return "- mesh";
    return "-";
}

// ------------------------------------------------------------------------------------------------ DocumentScan

DocumentScan::DocumentScan(const protocol::HalfCubeDocument& doc) : doc_(doc) {}

void DocumentScan::bad(const std::string& message) const { throw EngineError(protocol::err::kBadDocument, message); }

void DocumentScan::claim(const std::string& id, const std::string& where) {
    if (id.empty()) bad(where + " has an empty id.");
    if (!ids_.insert(id).second) bad(where + " uses the id \"" + id + "\", which is already used elsewhere in the document.");
}

bool DocumentScan::earlierStep(const std::string& id, std::string_view type) const {
    const auto it = steps_.find(id);
    return it != steps_.end() && it->second == type;
}

const std::string* DocumentScan::listedCreator(const std::string& body) const {
    const auto it = listed_.find(body);
    return it == listed_.end() ? nullptr : &it->second;
}

bool DocumentScan::created(const std::string& body) const { return created_.count(body) > 0; }

bool DocumentScan::create(const std::string& body) { return created_.insert(body).second; }

void DocumentScan::stepDone(const std::string& id, std::string_view type) { steps_[id] = std::string(type); }

void DocumentScan::listBody(const std::string& body, const std::string& createdBy) { listed_[body] = createdBy; }

// ------------------------------------------------------------------------------------------------ step fields

const std::string& idOf(const protocol::Feature& f) {
    return std::visit([](const auto& x) -> const std::string& { return x.id; }, f);
}

const std::string& typeOf(const protocol::Feature& f) {
    return std::visit([](const auto& x) -> const std::string& { return x.type; }, f);
}

const std::string& componentOf(const protocol::Feature& f) {
    return std::visit([](const auto& x) -> const std::string& { return x.component; }, f);
}

bool suppressedOf(const protocol::Feature& f) {
    return std::visit([](const auto& x) { return x.suppressed.value_or(false); }, f);
}

std::string stepOfName(const std::string& name) { return name.substr(0, name.find(':')); }

// ------------------------------------------------------------------------------------------------ Registry

void Registry::add(const FeatureKind& kind) {
    if (find(kind.type())) throw std::logic_error(std::string("The step type \"") + kind.type() + "\" is registered twice.");
    kinds_.push_back(&kind);
}

const FeatureKind* Registry::find(std::string_view type) const {
    for (const FeatureKind* k : kinds_)
        if (type == k->type()) return k;
    return nullptr;
}

const FeatureKind& Registry::of(const protocol::Feature& f) const {
    if (const FeatureKind* k = find(typeOf(f))) return *k;
    throw EngineError(protocol::err::kInternal, "No step kind is registered for the step type \"" + typeOf(f) + "\" (step " + idOf(f) + ").");
}

// ------------------------------------------------------------------------------------------------ helpers

protocol::Problem makeProblem(const char* code, const std::string& message, std::vector<std::string> refs) {
    protocol::Problem p;
    p.code = code;
    p.message = message;
    if (!refs.empty()) p.refs = std::move(refs);
    return p;
}

protocol::Problem missingBodyProblem(const StepContext& ctx, const std::string& body, const std::string& what, const std::string& uses) {
    if (const auto by = ctx.endedBy(body))
        return makeProblem(protocol::problem::kBodyEnded,
                           what + " " + uses + " " + body + ", which was ended by step " + *by +
                               " before this step: it is no longer in the result. Choose another body, or change step " + *by + ".",
                           {body, *by});
    if (ctx.isMeshBody(body))
        return makeProblem(protocol::problem::kReferenceUnsuitable,
                           what + " " + uses + " " + body + ", which is a mesh body: it is made of triangles and has no faces, edges or solid a step can work on. Choose another body.",
                           {body});
    const std::string& creator = ctx.creatorOf(body);
    if (importedBodyLocked(ctx.document(), creator))
        return makeProblem(protocol::problem::kReferenceUnsuitable,
                           what + " " + uses + " " + body + ", which is a body of the base step " + creator + ": later steps do not work on imported bodies. Choose another body.",
                           {body, creator});
    return makeProblem(protocol::problem::kUpstreamFailed, what + " " + uses + " " + body + ", which its step " + creator + " did not build.", {creator});
}

bool addWarning(StepOutcome& out, protocol::Problem warning) {
    if (out.status.state != "ok" || out.status.problem) return false;
    out.status.state = "warning";
    out.status.problem = std::move(warning);
    return true;
}

std::string exactNumber(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.17g", v);
    return buf;
}

protocol::Problem extentProblem(const std::string& what, const std::string& ref, double reach) {
    constexpr double kMaxExtent = static_cast<double>(protocol::kMaxModelExtentMm);
    auto p = makeProblem(protocol::problem::kExtentExceeded,
                         what + " reaches " + exactNumber(reach) + " mm from the origin in one axis; every point of the model must lie within " +
                             exactNumber(kMaxExtent) + " mm (" + exactNumber(kMaxExtent / 1000.0) + " m) of the origin in each axis.",
                         {ref});
    p.values = std::map<std::string, double>{{"extent", reach}, {"allowed", kMaxExtent}};
    return p;
}

std::string joined(const std::vector<std::string>& ids) {
    std::string s;
    for (const auto& id : ids) s += (s.empty() ? "" : ", ") + id;
    return s;
}

// Start value and prime of the hash. Changing them changes every mesh key; do it only together with a new key generation.
constexpr std::uint64_t kMeshKeyBasis = 1469598103934665603ull;
constexpr std::uint64_t kMeshKeyPrime = 1099511628211ull;

std::string shortHash(const std::string& s) {
    std::uint64_t h = kMeshKeyBasis;
    for (const char ch : s) {
        h ^= static_cast<unsigned char>(ch);
        h *= kMeshKeyPrime;
    }
    char buf[17];
    std::snprintf(buf, sizeof buf, "%016llx", static_cast<unsigned long long>(h));
    return buf;
}

} // namespace hc::features
