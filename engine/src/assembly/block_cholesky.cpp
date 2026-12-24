#include "assembly/block_cholesky.hpp"

#include <Eigen/Cholesky>

#include <algorithm>

namespace hc::assembly {

BlockCholesky::BlockCholesky(std::size_t count, const std::vector<std::pair<std::size_t, std::size_t>>& pairs) : count_(count), position_(count), columns_(count) {
    std::vector<std::vector<char>> near(count, std::vector<char>(count, 0));
    for (const auto& [a, b] : pairs)
        if (a != b) near[a][b] = near[b][a] = 1;
    std::vector<std::size_t> degree(count);
    for (std::size_t i = 0; i < count; ++i) degree[i] = static_cast<std::size_t>(std::count(near[i].begin(), near[i].end(), char{1}));
    std::vector<char> done(count, 0);
    std::vector<std::vector<std::size_t>> below(count);  // per place in the order: the parts still to come that it touches
    for (std::size_t place = 0; place < count; ++place) {
        std::size_t next = count;
        for (std::size_t i = 0; i < count; ++i)
            if (!done[i] && (next == count || degree[i] < degree[next])) next = i;
        done[next] = 1;
        position_[next] = place;
        for (std::size_t i = 0; i < count; ++i)
            if (!done[i] && near[next][i]) below[place].push_back(i);
        // What the eliminated part touched now touches each other.
        for (const std::size_t i : below[place]) {
            --degree[i];
            for (const std::size_t j : below[place])
                if (i != j && !near[i][j]) {
                    near[i][j] = 1;
                    ++degree[i];
                }
        }
    }
    std::size_t blocks = count;
    for (std::size_t c = 0; c < count; ++c) {
        Column& column = columns_[c];
        for (const std::size_t i : below[c]) column.rows.push_back(position_[i]);
        std::sort(column.rows.begin(), column.rows.end());
        for (std::size_t i = 0; i < column.rows.size(); ++i) column.blocks.push_back(blocks++);
    }
    for (Column& column : columns_)
        for (std::size_t i = 0; i < column.rows.size(); ++i)
            for (std::size_t j = 0; j <= i; ++j) column.updates.push_back(indexOf(column.rows[i], column.rows[j]));
    matrix_.assign(blocks, Block::Zero());
    factor_ = matrix_;
}

std::size_t BlockCholesky::indexOf(std::size_t row, std::size_t column) const {
    if (row == column) return row;
    const Column& c = columns_[column];
    const auto it = std::lower_bound(c.rows.begin(), c.rows.end(), row);
    return c.blocks[static_cast<std::size_t>(it - c.rows.begin())];
}

void BlockCholesky::clear() { std::fill(matrix_.begin(), matrix_.end(), Block::Zero()); }

void BlockCholesky::add(std::size_t row, std::size_t column, const Block& m) {
    const std::size_t r = position_[row];
    const std::size_t c = position_[column];
    if (r >= c) matrix_[indexOf(r, c)] += m;
    else matrix_[indexOf(c, r)] += m.transpose();
}

bool BlockCholesky::factor(double lambda) {
    factor_ = matrix_;
    for (std::size_t c = 0; c < count_; ++c) {
        Block& diagonal = factor_[c];
        diagonal.diagonal().array() += lambda;
        const Eigen::LLT<Block> llt(diagonal);
        if (llt.info() != Eigen::Success) return false;
        diagonal = llt.matrixL();
        const Column& column = columns_[c];
        for (const std::size_t b : column.blocks) {
            Block& m = factor_[b];
            m = diagonal.triangularView<Eigen::Lower>().solve(m.transpose()).transpose().eval();
        }
        std::size_t next = 0;
        for (std::size_t i = 0; i < column.rows.size(); ++i)
            for (std::size_t j = 0; j <= i; ++j) factor_[column.updates[next++]].noalias() -= factor_[column.blocks[i]] * factor_[column.blocks[j]].transpose();
    }
    return true;
}

Eigen::VectorXd BlockCholesky::solve(const Eigen::VectorXd& b) const {
    const auto at = [](std::size_t i) { return static_cast<Eigen::Index>(6 * i); };
    Eigen::VectorXd x(b.size());
    for (std::size_t i = 0; i < count_; ++i) x.segment<6>(at(position_[i])) = b.segment<6>(at(i));
    for (std::size_t c = 0; c < count_; ++c) {
        auto xc = x.segment<6>(at(c));
        factor_[c].triangularView<Eigen::Lower>().solveInPlace(xc);
        const Column& column = columns_[c];
        for (std::size_t i = 0; i < column.rows.size(); ++i) x.segment<6>(at(column.rows[i])).noalias() -= factor_[column.blocks[i]] * xc;
    }
    for (std::size_t c = count_; c-- > 0;) {
        auto xc = x.segment<6>(at(c));
        const Column& column = columns_[c];
        for (std::size_t i = 0; i < column.rows.size(); ++i) xc.noalias() -= factor_[column.blocks[i]].transpose() * x.segment<6>(at(column.rows[i]));
        factor_[c].triangularView<Eigen::Lower>().transpose().solveInPlace(xc);
    }
    Eigen::VectorXd out(b.size());
    for (std::size_t i = 0; i < count_; ++i) out.segment<6>(at(i)) = x.segment<6>(at(position_[i]));
    return out;
}

} // namespace hc::assembly
