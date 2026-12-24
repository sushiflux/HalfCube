// How many of the equations of a group of joints are independent, and the motions they leave: a Householder QR with column pivoting, whose
// columns can be interrupted.
#pragma once

#include "core/errors.hpp"

#include <Eigen/Core>

namespace hc::assembly {

struct RankResult {
    Eigen::Index rank = 0;
    // One column per motion that changes none of the equations (not normalised to length 1, but independent).
    Eigen::MatrixXd motions;
};

// A column whose rest is smaller than this part of the largest one counts as dependent. The equations are scaled, so it stands for a lever of
// about a ten-millionth of the size of the group.
inline constexpr double kRankTolerance = 1e-7;

RankResult rankOf(Eigen::MatrixXd equations, const CancelCheck& cancelled);

// The rank of a small matrix (the motions of one part).
Eigen::Index smallRank(const Eigen::MatrixXd& m);

} // namespace hc::assembly
