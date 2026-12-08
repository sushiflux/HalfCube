// The shared pieces of the construction definitions (features/construction_defs.hpp).
#include "features/construction_defs.hpp"

#include "model/document.hpp"
#include "model/shape_tools.hpp"
#include "naming/face_direction.hpp"
#include "naming/resolve.hpp"

#include <cmath>
#include <type_traits>
#include <utility>
#include <variant>

namespace hc::features::construction {

namespace {

// The key of one reference and, when it is the first, its problem.
void note(DefinitionResolved& into, const std::string& key, const std::optional<protocol::Problem>& problem) {
    into.key += "\n" + key;
    if (problem && !into.problem) into.problem = problem;
}

} // namespace

void addGeom(GeomsResolved& into, const protocol::GeomRef& ref, GeomWant want, const StepContext& ctx, const DefinitionSite& site,
             const std::string& field) {
    ResolvedGeom r = resolveGeom(ref, want, ctx, {site.what, site.step, field});
    note(into, r.key, r.problem);
    into.refs.push_back(std::move(r));
}

void addFace(GeomsResolved& into, const protocol::BodyFaceRef& ref, const StepContext& ctx, const DefinitionSite& site, const std::string& field) {
    const FoundParts found = findBodyPart(ref.body, ref.face, naming::RefKind::Face, naming::RefUse::Single, ctx, {site.what, site.step, field});
    if (found.problem) {
        note(into, "unresolved " + protocol::toJsonValue(*found.problem).dump(), found.problem);
        into.faces.emplace_back();
        into.faceAxes.emplace_back();
        return;
    }
    note(into, "face " + ref.body + " " + found.parts.front()->name + " " + ctx.stateKey(ref.body), std::nullopt);
    into.faces.push_back(model::detail::faceInSolid(*found.body, *found.parts.front()));
    into.faceAxes.push_back(naming::directedAxis(*found.parts.front()));
}

void addCurve(GeomsResolved& into, const protocol::GeomRef& ref, const StepContext& ctx, const DefinitionSite& site, const std::string& field) {
    ResolvedCurve r = resolveCurve(ref, ctx, {site.what, site.step, field});
    note(into, r.key, r.problem);
    into.curves.push_back(std::move(r));
}

void addChain(GeomsResolved& into, const std::vector<protocol::GeomRef>& refs, const StepContext& ctx, const DefinitionSite& site, const std::string& field) {
    ResolvedChain r = resolveChain(refs, ctx, {site.what, site.step, field});
    note(into, r.key, r.problem);
    into.chains.push_back(std::move(r));
}

std::vector<TopoDS_Edge> edgesOf(const ResolvedChain& chain) {
    std::vector<TopoDS_Edge> out;
    out.reserve(chain.curves.size());
    for (const ChainCurve& c : chain.curves) out.push_back(c.edge);
    return out;
}

const GeomsResolved& geomsOf(const DefinitionResolved& resolved) {
    const auto* g = dynamic_cast<const GeomsResolved*>(&resolved);
    if (!g) throw EngineError(protocol::err::kInternal, "A construction definition was built from what another one resolved.");
    return *g;
}

void checkAngle(const protocol::Quantity& angle, DocumentScan& scan, const std::string& where, const std::string& step) {
    if (angle.unit != "deg") scan.bad(where + " (" + step + ") is an angle and needs the unit deg, got " + angle.unit + ".");
    if (!std::isfinite(angle.value)) scan.bad(where + " (" + step + ") is not a finite number.");
}

void checkPathPosition(const protocol::PathPosition& position, DocumentScan& scan, const std::string& where, const std::string& step) {
    std::visit(
        [&](const auto& p) {
            using P = std::decay_t<decltype(p)>;
            if constexpr (std::is_same_v<P, protocol::PathFractionPosition>) {
                if (!std::isfinite(p.fraction.value)) scan.bad(where + ".fraction (" + step + ") is not a finite number.");
            } else {
                const std::string at = where + ".distance (" + step + ")";
                model::checkModelExtent(model::lengthValue(p.distance, at), at);
            }
        },
        position);
}

std::unique_ptr<DefinitionResolved> nothingResolved() { return std::make_unique<GeomsResolved>(); }

StepOutcome notBuiltYet(const DefinitionSite& site, const char* way) {
    StepOutcome out;
    out.status.state = "error";
    out.status.problem =
        makeProblem(protocol::problem::kUnsupportedFeature, site.what + " is not built: this engine does not build " + way + " yet.", {site.step});
    return out;
}

} // namespace hc::features::construction
