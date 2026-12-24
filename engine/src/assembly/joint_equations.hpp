// The joints of an assembly as equations. A joint is two frames, one on each part; what the motion between them may not do is zero. Every
// type is handled the same way, the rigid one too: it simply has six equations and no value. Positions only, no masses and no forces.
//
// Conventions (those of app/src/assembly, which places assemblies without loops with the same formulas):
//   place(B) = place(A) * frame A * flip * (offset, angle or as built) * motion(values) * inverse(frame B)
// The values of a type are listed at protocol AssemblyJoint.type. An angle is read as the turn about z and continues the last value over whole turns.
//
// Scaling: lengths are divided by the size of the group (Group in group_solver.hpp), so a millimetre and a radian weigh about the same.
#pragma once

#include <Eigen/Core>
#include <Eigen/Geometry>

#include <array>
#include <cstddef>
#include <limits>
#include <optional>

namespace hc::assembly {

using Vec3 = Eigen::Vector3d;
using Quat = Eigen::Quaterniond;

// Where a part is: its orientation and the place of its pivot (a point of the part near its joints), in the coordinates of the group.
struct Pose {
    Quat turn = Quat::Identity();
    Vec3 at = Vec3::Zero();
};

enum class JointType { rigid, revolute, slider, cylindrical, pinSlot, planar, ball };

struct Range {
    double min = -std::numeric_limits<double>::infinity();
    double max = std::numeric_limits<double>::infinity();
};

// How many free values a type has, and which of them are lengths.
std::size_t valueCount(JointType type);
bool isLength(JointType type, std::size_t index);

using Values = std::array<double, 3>;

struct Link {
    std::size_t a = 0;  // index of the part of side A, then of side B
    std::size_t b = 0;
    JointType type = JointType::rigid;
    // The two frames seen from the pivots of their parts: frame A with the flip and the base, and frame B.
    Quat turnA = Quat::Identity();
    Quat turnB = Quat::Identity();
    Vec3 offA = Vec3::Zero();
    Vec3 offB = Vec3::Zero();
    Values values{};  // the last values: the whole turns an angle is in
    // Values that must be `target`: kept ones and driven ones. For a ball all three or none.
    std::array<bool, 3> set{};
    Values target{};
    std::array<Range, 3> range{};
    std::optional<double> cone;  // ball only
    Range twist;                 // ball only
};

// One row: how a number of the joint changes when the two parts move. Columns 0 to 5 are part A, 6 to 11 part B, each first the shift of the
// pivot (divided by the size) and then a small turn about the pivot.
using Row = Eigen::Matrix<double, 1, 12>;

struct Rows {
    static constexpr int kMost = 18;
    int count = 0;
    Eigen::Matrix<double, kMost, 12, Eigen::RowMajor> change = Eigen::Matrix<double, kMost, 12, Eigen::RowMajor>::Zero();
    std::array<double, kMost> value{};   // what is to be zero; lengths divided by the size
    std::array<bool, kMost> length{};
    void add(double v, const Row& row, bool isLengthRow) {
        change.row(count) = row;
        value[static_cast<std::size_t>(count)] = v;
        length[static_cast<std::size_t>(count)] = isLengthRow;
        ++count;
    }
};

// The equations of the type itself.
void jointEquations(const Link& link, const Pose& a, const Pose& b, double size, Rows& out);
// The equations "value = target" of the values that are set.
void setEquations(const Link& link, const Pose& a, const Pose& b, double size, Rows& out);
// One row per limit of a value that is not set: how far the value still is from it (negative: beyond it). The row says how that room grows.
void limitRooms(const Link& link, const Pose& a, const Pose& b, double size, Rows& out);

// The values at the given places, angles nearest to link.values.
Values readValues(const Link& link, const Pose& a, const Pose& b);

// How far the parts are from the nearest place the joint can make with these values: mm and radians.
struct Gap {
    double distance = 0.0;
    double angle = 0.0;
};
Gap gapOf(const Link& link, const Values& values, const Pose& a, const Pose& b);

// The values cut to their limits.
Values cutToLimits(const Link& link, const Values& values);

// Part B from part A and the values, and the other way round.
Pose placeFromA(const Link& link, const Values& values, const Pose& a);
Pose placeFromB(const Link& link, const Values& values, const Pose& b);

// The turn of a rotation vector, and the rotation vector of a turn (0 to pi; at a half turn the first component that is not zero is positive).
Quat turnOf(const Vec3& vector);
Vec3 vectorOf(const Quat& turn);

} // namespace hc::assembly
