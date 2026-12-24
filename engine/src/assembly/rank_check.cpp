#include "assembly/rank_check.hpp"

#include <Eigen/Householder>
#include <Eigen/QR>

#include <numeric>
#include <utility>
#include <vector>

namespace hc::assembly {

RankResult rankOf(Eigen::MatrixXd m, const CancelCheck& cancelled) {
    const Eigen::Index rows = m.rows();
    const Eigen::Index columns = m.cols();
    std::vector<Eigen::Index> order(static_cast<std::size_t>(columns));
    std::iota(order.begin(), order.end(), Eigen::Index{0});
    Eigen::VectorXd work(columns);
    double largest = 0.0;
    Eigen::Index rank = 0;
    for (Eigen::Index k = 0; k < std::min(rows, columns); ++k) {
        throwIfCancelled(cancelled, "The count of the degrees of freedom");
        Eigen::Index best = k;
        double norm = -1.0;
        for (Eigen::Index c = k; c < columns; ++c) {
            const double n = m.col(c).tail(rows - k).squaredNorm();
            if (n > norm) {
                norm = n;
                best = c;
            }
        }
        norm = std::sqrt(std::max(norm, 0.0));
        if (k == 0) largest = norm;
        if (!(norm > kRankTolerance * largest) || largest == 0.0) break;
        if (best != k) {
            m.col(k).swap(m.col(best));
            std::swap(order[static_cast<std::size_t>(k)], order[static_cast<std::size_t>(best)]);
        }
        double tau = 0.0;
        double beta = 0.0;
        m.col(k).tail(rows - k).makeHouseholderInPlace(tau, beta);
        m(k, k) = beta;
        if (k + 1 < columns)
            m.bottomRightCorner(rows - k, columns - k - 1).applyHouseholderOnTheLeft(m.col(k).tail(rows - k - 1), tau, work.data());
        ++rank;
    }
    RankResult out;
    out.rank = rank;
    const Eigen::Index free = columns - rank;
    Eigen::MatrixXd dependent = -m.topRightCorner(rank, free);
    if (rank > 0) m.topLeftCorner(rank, rank).triangularView<Eigen::Upper>().solveInPlace(dependent);
    out.motions = Eigen::MatrixXd::Zero(columns, free);
    for (Eigen::Index i = 0; i < rank; ++i) out.motions.row(order[static_cast<std::size_t>(i)]) = dependent.row(i);
    for (Eigen::Index i = 0; i < free; ++i) out.motions(order[static_cast<std::size_t>(rank + i)], i) = 1.0;
    return out;
}

Eigen::Index smallRank(const Eigen::MatrixXd& m) {
    if (m.size() == 0) return 0;
    Eigen::ColPivHouseholderQR<Eigen::MatrixXd> qr(m);
    // Against the size of the motions as a whole (about 1), not of this part: a part that only trembles in the last digits does not move.
    qr.setThreshold(0.0);
    const auto diagonal = qr.matrixR().diagonal().cwiseAbs();
    Eigen::Index rank = 0;
    while (rank < diagonal.size() && diagonal[rank] > kRankTolerance) ++rank;
    return rank;
}

} // namespace hc::assembly
