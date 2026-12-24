#include "assembly/solve.hpp"

#include "assembly/group_solver.hpp"
#include "assembly/loops.hpp"
#include "assembly/rank_check.hpp"
#include "assembly/request.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <limits>
#include <map>
#include <numeric>
#include <optional>
#include <utility>

namespace hc::assembly {

namespace {

constexpr std::size_t kNone = Loops::kNone;

// Places that already hold this well are handed back as they came, so solving a solved assembly changes nothing.
constexpr double kKeepMm = 1e-9;
constexpr double kKeepRad = 1e-11;
// How often a fit is tried again from shaken places before the joints count as contradictory.
constexpr int kShakes = 4;
// Steps spent on finding out which joints contradict each other.
constexpr std::int64_t kConflictSteps = 4000;
// The motions are counted with a dense matrix per block. Beyond this many moving parts in one block that takes many seconds.
constexpr std::size_t kMostCounted = 200;

enum class Outcome { solved, unreachable, unfinished, contradictory };  // from good to bad

// The parts that hang together, in their own coordinates: near the parts, so that nothing is lost far from the origin.
struct Cluster {
    std::vector<std::size_t> parts;   // of the request, ascending; fixed ones included
    std::vector<std::size_t> joints;  // of the request, ascending
    std::vector<char> fixed;          // per part of the cluster
    std::vector<Vec3> pivot;          // per part, in its own coordinates
    std::vector<std::pair<std::size_t, std::size_t>> ends;  // per joint: the parts of the cluster
    Vec3 centre = Vec3::Zero();
    double noise = 0.0;               // mm: the rounding of the numbers of the request
    Group group;
    Poses last;                       // as sent
};

struct Report {
    Outcome outcome = Outcome::solved;
    std::vector<protocol::AssemblyConflict> conflicts;
    std::vector<protocol::AssemblyUnreached> unreached;
};

struct Freedom {
    std::int64_t dof = 0;
    std::int64_t redundant = 0;
    std::vector<std::int64_t> parts;  // per part of the cluster
};

// A movement of the whole space, to carry along what hangs on a part.
struct Carry {
    bool still = true;
    Quat turn = Quat::Identity();
    Vec3 move = Vec3::Zero();
    Pose of(const Pose& p) const { return still ? p : Pose{(turn * p.turn).normalized(), turn * p.at + move}; }
    static Carry from(const Pose& a, const Pose& b) {
        Carry c;
        c.still = false;
        c.turn = (b.turn * a.turn.conjugate()).normalized();
        c.move = b.at - c.turn * a.at;
        return c;
    }
};

Values overlaid(const Joint& j, Values v) {
    for (std::size_t i = 0; i < 3; ++i)
        if (j.driven[i]) v[i] = j.goal[i];
    return v;
}

// ------------------------------------------------------------------------------------------------ clusters

std::vector<Cluster> clustersOf(const Request& r) {
    std::vector<std::size_t> root(r.parts.size());
    std::iota(root.begin(), root.end(), std::size_t{0});
    const auto find = [&](std::size_t p) {
        while (root[p] != p) p = root[p] = root[root[p]];
        return p;
    };
    for (const Joint& j : r.joints)
        if (!r.parts[j.link.a].fixed && !r.parts[j.link.b].fixed) root[find(j.link.a)] = find(j.link.b);

    std::map<std::size_t, std::size_t> numbers;
    std::vector<Cluster> out;
    std::vector<std::vector<char>> has;
    const auto clusterOf = [&](std::size_t part) {
        const auto [it, fresh] = numbers.try_emplace(find(part), out.size());
        if (fresh) {
            out.emplace_back();
            has.emplace_back(r.parts.size(), char{0});
        }
        return it->second;
    };
    const auto put = [&](std::size_t cluster, std::size_t part) {
        if (has[cluster][part]) return;
        has[cluster][part] = 1;
        out[cluster].parts.push_back(part);
    };
    for (std::size_t i = 0; i < r.joints.size(); ++i) {
        const auto [a, b] = std::pair(r.joints[i].link.a, r.joints[i].link.b);
        std::size_t c = 0;
        if (r.parts[a].fixed && r.parts[b].fixed) {
            // Nothing to move: the joint holds or it does not.
            c = out.size();
            out.emplace_back();
            has.emplace_back(r.parts.size(), char{0});
        } else {
            c = clusterOf(r.parts[a].fixed ? b : a);
        }
        put(c, a);
        put(c, b);
        out[c].joints.push_back(i);
    }
    if (r.drag && !r.parts[r.drag->part].fixed) put(clusterOf(r.drag->part), r.drag->part);

    for (Cluster& c : out) {
        std::sort(c.parts.begin(), c.parts.end());
        std::vector<std::size_t> local(r.parts.size(), kNone);
        for (std::size_t i = 0; i < c.parts.size(); ++i) local[c.parts[i]] = i;
        for (const std::size_t p : c.parts) c.fixed.push_back(r.parts[p].fixed ? 1 : 0);

        // The pivot of a part is the middle of its joints: turning about it moves them as little as possible.
        std::vector<std::vector<Vec3>> points(c.parts.size());
        for (const std::size_t i : c.joints) {
            const Link& l = r.joints[i].link;
            points[local[l.a]].push_back(l.offA);
            points[local[l.b]].push_back(l.offB);
        }
        if (r.drag && local[r.drag->part] != kNone && points[local[r.drag->part]].empty()) points[local[r.drag->part]].push_back(r.drag->point);
        double size = 0.0;
        for (const std::vector<Vec3>& ps : points) {
            Vec3 middle = Vec3::Zero();
            for (const Vec3& p : ps) middle += (p - ps.front()) / static_cast<double>(ps.size());
            middle += ps.front();
            for (const Vec3& p : ps) size = std::max(size, (p - middle).norm());
            c.pivot.push_back(middle);
        }
        if (r.drag && local[r.drag->part] != kNone) size = std::max(size, (r.drag->point - c.pivot[local[r.drag->part]]).norm());
        c.group.size = size > 1e-6 ? size : 1.0;

        const std::size_t middle = static_cast<std::size_t>(std::find(c.fixed.begin(), c.fixed.end(), char{0}) - c.fixed.begin()) % c.parts.size();
        const Part& first = r.parts[c.parts[middle]];
        c.centre = first.move + first.turn * c.pivot[middle];
        for (std::size_t i = 0; i < c.parts.size(); ++i) {
            const Part& p = r.parts[c.parts[i]];
            c.last.push_back(Pose{p.turn, (p.move - c.centre) + p.turn * c.pivot[i]});
            c.noise = std::max({c.noise, p.move.cwiseAbs().maxCoeff(), c.pivot[i].cwiseAbs().maxCoeff()});
        }
        c.noise *= 16.0 * std::numeric_limits<double>::epsilon();
        for (const std::size_t i : c.joints) {
            Link l = r.joints[i].link;
            l.a = local[l.a];
            l.b = local[l.b];
            l.offA -= c.pivot[l.a];
            l.offB -= c.pivot[l.b];
            c.ends.emplace_back(l.a, l.b);
            c.group.links.push_back(l);
        }
        c.group.numberParts(c.fixed);
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ the start

// The places to start from. What hangs on a joint outside every loop is put where its values say (kept ones; on the way to a dragged part the
// ones it has), and what hangs on that goes along. fromValues: the joints in loops are put together by their values as well, as far as they
// place a part; for parts whose last places say nothing.
Poses startOf(const Cluster& c, const Request& r, const Loops& loops, bool fromValues) {
    Poses out = c.last;
    std::vector<Carry> carry(c.parts.size());
    for (const std::size_t p : loops.order) {
        const std::size_t l = loops.parentLink[p];
        if (l == kNone) continue;
        const Link& link = c.group.links[l];
        const bool isB = link.b == p;
        const std::size_t other = isB ? link.a : link.b;
        Pose pose = carry[other].of(c.last[p]);
        if (!loops.inLoop[l] || fromValues) {
            const Joint& joint = r.joints[c.joints[l]];
            const bool kept = link.set[0] || link.set[1] || link.set[2];
            Values values = link.target;
            if (loops.inLoop[l]) {
                values = cutToLimits(link, overlaid(joint, link.values));
            } else if (!kept || joint.anyDriven()) {
                const Values now = isB ? readValues(link, out[other], pose) : readValues(link, pose, out[other]);
                for (std::size_t i = 0; i < 3; ++i)
                    if (!link.set[i]) values[i] = now[i];
                values = cutToLimits(link, values);
            }
            const Gap gap = isB ? gapOf(link, values, out[other], pose) : gapOf(link, values, pose, out[other]);
            if (gap.distance > kKeepMm + c.noise || gap.angle > kKeepRad) pose = isB ? placeFromA(link, values, out[other]) : placeFromB(link, values, out[other]);
        }
        out[p] = pose;
        const bool same = pose.at == c.last[p].at && pose.turn.coeffs() == c.last[p].turn.coeffs();
        if (!same) carry[p] = Carry::from(c.last[p], pose);
    }
    return out;
}

// The same places, every part turned and shifted a little: fixed numbers, so the result stays the same for the same request.
Poses shaken(const Cluster& c, const Poses& poses, int round) {
    std::uint64_t state = 0x9e3779b97f4a7c15ull * static_cast<std::uint64_t>(round + 1);
    const auto next = [&] {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        return static_cast<double>(state >> 11) / 9007199254740992.0 * 2.0 - 1.0;  // -1 to 1
    };
    Poses out = poses;
    for (std::size_t i = 0; i < out.size(); ++i) {
        if (c.fixed[i]) continue;
        const double x = next(), y = next(), z = next();
        out[i].turn = (turnOf(Vec3(x, y, z) * 1.5) * out[i].turn).normalized();
        const double u = next(), v = next(), w = next();
        out[i].at += Vec3(u, v, w) * (0.3 * c.group.size);
    }
    return out;
}

// ------------------------------------------------------------------------------------------------ contradictions

Gap openGap(const Link& link, const Poses& poses) {
    const Pose& a = poses[link.a];
    const Pose& b = poses[link.b];
    Values v = readValues(link, a, b);
    for (std::size_t i = 0; i < 3; ++i)
        if (link.set[i]) v[i] = link.target[i];
    return gapOf(link, cutToLimits(link, v), a, b);
}

// Which joints contradict each other. Only joints of one block can; in each block that does not fit one joint after the other is left out, and a
// joint without which the others still do not fit is not needed for the contradiction. What is left is a set in which every single joint
// matters. poses: the best places found, not those of a solution.
std::vector<std::size_t> contradictionsOf(const Cluster& c, const Loops& loops, const Poses& poses, Budget& budget) {
    std::vector<double> open(c.group.links.size());
    for (std::size_t l = 0; l < open.size(); ++l) {
        const Gap g = openGap(c.group.links[l], poses);
        open[l] = g.distance / c.group.size + g.angle;
    }
    const auto notable = [&](const std::vector<std::size_t>& links) {
        double worst = 0.0;
        for (const std::size_t l : links) worst = std::max(worst, open[l]);
        std::vector<std::size_t> out;
        for (const std::size_t l : links)
            if (open[l] > 1e-4 * worst) out.push_back(l);
        return out;
    };
    Budget own = budget.share(kConflictSteps);
    std::vector<std::size_t> found;
    std::vector<std::size_t> candidates;
    try {
        for (std::size_t b = 0; b < loops.entry.size(); ++b) {
            std::vector<char> still(c.parts.size(), 1);
            for (std::size_t p = 0; p < c.parts.size(); ++p)
                if (loops.partBlock[p] == b) still[p] = 0;
            std::vector<std::size_t> all;
            for (std::size_t l = 0; l < open.size(); ++l)
                if (loops.jointBlock[l] == b) all.push_back(l);
            const auto fits = [&](const std::vector<std::size_t>& links) {
                Group part;
                part.size = c.group.size;
                part.numberParts(still);
                for (const std::size_t l : links) part.links.push_back(c.group.links[l]);
                GroupSolver solver(part, own);
                Poses p = poses;
                if (solver.fit(p)) return true;
                p = shaken(c, poses, kShakes);
                for (std::size_t i = 0; i < p.size(); ++i)
                    if (still[i]) p[i] = poses[i];
                return solver.fit(p);
            };
            if (fits(all)) continue;
            candidates = notable(all);
            if (candidates.size() < all.size() && fits(candidates)) candidates = all;
            for (std::size_t i = 0; i < candidates.size();) {
                std::vector<std::size_t> without = candidates;
                without.erase(without.begin() + static_cast<std::ptrdiff_t>(i));
                if (!without.empty() && !fits(without)) candidates = std::move(without);
                else ++i;
            }
            found.insert(found.end(), candidates.begin(), candidates.end());
            candidates.clear();
        }
    } catch (const OutOfSteps&) {
        // The set so far still contradicts itself, it may only hold more joints than needed.
        found.insert(found.end(), candidates.begin(), candidates.end());
    }
    budget.spend(own);
    if (found.empty()) {
        // Every block fits alone, or there was no time to look: the joints that are open.
        std::vector<std::size_t> all(open.size());
        std::iota(all.begin(), all.end(), std::size_t{0});
        found = notable(all);
    }
    return found;
}

// ------------------------------------------------------------------------------------------------ one cluster

// The values as they are handed back: a set one that is reached and one that stands at a limit are exactly that.
Values shownValues(const Link& link, bool holds) {
    Values v = link.values;
    if (!holds) return v;
    for (std::size_t i = 0; i < valueCount(link.type); ++i) {
        const double near = isLength(link.type, i) ? kHoldsMm : kHoldsRad;
        if (link.set[i] && std::abs(v[i] - link.target[i]) <= near) v[i] = link.target[i];
        if (std::abs(v[i] - link.range[i].min) <= near) v[i] = link.range[i].min;
        if (std::abs(v[i] - link.range[i].max) <= near) v[i] = link.range[i].max;
    }
    return link.type == JointType::ball ? cutToLimits(link, v) : v;
}

// poses: the result. The links of the group end with the values of it.
Report solveCluster(Cluster& c, const Request& r, const Loops& loops, Budget& budget, Poses& poses) {
    Report report;
    Group& group = c.group;
    poses = c.last;

    std::vector<char> free(group.links.size(), 0);
    std::size_t dragged = kNone;
    if (r.drag) {
        const auto it = std::lower_bound(c.parts.begin(), c.parts.end(), r.drag->part);
        if (it != c.parts.end() && *it == r.drag->part) {
            dragged = static_cast<std::size_t>(it - c.parts.begin());
            for (const std::size_t l : wayTo(loops, c.fixed, c.ends, dragged)) free[l] = 1;
        }
    }
    // A joint outside every loop keeps its values, or takes the driven ones at once: nothing depends on the way there.
    for (std::size_t l = 0; l < group.links.size(); ++l) {
        if (loops.inLoop[l]) continue;
        Link& link = group.links[l];
        const Joint& joint = r.joints[c.joints[l]];
        link.target = cutToLimits(link, overlaid(joint, link.values));
        const std::size_t count = valueCount(link.type);
        for (std::size_t i = 0; i < count; ++i) {
            link.set[i] = joint.driven[i] || !free[l];
            if (link.set[i]) link.values[i] = link.target[i];  // the angles are counted from here, whole turns included
        }
    }

    GroupSolver solver(group, budget);
    try {
        Poses now = startOf(c, r, loops, false);
        const auto kept = [&](const Poses& p) { return solver.misfit(p).within(kKeepMm + c.noise, kKeepRad); };
        bool fits = kept(now) || solver.fit(now);
        if (!fits) {
            Poses best = now;
            double least = solver.misfit(now).squares;
            for (int attempt = 0; attempt <= kShakes && !fits; ++attempt) {
                Poses other = attempt == 0 ? startOf(c, r, loops, true) : shaken(c, best, attempt);
                fits = solver.fit(other);
                const double rest = solver.misfit(other).squares;
                if (fits || rest < least) {
                    least = rest;
                    best = std::move(other);
                }
            }
            now = std::move(best);
        }
        if (!fits) {
            report.outcome = Outcome::contradictory;
            for (const std::size_t l : contradictionsOf(c, loops, now, budget)) {
                const Gap g = openGap(group.links[l], now);
                protocol::AssemblyConflict conflict;
                conflict.joint = r.joints[c.joints[l]].id;
                conflict.distance = g.distance;
                conflict.angle = g.angle;
                report.conflicts.push_back(std::move(conflict));
            }
            for (std::size_t l = 0; l < group.links.size(); ++l) group.links[l].values = r.joints[c.joints[l]].link.values;
            solver.readAll(poses);
            return report;
        }
        poses = std::move(now);
        solver.readAll(poses);

        std::vector<DriveTarget> targets;
        for (std::size_t l = 0; l < group.links.size(); ++l) {
            const Joint& joint = r.joints[c.joints[l]];
            if (!loops.inLoop[l] || !joint.anyDriven()) continue;
            Link& link = group.links[l];
            link.set = joint.driven;
            link.target = link.values;
            targets.push_back({l, cutToLimits(link, overlaid(joint, link.values))});
        }
        if (!targets.empty() && !solver.drive(poses, targets)) {
            report.outcome = Outcome::unreachable;
            for (const DriveTarget& t : targets) {
                const Link& link = group.links[t.link];
                const Values shown = shownValues(link, true);
                for (std::size_t i = 0; i < valueCount(link.type); ++i) {
                    if (!link.set[i] || std::abs(link.values[i] - t.goal[i]) <= (isLength(link.type, i) ? kHoldsMm : kHoldsRad)) continue;
                    protocol::AssemblyUnreached u;
                    u.joint = r.joints[c.joints[t.link]].id;
                    u.index = static_cast<std::int64_t>(i);
                    u.wanted = t.goal[i];
                    u.reached = shown[i];
                    report.unreached.push_back(std::move(u));
                }
            }
        }
        if (dragged != kNone) solver.drag(poses, dragged, r.drag->point - c.pivot[dragged], r.drag->target - c.centre);
    } catch (const OutOfSteps&) {
        report.outcome = Outcome::unfinished;
        solver.readAll(poses);
    }
    return report;
}

// ------------------------------------------------------------------------------------------------ degrees of freedom

// The equations of the joints themselves; kept and driven values count as free.
Eigen::MatrixXd equationsOf(const Group& group, const Poses& poses) {
    std::vector<Rows> rows(group.links.size());
    Eigen::Index count = 0;
    for (std::size_t l = 0; l < group.links.size(); ++l) {
        const Link& link = group.links[l];
        jointEquations(link, poses[link.a], poses[link.b], group.size, rows[l]);
        count += rows[l].count;
    }
    Eigen::MatrixXd out = Eigen::MatrixXd::Zero(count, static_cast<Eigen::Index>(6 * group.unknowns));
    Eigen::Index row = 0;
    for (std::size_t l = 0; l < group.links.size(); ++l) {
        const int a = group.slot[group.links[l].a];
        const int b = group.slot[group.links[l].b];
        for (int i = 0; i < rows[l].count; ++i, ++row) {
            if (a != Group::kFixed) out.block<1, 6>(row, 6 * a) = rows[l].change.block<1, 6>(i, 0);
            if (b != Group::kFixed) out.block<1, 6>(row, 6 * b) = rows[l].change.block<1, 6>(i, 6);
        }
    }
    return out;
}

// A joint outside every loop takes away its equations whatever the rest does, so only the loops need the count of independent equations.
// Nothing when a block is too large for it.
std::optional<Freedom> freedomOf(const Cluster& c, const Loops& loops, const Poses& poses, Budget& budget) {
    Freedom out;
    out.parts.assign(c.parts.size(), 0);
    if (c.group.unknowns == 0) {
        for (const Link& l : c.group.links) out.redundant += 6 - static_cast<std::int64_t>(valueCount(l.type));
        return out;
    }
    std::vector<std::int64_t> own(c.parts.size(), 0);  // of a part within its loops
    for (std::size_t b = 0; b < loops.entry.size(); ++b) {
        Group block;
        std::vector<char> still(c.parts.size(), 1);
        for (std::size_t p = 0; p < c.parts.size(); ++p)
            if (loops.partBlock[p] == b) still[p] = 0;
        for (std::size_t l = 0; l < c.group.links.size(); ++l) {
            if (loops.jointBlock[l] != b) continue;
            block.links.push_back(c.group.links[l]);
            block.links.back().set = {};
        }
        block.size = c.group.size;
        block.numberParts(still);
        if (block.unknowns > kMostCounted) return std::nullopt;
        Eigen::MatrixXd equations = equationsOf(block, poses);
        const Eigen::Index count = equations.rows();
        RankResult rank = rankOf(std::move(equations), budget.cancelled());
        if (rank.motions.cols() > 0) {
            // Where the positions of a linkage branch, and in a frame that only seems to give way, more motions show than there are. A little
            // further along one of them that is over.
            Eigen::VectorXd way = Eigen::VectorXd::Zero(rank.motions.rows());
            for (Eigen::Index k = 0; k < rank.motions.cols(); ++k) way += rank.motions.col(k) / rank.motions.col(k).norm() / (1.0 + 0.37 * static_cast<double>(k));
            way *= 1e-2 / way.cwiseAbs().maxCoeff();
            try {
                Budget part = budget.share(60);
                for (Link& l : block.links) {
                    l.range = {};
                    l.cone.reset();
                    l.twist = {};
                }
                GroupSolver solver(block, part);
                Poses next = solver.moved(poses, way);
                const bool good = solver.fit(next, 1e-6, 40);
                budget.spend(part);
                if (good) {
                    RankResult there = rankOf(equationsOf(block, next), budget.cancelled());
                    if (there.rank > rank.rank) rank = std::move(there);
                }
            } catch (const OutOfSteps&) {
                // The count at the place itself stays.
            }
        }
        out.redundant += static_cast<std::int64_t>(count - rank.rank);
        out.dof += static_cast<std::int64_t>(rank.motions.cols());
        for (std::size_t p = 0; p < c.parts.size(); ++p)
            if (block.slot[p] != Group::kFixed) own[p] = static_cast<std::int64_t>(smallRank(rank.motions.middleRows(6 * block.slot[p], 6)));
    }
    for (const std::size_t p : loops.order) {
        const std::size_t l = loops.parentLink[p];
        std::int64_t before = 6;  // the first part of a cluster without ground
        if (l == kNone) {
            out.dof += 6;
        } else if (!loops.inLoop[l]) {
            const auto [x, y] = c.ends[l];
            const auto free = static_cast<std::int64_t>(valueCount(c.group.links[l].type));
            out.dof += free;
            before = out.parts[x == p ? y : x] + free;
        } else {
            const std::size_t entry = loops.entry[loops.partBlock[p]];
            before = (entry == kNone ? 0 : out.parts[entry]) + own[p];
        }
        out.parts[p] = before;
    }
    return out;
}

protocol::OccurrencePlace placeOf(const Cluster& c, std::size_t i, const Pose& pose) {
    Quat q = pose.turn;
    if (q.w() < 0.0) q.coeffs() = -q.coeffs();
    const Vec3 move = c.centre + (pose.at - pose.turn * c.pivot[i]);
    protocol::OccurrencePlace out;
    out.move.x = move.x();
    out.move.y = move.y();
    out.move.z = move.z();
    out.turn.x = q.x();
    out.turn.y = q.y();
    out.turn.z = q.z();
    out.turn.w = q.w();
    return out;
}

} // namespace

protocol::AssemblyResult solve(const protocol::AssemblySolveCommand& command, const CancelCheck& cancelled, std::int64_t mostSteps) {
    const auto started = std::chrono::steady_clock::now();
    const Request request = readRequest(command);
    Budget budget(mostSteps, cancelled);

    protocol::AssemblyResult out;
    for (const Part& p : request.parts) {
        protocol::SolvedPart s;
        s.id = p.id;
        s.place = p.place;
        out.parts.push_back(std::move(s));
    }
    out.joints.resize(request.joints.size());

    Outcome outcome = Outcome::solved;
    std::int64_t dof = 0;
    std::int64_t redundant = 0;
    bool counted = command.diagnose;
    std::vector<std::int64_t> partDof(request.parts.size(), 0);
    std::vector<char> jointed(request.parts.size(), 0);
    if (request.drag) {
        const Part& p = request.parts[request.drag->part];
        out.dragDistance = (p.move + p.turn * request.drag->point - request.drag->target).norm();
    }
    for (Cluster& c : clustersOf(request)) {
        const Loops loops = findLoops(c.fixed, c.ends);
        Poses poses;
        Report report = solveCluster(c, request, loops, budget, poses);
        outcome = std::max(outcome, report.outcome);
        for (auto& x : report.conflicts) out.conflicting.push_back(std::move(x));
        for (auto& x : report.unreached) out.unreached.push_back(std::move(x));

        const bool holds = GroupSolver(c.group, budget).misfit(poses).within(kHoldsMm, kHoldsRad);
        for (std::size_t i = 0; i < c.parts.size(); ++i) {
            if (c.fixed[i]) continue;
            jointed[c.parts[i]] = 1;
            if (poses[i].at != c.last[i].at || poses[i].turn.coeffs() != c.last[i].turn.coeffs()) out.parts[c.parts[i]].place = placeOf(c, i, poses[i]);
            if (request.drag && request.drag->part == c.parts[i])
                out.dragDistance = (poses[i].at + poses[i].turn * (request.drag->point - c.pivot[i]) - (request.drag->target - c.centre)).norm();
        }
        for (std::size_t i = 0; i < c.joints.size(); ++i) {
            const Link& link = c.group.links[i];
            protocol::SolvedJoint& s = out.joints[c.joints[i]];
            s.id = request.joints[c.joints[i]].id;
            const Values shown = shownValues(link, holds);
            s.values.assign(shown.begin(), shown.begin() + static_cast<std::ptrdiff_t>(valueCount(link.type)));
            const Gap gap = gapOf(link, link.values, poses[link.a], poses[link.b]);
            s.distance = gap.distance;
            s.angle = gap.angle;
        }
        if (counted && outcome != Outcome::contradictory) {
            const std::optional<Freedom> f = freedomOf(c, loops, poses, budget);
            if (!f) {
                counted = false;
                continue;
            }
            dof += f->dof;
            redundant += f->redundant;
            for (std::size_t i = 0; i < c.parts.size(); ++i)
                if (!c.fixed[i]) partDof[c.parts[i]] = f->parts[i];
        }
    }
    const auto byJoint = [](const auto& x, const auto& y) { return x.joint < y.joint; };
    std::stable_sort(out.conflicting.begin(), out.conflicting.end(), byJoint);
    std::stable_sort(out.unreached.begin(), out.unreached.end(), byJoint);
    if (counted && outcome != Outcome::contradictory) {
        for (std::size_t i = 0; i < request.parts.size(); ++i) {
            if (!request.parts[i].fixed && !jointed[i]) {
                partDof[i] = 6;
                dof += 6;
            }
            out.parts[i].dof = partDof[i];
        }
        out.dof = dof;
        out.redundant = redundant;
    }
    switch (outcome) {
        case Outcome::solved: out.status = redundant > 0 ? "redundant" : "solved"; break;
        case Outcome::unreachable: out.status = "unreachable"; break;
        case Outcome::unfinished: out.status = "unfinished"; break;
        case Outcome::contradictory: out.status = "contradictory"; break;
    }
    out.iterations = budget.used();
    out.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    return out;
}

} // namespace hc::assembly
