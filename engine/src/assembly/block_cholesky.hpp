// Solves (H + lambda * 1) x = b for the symmetric positive semidefinite matrix H of an assembly. H has one 6 x 6 block per moving part and one
// per pair of parts that share a joint, so almost all of it is empty; the factorisation only touches what is not. The parts are eliminated in
// an order that keeps it that way (fewest neighbours first, the lower index on a tie), which depends on nothing but the pairs.
#pragma once

#include <Eigen/Core>

#include <cstddef>
#include <utility>
#include <vector>

namespace hc::assembly {

class BlockCholesky {
public:
    using Block = Eigen::Matrix<double, 6, 6>;

    // pairs: the parts that share a joint (indices below count; a pair may be named several times).
    BlockCholesky(std::size_t count, const std::vector<std::pair<std::size_t, std::size_t>>& pairs);

    std::size_t count() const { return count_; }
    void clear();
    // Adds to the block (row, column); only one of the two triangles is to be given for a pair, the diagonal blocks whole.
    void add(std::size_t row, std::size_t column, const Block& m);
    // False when the matrix is not positive definite with this lambda (only with numbers that are not finite).
    bool factor(double lambda);
    Eigen::VectorXd solve(const Eigen::VectorXd& b) const;

private:
    struct Column {
        std::vector<std::size_t> rows;     // positions below the diagonal, ascending
        std::vector<std::size_t> blocks;   // where their blocks are
        std::vector<std::size_t> updates;  // the targets of the updates of this column, pair by pair
    };
    std::size_t indexOf(std::size_t row, std::size_t column) const;  // positions, row > column

    std::size_t count_;
    std::vector<std::size_t> position_;  // part -> place in the order
    std::vector<Column> columns_;
    std::vector<Block> matrix_, factor_;  // the diagonal blocks first, then those below
};

} // namespace hc::assembly
