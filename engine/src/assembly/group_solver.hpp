// The numeric part of assembly.solve for one group of parts that hang together: finds places at which every joint holds (damped least squares,
// Levenberg-Marquardt), moves driven values to their targets in small steps and lets a point follow a target.
//
// Every part that is not fixed has six unknowns of its own and every joint brings its own equations; no parts are ever put together into one,
// also not those a rigid joint connects. Each step is the smallest movement that does the job, so the parts stay near where they were.
#pragma once

#include "assembly/block_cholesky.hpp"
#include "assembly/joint_equations.hpp"
#include "core/errors.hpp"

#include <Eigen/Core>

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace hc::assembly {

// The calculation was ended at its limit of steps. Never leaves the module.
struct OutOfSteps {};

// Counts the steps of a request and asks before each whether it was cancelled (EngineError cancelled).
class Budget {
public:
    Budget(std::int64_t most, const CancelCheck& cancelled) : most_(most), cancelled_(cancelled) {}
    void step();
    std::int64_t used() const { return used_; }
    const CancelCheck& cancelled() const { return cancelled_; }
    // The rest of this budget, at most `most` of it; `spend` books what a part of it has used.
    Budget share(std::int64_t most) const { return Budget(std::min(most, most_ - used_), cancelled_); }
    void spend(const Budget& part) { used_ += part.used_; }

private:
    std::int64_t most_;
    std::int64_t used_ = 0;
    const CancelCheck& cancelled_;
};

using Poses = std::vector<Pose>;

struct Group {
    static constexpr int kFixed = -1;
    std::vector<int> slot;    // per part: which block of unknowns is its own, or kFixed
    std::vector<Link> links;
    double size = 1.0;        // mm: how far the joints reach from the pivots of their parts
    std::size_t unknowns = 0; // moving parts

    void numberParts(const std::vector<char>& fixed);
};

// How far the joints are from holding: the largest rest of a length (mm) and of an angle (radians).
struct Misfit {
    double length = 0.0;
    double angle = 0.0;
    double squares = 0.0;  // of the scaled rests
    bool within(double mm, double radians) const { return length <= mm && angle <= radians; }
};

// The joints hold when no rest is larger. A solution that exists is found much more closely; this is the line between "holds" and "does not".
inline constexpr double kHoldsMm = 1e-6;
inline constexpr double kHoldsRad = 1e-8;

struct DriveTarget {
    std::size_t link = 0;
    Values goal{};  // only the values that are set on the link count
};

class GroupSolver {
public:
    GroupSolver(Group& group, Budget& budget);

    Misfit misfit(const Poses& poses) const;

    // Moves the parts until every joint, every set value and every limit holds. False when it ends at a place where they do not and no small
    // movement makes it better; poses is then that place. damping: 1 for a start far off, small for a short step.
    bool fit(Poses& poses, double damping = 1e-2, int mostSteps = 200);

    // Moves the set values of the links to their goals. The joints hold at `poses` before and after; false when a goal is out of reach, then
    // the parts are at the last places on the way. The values of the links are kept up to date, so angles count whole turns.
    bool drive(Poses& poses, const std::vector<DriveTarget>& targets);

    // Brings a point of a part (seen from its pivot) as near to the target as the joints let it. They hold before and after.
    void drag(Poses& poses, std::size_t part, const Vec3& point, const Vec3& target);

    // Takes the values of all links from the places.
    void readAll(const Poses& poses);

    Poses moved(const Poses& poses, const Eigen::VectorXd& step) const;

private:
    Eigen::VectorXd between(const Poses& from, const Poses& to) const;
    // The longest turn (radians) or shift (in sizes of the group) of a part, and the longest turn alone.
    static double largest(const Eigen::VectorXd& step);
    static double largestTurn(const Eigen::VectorXd& step);
    // Adds up the equations at these places: the matrix, the gradient, and how far they are from holding. withLimits: also those limits that
    // are passed.
    Misfit load(const Poses& poses, bool withLimits);
    void addRow(const Link& link, const Row& row, double value);
    Eigen::VectorXd tangent(const Eigen::VectorXd& v) const;

    Group& group_;
    Budget& budget_;
    BlockCholesky matrix_;
    Eigen::VectorXd gradient_;
};

} // namespace hc::assembly
