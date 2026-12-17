// The tolerances of a body's faces, edges and vertices, kept while a builder works on it. The fillet builder widens those of the shape it is
// given where its surfaces do not meet, also when it then fails or its result is refused, and that shape belongs to the step before.
#pragma once

#include <BRep_TEdge.hxx>
#include <BRep_TFace.hxx>
#include <BRep_TVertex.hxx>
#include <TopoDS_Shape.hxx>

#include <utility>
#include <vector>

namespace hc::features {

// The largest tolerance (mm) of a face, an edge or a vertex of the shape: how far apart its surfaces and curves may lie where they meet.
double largestTolerance(const TopoDS_Shape& shape);

// Unless the result is taken (accept), the tolerances are put back when the keeper ends, also when a cancel leaves the step.
class ToleranceKeeper {
public:
    explicit ToleranceKeeper(const TopoDS_Shape& shape);
    ~ToleranceKeeper();
    ToleranceKeeper(const ToleranceKeeper&) = delete;
    ToleranceKeeper& operator=(const ToleranceKeeper&) = delete;

    void restore() const;
    void accept() { accepted_ = true; }

private:
    std::vector<std::pair<occ::handle<BRep_TVertex>, double>> vertices_;
    std::vector<std::pair<occ::handle<BRep_TEdge>, double>> edges_;
    std::vector<std::pair<occ::handle<BRep_TFace>, double>> faces_;
    bool accepted_ = false;
};

} // namespace hc::features
