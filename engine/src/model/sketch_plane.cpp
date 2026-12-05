#include "model/sketch_plane.hpp"

#include "core/errors.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <map>
#include <numbers>
#include <set>
#include <vector>

namespace hc::model {

namespace {

double dot(Vec3d a, Vec3d b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
Vec3d cross(Vec3d a, Vec3d b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
Vec3d minus(Vec3d a, Vec3d b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
double length(Vec3d a) { return std::sqrt(dot(a, a)); }
Vec3d unit(Vec3d a) { return a * (1.0 / length(a)); }

// The part of a that lies in the plane with unit normal n.
Vec3d inPlane(Vec3d a, Vec3d n) { return minus(a, n * dot(a, n)); }

double radians(double deg) { return deg * std::numbers::pi / 180.0; }

constexpr double kFrameTolerance = 1e-9;
constexpr double kMaxExtent = static_cast<double>(protocol::kMaxModelExtentMm);
constexpr double kMaxReach = static_cast<double>(protocol::kMaxProjectedReachMm);

std::string number(double v) {
    char buf[40];
    std::snprintf(buf, sizeof buf, "%.10g", v);
    return buf;
}

[[noreturn]] void badMessage(const std::string& message) { throw EngineError(protocol::err::kBadMessage, message); }

void needFinite(double v, const std::string& where) {
    if (!std::isfinite(v)) badMessage("The field \"" + where + "\" is not a finite number.");
}

void needExtent(double v, const std::string& where) {
    needFinite(v, where);
    if (std::abs(v) > kMaxExtent)
        throw EngineError(protocol::err::kLimitExceeded, "The field \"" + where + "\" is " + number(v) + " mm; every length and coordinate may be at most " +
                                                             number(kMaxExtent) + " mm (" + number(kMaxExtent / 1000.0) + " m) in absolute value.")
            .withLimit(LimitInfo{"modelExtent", std::abs(v), kMaxExtent});
}

// A coordinate or radius of projected geometry: exempt from the model extent in sketch coordinates (see kMaxProjectedReachMm),
// so only finite and within the reach; a value beyond it is nothing a model.sync answers, so the message is refused.
void needReach(double v, const std::string& where) {
    needFinite(v, where);
    if (std::abs(v) > kMaxReach)
        badMessage("The field \"" + where + "\" is " + number(v) + " mm; projected geometry reaches at most " + number(kMaxReach) +
                   " mm in sketch coordinates (send the projected geometry model.sync answered).");
}

std::size_t countOf(const protocol::ProjectedGeometry& p) {
    // The lists of a sketch's projections count like the others.
    const auto size = [](const auto& list) { return list ? list->size() : std::size_t{0}; };
    return p.points.size() + p.lines.size() + p.circles.size() + p.arcs.size() + size(p.ellipses) + size(p.ellipseArcs) + size(p.splines);
}

Vec3d vec(const protocol::Vec3& v) { return {v.x, v.y, v.z}; }

} // namespace

Vec3d defaultSketchUp(Vec3d normal) {
    const Vec3d n = unit(normal);
    if (std::abs(n.z) >= std::cos(radians(kSketchPlaneToleranceDeg))) {
        // Horizontal: u along X, so the top side reads like the plane xy and the underside like it seen from below.
        const Vec3d u = unit(inPlane({1.0, 0.0, 0.0}, n));
        return cross(n, u);
    }
    return unit(inPlane({0.0, 0.0, 1.0}, n));
}

Frame faceSketchFrame(Vec3d point, Vec3d normal, Vec3d up, bool& turned) {
    const Vec3d n = unit(normal);
    Vec3d w = inPlane(unit(up), n);
    turned = !(length(w) >= std::sin(radians(kSketchPlaneToleranceDeg)));
    if (turned) w = defaultSketchUp(n);
    const Vec3d v = unit(w);
    Frame f;
    f.origin = n * dot(n, point);
    f.v = v;
    f.u = cross(v, n);
    f.normal = n;
    return f;
}

Frame checkedFrame(const protocol::PlaneFrame& frame, const std::string& field) {
    const Frame f{vec(frame.origin), vec(frame.u), vec(frame.v), vec(frame.normal)};
    const auto finite = [&](Vec3d a, const char* name) {
        needFinite(a.x, field + "." + name + ".x");
        needFinite(a.y, field + "." + name + ".y");
        needFinite(a.z, field + "." + name + ".z");
    };
    finite(f.origin, "origin");
    finite(f.u, "u");
    finite(f.v, "v");
    finite(f.normal, "normal");
    for (const auto& [a, name] : {std::pair{f.u, "u"}, std::pair{f.v, "v"}, std::pair{f.normal, "normal"}})
        if (!(std::abs(length(a) - 1.0) <= kFrameTolerance))
            badMessage("The field \"" + field + "." + name + "\" must be a unit vector (length " + number(length(a)) + ").");
    if (!(std::abs(dot(f.u, f.v)) <= kFrameTolerance && std::abs(dot(f.u, f.normal)) <= kFrameTolerance && std::abs(dot(f.v, f.normal)) <= kFrameTolerance))
        badMessage("The field \"" + field + "\" must have perpendicular axes u, v and normal.");
    const Vec3d d = minus(cross(f.u, f.v), f.normal);
    if (!(length(d) <= kFrameTolerance)) badMessage("The field \"" + field + "\" must be right-handed: normal = u x v.");
    needExtent(f.origin.x, field + ".origin.x");
    needExtent(f.origin.y, field + ".origin.y");
    needExtent(f.origin.z, field + ".origin.z");
    return f;
}

void checkProjected(const protocol::ProjectedGeometry& projected, const std::string& field) {
    const std::size_t count = countOf(projected);
    if (count > protocol::kMaxProjectedGeometry)
        throw EngineError(protocol::err::kLimitExceeded, "The field \"" + field + "\" has " + std::to_string(count) +
                                                             " projected points, lines, circles and arcs; a sketch may have at most " +
                                                             std::to_string(protocol::kMaxProjectedGeometry) + ".")
            .withLimit(LimitInfo{"projectedGeometry", static_cast<double>(count), static_cast<double>(protocol::kMaxProjectedGeometry)});
    std::set<std::string> ids;
    std::set<std::string> points;
    const auto claim = [&](const std::string& id, const std::string& where, bool point) {
        const bool form = point ? ((id.starts_with(kProjectedVertex) && id.size() > kProjectedVertex.size()) ||
                                   (id.starts_with(kProjectedCenter) && id.size() > kProjectedCenter.size()))
                                : (id.starts_with(kProjectedEdge) && id.size() > kProjectedEdge.size());
        if (!form)
            badMessage("The field \"" + where + ".id\" is \"" + id + "\"; projected " + (point ? "points are named @vertex:<name> or @center:<name>." : "curves are named @edge:<name>."));
        if (!ids.insert(id).second) badMessage("The field \"" + where + ".id\" names \"" + id + "\" again; projected ids are unique.");
    };
    const auto needPoint = [&](const std::string& id, const std::string& where) {
        if (!points.count(id)) badMessage("The field \"" + where + "\" names \"" + id + "\", which is no point of the projected geometry.");
    };
    const auto radius = [&](double r, const std::string& where) {
        needReach(r, where);
        if (!(r > 0.0)) badMessage("The field \"" + where + "\" must be greater than 0 mm.");
    };
    for (std::size_t i = 0; i < projected.points.size(); ++i) {
        const auto& p = projected.points[i];
        const std::string where = field + ".points[" + std::to_string(i) + "]";
        claim(p.id, where, true);
        needReach(p.x, where + ".x");
        needReach(p.y, where + ".y");
        points.insert(p.id);
    }
    for (std::size_t i = 0; i < projected.lines.size(); ++i) {
        const auto& l = projected.lines[i];
        const std::string where = field + ".lines[" + std::to_string(i) + "]";
        claim(l.id, where, false);
        needPoint(l.p1, where + ".p1");
        needPoint(l.p2, where + ".p2");
        if (l.p1 == l.p2) badMessage("The field \"" + where + "\" starts and ends at the same point \"" + l.p1 + "\".");
    }
    for (std::size_t i = 0; i < projected.circles.size(); ++i) {
        const auto& c = projected.circles[i];
        const std::string where = field + ".circles[" + std::to_string(i) + "]";
        claim(c.id, where, false);
        needPoint(c.center, where + ".center");
        radius(c.radius, where + ".radius");
    }
    for (std::size_t i = 0; i < projected.arcs.size(); ++i) {
        const auto& a = projected.arcs[i];
        const std::string where = field + ".arcs[" + std::to_string(i) + "]";
        claim(a.id, where, false);
        needPoint(a.center, where + ".center");
        needPoint(a.start, where + ".start");
        needPoint(a.end, where + ".end");
        radius(a.radius, where + ".radius");
    }
    // The ellipses, ellipse arcs and splines of a sketch's projections (features/sketch_project.hpp): drawn and bounding
    // regions, never references of constraints.
    const auto ellipse = [&](const protocol::Vec2& axis, double major, double minor, const std::string& where) {
        needReach(axis.x, where + ".majorAxis.x");
        needReach(axis.y, where + ".majorAxis.y");
        if (!(std::abs(std::hypot(axis.x, axis.y) - 1.0) <= kFrameTolerance)) badMessage("The field \"" + where + ".majorAxis\" must be a unit vector.");
        radius(major, where + ".majorRadius");
        radius(minor, where + ".minorRadius");
        if (!(major > minor)) badMessage("The field \"" + where + ".majorRadius\" must be greater than minorRadius.");
    };
    if (projected.ellipses)
        for (std::size_t i = 0; i < projected.ellipses->size(); ++i) {
            const auto& e = (*projected.ellipses)[i];
            const std::string where = field + ".ellipses[" + std::to_string(i) + "]";
            claim(e.id, where, false);
            needPoint(e.center, where + ".center");
            ellipse(e.majorAxis, e.majorRadius, e.minorRadius, where);
        }
    if (projected.ellipseArcs)
        for (std::size_t i = 0; i < projected.ellipseArcs->size(); ++i) {
            const auto& e = (*projected.ellipseArcs)[i];
            const std::string where = field + ".ellipseArcs[" + std::to_string(i) + "]";
            claim(e.id, where, false);
            needPoint(e.center, where + ".center");
            needPoint(e.start, where + ".start");
            needPoint(e.end, where + ".end");
            ellipse(e.majorAxis, e.majorRadius, e.minorRadius, where);
        }
    if (projected.splines)
        for (std::size_t i = 0; i < projected.splines->size(); ++i) {
            const auto& sp = (*projected.splines)[i];
            const std::string where = field + ".splines[" + std::to_string(i) + "]";
            claim(sp.id, where, false);
            for (std::size_t k = 0; k < sp.poles.size(); ++k) {
                needReach(sp.poles[k].x, where + ".poles[" + std::to_string(k) + "].x");
                needReach(sp.poles[k].y, where + ".poles[" + std::to_string(k) + "].y");
            }
            if (sp.weights && sp.weights->size() != sp.poles.size()) badMessage("The field \"" + where + ".weights\" must have one weight per pole.");
            if (sp.weights)
                for (const double w : *sp.weights)
                    if (!(std::isfinite(w) && w > 0.0)) badMessage("The field \"" + where + ".weights\" must hold finite weights greater than 0.");
            if (sp.knots.size() < 2 || sp.knots.size() != sp.mults.size()) badMessage("The field \"" + where + ".knots\" must have at least 2 knots, one multiplicity each.");
            for (std::size_t k = 0; k < sp.knots.size(); ++k) {
                if (!std::isfinite(sp.knots[k]) || (k > 0 && !(sp.knots[k] > sp.knots[k - 1])))
                    badMessage("The field \"" + where + ".knots\" must be finite and strictly increasing.");
                if (sp.mults[k] < 1 || sp.mults[k] > sp.degree + 1) badMessage("The field \"" + where + ".mults\" must lie between 1 and degree + 1.");
            }
            // The size rule of OCCT's B-spline: poles = sum of the multiplicities - degree - 1 (open), - the last one (periodic).
            std::int64_t sum = 0;
            for (const auto m : sp.mults) sum += m;
            const bool periodic = sp.periodic.value_or(false);
            const std::int64_t poles = periodic ? sum - sp.mults.back() : sum - sp.degree - 1;
            if (poles != static_cast<std::int64_t>(sp.poles.size()) || sp.poles.size() < 2)
                badMessage("The field \"" + where + ".poles\" has " + std::to_string(sp.poles.size()) + " poles; the knots and degree call for " + std::to_string(poles) + ".");
            if (periodic && (sp.start || sp.end)) badMessage("The field \"" + where + "\" is periodic and has no start and end.");
            if (!periodic && (!sp.start || !sp.end)) badMessage("The field \"" + where + "\" is open and needs start and end.");
            if (sp.start) needPoint(*sp.start, where + ".start");
            if (sp.end) needPoint(*sp.end, where + ".end");
        }
}

std::optional<protocol::Problem> projectedLimitProblem(const protocol::ProjectedGeometry& projected, const std::string& sketch, const std::string& body,
                                                       const std::string& face) {
    const std::size_t count = countOf(projected);
    if (count > protocol::kMaxProjectedGeometry) {
        protocol::Problem p;
        p.code = protocol::problem::kProjectedTooMany;
        p.message = "Sketch " + sketch + ": the face " + face + " of body " + body + " has " + std::to_string(count) +
                    " edges and vertices to project; a sketch on a body face takes at most " + std::to_string(protocol::kMaxProjectedGeometry) +
                    " projected points, lines, circles and arcs. Choose another plane for the sketch.";
        p.refs = std::vector<std::string>{body, face};
        p.values = std::map<std::string, double>{{"count", static_cast<double>(count)}, {"allowed", static_cast<double>(protocol::kMaxProjectedGeometry)}};
        return p;
    }
    // Never expected: a face within the model extent stays within sqrt(3) times it of the frame origin (see kMaxProjectedReachMm).
    const auto beyond = [&](double v, const std::string& id) -> std::optional<protocol::Problem> {
        if (std::isfinite(v) && std::abs(v) <= kMaxReach) return std::nullopt;
        protocol::Problem p;
        p.code = protocol::problem::kExtentExceeded;
        p.message = "Sketch " + sketch + ": the projected geometry " + id + " of the face " + face + " of body " + body + " reaches " + number(std::abs(v)) +
                    " mm in sketch coordinates; projected geometry reaches at most " + number(kMaxReach) + " mm.";
        p.refs = std::vector<std::string>{id};
        p.values = std::map<std::string, double>{{"extent", std::abs(v)}, {"allowed", kMaxReach}};
        return p;
    };
    for (const auto& pt : projected.points)
        for (const double v : {pt.x, pt.y})
            if (auto p = beyond(v, pt.id)) return p;
    for (const auto& c : projected.circles)
        if (auto p = beyond(c.radius, c.id)) return p;
    for (const auto& a : projected.arcs)
        if (auto p = beyond(a.radius, a.id)) return p;
    return std::nullopt;
}

void sortProjected(protocol::ProjectedGeometry& projected) {
    const auto byId = [](const auto& a, const auto& b) { return a.id < b.id; };
    std::sort(projected.points.begin(), projected.points.end(), byId);
    std::sort(projected.lines.begin(), projected.lines.end(), byId);
    std::sort(projected.circles.begin(), projected.circles.end(), byId);
    std::sort(projected.arcs.begin(), projected.arcs.end(), byId);
    if (projected.ellipses) std::sort(projected.ellipses->begin(), projected.ellipses->end(), byId);
    if (projected.ellipseArcs) std::sort(projected.ellipseArcs->begin(), projected.ellipseArcs->end(), byId);
    if (projected.splines) std::sort(projected.splines->begin(), projected.splines->end(), byId);
}

} // namespace hc::model
