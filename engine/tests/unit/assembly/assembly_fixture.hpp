// Shared pieces of the assembly tests: an assembly put together in a few lines, linkages whose positions are known by formula, and checks of an
// answer that use plain vector arithmetic of their own.
#pragma once

#include "assembly/joint_equations.hpp"
#include "assembly/solve.hpp"
#include "generated/protocol.hpp"

#include <doctest/doctest.h>

#include <Eigen/Geometry>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <numbers>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace hc::testing {

using assembly::Quat;
using assembly::Vec3;

inline constexpr double kPi = std::numbers::pi;

struct At {
    Vec3 move = Vec3::Zero();
    Quat turn = Quat::Identity();
    Vec3 operator*(const Vec3& p) const { return move + turn * p; }
    At operator*(const At& o) const { return {move + turn * o.move, (turn * o.turn).normalized()}; }
    At inverse() const { return {-(turn.conjugate() * move), turn.conjugate()}; }
};

inline Quat about(const Vec3& axis, double angle) { return Quat(Eigen::AngleAxisd(angle, axis.normalized())); }
inline At turnZ(double angle, const Vec3& move = Vec3::Zero()) { return {move, about(Vec3::UnitZ(), angle)}; }

inline protocol::Vec3 wire(const Vec3& v) {
    protocol::Vec3 out;
    out.x = v.x();
    out.y = v.y();
    out.z = v.z();
    return out;
}
inline protocol::OccurrencePlace wire(const At& at) {
    protocol::OccurrencePlace out;
    out.move = wire(at.move);
    out.turn.x = at.turn.x();
    out.turn.y = at.turn.y();
    out.turn.z = at.turn.z();
    out.turn.w = at.turn.w();
    return out;
}
inline At read(const protocol::OccurrencePlace& p) { return {{p.move.x, p.move.y, p.move.z}, Quat(p.turn.w, p.turn.x, p.turn.y, p.turn.z)}; }

inline protocol::AssemblyFrame frame(const Vec3& origin, const Vec3& z = Vec3::UnitZ(), const Vec3& x = Vec3::UnitX()) {
    protocol::AssemblyFrame f;
    f.origin = wire(origin);
    f.z = wire(z);
    f.x = wire(x);
    return f;
}
inline protocol::AssemblyFrame frame(const At& at) { return frame(at.move, at.turn * Vec3::UnitZ(), at.turn * Vec3::UnitX()); }

// An assembly, and the answers of one request after the other, each starting at the places of the last.
struct Assembly {
    protocol::AssemblySolveCommand c;

    void part(const std::string& id, const At& at, bool fixed = false) {
        protocol::AssemblyPart p;
        p.id = id;
        p.place = wire(at);
        p.fixed = fixed;
        c.parts.push_back(p);
    }
    protocol::AssemblyJoint& joint(const std::string& id, const std::string& type, const std::string& a, const protocol::AssemblyFrame& fa, const std::string& b,
                                   const protocol::AssemblyFrame& fb, std::vector<double> values = {}) {
        protocol::AssemblyJoint j;
        j.id = id;
        j.type = type;
        j.a = a;
        j.b = b;
        j.frameA = fa;
        j.frameB = fb;
        j.values = std::move(values);
        c.joints.push_back(j);
        return c.joints.back();
    }
    protocol::AssemblyJoint& joint(const std::string& id) {
        for (auto& j : c.joints)
            if (j.id == id) return j;
        throw std::runtime_error("no joint " + id);
    }
    At at(const std::string& id) const {
        for (const auto& p : c.parts)
            if (p.id == id) return read(p.place);
        throw std::runtime_error("no part " + id);
    }
    void drive(const std::string& id, double value, int index = 0) {
        protocol::AssemblyDrive d;
        d.index = index;
        d.value = value;
        joint(id).drive = std::vector<protocol::AssemblyDrive>{d};
    }
    void drag(const std::string& part, const Vec3& point, const Vec3& target) {
        protocol::AssemblyDrag d;
        d.part = part;
        d.point = wire(point);
        d.target = wire(target);
        c.drag = d;
    }
    protocol::AssemblyResult ask(std::int64_t steps = assembly::kMostSteps) const { return assembly::solve(c, [] { return false; }, steps); }
    // Asks and goes on from the answer.
    protocol::AssemblyResult go() {
        auto r = ask();
        take(r);
        return r;
    }
    void take(const protocol::AssemblyResult& r) {
        for (const auto& s : r.parts)
            for (auto& p : c.parts)
                if (p.id == s.id) p.place = s.place;
        for (const auto& s : r.joints) joint(s.id).values = s.values;
    }
};

inline double valueOf(const protocol::AssemblyResult& r, const std::string& id, std::size_t index = 0) {
    for (const auto& j : r.joints)
        if (j.id == id) return j.values.at(index);
    throw std::runtime_error("no joint " + id);
}
inline At placeOf(const protocol::AssemblyResult& r, const std::string& id) {
    for (const auto& p : r.parts)
        if (p.id == id) return read(p.place);
    throw std::runtime_error("no part " + id);
}

// The larger of the two rests of all joints.
inline double worstGap(const protocol::AssemblyResult& r) {
    double out = 0.0;
    for (const auto& j : r.joints) out = std::max({out, j.distance, j.angle});
    return out;
}

inline bool sameNumbers(const protocol::AssemblyResult& a, const protocol::AssemblyResult& b) {
    if (a.parts.size() != b.parts.size() || a.joints.size() != b.joints.size() || a.status != b.status || a.iterations != b.iterations || a.dof != b.dof) return false;
    for (std::size_t i = 0; i < a.parts.size(); ++i) {
        const At p = read(a.parts[i].place);
        const At q = read(b.parts[i].place);
        if (a.parts[i].id != b.parts[i].id || p.move != q.move || p.turn.coeffs() != q.turn.coeffs()) return false;
    }
    for (std::size_t i = 0; i < a.joints.size(); ++i)
        if (a.joints[i].values != b.joints[i].values || a.joints[i].id != b.joints[i].id) return false;
    return true;
}

// A flat four-bar linkage in the xy plane: ground from (0, 0) to (ground, 0), crank, coupler, rocker. Every link lies along its own x axis.
struct FourBar {
    double ground = 100.0, crank = 30.0, coupler = 90.0, rocker = 70.0;
    double side = 1.0;  // +1 or -1: which of the two positions

    // The angles of rocker and coupler against the ground for an angle of the crank (law of cosines in the triangle coupler, rocker, diagonal).
    std::pair<double, double> angles(double theta) const {
        const Vec3 p(crank * std::cos(theta), crank * std::sin(theta), 0.0);
        const Vec3 b(ground, 0.0, 0.0);
        const double f = (p - b).norm();
        const double inner = std::acos((rocker * rocker + f * f - coupler * coupler) / (2.0 * rocker * f));
        const double rockerAngle = std::atan2(p.y(), p.x() - ground) - side * inner;
        const Vec3 q = b + rocker * Vec3(std::cos(rockerAngle), std::sin(rockerAngle), 0.0);
        return {rockerAngle, std::atan2(q.y() - p.y(), q.x() - p.x())};
    }
    Assembly at(double theta, const At& place = {}) const {
        const auto [r, k] = angles(theta);
        Assembly a;
        a.part("ground", place, true);
        a.part("crank", place * turnZ(theta));
        a.part("coupler", place * turnZ(k, {crank * std::cos(theta), crank * std::sin(theta), 0.0}));
        a.part("rocker", place * turnZ(r, {ground, 0.0, 0.0}));
        a.joint("j1", "revolute", "ground", frame(Vec3(0, 0, 0)), "crank", frame(Vec3(0, 0, 0)), {theta});
        a.joint("j2", "revolute", "crank", frame(Vec3(crank, 0, 0)), "coupler", frame(Vec3(0, 0, 0)), {k - theta});
        a.joint("j3", "revolute", "rocker", frame(Vec3(rocker, 0, 0)), "coupler", frame(Vec3(coupler, 0, 0)), {k - r});
        a.joint("j4", "revolute", "ground", frame(Vec3(ground, 0, 0)), "rocker", frame(Vec3(0, 0, 0)), {r});
        return a;
    }
};

inline double wrapped(double angle) { return angle - 2.0 * kPi * std::round(angle / (2.0 * kPi)); }

// A small seeded source of numbers, the same on every platform.
class Random {
public:
    explicit Random(std::uint64_t seed) : state_(seed * 0x9e3779b97f4a7c15ull + 0x2545f4914f6cdd1dull) {}
    double unit() {
        state_ ^= state_ << 13;
        state_ ^= state_ >> 7;
        state_ ^= state_ << 17;
        return static_cast<double>(state_ >> 11) / 9007199254740992.0;
    }
    double between(double lo, double hi) { return lo + (hi - lo) * unit(); }
    std::size_t below(std::size_t n) { return std::min(static_cast<std::size_t>(unit() * static_cast<double>(n)), n - 1); }
    Vec3 within(double extent) {
        const double x = between(-extent, extent);
        const double y = between(-extent, extent);
        const double z = between(-extent, extent);
        return {x, y, z};
    }
    Vec3 direction() {
        for (;;) {
            const Vec3 v = within(1.0);
            if (v.norm() > 0.1 && v.norm() <= 1.0) return v.normalized();
        }
    }
    At place(double extent) {
        const Vec3 move = within(extent);
        const Vec3 axis = direction();
        return {move, about(axis, between(-3, 3))};
    }
    template <class T>
    void shuffle(std::vector<T>& v) {
        for (std::size_t i = v.size(); i > 1; --i) std::swap(v[i - 1], v[below(i)]);
    }

private:
    std::uint64_t state_;
};

inline const std::vector<std::string>& jointTypes() {
    static const std::vector<std::string> types{"rigid", "revolute", "slider", "cylindrical", "pinSlot", "planar", "ball"};
    return types;
}

// The motion of a type for its values, written down a second time from the definition in the protocol.
inline At motion(const std::string& type, const std::vector<double>& v) {
    if (type == "revolute") return turnZ(v[0]);
    if (type == "slider") return {{0, 0, v[0]}, Quat::Identity()};
    if (type == "cylindrical") return turnZ(v[1], {0, 0, v[0]});
    if (type == "pinSlot") return turnZ(v[1], {v[0], 0, 0});
    if (type == "planar") return turnZ(v[2], {v[0], v[1], 0});
    if (type == "ball") {
        const Vec3 r(v[0], v[1], v[2]);
        return r.norm() == 0.0 ? At{} : At{Vec3::Zero(), about(r, r.norm())};
    }
    return {};
}
inline std::vector<double> randomValues(Random& r, const std::string& type) {
    const double x = r.between(-40, 40);
    const double y = r.between(-40, 40);
    const double angle = r.between(-2.5, 2.5);
    if (type == "rigid") return {};
    if (type == "revolute") return {angle};
    if (type == "slider") return {x};
    if (type == "cylindrical" || type == "pinSlot") return {x, angle};
    if (type == "planar") return {x, y, angle};
    return {x / 35.0, y / 35.0, angle / 3.0};
}

// A joint between two parts that holds exactly where they are: a random frame on A, random values, and the frame on B that follows.
inline protocol::AssemblyJoint& fittingJoint(Assembly& a, Random& r, const std::string& id, const std::string& type, const std::string& partA, const std::string& partB) {
    const At onA = r.place(60.0);
    const std::vector<double> values = randomValues(r, type);
    const bool flip = r.unit() < 0.5;
    const double offset = r.unit() < 0.5 ? r.between(-20, 20) : 0.0;
    const double angle = r.unit() < 0.5 ? r.between(-3, 3) : 0.0;
    At side = onA;
    if (flip) side = side * At{Vec3::Zero(), about(Vec3::UnitX(), kPi)};
    side = side * turnZ(angle, {0, 0, offset}) * motion(type, values);
    const At onB = a.at(partB).inverse() * (a.at(partA) * side);
    auto& j = a.joint(id, type, partA, frame(onA), partB, frame(onB), values);
    j.flip = flip;
    j.offset = offset;
    j.angle = angle;
    return j;
}

} // namespace hc::testing
