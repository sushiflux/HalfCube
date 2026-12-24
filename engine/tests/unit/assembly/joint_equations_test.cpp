// The equations of the joints against numeric differences, the placing of a part against the definition of the joints, and the two pieces of
// linear algebra the solver is built on against plain dense ones.
#include "assembly/assembly_fixture.hpp"

#include "assembly/block_cholesky.hpp"
#include "assembly/rank_check.hpp"

#include <Eigen/Dense>

using namespace hc;
using namespace hc::testing;
using assembly::JointType;
using assembly::Link;
using assembly::Pose;
using assembly::Rows;

namespace {

constexpr double kSize = 40.0;
constexpr JointType kTypes[] = {JointType::rigid, JointType::revolute, JointType::slider, JointType::cylindrical, JointType::pinSlot, JointType::planar, JointType::ball};

Link randomLink(Random& r, JointType type) {
    const At a = r.place(50.0), b = r.place(50.0);
    Link l;
    l.b = 1;
    l.type = type;
    l.turnA = a.turn;
    l.offA = a.move;
    l.turnB = b.turn;
    l.offB = b.move;
    return l;
}

Pose shifted(const Pose& p, const Eigen::Matrix<double, 6, 1>& step) { return {(assembly::turnOf(step.tail<3>()) * p.turn).normalized(), p.at + kSize * step.head<3>()}; }

// Every row of `rowsOf` against central differences. The rows keep their order for small changes.
template <class Equations>
double worstDifference(const Pose& a, const Pose& b, Equations rowsOf) {
    Rows at;
    rowsOf(a, b, at);
    const double h = 1e-5;
    double worst = 0.0;
    for (int k = 0; k < 12; ++k) {
        Eigen::Matrix<double, 6, 1> step = Eigen::Matrix<double, 6, 1>::Zero();
        step[k % 6] = h;
        Rows up, down;
        rowsOf(k < 6 ? shifted(a, step) : a, k < 6 ? b : shifted(b, step), up);
        rowsOf(k < 6 ? shifted(a, -step) : a, k < 6 ? b : shifted(b, -step), down);
        for (int i = 0; i < at.count; ++i) {
            const auto n = static_cast<std::size_t>(i);
            worst = std::max(worst, std::abs((up.value[n] - down.value[n]) / (2.0 * h) - at.change(i, k)));
        }
    }
    return worst;
}

} // namespace

TEST_CASE("assembly equations: every row says how its number changes") {
    Random r(5);
    for (const JointType type : kTypes) {
        for (int round = 0; round < 30; ++round) {
            CAPTURE(static_cast<int>(type));
            CAPTURE(round);
            Link l = randomLink(r, type);
            const At at = r.place(60.0);
            const Pose a{at.turn, at.move};
            assembly::Values v{};
            for (std::size_t i = 0; i < assembly::valueCount(type); ++i) v[i] = assembly::isLength(type, i) ? r.between(-40, 40) : r.between(-1.2, 1.2);
            // Near a place where the joint holds, up to 2 radians away from it, and exactly there.
            const double off = round % 3 == 0 ? 0.0 : round % 3 == 1 ? 1e-3 : 2.0;
            const Pose fitting = assembly::placeFromA(l, v, a);
            const Pose b{(about(r.direction(), off) * fitting.turn).normalized(), fitting.at + off * r.within(10.0)};
            CHECK(worstDifference(a, b, [&](const Pose& x, const Pose& y, Rows& out) { assembly::jointEquations(l, x, y, kSize, out); }) < 1e-6);

            l.values = assembly::readValues(l, a, b);
            l.target = v;
            for (std::size_t i = 0; i < 3; ++i) l.set[i] = type == JointType::ball || i < assembly::valueCount(type);
            CHECK(worstDifference(a, b, [&](const Pose& x, const Pose& y, Rows& out) { assembly::setEquations(l, x, y, kSize, out); }) < 1e-6);

            l.set = {};
            for (auto& range : l.range) range = {-0.4, 0.3};
            if (type == JointType::ball) {
                l.range = {};
                l.cone = 0.5;
                l.twist = {-0.2, 0.4};
            }
            // The cone has a tip at its axis, where no number says how the tilt changes.
            if (type != JointType::ball || off > 1.0) CHECK(worstDifference(a, b, [&](const Pose& x, const Pose& y, Rows& out) { assembly::limitRooms(l, x, y, kSize, out); }) < 1e-5);
        }
    }
}

TEST_CASE("assembly equations: a part placed by its values has these values and no gap, from both sides") {
    Random r(6);
    for (const JointType type : kTypes) {
        for (int round = 0; round < 30; ++round) {
            Link l = randomLink(r, type);
            const At at = r.place(60.0);
            const Pose a{at.turn, at.move};
            assembly::Values v{};
            for (std::size_t i = 0; i < assembly::valueCount(type); ++i) v[i] = assembly::isLength(type, i) ? r.between(-40, 40) : r.between(-1.7, 1.7);
            if (type != JointType::ball && round % 2 == 1 && assembly::valueCount(type) > 0 && !assembly::isLength(type, assembly::valueCount(type) - 1)) v[assembly::valueCount(type) - 1] += 40.0;
            l.values = v;
            const Pose b = assembly::placeFromA(l, v, a);
            const Pose back = assembly::placeFromB(l, v, b);
            CHECK((back.at - a.at).norm() < 1e-11);
            CHECK(back.turn.angularDistance(a.turn) < 1e-7);
            const assembly::Values read = assembly::readValues(l, a, b);
            for (std::size_t i = 0; i < 3; ++i) CHECK(std::abs(read[i] - v[i]) < 1e-11);
            const assembly::Gap gap = assembly::gapOf(l, v, a, b);
            CHECK(gap.distance < 1e-11);
            CHECK(gap.angle < 1e-13);
            Rows rows;
            assembly::jointEquations(l, a, b, kSize, rows);
            CHECK(rows.count == 6 - static_cast<int>(assembly::valueCount(type)));
            for (int i = 0; i < rows.count; ++i) CHECK(std::abs(rows.value[static_cast<std::size_t>(i)]) < 1e-12);
        }
    }
}

TEST_CASE("assembly equations: an axis that points the other way is half a turn off, not parallel") {
    Link l;
    l.b = 1;
    l.type = JointType::revolute;
    Rows rows;
    assembly::jointEquations(l, Pose{}, Pose{about(Vec3::UnitY(), kPi), Vec3::Zero()}, kSize, rows);
    double tilt = 0.0;
    for (int i = 0; i < rows.count; ++i)
        if (!rows.length[static_cast<std::size_t>(i)]) tilt = std::hypot(tilt, rows.value[static_cast<std::size_t>(i)]);
    CHECK(tilt == doctest::Approx(kPi));
}

TEST_CASE("assembly equations: the block factorisation solves what a dense one solves") {
    Random r(9);
    for (int round = 0; round < 20; ++round) {
        const std::size_t count = 1 + r.below(12);
        std::vector<std::pair<std::size_t, std::size_t>> pairs;
        for (std::size_t i = 1; i < count; ++i) pairs.emplace_back(r.below(i), i);
        for (std::size_t i = 0; i < count / 2; ++i) {
            const std::size_t a = r.below(count);
            if (const std::size_t b = r.below(count); a != b) pairs.emplace_back(a, b);
        }
        assembly::BlockCholesky blocks(count, pairs);
        const auto n = static_cast<Eigen::Index>(6 * count);
        Eigen::MatrixXd dense = Eigen::MatrixXd::Zero(n, n);
        for (const auto& [a, b] : pairs) {
            // The rows of one joint: five equations that touch only these two parts.
            Eigen::Matrix<double, 5, 6> ra, rb;
            for (int i = 0; i < 5; ++i)
                for (int k = 0; k < 6; ++k) {
                    ra(i, k) = r.between(-1, 1);
                    rb(i, k) = r.between(-1, 1);
                }
            blocks.add(a, a, ra.transpose() * ra);
            blocks.add(b, b, rb.transpose() * rb);
            blocks.add(a, b, ra.transpose() * rb);
            Eigen::MatrixXd whole = Eigen::MatrixXd::Zero(5, n);
            whole.middleCols<6>(static_cast<Eigen::Index>(6 * a)) = ra;
            whole.middleCols<6>(static_cast<Eigen::Index>(6 * b)) = rb;
            dense += whole.transpose() * whole;
        }
        dense.diagonal().array() += 1e-3;
        Eigen::VectorXd right(n);
        for (Eigen::Index i = 0; i < n; ++i) right[i] = r.between(-1, 1);
        REQUIRE(blocks.factor(1e-3));
        const Eigen::VectorXd x = blocks.solve(right);
        CHECK((dense * x - right).norm() < 1e-9);
    }
}

TEST_CASE("assembly equations: the rank and the motions that are left") {
    Random r(10);
    const assembly::RankResult none = assembly::rankOf(Eigen::MatrixXd::Zero(0, 6), [] { return false; });
    CHECK(none.rank == 0);
    CHECK(none.motions.cols() == 6);
    for (int round = 0; round < 20; ++round) {
        const auto rows = static_cast<Eigen::Index>(1 + r.below(30));
        const Eigen::Index columns = 18;
        const auto rank = static_cast<Eigen::Index>(1 + r.below(static_cast<std::size_t>(std::min(rows, columns))));
        Eigen::MatrixXd left(rows, rank), right(rank, columns);
        for (Eigen::Index i = 0; i < left.size(); ++i) left.data()[i] = r.between(-1, 1);
        for (Eigen::Index i = 0; i < right.size(); ++i) right.data()[i] = r.between(-1, 1);
        const Eigen::MatrixXd m = left * right;
        const assembly::RankResult got = assembly::rankOf(m, [] { return false; });
        CHECK(got.rank == rank);
        REQUIRE(got.motions.cols() == columns - rank);
        if (got.motions.cols() > 0) {
            CHECK((m * got.motions).norm() < 1e-9 * got.motions.norm() * m.norm());
            CHECK(assembly::smallRank(got.motions) == columns - rank);
        }
    }
}
