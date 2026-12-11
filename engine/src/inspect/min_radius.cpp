// inspect.minRadius: the smallest radius of curvature of each face and where it is.
//
// The radius is read from the surface itself (its second derivatives at a parameter pair), never from the display or analysis mesh, so it is
// exact where the surface is analytic and can lie between any two mesh points on a free-form face. The way, for one face:
//   - a cylinder or a sphere has the same curvature everywhere: one point inside the face is enough;
//   - every other face is sampled on a grid of its parameter rectangle; the best samples that lie inside the face's boundary are refined by a
//     pattern search that halves its step until it is below 1e-13 of the rectangle, and each boundary edge is scanned along its parameter
//     curve and refined the same way, because the smallest radius of a cone, a trimmed torus or a trimmed free-form face often lies on
//     the boundary. Convex and concave radii are searched apart: a saddle has one of each at the same point.
// The curvature signs are those of analysis.surfaceCurvature (positive = convex seen from outside, from the orientation of the face in its solid).
#include "inspect/min_radius.hpp"

#include "inspect/commands.hpp"
#include "model/geometry.hpp"
#include "model/shape_tools.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRepClass_FaceClassifier.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRepTools.hxx>
#include <BRep_Tool.hxx>
#include <GeomAbs_Shape.hxx>
#include <Geom2d_Curve.hxx>
#include <NCollection_Array1.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopAbs.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <gp_Pnt2d.hxx>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstddef>
#include <cstring>
#include <limits>
#include <utility>
#include <vector>

namespace hc::inspect {

namespace radius {

namespace {

constexpr double kInf = std::numeric_limits<double>::infinity();
// Below this curvature (1/mm) a direction counts as straight: it has no radius.
constexpr double kStraight = 1e-9;
// Samples per side of the parameter rectangle: a free-form face needs a fine grid to find its basins, the smooth analytic ones do not. A
// surface can bend anew in each of its knot spans, however narrow, so every span has at least kPerSpan samples inside.
constexpr int kGridFree = 101;
constexpr int kGridAnalytic = 41;
// The grid that looks for one point of a face of constant curvature, centre outwards.
constexpr int kGridCentre = 11;
constexpr int kPerSpan = 3;
// How many separate basins of one side are refined, and how near (in grid cells) two samples must be to belong to the same one.
constexpr std::size_t kSeedsPerSide = 4;
constexpr int kSameBasin = 2;
// A basin whose best sample is more than this many times the smallest one is not refined.
constexpr double kBasinReach = 3.0;
// The most samples classified against the face's boundary for one side (a face with a huge hole can have many outside samples).
constexpr int kMaxClassified = 3000;
// The pattern search: the largest number of rounds, the step at which it ends (share of the rectangle) and the gain that counts as a step.
constexpr int kMaxRounds = 400;
constexpr double kEndShare = 1e-13;
constexpr double kGain = 1e-14;
// The scan of an edge: samples along it and rounds of the golden-section search between the neighbours of the best one.
constexpr int kEdgeSamples = 64;
constexpr int kGoldenRounds = 90;

enum Side : std::size_t { Convex = 0, Concave = 1 };
using Pair = std::array<double, 2>;

struct Found {
    double radius = kInf;
    double u = 0.0;
    double v = 0.0;
};

using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;

bool isExactKind(const char* kind) {
    for (const char* known : {"plane", "cylinder", "cone", "sphere", "torus"})
        if (std::strcmp(kind, known) == 0) return true;
    return false;
}

class FaceScan {
public:
    FaceScan(const TopoDS_Face& face, const CancelCheck& cancelled, const std::string& what)
        : face_(face),
          surface_(face, false),
          props_(surface_, 2, Precision::Confusion()),
          reversed_(face.Orientation() == TopAbs_REVERSED),
          tolerance_(BRep_Tool::Tolerance(face)),
          cancelled_(cancelled),
          what_(what) {
        BRepTools::UVBounds(face, u0_, u1_, v0_, v1_);
    }

    FaceRadii run() {
        FaceRadii out;
        const char* kind = model::surfaceKindOf(face_);
        out.exact = isExactKind(kind);
        if (std::strcmp(kind, "plane") == 0) return out;
        if (!(u1_ - u0_ > 0.0) || !(v1_ - v0_ > 0.0) || !std::isfinite(u1_ - u0_) || !std::isfinite(v1_ - v0_)) return out;

        std::array<Found, 2> best;
        const bool constant = std::strcmp(kind, "cylinder") == 0 || std::strcmp(kind, "sphere") == 0;
        // A face of constant curvature needs one point inside; one so thin that the coarse grid misses it is searched like the others.
        if (!constant || !onePoint(best)) {
            scanGrid(out.exact ? kGridAnalytic : kGridFree, best);
            scanEdges(best);
        }
        if (!evaluated_) throw Standard_Failure("the surface has no point with a curvature");
        if (std::isfinite(best[Convex].radius)) out.convex = spotOf(best[Convex]);
        if (std::isfinite(best[Concave].radius)) out.concave = spotOf(best[Concave]);
        return out;
    }

private:
    Spot spotOf(const Found& found) const { return Spot{found.radius, surface_.Value(found.u, found.v)}; }

    void checkpoint() const { throwIfCancelled(cancelled_, what_); }

    // The radius of each side at a parameter pair; false where the curvature is not defined (a pole, an apex).
    bool radiiAt(double u, double v, Pair& out) {
        out = {kInf, kInf};
        try {
            props_.SetParameters(u, v);
            if (!props_.IsCurvatureDefined()) return false;
            // OCCT measures against the parametric normal; the outward normal of the face is that one for a forward face, the opposite for a
            // reversed one, and our sign is positive for convex, so it is -k for a forward face and +k for a reversed one.
            const double sign = reversed_ ? 1.0 : -1.0;
            const double a = sign * props_.MaxCurvature();
            const double b = sign * props_.MinCurvature();
            if (!std::isfinite(a) || !std::isfinite(b)) return false;
            const double top = std::max(a, b);
            const double bottom = std::min(a, b);
            if (top > kStraight) out[Convex] = 1.0 / top;
            if (bottom < -kStraight) out[Concave] = -1.0 / bottom;
            evaluated_ = true;
            return true;
        } catch (const Standard_Failure&) {
            // LProp_NotDefined and the like: the point is singular and counts as undefined.
            return false;
        }
    }

    // Whether the parameter pair lies on the face (inside or on its boundary).
    bool inside(double u, double v) const {
        try {
            const TopAbs_State state = BRepClass_FaceClassifier(face_, gp_Pnt2d(u, v), tolerance_).State();
            return state == TopAbs_IN || state == TopAbs_ON;
        } catch (const Standard_Failure&) {
            return false;  // the kernel cannot tell for this point; the others still count
        }
    }

    static void keep(Found& best, double radius, double u, double v) {
        if (radius < best.radius) best = Found{radius, u, v};
    }

    // The point nearest to the middle of the parameter rectangle that is inside the face, for a surface that curves the same everywhere.
    bool onePoint(std::array<Found, 2>& best) {
        struct Cell {
            double u, v, distance;
        };
        std::vector<Cell> cells;
        for (int i = 0; i < kGridCentre; ++i)
            for (int j = 0; j < kGridCentre; ++j) {
                const double a = (i + 0.5) / kGridCentre;
                const double b = (j + 0.5) / kGridCentre;
                cells.push_back({u0_ + (u1_ - u0_) * a, v0_ + (v1_ - v0_) * b, (a - 0.5) * (a - 0.5) + (b - 0.5) * (b - 0.5)});
            }
        std::sort(cells.begin(), cells.end(), [](const Cell& x, const Cell& y) { return x.distance < y.distance; });
        for (const Cell& cell : cells) {
            checkpoint();
            Pair r{};
            if (!radiiAt(cell.u, cell.v, r) || !inside(cell.u, cell.v)) continue;
            keep(best[Convex], r[Convex], cell.u, cell.v);
            keep(best[Concave], r[Concave], cell.u, cell.v);
            return true;
        }
        return false;
    }

    // The parameters of n even samples from a to b, and more where a span of the surface has fewer than kPerSpan of them inside.
    static std::vector<double> samplesOf(double a, double b, int n, const std::vector<double>& knots) {
        std::vector<double> out;
        for (int i = 0; i < n; ++i) out.push_back(i + 1 == n ? b : a + (b - a) / (n - 1) * i);
        const std::size_t even = out.size();
        for (std::size_t k = 0; k + 1 < knots.size(); ++k) {
            const double from = std::max(a, knots[k]), to = std::min(b, knots[k + 1]);
            if (!(to - from > 1e-12 * (b - a))) continue;
            const auto first = std::upper_bound(out.begin(), out.begin() + static_cast<std::ptrdiff_t>(even), from);
            const auto last = std::lower_bound(first, out.begin() + static_cast<std::ptrdiff_t>(even), to);
            if (last - first >= kPerSpan) continue;
            for (int i = 0; i < kPerSpan; ++i) out.push_back(from + (to - from) * (i + 0.5) / kPerSpan);
        }
        std::sort(out.begin(), out.end());
        out.erase(std::unique(out.begin(), out.end()), out.end());
        return out;
    }

    // Where the surface changes from one polynomial to the next, in both directions; empty for a surface that has no such places.
    std::array<std::vector<double>, 2> knotsOf() const {
        std::array<std::vector<double>, 2> out;
        NCollection_Array1<double> u(1, surface_.NbUIntervals(GeomAbs_CN) + 1), v(1, surface_.NbVIntervals(GeomAbs_CN) + 1);
        surface_.UIntervals(u, GeomAbs_CN);
        surface_.VIntervals(v, GeomAbs_CN);
        for (int i = u.Lower(); i <= u.Upper(); ++i) out[0].push_back(u(i));
        for (int i = v.Lower(); i <= v.Upper(); ++i) out[1].push_back(v(i));
        return out;
    }

    // Samples the rectangle on a grid of at least n x n points, refines the best samples of each side that lie on the face.
    void scanGrid(int n, std::array<Found, 2>& best) {
        const std::array<std::vector<double>, 2> knots = knotsOf();
        const std::vector<double> us = samplesOf(u0_, u1_, n, knots[0]), vs = samplesOf(v0_, v1_, n, knots[1]);
        const std::size_t count = vs.size();
        // The wider of the two gaps beside a sample.
        const auto gap = [](const std::vector<double>& at, std::size_t i) {
            return std::max(i > 0 ? at[i] - at[i - 1] : 0.0, i + 1 < at.size() ? at[i + 1] - at[i] : 0.0);
        };
        std::vector<Pair> radii(us.size() * count, Pair{kInf, kInf});
        for (std::size_t i = 0; i < us.size(); ++i) {
            checkpoint();
            for (std::size_t j = 0; j < count; ++j) {
                Pair r{};
                if (radiiAt(us[i], vs[j], r)) radii[i * count + j] = r;
            }
        }
        for (const std::size_t side : {static_cast<std::size_t>(Convex), static_cast<std::size_t>(Concave)}) {
            std::vector<std::size_t> order;
            for (std::size_t k = 0; k < radii.size(); ++k)
                if (std::isfinite(radii[k][side])) order.push_back(k);
            std::stable_sort(order.begin(), order.end(), [&](std::size_t x, std::size_t y) { return radii[x][side] < radii[y][side]; });
            std::vector<std::pair<int, int>> seeds;
            double first = kInf;
            int classified = 0;
            for (const std::size_t k : order) {
                if (seeds.size() >= kSeedsPerSide || classified >= kMaxClassified) break;
                if (radii[k][side] > first * kBasinReach) break;
                const int i = static_cast<int>(k / count);
                const int j = static_cast<int>(k % count);
                const bool same = std::any_of(seeds.begin(), seeds.end(), [&](const std::pair<int, int>& s) { return std::abs(s.first - i) <= kSameBasin && std::abs(s.second - j) <= kSameBasin; });
                if (same) continue;
                if ((++classified & 31) == 0) checkpoint();
                if (!inside(us[k / count], vs[k % count])) continue;
                if (seeds.empty()) first = radii[k][side];
                seeds.emplace_back(i, j);
            }
            for (const auto& [i, j] : seeds) {
                const auto iu = static_cast<std::size_t>(i), iv = static_cast<std::size_t>(j);
                const Found refined = refine(side, Found{radii[iu * count + iv][side], us[iu], vs[iv]}, gap(us, iu), gap(vs, iv));
                keep(best[side], refined.radius, refined.u, refined.v);
            }
        }
    }

    // A pattern search from a sample: the eight neighbours at one step, the best of them if it is better, else half the step. A neighbour that leaves the
    // rectangle is cut to it, one that leaves the face is not taken.
    Found refine(std::size_t side, Found at, double stepU, double stepV) {
        const double endU = (u1_ - u0_) * kEndShare;
        const double endV = (v1_ - v0_) * kEndShare;
        for (int round = 0; round < kMaxRounds && (stepU > endU || stepV > endV); ++round) {
            if ((round & 7) == 0) checkpoint();
            Found next = at;
            for (int a = -1; a <= 1; ++a)
                for (int b = -1; b <= 1; ++b) {
                    if (a == 0 && b == 0) continue;
                    const double u = std::clamp(at.u + a * stepU, u0_, u1_);
                    const double v = std::clamp(at.v + b * stepV, v0_, v1_);
                    if (u == at.u && v == at.v) continue;
                    Pair r{};
                    if (!radiiAt(u, v, r) || !(r[side] < next.radius * (1.0 - kGain))) continue;
                    if (inside(u, v)) next = Found{r[side], u, v};
                }
            if (next.radius < at.radius) {
                at = next;
            } else {
                stepU *= 0.5;
                stepV *= 0.5;
            }
        }
        return at;
    }

    // The edges of the face, each one scanned along its curve in the parameter plane: the boundary is on the face, so no classification is needed.
    void scanEdges(std::array<Found, 2>& best) {
        ShapeMap edges;
        TopExp::MapShapes(face_, TopAbs_EDGE, edges);
        for (int index = 1; index <= edges.Extent(); ++index) {
            checkpoint();
            const TopoDS_Edge edge = TopoDS::Edge(edges.FindKey(index));
            if (BRep_Tool::Degenerated(edge)) continue;
            double first = 0.0;
            double last = 0.0;
            const occ::handle<Geom2d_Curve> curve = BRep_Tool::CurveOnSurface(edge, face_, first, last);
            if (curve.IsNull() || !(last > first) || !std::isfinite(last - first)) continue;
            const auto at = [&](double t, Pair& r) {
                const gp_Pnt2d p = curve->Value(t);
                return radiiAt(p.X(), p.Y(), r);
            };
            std::array<std::pair<int, double>, 2> low{std::pair<int, double>{-1, kInf}, std::pair<int, double>{-1, kInf}};
            for (int k = 0; k <= kEdgeSamples; ++k) {
                Pair r{};
                if (!at(first + (last - first) * k / kEdgeSamples, r)) continue;
                for (std::size_t side = 0; side < 2; ++side)
                    if (r[side] < low[side].second) low[side] = {k, r[side]};
            }
            for (std::size_t side = 0; side < 2; ++side) {
                if (low[side].first < 0) continue;
                const double cell = (last - first) / kEdgeSamples;
                double a = std::max(first, first + cell * (low[side].first - 1));
                double b = std::min(last, first + cell * (low[side].first + 1));
                const auto value = [&](double t) {
                    Pair r{};
                    return at(t, r) ? r[side] : kInf;
                };
                constexpr double kRatio = 0.6180339887498949;
                double c = b - kRatio * (b - a);
                double d = a + kRatio * (b - a);
                double fc = value(c);
                double fd = value(d);
                for (int round = 0; round < kGoldenRounds; ++round) {
                    if (fc < fd) {
                        b = d;
                        d = c;
                        fd = fc;
                        c = b - kRatio * (b - a);
                        fc = value(c);
                    } else {
                        a = c;
                        c = d;
                        fc = fd;
                        d = a + kRatio * (b - a);
                        fd = value(d);
                    }
                }
                // The sample itself is a candidate too: a flat or jagged minimum may not have been improved by the search.
                const double sampleAt = first + cell * low[side].first;
                const double middle = fc < fd ? c : d;
                const double fMiddle = std::min(fc, fd);
                const gp_Pnt2d sample = curve->Value(sampleAt);
                keep(best[side], low[side].second, sample.X(), sample.Y());
                const gp_Pnt2d refined = curve->Value(middle);
                if (std::isfinite(fMiddle)) keep(best[side], fMiddle, refined.X(), refined.Y());
            }
        }
    }

    const TopoDS_Face face_;
    BRepAdaptor_Surface surface_;
    BRepLProp_SLProps props_;
    bool reversed_;
    double tolerance_;
    bool evaluated_ = false;  // the curvature was found at one point at least
    CancelCheck cancelled_;
    std::string what_;
    double u0_ = 0.0, u1_ = 0.0, v0_ = 0.0, v1_ = 0.0;
};

} // namespace

FaceRadii radiiOfFace(const TopoDS_Face& face, const CancelCheck& cancelled, const std::string& what) { return FaceScan(face, cancelled, what).run(); }

} // namespace radius

model::Answer<protocol::MinRadiusResult> minRadius(const protocol::InspectMinRadiusCommand& command, const InspectContext& context) {
    const auto started = std::chrono::steady_clock::now();
    const BuiltBody& body = context.solid(command.body);
    std::vector<std::string> missing;
    const std::vector<const model::Named*> parts = context.faces(body, command.faces ? &*command.faces : nullptr, missing);

    model::Answer<protocol::MinRadiusResult> answer;
    protocol::MinRadiusResult& result = answer.message;
    result.body = command.body;
    result.meshKey = body.meshKey();
    result.revision = context.revision();
    for (const model::Named* part : parts) {
        context.stopIfCancelled();
        // The face as it sits in its solid: the orientation decides which side is outside.
        const TopoDS_Face face = model::detail::faceInSolid(*body.shape, *part);
        const radius::FaceRadii found = [&] {
            try {
                return radius::radiiOfFace(face, context.cancelled(), context.what());
            } catch (const Standard_Failure&) {
                // Without this face the smallest radius of the body is not known, and an answer without it would look as if it were.
                throw EngineError(protocol::err::kInternal, context.what() + ": the kernel could not read the face " + part->name + " of body " + command.body + ".",
                                  model::detail::describeFailure());
            }
        }();
        protocol::MinRadiusFace out;
        out.name = part->name;
        out.surface = model::surfaceKindOf(face);
        out.exact = found.exact;
        const auto spot = [](const radius::Spot& s) {
            protocol::RadiusAt at;
            at.radius = s.radius;
            at.point = model::detail::vec3(s.point.X(), s.point.Y(), s.point.Z());
            return at;
        };
        if (found.convex) out.convex = spot(*found.convex);
        if (found.concave) out.concave = spot(*found.concave);
        result.faces.push_back(std::move(out));
    }
    result.missingFaces = std::move(missing);
    result.timeMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - started).count();
    return answer;
}

} // namespace hc::inspect
