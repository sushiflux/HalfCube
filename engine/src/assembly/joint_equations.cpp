#include "assembly/joint_equations.hpp"

#include <cmath>
#include <numbers>

namespace hc::assembly {

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kTwoPi = 2.0 * std::numbers::pi;

// A value is a shift along an axis of the joint frame or the turn about its z axis.
enum class Kind { x, y, z, turn };

struct TypeInfo {
    std::size_t values;
    std::array<Kind, 3> kinds;
    std::array<bool, 3> shiftFree;  // along x, y, z
    bool turnFree;                  // about z only
    bool ball;
};

constexpr TypeInfo infoOf(JointType type) {
    switch (type) {
        case JointType::rigid: return {0, {}, {false, false, false}, false, false};
        case JointType::revolute: return {1, {Kind::turn}, {false, false, false}, true, false};
        case JointType::slider: return {1, {Kind::z}, {false, false, true}, false, false};
        case JointType::cylindrical: return {2, {Kind::z, Kind::turn}, {false, false, true}, true, false};
        case JointType::pinSlot: return {2, {Kind::x, Kind::turn}, {true, false, false}, true, false};
        case JointType::planar: return {3, {Kind::x, Kind::y, Kind::turn}, {true, true, false}, true, false};
        case JointType::ball: return {3, {}, {false, false, false}, false, true};
    }
    return {};
}

double wrapped(double angle) { return angle - kTwoPi * std::round(angle / kTwoPi); }

Quat withPositiveW(const Quat& q) { return q.w() < 0.0 ? Quat(-q.w(), -q.x(), -q.y(), -q.z()) : q; }

Eigen::Matrix3d crossMatrix(const Vec3& v) {
    Eigen::Matrix3d m;
    m << 0.0, -v.z(), v.y(), v.z(), 0.0, -v.x(), -v.y(), v.x(), 0.0;
    return m;
}

// The motion of side B in the frame of side A, and how a small movement of the two parts changes it.
class Motion {
public:
    Motion(const Link& link, const Pose& a, const Pose& b, double size) : size_(size) {
        const Quat frameA = a.turn * link.turnA;
        axes_ = frameA.toRotationMatrix();
        leverA_ = a.turn * link.offA;
        leverB_ = b.turn * link.offB;
        between_ = (b.at - a.at) + (leverB_ - leverA_);
        move = axes_.transpose() * between_;
        turn = withPositiveW((frameA.conjugate() * (b.turn * link.turnB)).normalized());
    }

    // The row of a shift along axis k of the frame of A, divided by the size.
    Row shiftRow(int k) const {
        const Vec3 u = axes_.col(k);
        Row r;
        r.segment<3>(0) = -u.transpose();
        r.segment<3>(3) = -(leverA_ + between_).cross(u).transpose() / size_;
        r.segment<3>(6) = u.transpose();
        r.segment<3>(9) = leverB_.cross(u).transpose() / size_;
        return r;
    }

    // The row of a number that changes by w * (small turn of B against A, in the frame of A).
    Row turnRow(const Vec3& w) const {
        const Vec3 world = axes_ * w;
        Row r = Row::Zero();
        r.segment<3>(3) = -world.transpose();
        r.segment<3>(9) = world.transpose();
        return r;
    }

    // The turn about z (of the turn taken apart into tilt and turn about z), -pi to pi.
    double twist() const { return 2.0 * std::atan2(turn.z(), turn.w()); }

    // False when the axis is tilted by half a turn: there is no turn about z then.
    bool twistChange(Vec3& w) const {
        const double d = turn.w() * turn.w() + turn.z() * turn.z();
        if (d < 1e-12) return false;
        w = Vec3((turn.w() * turn.y() + turn.z() * turn.x()) / d, (turn.z() * turn.y() - turn.w() * turn.x()) / d, 1.0);
        return true;
    }

    // The tilt of the z axis: its angle (0 to pi, so an axis that points the other way is half a turn off and not "parallel") and the axis it
    // tilts about, which lies in the xy plane. Without a tilt, or at exactly half a turn, x stands for it.
    double tilt(Vec3& about) const {
        const Vec3 z = turn * Vec3::UnitZ();
        const double s = std::hypot(z.x(), z.y());
        about = s > 1e-15 ? Vec3(-z.y() / s, z.x() / s, 0.0) : Vec3::UnitX();
        return std::atan2(s, z.z());
    }

    Vec3 move;
    Quat turn;  // w is not negative

private:
    double size_;
    Eigen::Matrix3d axes_;
    Vec3 leverA_, leverB_, between_;
};

// "The turn is `target`": three equations, the rotation vector that is left.
void addWholeTurn(const Motion& m, const Quat& target, Rows& out) {
    const Vec3 r = vectorOf(m.turn * target.conjugate());
    const double theta = r.norm();
    const Eigen::Matrix3d cross = crossMatrix(r);
    const double half = theta / 2.0;
    const double k = theta < 1e-4 ? 1.0 / 12.0 : (1.0 - half * std::cos(half) / std::sin(half)) / (theta * theta);
    const Eigen::Matrix3d change = Eigen::Matrix3d::Identity() - 0.5 * cross + k * cross * cross;
    for (int i = 0; i < 3; ++i) out.add(r[i], m.turnRow(change.row(i).transpose()), false);
}

// "The z axes are parallel and point the same way": two equations, the tilt as a vector in the xy plane.
void addTilt(const Motion& m, Rows& out) {
    Vec3 n;
    const double angle = m.tilt(n);
    const Vec3 e = Vec3::UnitZ().cross(n);
    const double s = std::sin(angle);
    // Sideways the vector turns by angle / sin(angle). Near half a turn that grows without bound; the direction hardly matters there.
    const double side = angle < 1e-8 ? 1.0 : std::min(angle / std::max(s, 1e-300), 10.0);
    const Vec3 sideways = side * (std::cos(angle) * e + s * Vec3::UnitZ());
    for (int i = 0; i < 2; ++i) out.add(angle * n[i], m.turnRow(n[i] * n + e[i] * sideways), false);
}

double angleNear(double raw, double previous) { return previous + wrapped(raw - previous); }

int axisOf(Kind kind) { return kind == Kind::x ? 0 : kind == Kind::y ? 1 : 2; }

struct Placed {
    Vec3 move;
    Quat turn;
};

Placed motionOf(const Link& link, const Values& v) {
    Placed out{Vec3::Zero(), Quat::Identity()};
    const TypeInfo info = infoOf(link.type);
    if (info.ball) {
        out.turn = turnOf(Vec3(v[0], v[1], v[2]));
        return out;
    }
    for (std::size_t i = 0; i < info.values; ++i) {
        if (info.kinds[i] == Kind::turn) out.turn = Quat(std::cos(v[i] / 2.0), 0.0, 0.0, std::sin(v[i] / 2.0));
        else out.move[axisOf(info.kinds[i])] = v[i];
    }
    return out;
}

} // namespace

std::size_t valueCount(JointType type) { return infoOf(type).values; }

bool isLength(JointType type, std::size_t index) {
    const TypeInfo info = infoOf(type);
    return !info.ball && index < info.values && info.kinds[index] != Kind::turn;
}

Quat turnOf(const Vec3& v) {
    const double angle = v.norm();
    if (angle < 1e-300) return Quat::Identity();
    const double s = std::sin(angle / 2.0) / angle;
    return Quat(std::cos(angle / 2.0), v.x() * s, v.y() * s, v.z() * s);
}

Vec3 vectorOf(const Quat& turn) {
    const Quat q = withPositiveW(turn);
    const double s = q.vec().norm();
    if (s < 1e-300) return Vec3::Zero();
    Vec3 axis = q.vec() / s;
    const double angle = 2.0 * std::atan2(s, q.w());
    if (kPi - angle < 1e-12) {
        // Both signs of the axis are the same half turn: always the same one is taken.
        const double first = std::abs(axis.x()) > 1e-12 ? axis.x() : std::abs(axis.y()) > 1e-12 ? axis.y() : axis.z();
        if (first < 0.0) axis = -axis;
    }
    return axis * angle;
}

void jointEquations(const Link& link, const Pose& a, const Pose& b, double size, Rows& out) {
    const TypeInfo info = infoOf(link.type);
    const Motion m(link, a, b, size);
    for (int k = 0; k < 3; ++k)
        if (!info.shiftFree[static_cast<std::size_t>(k)]) out.add(m.move[k] / size, m.shiftRow(k), true);
    if (info.ball) return;
    if (info.turnFree) addTilt(m, out);
    else addWholeTurn(m, Quat::Identity(), out);
}

void setEquations(const Link& link, const Pose& a, const Pose& b, double size, Rows& out) {
    const TypeInfo info = infoOf(link.type);
    if (!link.set[0] && !link.set[1] && !link.set[2]) return;
    const Motion m(link, a, b, size);
    if (info.ball) {
        addWholeTurn(m, turnOf(Vec3(link.target[0], link.target[1], link.target[2])), out);
        return;
    }
    for (std::size_t i = 0; i < info.values; ++i) {
        if (!link.set[i]) continue;
        if (info.kinds[i] == Kind::turn) {
            Vec3 w;
            if (m.twistChange(w)) out.add(wrapped(m.twist() - link.target[i]), m.turnRow(w), false);
        } else {
            const int k = axisOf(info.kinds[i]);
            out.add((m.move[k] - link.target[i]) / size, m.shiftRow(k), true);
        }
    }
}

void limitRooms(const Link& link, const Pose& a, const Pose& b, double size, Rows& out) {
    const TypeInfo info = infoOf(link.type);
    const auto between = [&](double value, const Range& range, double scale, const Row& row, bool length) {
        if (std::isfinite(range.min)) out.add((value - range.min) / scale, row, length);
        if (std::isfinite(range.max)) out.add((range.max - value) / scale, -row, length);
    };
    const auto bounded = [](const Range& r) { return std::isfinite(r.min) || std::isfinite(r.max); };
    if (info.ball) {
        if (link.set[0] || (!link.cone && !bounded(link.twist))) return;
        const Motion m(link, a, b, size);
        if (link.cone) {
            Vec3 n;
            const double angle = m.tilt(n);
            out.add(*link.cone - angle, -m.turnRow(n), false);
        }
        Vec3 w;
        if (bounded(link.twist) && m.twistChange(w)) between(m.twist(), link.twist, 1.0, m.turnRow(w), false);
        return;
    }
    bool any = false;
    for (std::size_t i = 0; i < info.values; ++i) any = any || (!link.set[i] && bounded(link.range[i]));
    if (!any) return;
    const Motion m(link, a, b, size);
    for (std::size_t i = 0; i < info.values; ++i) {
        if (link.set[i] || !bounded(link.range[i])) continue;
        if (info.kinds[i] == Kind::turn) {
            Vec3 w;
            if (m.twistChange(w)) between(angleNear(m.twist(), link.values[i]), link.range[i], 1.0, m.turnRow(w), false);
        } else {
            const int k = axisOf(info.kinds[i]);
            between(m.move[k], link.range[i], size, m.shiftRow(k), true);
        }
    }
}

Values readValues(const Link& link, const Pose& a, const Pose& b) {
    const TypeInfo info = infoOf(link.type);
    const Motion m(link, a, b, 1.0);
    Values out{};
    if (info.ball) {
        const Vec3 near(link.values[0], link.values[1], link.values[2]);
        const double s = m.turn.vec().norm();
        Vec3 v = Vec3::Zero();
        if (s < 1e-12) {
            // No turn, or whole turns: the axis is the last one.
            const double l = near.norm();
            const double turns = std::round(l / kTwoPi);
            if (turns > 0.0) v = near / l * (kTwoPi * turns);
        } else {
            const Vec3 axis = m.turn.vec() / s;
            const double angle = 2.0 * std::atan2(s, m.turn.w());
            v = axis * (angle + kTwoPi * std::round((near.dot(axis) - angle) / kTwoPi));
        }
        return {v.x(), v.y(), v.z()};
    }
    for (std::size_t i = 0; i < info.values; ++i)
        out[i] = info.kinds[i] == Kind::turn ? angleNear(m.twist(), link.values[i]) : m.move[axisOf(info.kinds[i])];
    return out;
}

Gap gapOf(const Link& link, const Values& values, const Pose& a, const Pose& b) {
    const Motion m(link, a, b, 1.0);
    const Placed wanted = motionOf(link, values);
    return {(m.move - wanted.move).norm(), vectorOf(m.turn * wanted.turn.conjugate()).norm()};
}

Values cutToLimits(const Link& link, const Values& values) {
    const TypeInfo info = infoOf(link.type);
    Values out = values;
    if (!info.ball) {
        for (std::size_t i = 0; i < info.values; ++i) out[i] = std::min(std::max(values[i], link.range[i].min), link.range[i].max);
        return out;
    }
    // The turn is taken apart into the tilt of the axis and the turn about z; each is cut on its own.
    const Quat q = withPositiveW(turnOf(Vec3(values[0], values[1], values[2])));
    const double l = std::hypot(q.w(), q.z());
    const Quat about = l < 1e-12 ? Quat::Identity() : Quat(q.w() / l, 0.0, 0.0, q.z() / l);
    Quat swing = (q * about.conjugate()).normalized();
    double twist = l < 1e-12 ? 0.0 : 2.0 * std::atan2(q.z(), q.w());
    bool changed = false;
    const double tilt = 2.0 * std::atan2(swing.vec().norm(), swing.w());
    if (link.cone && *link.cone < kPi && tilt > *link.cone) {
        swing = turnOf(Vec3(swing.x(), swing.y(), 0.0).normalized() * *link.cone);
        changed = true;
    }
    const double cut = std::min(std::max(twist, link.twist.min), link.twist.max);
    if (cut != twist) {
        twist = cut;
        changed = true;
    }
    if (!changed) return out;
    const Quat turned = withPositiveW(swing * Quat(std::cos(twist / 2.0), 0.0, 0.0, std::sin(twist / 2.0)));
    const double s = turned.vec().norm();
    if (s < 1e-12) return {0.0, 0.0, 0.0};
    const Vec3 axis = turned.vec() / s;
    const double angle = 2.0 * std::atan2(s, turned.w());
    const Vec3 v = axis * (angle + kTwoPi * std::round((Vec3(values[0], values[1], values[2]).dot(axis) - angle) / kTwoPi));
    return {v.x(), v.y(), v.z()};
}

Pose placeFromA(const Link& link, const Values& values, const Pose& a) {
    const Placed motion = motionOf(link, values);
    const Quat frame = a.turn * link.turnA;
    Pose b;
    b.turn = (frame * motion.turn * link.turnB.conjugate()).normalized();
    b.at = a.at + a.turn * link.offA + frame * motion.move - b.turn * link.offB;
    return b;
}

Pose placeFromB(const Link& link, const Values& values, const Pose& b) {
    const Placed motion = motionOf(link, values);
    const Quat frame = b.turn * link.turnB * motion.turn.conjugate();
    Pose a;
    a.turn = (frame * link.turnA.conjugate()).normalized();
    a.at = b.at + b.turn * link.offB - frame * motion.move - a.turn * link.offA;
    return a;
}

} // namespace hc::assembly
