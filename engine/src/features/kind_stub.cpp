#include "features/kind_stub.hpp"

#include "features/construction_data.hpp"

#include <algorithm>
#include <cmath>
#include <set>
#include <type_traits>
#include <utility>
#include <variant>

namespace hc::features {

StepKey StubKind::key(const protocol::Feature& f, const StepContext&) const {
    StepKey k;
    k.text = std::string(type()) + " (not built)\n" + protocol::toJsonValue(f).dump();
    return k;
}

StepOutcome StubKind::build(const protocol::Feature& f, const StepContext&, const Resolved*) const {
    const std::string& id = idOf(f);
    StepOutcome out;
    out.status.state = "error";
    out.status.problem = makeProblem(protocol::problem::kUnsupportedFeature,
                                     std::string(label()) + " " + id + " is not built: this engine does not build " + plural() + " yet.", {id});
    return out;
}

void checkProfiles(const std::vector<protocol::ProfileRef>& profiles, DocumentScan& scan, const std::string& where, const std::string& step) {
    if (profiles.empty()) scan.bad(where + " (" + step + ") is empty; the step needs at least one sketch region.");
    // Each region once, as an extrusion takes them: the same region twice would put two identical solids into one tool (an emboss
    // hands them to one boolean as overlapping arguments, a revolve or sweep reports a join of profiles that is no real problem).
    std::set<std::pair<std::string, std::string>> seen;
    for (std::size_t i = 0; i < profiles.size(); ++i) {
        const protocol::ProfileRef& p = profiles[i];
        if (!scan.earlierStep(p.sketch, "sketch"))
            scan.bad(where + "[" + std::to_string(i) + "].sketch (" + step + ") refers to \"" + p.sketch + "\", which is no sketch earlier in the timeline.");
        if (p.region.empty()) scan.bad(where + "[" + std::to_string(i) + "].region (" + step + ") is empty; a profile names its region.");
        if (!seen.insert({p.sketch, p.region}).second)
            scan.bad(where + "[" + std::to_string(i) + "] (" + step + ") names the region \"" + p.region + "\" of sketch " + p.sketch +
                     " a second time; each region is taken once.");
    }
}

std::vector<std::string> profileNeeds(const std::vector<protocol::ProfileRef>& profiles) {
    std::vector<std::string> out;
    for (const auto& p : profiles) out.push_back(p.sketch);
    return out;
}

void checkGeomRefs(const std::vector<protocol::GeomRef>& refs, GeomWant want, DocumentScan& scan, const std::string& where, const std::string& step,
                   std::size_t atLeast, bool allowProjected) {
    if (refs.size() < atLeast)
        scan.bad(where + " (" + step + ") has " + std::to_string(refs.size()) + " references; it needs at least " + std::to_string(atLeast) + ".");
    for (std::size_t i = 0; i < refs.size(); ++i) checkGeomRef(refs[i], want, scan, where + "[" + std::to_string(i) + "]", step, allowProjected);
}

void addGeomNeeds(const protocol::GeomRef& ref, const StepContext& ctx, std::vector<std::string>& out) {
    for (std::string& s : geomNeeds(ref, ctx)) out.push_back(std::move(s));
}

void addGeomNeeds(const std::vector<protocol::GeomRef>& refs, const StepContext& ctx, std::vector<std::string>& out) {
    for (const auto& r : refs) addGeomNeeds(r, ctx, out);
}

void checkBodyPart(const std::string& body, const std::string& name, DocumentScan& scan, const std::string& where, const std::string& step) {
    if (!scan.created(body)) scan.bad(where + " (" + step + ") names the body \"" + body + "\", which no earlier step of the timeline creates.");
    if (name.empty()) scan.bad(where + " (" + step + ") is empty; a reference to a part of a body names it.");
}

void addPartNeeds(const std::string& body, const std::string& name, const StepContext& ctx, std::vector<std::string>& out) {
    out.push_back(ctx.creatorOf(body));
    out.push_back(stepOfName(name));
}

void checkChangedBody(const std::string& body, DocumentScan& scan, const std::string& where, const std::string& step) {
    if (!scan.listedCreator(body)) scan.bad(where + " (" + step + ") names the body \"" + body + "\", which no component lists.");
    if (!scan.created(body)) scan.bad(where + " (" + step + ") names the body \"" + body + "\" to change, which no earlier step of the timeline creates.");
}

void checkPlaneRef(const protocol::PlaneRef& plane, DocumentScan& scan, const std::string& where, const std::string& step) {
    const std::string at = where + " (" + step + ")";
    const auto checkUp = [&](const protocol::Vec3& up) {
        if (!std::isfinite(up.x) || !std::isfinite(up.y) || !std::isfinite(up.z)) scan.bad(where + ".up (" + step + ") is not a finite direction.");
        if (up.x == 0.0 && up.y == 0.0 && up.z == 0.0) scan.bad(where + ".up (" + step + ") is the zero vector; it must be a direction.");
    };
    std::visit(
        [&](const auto& p) {
            using P = std::decay_t<decltype(p)>;
            if constexpr (std::is_same_v<P, protocol::BodyFacePlaneRef>) {
                checkBodyPart(p.face.body, p.face.face, scan, where + ".face", step);
                checkUp(p.up);
            } else if constexpr (std::is_same_v<P, protocol::ConstructionPlaneRef>) {
                if (!scan.earlierStep(p.step, "constructionPlane"))
                    scan.bad(at + " refers to \"" + p.step + "\", which is no constructionPlane step earlier in the timeline.");
                checkUp(p.up);
            } else if constexpr (std::is_same_v<P, protocol::CoordinateSystemPlaneRef>) {
                // The coordinate system fixes the axes, so there is no up direction to check.
                if (!scan.earlierStep(p.step, kCoordinateSystemStepType))
                    scan.bad(at + " refers to \"" + p.step + "\", which is no coordinateSystem step earlier in the timeline.");
            }
        },
        plane);
}

void addPlaneNeeds(const protocol::PlaneRef& plane, const StepContext& ctx, std::vector<std::string>& out) {
    if (const auto* face = std::get_if<protocol::BodyFacePlaneRef>(&plane)) addPartNeeds(face->face.body, face->face.face, ctx, out);
    else if (const auto* construction = std::get_if<protocol::ConstructionPlaneRef>(&plane)) out.push_back(construction->step);
    else if (const auto* cs = std::get_if<protocol::CoordinateSystemPlaneRef>(&plane)) out.push_back(cs->step);
}

void checkObjects(const std::string& source, const std::vector<std::string>& objects, DocumentScan& scan, const std::string& where, const std::string& step) {
    if (objects.empty()) scan.bad(where + " (" + step + ") is empty; the step needs at least one object to copy.");
    // The steps before this one, in timeline order (source "steps").
    std::vector<std::string> before;
    for (const protocol::Feature& f : scan.document().timeline) {
        if (idOf(f) == step) break;
        before.push_back(idOf(f));
    }
    for (std::size_t i = 0; i < objects.size(); ++i) {
        const std::string& o = objects[i];
        const std::string at = where + "[" + std::to_string(i) + "] (" + step + ")";
        if (source == "bodies" && !scan.created(o)) scan.bad(at + " names the body \"" + o + "\", which no earlier step of the timeline creates.");
        if (source == "steps" && std::find(before.begin(), before.end(), o) == before.end())
            scan.bad(at + " refers to \"" + o + "\", which is no step earlier in the timeline.");
        for (std::size_t j = 0; j < i; ++j)
            if (objects[j] == o) scan.bad(at + " names \"" + o + "\" twice.");
    }
}

void addObjectNeeds(const std::string& source, const std::vector<std::string>& objects, const StepContext& ctx, std::vector<std::string>& out) {
    for (const std::string& o : objects) out.push_back(source == "bodies" ? ctx.creatorOf(o) : o);
}

} // namespace hc::features
