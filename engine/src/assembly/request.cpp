#include "assembly/request.hpp"

#include "core/errors.hpp"
#include "model/placement.hpp"

#include <algorithm>
#include <cmath>
#include <map>
#include <string_view>

namespace hc::assembly {

namespace {

// As far as a place can lead that is put together from one per level of components (model/placement.cpp).
constexpr double kMostMm = (static_cast<double>(protocol::kMaxComponentDepth) + 1.0) * static_cast<double>(protocol::kMaxModelExtentMm);
// More than a hundred thousand turns; beyond it the place within one turn loses its last digits.
constexpr double kMostRad = 1e6;
constexpr double kAxisTolerance = 1e-6;

[[noreturn]] void bad(const std::string& text) { throw EngineError(protocol::err::kBadMessage, text); }

Vec3 pointOf(const protocol::Vec3& v, const std::string& where) {
    for (const double n : {v.x, v.y, v.z}) {
        if (!std::isfinite(n)) bad(where + " has a number that is not finite.");
        if (std::abs(n) > kMostMm)
            throw EngineError(protocol::err::kLimitExceeded, where + " is farther away than the places of all levels of components together can be.").withLimit(LimitInfo{"modelExtent", std::abs(n), kMostMm});
    }
    return {v.x, v.y, v.z};
}

double numberOf(double n, bool length, const std::string& where) {
    if (!std::isfinite(n)) bad(where + " is not finite.");
    if (std::abs(n) > (length ? 2.0 * kMostMm : kMostRad)) bad(where + " is too large to calculate with.");
    return n;
}

struct Place {
    Quat turn;
    Vec3 move;
};

Place placeOf(const protocol::OccurrencePlace& p, const std::string& where) {
    (void)model::trsfOf(p, where);  // the checks every command with places makes
    return {Quat(p.turn.w, p.turn.x, p.turn.y, p.turn.z).normalized(), {p.move.x, p.move.y, p.move.z}};
}

Place frameOf(const protocol::AssemblyFrame& f, const std::string& where) {
    const Vec3 origin = pointOf(f.origin, where + ".origin");
    const Vec3 z(f.z.x, f.z.y, f.z.z);
    const Vec3 x(f.x.x, f.x.y, f.x.z);
    if (!(std::abs(z.norm() - 1.0) <= kAxisTolerance) || !(std::abs(x.norm() - 1.0) <= kAxisTolerance) || !(std::abs(z.dot(x)) <= kAxisTolerance))
        bad(where + " needs two unit vectors z and x that are perpendicular to each other.");
    Eigen::Matrix3d axes;
    axes.col(2) = z.normalized();
    axes.col(0) = (x - axes.col(2) * x.dot(axes.col(2))).normalized();
    axes.col(1) = axes.col(2).cross(axes.col(0));
    return {Quat(axes).normalized(), origin};
}

JointType typeOf(const std::string& name) {
    static const std::map<std::string_view, JointType> types{{"rigid", JointType::rigid}, {"revolute", JointType::revolute}, {"slider", JointType::slider},
        {"cylindrical", JointType::cylindrical}, {"pinSlot", JointType::pinSlot}, {"planar", JointType::planar}, {"ball", JointType::ball}};
    return types.at(name);  // the reader has checked the name
}

Range rangeOf(const std::optional<double>& min, const std::optional<double>& max, bool length, const std::string& where) {
    Range r;
    if (min) r.min = numberOf(*min, length, where + ".min");
    if (max) r.max = numberOf(*max, length, where + ".max");
    if (r.min > r.max) bad(where + " has its smallest value above its largest.");
    return r;
}

Joint jointOf(const protocol::AssemblyJoint& in, const std::map<std::string, std::size_t, std::less<>>& parts) {
    const std::string where = "Joint \"" + in.id + "\"";
    Joint out;
    out.id = in.id;
    Link& l = out.link;
    l.type = typeOf(in.type);
    const auto partOf = [&](const std::string& id) {
        const auto it = parts.find(id);
        if (it == parts.end()) bad(where + " names the part \"" + id + "\", which the request does not have.");
        return it->second;
    };
    l.a = partOf(in.a);
    l.b = partOf(in.b);
    if (l.a == l.b) bad(where + " connects the part \"" + in.a + "\" with itself.");

    const Place a = frameOf(in.frameA, where + ", frameA");
    const Place b = frameOf(in.frameB, where + ", frameB");
    // Frame A, then the flip (a half turn about x), then what lies before the motion.
    const Quat onA = in.flip ? (a.turn * Quat(0.0, 1.0, 0.0, 0.0)).normalized() : a.turn;
    Place base;
    if (in.asBuilt) {
        base = placeOf(*in.asBuilt, where + ", asBuilt");
    } else {
        const double angle = numberOf(in.angle, false, where + ", angle");
        base = {Quat(std::cos(angle / 2.0), 0.0, 0.0, std::sin(angle / 2.0)), Vec3(0.0, 0.0, numberOf(in.offset, true, where + ", offset"))};
    }
    l.turnA = (onA * base.turn).normalized();
    l.offA = a.move + onA * base.move;
    l.turnB = b.turn;
    l.offB = b.move;

    const std::size_t count = valueCount(l.type);
    const bool ball = l.type == JointType::ball;
    if (in.values.size() != count) bad(where + " has " + std::to_string(in.values.size()) + " values; its type has " + std::to_string(count) + ".");
    for (std::size_t i = 0; i < count; ++i) l.values[i] = numberOf(in.values[i], isLength(l.type, i), where + ", values[" + std::to_string(i) + "]");

    if (in.limits) {
        if (ball) bad(where + " is a ball joint; its limits are in the field ball.");
        if (in.limits->size() != count) bad(where + " has " + std::to_string(in.limits->size()) + " limits; there is one per value.");
        for (std::size_t i = 0; i < count; ++i) l.range[i] = rangeOf((*in.limits)[i].min, (*in.limits)[i].max, isLength(l.type, i), where + ", limits[" + std::to_string(i) + "]");
    }
    if (in.ball) {
        if (!ball) bad(where + " is no ball joint and has no limits of one.");
        if (in.ball->cone) l.cone = numberOf(*in.ball->cone, false, where + ", ball.cone");
        l.twist = rangeOf(in.ball->twistMin, in.ball->twistMax, false, where + ", ball (twist)");
    }
    if (in.drive) {
        for (const protocol::AssemblyDrive& d : *in.drive) {
            const auto i = static_cast<std::size_t>(d.index);
            if (i >= count) bad(where + " drives the value " + std::to_string(i) + ", which its type does not have.");
            if (out.driven[i]) bad(where + " drives the value " + std::to_string(i) + " twice.");
            out.driven[i] = true;
            out.goal[i] = numberOf(d.value, isLength(l.type, i), where + ", drive");
        }
        if (ball && out.anyDriven() && !(out.driven[0] && out.driven[1] && out.driven[2])) bad(where + " is a ball joint; its three values are driven together.");
    }
    return out;
}

} // namespace

Request readRequest(const protocol::AssemblySolveCommand& command) {
    if (command.parts.size() > protocol::kMaxAssemblyParts) bad("The assembly has " + std::to_string(command.parts.size()) + " parts; one request takes at most " + std::to_string(protocol::kMaxAssemblyParts) + ".");
    if (command.joints.size() > protocol::kMaxAssemblyJoints) bad("The assembly has " + std::to_string(command.joints.size()) + " joints; one request takes at most " + std::to_string(protocol::kMaxAssemblyJoints) + ".");
    Request out;
    for (const protocol::AssemblyPart& p : command.parts) {
        const Place place = placeOf(p.place, "Part \"" + p.id + "\", place");
        out.parts.push_back(Part{p.id, p.fixed, place.turn, place.move, p.place});
    }
    std::sort(out.parts.begin(), out.parts.end(), [](const Part& x, const Part& y) { return x.id < y.id; });
    std::map<std::string, std::size_t, std::less<>> parts;
    for (std::size_t i = 0; i < out.parts.size(); ++i)
        if (!parts.emplace(out.parts[i].id, i).second) bad("The part \"" + out.parts[i].id + "\" is there twice.");
    for (const protocol::AssemblyJoint& j : command.joints) out.joints.push_back(jointOf(j, parts));
    std::sort(out.joints.begin(), out.joints.end(), [](const Joint& x, const Joint& y) { return x.id < y.id; });
    for (std::size_t i = 1; i < out.joints.size(); ++i)
        if (out.joints[i].id == out.joints[i - 1].id) bad("The joint \"" + out.joints[i].id + "\" is there twice.");
    if (command.drag) {
        const auto it = parts.find(command.drag->part);
        if (it == parts.end()) bad("The dragged part \"" + command.drag->part + "\" is not in the request.");
        out.drag = Drag{it->second, pointOf(command.drag->point, "drag.point"), pointOf(command.drag->target, "drag.target")};
    }
    return out;
}

} // namespace hc::assembly
