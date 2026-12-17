#include "kernel/surface_mesher.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepMesh_BoundaryParamsRangeSplitter.hxx>
#include <BRepMesh_ConeRangeSplitter.hxx>
#include <BRepMesh_Context.hxx>
#include <BRepMesh_DelaunayBaseMeshAlgo.hxx>
#include <BRepMesh_DelaunayNodeInsertionMeshAlgo.hxx>
#include <BRepMesh_ExtrusionRangeSplitter.hxx>
#include <BRepMesh_FaceDiscret.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepMesh_MeshAlgoFactory.hxx>
#include <BRepMesh_NURBSRangeSplitter.hxx>
#include <BRepMesh_TorusRangeSplitter.hxx>
#include <BRep_Tool.hxx>
#include <GCPnts_TangentialDeflection.hxx>
#include <Message_ProgressScope.hxx>
#include <NCollection_Array1.hxx>
#include <Precision.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Cone.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <numbers>
#include <tuple>
#include <utility>
#include <vector>

namespace hc::kernel {

namespace {

using Range = std::pair<double, double>;

// A cone is straight along its axis, so like on a cylinder the points on its edges are enough. Only a cone that reaches its tip keeps the
// kernel's rows: at the tip every direction has its own normal, and without rows that one point would shade the whole face.
class ConeSplitter final : public BRepMesh_ConeRangeSplitter {
public:
    void Reset(const IMeshData::IFaceHandle& face, const IMeshTools_Parameters& parameters) override {
        BRepMesh_ConeRangeSplitter::Reset(face, parameters);
        parameters_ = parameters;
    }

    Handle(IMeshData::ListOfPnt2d) GenerateSurfaceNodes(const IMeshTools_Parameters&) const override { return Handle(IMeshData::ListOfPnt2d)(); }

    // Whether this face is cut here. Around a tip it needs rows, and the kernel sets them well.
    bool usable() const { return !hasTip(); }
    gp_Pnt2d toMesh(const gp_Pnt2d& uv) const { return Scale(uv, true); }
    gp_Pnt2d fromMesh(const gp_Pnt2d& at) const { return Scale(at, false); }

protected:
    // As for a cylinder (BRepMesh_CylinderRangeSplitter): one step around counts as much as the whole height, so the points of the two
    // rims are joined along the straight lines.
    void computeDelta(const double lengthU, const double lengthV) override {
        BRepMesh_ConeRangeSplitter::computeDelta(lengthU, lengthV);
        if (hasTip()) return;
        const double radius = std::max(std::abs(radiusAt(GetRangeV().first)), std::abs(radiusAt(GetRangeV().second)));
        const double step = GCPnts_TangentialDeflection::ArcAngularStep(radius, GetDFace()->GetDeflection(), parameters_.Angle, parameters_.MinSize);
        myDelta.first = step / std::max(lengthV, GetRangeV().second - GetRangeV().first);
        myDelta.second = 1.0;
    }

private:
    double radiusAt(double v) const {
        const gp_Cone cone = GetSurface()->Cone();
        return cone.RefRadius() + v * std::sin(cone.SemiAngle());
    }
    bool hasTip() const {
        const double a = radiusAt(GetRangeV().first), b = radiusAt(GetRangeV().second);
        return a * b <= 0.0 || std::min(std::abs(a), std::abs(b)) < 1e-3 * std::max(std::abs(a), std::abs(b));
    }

    IMeshTools_Parameters parameters_;
};

// Points inside a doubly curved face (torus, free-form surface).
//
// One of the two parameters gives the rows: lines on which it is constant, as close together as the curvature across them asks for. On
// each row the points follow the curvature along it at that place. The share of the deflection is split: across the rows half of it, the
// same as the kernel gives to the edges, along the rows what is left there. On a saddle the two errors point to opposite sides and do not
// add up. So the inner side of a bend and the flat crown of a rounding get few points, the outer side of a bend the most.
//
// KernelSplitter is the kernel's own choice for the kind of surface. Faces that shrink to a point somewhere or have places without a normal
// are not cut here: the kernel's own way is the better one for them.
template <class KernelSplitter>
class CurvatureSplitter final : public KernelSplitter {
public:
    using KernelSplitter::GetDFace;
    using KernelSplitter::GetRangeU;
    using KernelSplitter::GetRangeV;
    using KernelSplitter::GetSurface;
    using KernelSplitter::Scale;

    void Reset(const IMeshData::IFaceHandle& face, const IMeshTools_Parameters& parameters) override {
        KernelSplitter::Reset(face, parameters);
        parameters_ = parameters;
        rows_.clear();
        edge_.clear();
        planned_ = false;
    }

    void AddPoint(const gp_Pnt2d& point) override {
        KernelSplitter::AddPoint(point);
        edge_.push_back(point);
    }

    Handle(IMeshData::ListOfPnt2d) GenerateSurfaceNodes(const IMeshTools_Parameters&) const override {
        Handle(IMeshData::ListOfPnt2d) nodes = new IMeshData::ListOfPnt2d(new NCollection_IncAllocator(IMeshData::MEMORY_BLOCK_SIZE_HUGE));
        for (const Row& row : rows_)
            for (const double along : row.along) nodes->Append(rowsInU_ ? gp_Pnt2d(row.at, along) : gp_Pnt2d(along, row.at));
        return nodes;
    }

    // Whether this face is cut here (see above); known once the edges have given its range.
    bool usable() const { return planned_; }
    // Where the kernel joins a point: counted in steps, not in millimetres. On a thin tube a step along it is many times as long as one
    // around it, and on its straight pieces longer than in its bends; counted in steps every neighbour is the same distance away.
    gp_Pnt2d toMesh(const gp_Pnt2d& uv) const { return planned_ ? gp_Pnt2d(scaleU_.steps(uv.X()), scaleV_.steps(uv.Y())) : Scale(uv, true); }
    gp_Pnt2d fromMesh(const gp_Pnt2d& at) const { return planned_ ? gp_Pnt2d(scaleU_.place(at.X()), scaleV_.place(at.Y())) : Scale(at, false); }

protected:
    using KernelSplitter::myDelta;
    using KernelSplitter::myRangeU;
    using KernelSplitter::myRangeV;

    // Called once the edges have given the range of the face.
    void computeDelta(const double lengthU, const double lengthV) override {
        KernelSplitter::computeDelta(lengthU, lengthV);
        const Samples samples = sample();
        if (!samples.usable) return;
        Plan best = plan(samples, true);
        Plan other = plan(samples, false);
        if (other.points < best.points) best = std::move(other);
        planned_ = true;
        rowsInU_ = best.rowsInU;
        rows_ = std::move(best.rows);
        scaleU_ = std::move(rowsInU_ ? best.acrossScale : best.alongScale);
        scaleV_ = std::move(rowsInU_ ? best.alongScale : best.acrossScale);
        // The kernel turns its tolerances into steps with these.
        myDelta = {(myRangeU.second - myRangeU.first) / scaleU_.steps(myRangeU.second), (myRangeV.second - myRangeV.first) / scaleV_.steps(myRangeV.second)};
    }

private:
    // A parameter counted in steps: straight between the places, rising everywhere.
    struct StepScale {
        std::vector<double> at, count;
        static double between(double x, const std::vector<double>& from, const std::vector<double>& to) {
            const std::size_t i = static_cast<std::size_t>(std::clamp<std::ptrdiff_t>(std::upper_bound(from.begin(), from.end(), x) - from.begin(), 1, static_cast<std::ptrdiff_t>(from.size()) - 1));
            return to[i - 1] + (x - from[i - 1]) / (from[i] - from[i - 1]) * (to[i] - to[i - 1]);
        }
        double steps(double place) const { return between(place, at, count); }
        double place(double steps) const { return between(steps, count, at); }
    };
    struct Row {
        double at = 0.0;
        std::vector<double> along;
    };
    struct Plan {
        bool rowsInU = true;
        std::vector<Row> rows;
        std::size_t points = 0;
        StepScale acrossScale, alongScale;
    };
    // The second fundamental form at one place, per parameter: a chord over du and dv misses the surface by (l du² + 2 m du dv + n dv²) / 8.
    struct Bend {
        double l = 0.0, m = 0.0, n = 0.0;
        double turnU = 0.0, turnV = 0.0;  // radians the surface turns per parameter
    };
    struct Samples {
        std::vector<double> u, v;        // where
        std::vector<double> breakU, breakV;  // inside the range: places where the tangent plane may jump
        std::vector<Bend> bends;         // u.size() * v.size(), v running fastest
        bool usable = false;
        const Bend& at(std::size_t iu, std::size_t iv) const { return bends[iu * v.size() + iv]; }
    };

    static constexpr std::size_t kMaxSamples = 600;   // per direction
    // A step from row to row counts as two steps on a row, so no triangle skips a row that has few points.
    static constexpr double kRowWeight = 2.0;
    static constexpr double kLeastShare = 0.35;     // a row gets at least this share of the points of the densest one

    // The ends of the pieces of the surface inside the range, and some places in each.
    static void places(const BRepAdaptor_Surface& s, bool inU, const Range& range, std::vector<double>& out, std::vector<double>& breaks) {
        const auto intervals = [&](GeomAbs_Shape continuity) {
            const int n = inU ? s.NbUIntervals(continuity) : s.NbVIntervals(continuity);
            NCollection_Array1<double> ends(1, n + 1);
            if (inU) s.UIntervals(ends, continuity);
            else s.VIntervals(ends, continuity);
            std::vector<double> inside{range.first};
            const double gap = 1e-9 * (range.second - range.first);
            for (int i = 1; i <= n + 1; ++i)
                if (ends(i) > inside.back() + gap && ends(i) < range.second - gap) inside.push_back(ends(i));
            inside.push_back(range.second);
            return inside;
        };
        const std::vector<double> corners = intervals(GeomAbs_C1);
        breaks.assign(corners.begin() + 1, corners.end() - 1);
        const std::vector<double> pieces = intervals(GeomAbs_CN);
        const bool freeform = s.GetType() == GeomAbs_BSplineSurface || s.GetType() == GeomAbs_BezierSurface;
        const int degree = freeform ? (inU ? s.UDegree() : s.VDegree()) : 8;
        std::size_t each = static_cast<std::size_t>(std::clamp(degree + 1, 4, 12));
        if (pieces.size() == 2) each *= 2;
        while (each > 2 && each * (pieces.size() - 1) > kMaxSamples) --each;
        for (std::size_t i = 0; i + 1 < pieces.size(); ++i)
            for (std::size_t k = 0; k < each; ++k) out.push_back(pieces[i] + (pieces[i + 1] - pieces[i]) * (static_cast<double>(k) + 0.5) / static_cast<double>(each));
    }

    // Whether one side of the range shrinks to a point: there every direction has its own normal, as at the tip of a cone.
    bool hasTip() const {
        const BRepAdaptor_Surface& s = *GetSurface();
        const Range &u = GetRangeU(), &v = GetRangeV();
        constexpr int kParts = 8;
        // The length of the line on which one parameter stays at `at`.
        const auto length = [&](bool inU, double at) {
            const Range& range = inU ? u : v;
            double sum = 0.0;
            gp_Pnt before;
            for (int i = 0; i <= kParts; ++i) {
                const double x = range.first + (range.second - range.first) * i / kParts;
                const gp_Pnt p = inU ? s.Value(x, at) : s.Value(at, x);
                if (i > 0) sum += before.Distance(p);
                before = p;
            }
            return sum;
        };
        for (const bool inU : {true, false}) {
            const Range& other = inU ? v : u;
            const double ends = std::min(length(inU, other.first), length(inU, other.second));
            if (ends < 1e-3 * length(inU, 0.5 * (other.first + other.second))) return true;
        }
        return false;
    }

    Samples sample() const {
        Samples out;
        if (hasTip()) return out;
        const BRepAdaptor_Surface& s = *GetSurface();
        places(s, true, GetRangeU(), out.u, out.breakU);
        places(s, false, GetRangeV(), out.v, out.breakV);
        out.bends.reserve(out.u.size() * out.v.size());
        for (const double u : out.u)
            for (const double v : out.v) {
                gp_Pnt p;
                gp_Vec su, sv, suu, svv, suv;
                s.D2(u, v, p, su, sv, suu, svv, suv);
                const double lu = su.Magnitude(), lv = sv.Magnitude();
                const gp_Vec cross = su.Crossed(sv);
                const double area = cross.Magnitude();
                // No normal at this place.
                if (!(lu > Precision::Confusion()) || !(lv > Precision::Confusion()) || !(area > 1e-6 * lu * lv)) return out;
                const gp_Vec normal = cross / area;
                Bend b{suu.Dot(normal), suv.Dot(normal), svv.Dot(normal), 0.0, 0.0};
                b.turnU = std::abs(b.l) / lu;
                b.turnV = std::abs(b.n) / lv;
                out.bends.push_back(b);
            }
        out.usable = true;
        return out;
    }

    // A density (steps per parameter) over the places of one direction, taken as constant between the middles of neighbours.
    struct Density {
        const std::vector<double>& at;
        std::vector<double> value;
        Range range;
        double begin(std::size_t i) const { return i == 0 ? range.first : 0.5 * (at[i - 1] + at[i]); }
        double end(std::size_t i) const { return i + 1 == at.size() ? range.second : 0.5 * (at[i] + at[i + 1]); }
        double steps(double from, double to) const {
            double sum = 0.0;
            for (std::size_t i = 0; i < at.size(); ++i) sum += value[i] * std::max(0.0, std::min(to, end(i)) - std::max(from, begin(i)));
            return sum;
        }
        // The range counted in steps of this density, `all` steps in total; a straight stretch still counts a little.
        StepScale scale(double all) const {
            const double least = 0.02 * std::max(steps(range.first, range.second), 1e-9) / (range.second - range.first);
            StepScale out{{range.first}, {0.0}};
            for (std::size_t i = 0; i < at.size(); ++i) {
                out.at.push_back(end(i));
                out.count.push_back(out.count.back() + std::max(value[i], least) * (end(i) - begin(i)));
            }
            const double sum = out.count.back();
            for (double& c : out.count) c *= all / sum;
            return out;
        }
        // Places between two others that make steps of equal weight.
        void fill(double from, double to, std::size_t n, std::vector<double>& out) const {
            const double all = steps(from, to);
            double done = 0.0;
            std::size_t next = 1;
            for (std::size_t i = 0; i < at.size() && next < n; ++i) {
                const double a = std::max(from, begin(i)), b = std::min(to, end(i)), here = value[i] * (b - a);
                if (b <= a || !(here > 0.0)) continue;
                while (next < n && done + here >= all * static_cast<double>(next) / static_cast<double>(n)) {
                    out.push_back(a + (b - a) * (all * static_cast<double>(next) / static_cast<double>(n) - done) / here);
                    ++next;
                }
                done += here;
            }
        }
        // Cuts the range into steps no heavier than one, always at the breaks. With points on the edges that run in this direction the cuts
        // go through those points where they are close enough together, so the inner points stand opposite the ones on the edge.
        std::vector<double> cut(const std::vector<double>& breaks, const std::vector<double>& onEdge) const {
            std::vector<double> ends = breaks;
            ends.push_back(range.second);
            std::vector<double> out;
            double from = range.first;
            std::size_t next = 0;
            for (const double to : ends) {
                while (from < to) {
                    while (next < onEdge.size() && onEdge[next] <= from) ++next;
                    double step = to;
                    for (std::size_t k = next; k < onEdge.size() && onEdge[k] < to; ++k) {
                        if (k > next && steps(from, onEdge[k]) > kFullStep) break;
                        step = onEdge[k];
                    }
                    // The rest up to the end is taken whole when it is no more than one step.
                    if (steps(from, to) <= kFullStep) step = to;
                    fill(from, step, steps(from, step) > kFullStep ? static_cast<std::size_t>(std::min(kMostSteps, std::ceil(steps(from, step) - 1e-6))) : 1, out);
                    if (step < range.second) out.push_back(step);
                    from = step;
                }
            }
            return out;
        }
    };

    static constexpr double kFullStep = 1.1;      // a step may be this much heavier when that keeps it on a point of the edge
    static constexpr double kMostSteps = 4000.0;  // between two fixed places

    // The points of the edges that run along one limit of the range, as parameters of the other direction.
    std::vector<double> onLimits(bool alongU) const {
        const Range &limits = alongU ? GetRangeV() : GetRangeU(), &range = alongU ? GetRangeU() : GetRangeV();
        const double near = 1e-6 * (limits.second - limits.first), gap = 1e-6 * (range.second - range.first);
        std::vector<double> all, out;
        for (const gp_Pnt2d& p : edge_) {
            const double off = alongU ? p.Y() : p.X(), at = alongU ? p.X() : p.Y();
            if (std::min(std::abs(off - limits.first), std::abs(off - limits.second)) <= near && at > range.first + gap && at < range.second - gap) all.push_back(at);
        }
        std::sort(all.begin(), all.end());
        for (const double at : all)
            if (out.empty() || at > out.back() + gap) out.push_back(at);
        return out;
    }

    // With the points of the edges, unless that needs far more steps than the surface does.
    static std::vector<double> cutBeside(const Density& density, const std::vector<double>& breaks, const std::vector<double>& onEdge, double most) {
        std::vector<double> free = density.cut(breaks, {});
        std::vector<double> beside = density.cut(breaks, onEdge);
        return static_cast<double>(beside.size()) <= most * static_cast<double>(free.size() + 1) ? beside : free;
    }

    Plan plan(const Samples& s, bool rowsInU) const {
        Plan out;
        out.rowsInU = rowsInU;
        const double deflection = 0.95 * GetDFace()->GetDeflection();
        const std::vector<double>&across = rowsInU ? s.u : s.v, &along = rowsInU ? s.v : s.u;
        const Range &rangeAcross = rowsInU ? GetRangeU() : GetRangeV(), &rangeAlong = rowsInU ? GetRangeV() : GetRangeU();
        const auto bend = [&](std::size_t r, std::size_t k) {
            Bend b = rowsInU ? s.at(r, k) : s.at(k, r);
            if (!rowsInU) {
                std::swap(b.l, b.n);
                std::swap(b.turnU, b.turnV);
            }
            return b;  // l and turnU across the rows, n and turnV along them
        };
        // On a torus the bend along a row is the same everywhere, so every row gets its own points. On a free-form surface it changes along
        // the row, and points that stand beside each other on all rows keep the triangles from reaching across rows.
        const bool besideEachOther = GetSurface()->GetType() != GeomAbs_Torus;
        const double mostBeside = besideEachOther ? 1.5 : 1.1;

        // Around a whole tube the rows make its outline: as many as a cylinder of that size has, half of the largest angle apart.
        Density turning{across, std::vector<double>(across.size(), 0.0), rangeAcross};
        for (std::size_t r = 0; r < across.size(); ++r)
            for (std::size_t k = 0; k < along.size(); ++k) turning.value[r] = std::max(turning.value[r], bend(r, k).turnU);
        const double largest = parameters_.Angle * (turning.steps(rangeAcross.first, rangeAcross.second) > 1.5 * std::numbers::pi ? 0.5 : 1.0);

        Density rows{across, std::vector<double>(across.size(), 0.0), rangeAcross};
        for (std::size_t r = 0; r < across.size(); ++r)
            for (std::size_t k = 0; k < along.size(); ++k) {
                const Bend b = bend(r, k);
                rows.value[r] = std::max({rows.value[r], std::sqrt(std::abs(b.l) / (4.0 * GetDFace()->GetDeflection())), b.turnU / largest});
            }
        const std::vector<double> at = cutBeside(rows, rowsInU ? s.breakU : s.breakV, onLimits(rowsInU), mostBeside);
        out.acrossScale = rows.scale(kRowWeight * static_cast<double>(at.size() + 1));

        // What each sampled place needs along its row.
        std::vector<std::vector<double>> need(across.size(), std::vector<double>(along.size(), 0.0));
        std::vector<double> densest(along.size(), 0.0);
        for (std::size_t r = 0; r < across.size(); ++r) {
            const double gap = std::min(rangeAcross.second - rangeAcross.first, rows.value[r] > 0.0 ? 1.0 / rows.value[r] : rangeAcross.second - rangeAcross.first);
            for (std::size_t k = 0; k < along.size(); ++k) {
                const Bend b = bend(r, k);
                const double used = std::abs(b.l) * gap * gap / 8.0;
                const double left = b.l * b.n < 0.0 ? 0.9 * deflection : std::max(deflection - used, 0.25 * deflection);
                const double twist = std::abs(b.m) * gap / (8.0 * left);
                need[r][k] = std::max(twist + std::sqrt(twist * twist + std::abs(b.n) / (8.0 * left)), b.turnV / parameters_.Angle);
                densest[k] = std::max(densest[k], need[r][k]);
            }
        }
        const std::vector<double>& breaks = rowsInU ? s.breakV : s.breakU;
        if (besideEachOther) {
            const Density all{along, densest, rangeAlong};
            const std::vector<double> places = cutBeside(all, breaks, onLimits(!rowsInU), mostBeside);
            for (const double row : at) out.rows.push_back(Row{row, places});
            out.points = at.size() * places.size();
            out.alongScale = all.scale(static_cast<double>(places.size() + 1));
            return out;
        }
        double steps = 0.0;
        for (std::size_t i = 0; i < at.size(); ++i) {
            // A row serves the strips on both sides of it.
            const double from = 0.5 * (at[i] + (i == 0 ? rangeAcross.first : at[i - 1])), to = 0.5 * (at[i] + (i + 1 == at.size() ? rangeAcross.second : at[i + 1]));
            Density row{along, std::vector<double>(along.size(), 0.0), rangeAlong};
            for (std::size_t r = 0; r < across.size(); ++r) {
                if (rows.end(r) < from || rows.begin(r) > to) continue;
                for (std::size_t k = 0; k < along.size(); ++k) row.value[k] = std::max(row.value[k], need[r][k]);
            }
            for (std::size_t k = 0; k < along.size(); ++k) row.value[k] = std::max(row.value[k], kLeastShare * densest[k]);
            Row line{at[i], row.cut(breaks, {})};
            steps += static_cast<double>(line.along.size() + 1);
            out.points += line.along.size();
            out.rows.push_back(std::move(line));
        }
        out.alongScale = Density{along, densest, rangeAlong}.scale(at.empty() ? 1.0 : steps / static_cast<double>(at.size()));
        return out;
    }

    IMeshTools_Parameters parameters_;
    std::vector<gp_Pnt2d> edge_;  // the points on the edges of the face
    std::vector<Row> rows_;
    bool planned_ = false;
    bool rowsInU_ = true;
    StepScale scaleU_, scaleV_;
};

// How well the flat triangles of a face stand for its surface: how far they are from it, measured across the surface, and how far they lean
// away from it. As a share of what is allowed, so everything up to 1 fits.
class Fit {
public:
    Fit(const BRepAdaptor_Surface& surface, double deflection, double angle) : surface_(surface), deflection_(deflection), lean_(2.0 * angle) {}

    struct Node {
        gp_XY uv;
        gp_XYZ at;
    };
    double side(const Node& a, const Node& b) const { return off((a.uv + b.uv) / 2.0, (a.at + b.at) / 2.0); }
    double middle(const Node& a, const Node& b, const Node& c) const { return off((a.uv + b.uv + c.uv) / 3.0, (a.at + b.at + c.at) / 3.0); }
    // Two triangles (a, b, c) and (b, a, d) with the common side from a to b. A thin triangle whose three nodes lie almost on one line leans
    // away from the surface without being far from it; two of the largest steps are allowed.
    double pair(const Node& a, const Node& b, const Node& c, const Node& d) const {
        return std::max({side(a, b), middle(a, b, c), middle(b, a, d), lean(a, b, c), lean(b, a, d)});
    }
    // Whether the two triangles can be divided from c to d instead: only where the four nodes make a shape that bulges outwards.
    static bool crosses(const Node& a, const Node& b, const Node& c, const Node& d) {
        const auto turn = [](const gp_XY& p, const gp_XY& q, const gp_XY& r) { return (q - p).Crossed(r - p); };
        const double whole = std::abs(turn(a.uv, b.uv, c.uv)) + std::abs(turn(a.uv, b.uv, d.uv));
        const double atA = turn(c.uv, a.uv, d.uv), atB = turn(d.uv, b.uv, c.uv);
        return atA * atB > 0.0 && std::min(std::abs(atA), std::abs(atB)) > 1e-3 * whole;
    }

private:
    double off(const gp_XY& uv, const gp_XYZ& flat) const {
        gp_Pnt p;
        gp_Vec su, sv;
        surface_.D1(uv.X(), uv.Y(), p, su, sv);
        const gp_Vec normal = su.Crossed(sv);
        const double size = normal.Magnitude();
        return size > gp::Resolution() ? std::abs(gp_Vec(gp_Pnt(flat), p).Dot(normal)) / (size * deflection_) : 0.0;
    }
    double lean(const Node& a, const Node& b, const Node& c) const {
        const gp_XYZ flat = (b.at - a.at).Crossed(c.at - a.at);
        gp_Pnt p;
        gp_Vec su, sv;
        const gp_XY uv = (a.uv + b.uv + c.uv) / 3.0;
        surface_.D1(uv.X(), uv.Y(), p, su, sv);
        const gp_Vec normal = su.Crossed(sv);
        const double size = normal.Magnitude() * flat.Modulus();
        return size > gp::Resolution() ? std::acos(std::min(1.0, std::abs(normal.XYZ().Dot(flat)) / size)) / lean_ : 0.0;
    }

    const BRepAdaptor_Surface& surface_;
    const double deflection_;
    const double lean_;
};

// Divides pairs of neighbouring triangles the other way where they do not fit the surface and fit it clearly better that way. Nodes stay, so
// the points of the edges do too.
void divideOtherWay(const TopoDS_Face& face, double most, double angle) {
    for (TopExp_Explorer ex(face, TopAbs_EDGE); ex.More(); ex.Next())
        if (ex.Current().Orientation() == TopAbs_INTERNAL) return;  // an edge inside the face has to stay a side of triangles
    TopLoc_Location location;
    const occ::handle<Poly_Triangulation>& mesh = BRep_Tool::Triangulation(face, location);
    if (mesh.IsNull() || !mesh->HasUVNodes()) return;
    const BRepAdaptor_Surface surface(face, false);
    const Fit fit(surface, most, angle);
    const auto node = [&](int i) { return Fit::Node{mesh->UVNode(i).XY(), mesh->Node(i).Transformed(location.Transformation()).XYZ()}; };
    const int count = mesh->NbTriangles();
    std::vector<std::array<int, 3>> triangles(static_cast<std::size_t>(count));
    for (int i = 0; i < count; ++i) mesh->Triangle(i + 1).Get(triangles[static_cast<std::size_t>(i)][0], triangles[static_cast<std::size_t>(i)][1], triangles[static_cast<std::size_t>(i)][2]);
    for (int pass = 0; pass < 4; ++pass) {
        struct Side {
            int a, b;
            std::size_t triangle;
            int corner;  // the node across
        };
        std::vector<Side> sides;
        sides.reserve(triangles.size() * 3);
        for (std::size_t i = 0; i < triangles.size(); ++i)
            for (std::size_t k = 0; k < 3; ++k) {
                const int a = triangles[i][k], b = triangles[i][(k + 1) % 3];
                sides.push_back({std::min(a, b), std::max(a, b), i, triangles[i][(k + 2) % 3]});
            }
        std::sort(sides.begin(), sides.end(), [](const Side& x, const Side& y) { return std::tie(x.a, x.b, x.triangle) < std::tie(y.a, y.b, y.triangle); });
        std::vector<bool> changed(triangles.size(), false);
        bool any = false;
        for (std::size_t i = 0; i + 1 < sides.size(); ++i) {
            const Side &x = sides[i], &y = sides[i + 1];
            if (x.a != y.a || x.b != y.b) continue;
            if (changed[x.triangle] || changed[y.triangle] || x.corner == y.corner) continue;
            const Fit::Node a = node(x.a), b = node(x.b), c = node(x.corner), d = node(y.corner);
            const double now = fit.pair(a, b, c, d);
            if (now <= 1.0 || !Fit::crosses(a, b, c, d) || fit.pair(c, d, b, a) > 0.8 * now) continue;
            // Each triangle keeps its turn: the end of the old side it gives away becomes the corner of the other one.
            std::replace(triangles[x.triangle].begin(), triangles[x.triangle].end(), x.b, y.corner);
            std::replace(triangles[y.triangle].begin(), triangles[y.triangle].end(), x.a, x.corner);
            changed[x.triangle] = changed[y.triangle] = any = true;
        }
        if (!any) break;
        for (std::size_t i = 0; i < triangles.size(); ++i)
            if (changed[i]) mesh->SetTriangle(static_cast<int>(i) + 1, Poly_Triangle(triangles[i][0], triangles[i][1], triangles[i][2]));
    }
}

// Puts the points of the splitter into the face, then looks at every triangle: where its middle or the middle of one of its inner sides is
// further away from the surface than the deflection, that middle becomes a point as well, unless dividing two triangles the other way is
// enough. Like the kernel's own check (BRepMesh_DelaunayDeflectionControlMeshAlgo), but it measures across the surface only. The kernel also
// counts how far the middle of a side lies beside the one the parameters give, which is no error of the picture, and so keeps splitting on
// every curved parameter line.
// A face the splitter is not made for goes to the kernel's own algorithm as a whole.
template <class Splitter>
class CheckedMeshAlgo final : public BRepMesh_DelaunayNodeInsertionMeshAlgo<Splitter, BRepMesh_DelaunayBaseMeshAlgo> {
    using Base = BRepMesh_DelaunayNodeInsertionMeshAlgo<Splitter, BRepMesh_DelaunayBaseMeshAlgo>;

public:
    void Perform(const IMeshData::IFaceHandle& face, const IMeshTools_Parameters& parameters, const Message_ProgressRange& range) override {
        forKernel_ = false;
        Base::Perform(face, parameters, range);
        if (forKernel_) {
            BRepMesh_MeshAlgoFactory().GetAlgo(face->GetSurface()->GetType(), parameters)->Perform(face, parameters, range);
            return;
        }
        if (!face->IsSet(IMeshData_Failure) && !face->IsSet(IMeshData_UserBreak))
            divideOtherWay(face->GetFace(), face->GetDeflection(), parameters.Angle);
    }

protected:
    // Nothing is stored on the face yet when this says no.
    bool initDataStructure() override {
        if (!Base::initDataStructure()) return false;
        forKernel_ = !this->getRangeSplitter().usable();
        return !forKernel_;
    }
    int addNodeToStructure(const gp_Pnt2d& uv, const int place, const BRepMesh_DegreeOfFreedom movability, const bool always) override {
        return BRepMesh_DelaunayBaseMeshAlgo::addNodeToStructure(this->getRangeSplitter().toMesh(uv), place, movability, always);
    }
    gp_Pnt2d getNodePoint2d(const BRepMesh_Vertex& node) const override { return this->getRangeSplitter().fromMesh(gp_Pnt2d(node.Coord())); }

    void postProcessMesh(BRepMesh_Delaun& mesher, const Message_ProgressRange& range) override {
        Message_ProgressScope scope(range, "Check the triangles", kPasses + 1);
        Base::postProcessMesh(mesher, scope.Next());
        for (int pass = 0; pass < kPasses && scope.More(); ++pass) {
            const Handle(IMeshData::ListOfPnt2d) missing = missingPoints();
            if (missing->IsEmpty() || !this->insertNodes(missing, mesher, scope.Next())) break;
        }
    }

private:
    static constexpr int kPasses = 8;
    bool forKernel_ = false;

    Handle(IMeshData::ListOfPnt2d) missingPoints() const {
        Handle(IMeshData::ListOfPnt2d) out = new IMeshData::ListOfPnt2d(new NCollection_IncAllocator(IMeshData::MEMORY_BLOCK_SIZE_HUGE));
        const occ::handle<BRepMesh_DataStructureOfDelaun>& mesh = this->getStructure();
        const double shortest = this->getParameters().MinSize;
        const Fit fit(*this->getDFace()->GetSurface(), this->getDFace()->GetDeflection(), this->getParameters().Angle);
        const auto node = [&](int i) {
            const BRepMesh_Vertex& v = mesh->GetNode(i);
            return Fit::Node{this->getNodePoint2d(v).XY(), this->getNodesMap()->Value(v.Location3d()).XYZ()};
        };
        // The node of a triangle that is not on the given side.
        const auto across = [&](int triangle, const BRepMesh_Edge& side) {
            int nodes[3];
            mesh->ElementNodes(mesh->GetElement(triangle), nodes);
            for (const int n : nodes)
                if (n != side.FirstNode() && n != side.LastNode()) return n;
            return 0;
        };
        std::vector<bool> seen(static_cast<std::size_t>(mesh->NbLinks()) + 1, false);
        for (IMeshData::IteratorOfMapOfInteger it(mesh->ElementsOfDomain()); it.More(); it.Next()) {
            const BRepMesh_Triangle& triangle = mesh->GetElement(it.Key());
            if (triangle.Movability() == BRepMesh_Deleted) continue;
            bool sidesFit = true;
            for (const int id : triangle.myEdges) {
                const BRepMesh_Edge& side = mesh->GetLink(id);
                if (side.Movability() != BRepMesh_Free) continue;
                const Fit::Node a = node(side.FirstNode()), b = node(side.LastNode());
                if (fit.side(a, b) <= 1.0) continue;
                sidesFit = false;
                if (seen[static_cast<std::size_t>(id)]) continue;
                seen[static_cast<std::size_t>(id)] = true;
                if ((a.at - b.at).Modulus() < 2.0 * shortest) continue;
                const BRepMesh_PairOfIndex& beside = mesh->ElementsConnectedTo(id);
                if (beside.Extent() == 2) {
                    const int c = across(beside.FirstIndex(), side), d = across(beside.LastIndex(), side);
                    if (c > 0 && d > 0 && c != d && Fit::crosses(a, b, node(c), node(d)) && fit.pair(node(c), node(d), b, a) <= 1.0) continue;
                }
                out->Append(gp_Pnt2d((a.uv + b.uv) / 2.0));
            }
            if (!sidesFit) continue;
            int nodes[3];
            mesh->ElementNodes(triangle, nodes);
            const Fit::Node a = node(nodes[0]), b = node(nodes[1]), c = node(nodes[2]);
            if ((b.at - a.at).Crossed(c.at - a.at).Modulus() > shortest * shortest && fit.middle(a, b, c) > 1.0)
                out->Append(gp_Pnt2d((a.uv + b.uv + c.uv) / 3.0));
        }
        return out;
    }
};

class MeshAlgoFactory final : public BRepMesh_MeshAlgoFactory {
public:
    occ::handle<IMeshTools_MeshAlgo> GetAlgo(const GeomAbs_SurfaceType type, const IMeshTools_Parameters& parameters) const override {
        switch (type) {
        case GeomAbs_Cone: return new CheckedMeshAlgo<ConeSplitter>;
        case GeomAbs_Torus: return new CheckedMeshAlgo<CurvatureSplitter<BRepMesh_TorusRangeSplitter>>;
        case GeomAbs_BezierSurface:
        case GeomAbs_BSplineSurface: return new CheckedMeshAlgo<CurvatureSplitter<BRepMesh_NURBSRangeSplitter>>;
        case GeomAbs_SurfaceOfRevolution: return new CheckedMeshAlgo<CurvatureSplitter<BRepMesh_BoundaryParamsRangeSplitter>>;
        case GeomAbs_SurfaceOfExtrusion: return new CheckedMeshAlgo<CurvatureSplitter<BRepMesh_ExtrusionRangeSplitter>>;
        default: return BRepMesh_MeshAlgoFactory::GetAlgo(type, parameters);
        }
    }
};

} // namespace

void meshSurfaces(const TopoDS_Shape& shape, double deflection, double angle, const Message_ProgressRange& range) {
    BRepMesh_IncrementalMesh mesher;
    mesher.SetShape(shape);
    IMeshTools_Parameters& parameters = mesher.ChangeParameters();
    parameters.Deflection = deflection;
    parameters.Angle = angle;
    parameters.Relative = false;
    parameters.InParallel = false;
    const occ::handle<BRepMesh_Context> context = new BRepMesh_Context(parameters.MeshAlgo);
    context->SetFaceDiscret(new BRepMesh_FaceDiscret(new MeshAlgoFactory));
    mesher.Perform(context, range);
}

} // namespace hc::kernel
