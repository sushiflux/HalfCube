#include "assembly/group_solver.hpp"

#include <Eigen/Eigenvalues>

#include <algorithm>
#include <cmath>
#include <limits>
#include <optional>

namespace hc::assembly {

namespace {

// The largest turn of a part in one step, radians. Shifts need no such bound: the equations are straight in them.
constexpr double kLongestTurn = 0.5;
// The largest turn (radians) or shift (in sizes of the group) of one step of driving and of dragging. Short enough that a linkage cannot change
// to its other position in between.
constexpr double kDriveStep = 0.1;
constexpr double kDragStep = 0.25;
// A step that ended this near to where it was expected went straight: the next one may shift the parts farther, so a long way along a slider does
// not take thousands of steps when the joints are small.
constexpr double kStraight = 1e-2;
// Below this a step of driving is not divided any further: the goal is out of reach.
constexpr double kShortestDrive = 1e-7;
constexpr int kMostDragSteps = 200;
// A limit counts as touched when this little room is left (radians, or sizes of the group).
constexpr double kTouching = 1e-9;

std::vector<std::pair<std::size_t, std::size_t>> pairsOf(const Group& group) {
    std::vector<std::pair<std::size_t, std::size_t>> out;
    for (const Link& l : group.links)
        if (group.slot[l.a] != Group::kFixed && group.slot[l.b] != Group::kFixed)
            out.emplace_back(static_cast<std::size_t>(group.slot[l.a]), static_cast<std::size_t>(group.slot[l.b]));
    return out;
}

Eigen::Index at(int slot) { return static_cast<Eigen::Index>(slot) * 6; }

} // namespace

void Budget::step() {
    throwIfCancelled(cancelled_, "The calculation of the assembly");
    if (used_ >= most_) throw OutOfSteps{};
    ++used_;
}

void Group::numberParts(const std::vector<char>& fixed) {
    slot.assign(fixed.size(), kFixed);
    unknowns = 0;
    for (std::size_t i = 0; i < fixed.size(); ++i)
        if (!fixed[i]) slot[i] = static_cast<int>(unknowns++);
}

GroupSolver::GroupSolver(Group& group, Budget& budget)
    : group_(group), budget_(budget), matrix_(group.unknowns, pairsOf(group)), gradient_(Eigen::VectorXd::Zero(static_cast<Eigen::Index>(6 * group.unknowns))) {}

Poses GroupSolver::moved(const Poses& poses, const Eigen::VectorXd& step) const {
    Poses out = poses;
    for (std::size_t i = 0; i < poses.size(); ++i) {
        if (group_.slot[i] == Group::kFixed) continue;
        const Eigen::Index k = at(group_.slot[i]);
        out[i].at += group_.size * step.segment<3>(k);
        out[i].turn = (turnOf(step.segment<3>(k + 3)) * poses[i].turn).normalized();
    }
    return out;
}

Eigen::VectorXd GroupSolver::between(const Poses& from, const Poses& to) const {
    Eigen::VectorXd out(gradient_.size());
    for (std::size_t i = 0; i < from.size(); ++i) {
        if (group_.slot[i] == Group::kFixed) continue;
        const Eigen::Index k = at(group_.slot[i]);
        out.segment<3>(k) = (to[i].at - from[i].at) / group_.size;
        out.segment<3>(k + 3) = vectorOf(to[i].turn * from[i].turn.conjugate());
    }
    return out;
}

double GroupSolver::largest(const Eigen::VectorXd& step) {
    double out = largestTurn(step);
    for (Eigen::Index k = 0; k + 6 <= step.size(); k += 6) out = std::max(out, step.segment<3>(k).norm());
    return out;
}

double GroupSolver::largestTurn(const Eigen::VectorXd& step) {
    double out = 0.0;
    for (Eigen::Index k = 0; k + 6 <= step.size(); k += 6) out = std::max(out, step.segment<3>(k + 3).norm());
    return out;
}

void GroupSolver::addRow(const Link& link, const Row& row, double value) {
    const int a = group_.slot[link.a];
    const int b = group_.slot[link.b];
    const Eigen::Matrix<double, 6, 1> ra = row.head<6>().transpose();
    const Eigen::Matrix<double, 6, 1> rb = row.tail<6>().transpose();
    if (a != Group::kFixed) {
        matrix_.add(static_cast<std::size_t>(a), static_cast<std::size_t>(a), ra * ra.transpose());
        gradient_.segment<6>(at(a)) += value * ra;
    }
    if (b != Group::kFixed) {
        matrix_.add(static_cast<std::size_t>(b), static_cast<std::size_t>(b), rb * rb.transpose());
        gradient_.segment<6>(at(b)) += value * rb;
    }
    if (a != Group::kFixed && b != Group::kFixed) matrix_.add(static_cast<std::size_t>(a), static_cast<std::size_t>(b), ra * rb.transpose());
}

namespace {

void count(const Rows& rows, int i, double size, Misfit& out) {
    const double v = rows.value[static_cast<std::size_t>(i)];
    out.squares += v * v;
    if (rows.length[static_cast<std::size_t>(i)]) out.length = std::max(out.length, std::abs(v) * size);
    else out.angle = std::max(out.angle, std::abs(v));
    if (!std::isfinite(v)) out.squares = out.length = out.angle = std::numeric_limits<double>::infinity();
}

} // namespace

Misfit GroupSolver::misfit(const Poses& poses) const {
    Misfit out;
    for (const Link& l : group_.links) {
        Rows rows;
        jointEquations(l, poses[l.a], poses[l.b], group_.size, rows);
        setEquations(l, poses[l.a], poses[l.b], group_.size, rows);
        for (int i = 0; i < rows.count; ++i) count(rows, i, group_.size, out);
        Rows rooms;
        limitRooms(l, poses[l.a], poses[l.b], group_.size, rooms);
        for (int i = 0; i < rooms.count; ++i)
            if (rooms.value[static_cast<std::size_t>(i)] < 0.0) count(rooms, i, group_.size, out);
    }
    return out;
}

Misfit GroupSolver::load(const Poses& poses, bool withLimits) {
    matrix_.clear();
    gradient_.setZero();
    Misfit out;
    for (const Link& l : group_.links) {
        Rows rows;
        jointEquations(l, poses[l.a], poses[l.b], group_.size, rows);
        setEquations(l, poses[l.a], poses[l.b], group_.size, rows);
        for (int i = 0; i < rows.count; ++i) {
            count(rows, i, group_.size, out);
            addRow(l, rows.change.row(i), rows.value[static_cast<std::size_t>(i)]);
        }
        if (!withLimits) continue;
        Rows rooms;
        limitRooms(l, poses[l.a], poses[l.b], group_.size, rooms);
        for (int i = 0; i < rooms.count; ++i) {
            const double room = rooms.value[static_cast<std::size_t>(i)];
            if (!(room < 0.0)) continue;
            count(rooms, i, group_.size, out);
            addRow(l, rooms.change.row(i), room);
        }
    }
    return out;
}

bool GroupSolver::fit(Poses& poses, double damping, int mostSteps) {
    Misfit now = load(poses, true);
    // As close as the arithmetic gets: the loop ends by itself when a step brings nothing any more.
    const auto exact = [&] { return std::sqrt(now.squares) <= 1e-14; };
    const auto holds = [&] { return now.within(kHoldsMm, kHoldsRad); };
    for (int i = 0; i < mostSteps && !exact(); ++i) {
        budget_.step();
        // The damping falls with the rest, so the last steps are Newton steps and the number of exact digits doubles with each. The smallest
        // one keeps repeated equations and free directions solvable.
        const double lambda = std::max(1e-11, damping * std::min(1.0, now.squares));
        if (!matrix_.factor(lambda)) return false;
        Eigen::VectorXd step = matrix_.solve(-gradient_);
        const double slope = -gradient_.dot(step);               // = step * (H + lambda) * step
        const double curve = slope - lambda * step.squaredNorm();  // = step * H * step
        if (!step.allFinite()) return false;
        const double turn = largestTurn(step);
        const double cut = turn > kLongestTurn ? kLongestTurn / turn : 1.0;
        step *= cut;
        const double expected = 2.0 * cut * slope - cut * cut * curve;  // how much the sum of squares should fall
        if (damping <= 1.0 && cut == 1.0 && expected <= 1e-5 * now.squares) return holds();
        Poses next = moved(poses, step);
        const Misfit then = misfit(next);
        if (then.squares < now.squares) {
            const double ratio = (now.squares - then.squares) / expected;
            const bool small = holds() && then.squares > 0.25 * now.squares;
            poses = std::move(next);
            now = load(poses, true);
            if (small) return true;
            if (ratio > 0.75) damping = std::max(damping / 4.0, 1e-9);
            else if (ratio < 0.25) damping *= 4.0;
        } else {
            if (holds()) return true;
            damping *= 8.0;
            if (damping > 1e9) return false;
        }
    }
    return holds();
}

void GroupSolver::readAll(const Poses& poses) {
    for (Link& l : group_.links) l.values = readValues(l, poses[l.a], poses[l.b]);
}

bool GroupSolver::drive(Poses& poses, const std::vector<DriveTarget>& targets) {
    std::vector<Values> from;
    double turns = 0.0;   // the longest way of an angle, radians
    double shifts = 0.0;  // the longest way of a length, in sizes of the group
    for (const DriveTarget& t : targets) {
        const Link& l = group_.links[t.link];
        from.push_back(l.values);
        for (std::size_t i = 0; i < valueCount(l.type); ++i)
            if (l.set[i] && isLength(l.type, i)) shifts = std::max(shifts, std::abs(t.goal[i] - l.values[i]) / group_.size);
            else if (l.set[i]) turns = std::max(turns, std::abs(t.goal[i] - l.values[i]));
    }
    const double span = std::max(turns, shifts);
    const auto aim = [&](double t) {
        for (std::size_t k = 0; k < targets.size(); ++k) {
            Link& l = group_.links[targets[k].link];
            for (std::size_t i = 0; i < 3; ++i) l.target[i] = t >= 1.0 ? targets[k].goal[i] : from[k][i] + t * (targets[k].goal[i] - from[k][i]);
        }
    };
    double done = 0.0;
    double step = span > kDriveStep ? kDriveStep / span : 1.0;
    const double longest = turns > kDriveStep ? kDriveStep / turns : 1.0;
    // The last step, to go on in the same direction: where two positions of a linkage meet, it stays on the one it is on.
    std::optional<Eigen::VectorXd> before;
    double stepBefore = 1.0;
    while (done < 1.0) {
        const double to = done + step >= 1.0 - 1e-12 ? 1.0 : done + step;
        aim(to);
        Eigen::VectorXd expected;
        if (before) {
            expected = *before * ((to - done) / stepBefore);
        } else {
            // The first one: the smallest movement that changes the values as wanted.
            load(poses, false);
            budget_.step();
            expected = matrix_.factor(1e-11) ? matrix_.solve(-gradient_) : Eigen::VectorXd::Zero(gradient_.size());
        }
        bool good = false;
        bool straight = false;
        Poses next = poses;
        if (largestTurn(expected) <= kLongestTurn) {
            next = moved(poses, expected);
            good = fit(next, 1e-6, 40);
            if (good) {
                const Eigen::VectorXd way = between(poses, next);
                const double length = largest(way);
                // A movement that is not about the expected one has jumped to another position, or is too long to tell.
                const double off = largest(way - expected);
                good = largestTurn(way) <= kLongestTurn && (length < 2e-3 || off <= 0.35 * std::min(length, kLongestTurn));
                if (good) {
                    straight = length <= kDriveStep || (off <= kStraight && largestTurn(way) <= kDriveStep);
                    before = way;
                    stepBefore = to - done;
                }
            }
        }
        if (good) {
            poses = std::move(next);
            readAll(poses);
            done = to;
            if (straight) step = std::min(step * 1.5, longest);
        } else {
            step /= 4.0;
            if (step * span < kShortestDrive) {
                aim(done);
                return false;
            }
        }
    }
    return true;
}

// The part of a movement that changes none of the equations that are loaded and factored with kTangentDamping.
namespace {
constexpr double kTangentDamping = 1e-9;
}
Eigen::VectorXd GroupSolver::tangent(const Eigen::VectorXd& v) const {
    return matrix_.solve(matrix_.solve(v) * kTangentDamping) * kTangentDamping;
}

void GroupSolver::drag(Poses& poses, std::size_t part, const Vec3& point, const Vec3& target) {
    const int slot = group_.slot[part];
    if (slot == Group::kFixed) return;
    const auto offset = [&](const Poses& p) { return Vec3((p[part].at + p[part].turn * point - target) / group_.size); };
    struct Stop {
        const Link* link;
        Row row;  // how the room to the limit grows
    };
    double damping = 1e-9;
    double radius = kDragStep;
    for (int round = 0; round < kMostDragSteps; ++round) {
        const Vec3 e = offset(poses);
        if (e.norm() <= 1e-13) return;
        // How the point moves with the part.
        const Vec3 lever = poses[part].turn * point / group_.size;
        Eigen::Matrix<double, 3, 6> follow;
        follow.leftCols<3>().setIdentity();
        follow.rightCols<3>() << 0.0, lever.z(), -lever.y(), -lever.z(), 0.0, lever.x(), lever.y(), -lever.x(), 0.0;

        std::vector<Stop> stops;  // limits the parts stand at
        for (const Link& l : group_.links) {
            Rows rooms;
            limitRooms(l, poses[l.a], poses[l.b], group_.size, rooms);
            for (int i = 0; i < rooms.count; ++i)
                if (rooms.value[static_cast<std::size_t>(i)] <= kTouching) stops.push_back({&l, rooms.change.row(i)});
        }
        const auto growth = [&](const Stop& s, const Eigen::VectorXd& step) {
            double out = 0.0;
            if (group_.slot[s.link->a] != Group::kFixed) out += s.row.head<6>().dot(step.segment<6>(at(group_.slot[s.link->a])));
            if (group_.slot[s.link->b] != Group::kFixed) out += s.row.tail<6>().dot(step.segment<6>(at(group_.slot[s.link->b])));
            return out;
        };
        // A limit the movement would pass is an equation for this step; one that holds the movement back although it would leave the limit is not.
        std::vector<char> held(stops.size(), 0);
        std::vector<char> released(stops.size(), 0);
        Eigen::VectorXd step;
        Vec3 expected = e;
        for (std::size_t pass = 0; pass <= 2 * stops.size(); ++pass) {
            budget_.step();
            load(poses, false);
            for (std::size_t i = 0; i < stops.size(); ++i)
                if (held[i]) addRow(*stops[i].link, stops[i].row, 0.0);
            if (!matrix_.factor(kTangentDamping)) return;
            Eigen::Matrix<double, Eigen::Dynamic, 3> ways(gradient_.size(), 3);  // allowed movements that move the point
            for (int k = 0; k < 3; ++k) {
                Eigen::VectorXd v = Eigen::VectorXd::Zero(gradient_.size());
                v.segment<6>(at(slot)) = follow.row(k).transpose();
                ways.col(k) = tangent(v);
            }
            const Eigen::Matrix3d reach = follow * ways.middleRows<6>(at(slot));
            const Eigen::SelfAdjointEigenSolver<Eigen::Matrix3d> axes(0.5 * (reach + reach.transpose()));
            const Vec3 along = axes.eigenvectors().transpose() * e;
            // The smallest movement that brings the point to the target, as far as the point can move at all; more damping makes it shorter.
            double shorter = damping;
            Vec3 weights;
            for (;;) {
                for (int k = 0; k < 3; ++k) {
                    const double s = axes.eigenvalues()[k];
                    weights[k] = s > 1e-7 ? along[k] / (s + shorter) : 0.0;
                }
                weights = axes.eigenvectors() * weights;
                step = -(ways * weights);
                if (largest(step) <= radius && largestTurn(step) <= kDragStep) break;
                shorter = std::max(shorter * 4.0, 1e-6);
            }
            expected = e + follow * step.segment<6>(at(slot));
            bool again = false;
            for (std::size_t i = 0; i < stops.size(); ++i)
                if (!held[i] && !released[i] && growth(stops[i], step) < -1e-12) held[i] = again = true;
            if (!again && std::find(held.begin(), held.end(), char{1}) != held.end()) {
                // What the held limits push back against: positive where the movement would pass the limit without them.
                Eigen::VectorXd whole = Eigen::VectorXd::Zero(gradient_.size());
                whole.segment<6>(at(slot)) = follow.transpose() * weights;
                const Eigen::VectorXd push = matrix_.solve(whole + step);
                std::size_t worst = stops.size();
                double most = -1e-6 * weights.norm();
                for (std::size_t i = 0; i < stops.size(); ++i)
                    if (held[i] && growth(stops[i], push) < most) {
                        most = growth(stops[i], push);
                        worst = i;
                    }
                if (worst < stops.size()) {
                    held[worst] = 0;
                    released[worst] = 1;
                    again = true;
                }
            }
            if (!again) break;
        }
        if (e.norm() - expected.norm() <= 1e-10) return;

        const double length = largest(step);
        Poses next = moved(poses, step);
        const Poses wished = next;
        const bool fits = fit(next, 1e-6, 40);
        const double off = fits ? largest(between(wished, next)) : 0.0;
        const bool good = fits && (length < 1e-3 || off <= 0.5 * std::min(length, kDragStep));
        if (!good) {
            radius = 0.25 * length;
            if (radius < 1e-9) return;
            continue;
        }
        const double gain = e.norm() - offset(next).norm();
        if (gain <= 0.0) {
            damping = std::max(damping * 8.0, 1e-3);
            if (damping > 1e12) return;
            continue;
        }
        poses = std::move(next);
        readAll(poses);
        if (gain <= 1e-10) return;
        if (gain > 0.5 * (e.norm() - expected.norm())) damping = std::max(damping / 8.0, 1e-9);
        radius = off <= kStraight ? 2.0 * radius : std::min(2.0 * radius, kDragStep);
    }
}

} // namespace hc::assembly
