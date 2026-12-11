#include "inspect/surface_integral.hpp"

#include <BRepAdaptor_Surface.hxx>
#include <BRep_Tool.hxx>
#include <Geom2dAdaptor_Curve.hxx>
#include <Geom2d_Curve.hxx>
#include <Geom_BSplineSurface.hxx>
#include <Geom_BezierSurface.hxx>
#include <NCollection_Array1.hxx>
#include <Standard_Failure.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>
#include <gp_Vec2d.hxx>
#include <gp_XYZ.hxx>
#include <math.hxx>
#include <math_Vector.hxx>

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <utility>
#include <vector>

namespace hc::inspect {

namespace {

constexpr double kAccuracy = 1e-9;
// How often a piece of an edge is halved at most: enough to step over a place where the integrand has a corner (an edge that crosses a
// knot of its surface), and an end for an integrand that never settles.
constexpr int kMaxHalvings = 12;
// Pieces of a circle, cone, torus and the like: an integrand of sines and cosines over a quarter of a period is a smooth one.
constexpr int kAnalyticPieces = 4;
constexpr int kKronrodPoints = 21;

struct Rule {
    std::vector<double> points, weights;  // on [-1, 1], ascending
};

Rule gaussRule(int count) {
    math_Vector p(1, count), w(1, count);
    if (!math::OrderedGaussPointsAndWeights(count, p, w)) return {};
    Rule r;
    for (int i = 1; i <= count; ++i) {
        r.points.push_back(p(i));
        r.weights.push_back(w(i));
    }
    return r;
}

// The Kronrod rule and, at its every second point, the weights of the Gauss rule inside it (0 at the others).
struct RulePair {
    Rule kronrod;
    std::vector<double> gaussWeights;
};

const RulePair& edgeRule() {
    static const RulePair pair = [] {
        RulePair out;
        math_Vector p(1, kKronrodPoints), w(1, kKronrodPoints);
        const Rule gauss = gaussRule(kKronrodPoints / 2);
        if (!math::KronrodPointsAndWeights(kKronrodPoints, p, w) || gauss.points.empty()) return out;
        for (int i = 1; i <= kKronrodPoints; ++i) {
            out.kronrod.points.push_back(p(i));
            out.kronrod.weights.push_back(w(i));
            out.gaussWeights.push_back(i % 2 == 0 ? gauss.weights[static_cast<std::size_t>(i / 2 - 1)] : 0.0);
        }
        return out;
    }();
    return pair;
}

// The bounds of the pieces in which a surface or a curve is smooth, each analytic one cut further.
std::vector<double> cutFurther(const NCollection_Array1<double>& bounds, bool analytic) {
    std::vector<double> out;
    const int pieces = analytic ? kAnalyticPieces : 1;
    for (int i = bounds.Lower(); i < bounds.Upper(); ++i)
        for (int k = 0; k < pieces; ++k) out.push_back(bounds(i) + (bounds(i + 1) - bounds(i)) * k / pieces);
    out.push_back(bounds(bounds.Upper()));
    return out;
}

// What a face needs: its surface (as a FORWARD face; `reversed` turns the normal), where it is smooth, and the rule across it.
class FaceIntegral {
public:
    explicit FaceIntegral(const TopoDS_Face& face)
        : face_(TopoDS::Face(face.Oriented(TopAbs_FORWARD))), surface_(face_), reversed_(face.Orientation() == TopAbs_REVERSED) {
        NCollection_Array1<double> u(1, surface_.NbUIntervals(GeomAbs_CN) + 1), v(1, surface_.NbVIntervals(GeomAbs_CN) + 1);
        surface_.UIntervals(u, GeomAbs_CN);
        surface_.VIntervals(v, GeomAbs_CN);
        // A polynomial surface of the degree d gives a polynomial of at most 5 d - 1 across it (the second moments), which 5 d / 2
        // points integrate exactly; a few more serve the square root in the area. Any other surface gets a high rule on short pieces.
        int points = 20;
        bool analytic = false;
        switch (surface_.GetType()) {
        case GeomAbs_Plane: points = 4; break;
        case GeomAbs_BSplineSurface:
            if (!surface_.IsURational() && !surface_.IsVRational()) points = std::clamp((5 * surface_.UDegree() + 1) / 2 + 2, 8, 40);
            break;
        case GeomAbs_BezierSurface:
            if (!surface_.IsURational() && !surface_.IsVRational()) points = std::clamp((5 * surface_.UDegree() + 1) / 2 + 2, 8, 40);
            break;
        case GeomAbs_Cylinder:
        case GeomAbs_Cone:
        case GeomAbs_Sphere:
        case GeomAbs_Torus:
        case GeomAbs_SurfaceOfRevolution:
        case GeomAbs_SurfaceOfExtrusion:
        case GeomAbs_OffsetSurface:
        case GeomAbs_OtherSurface: analytic = true; break;
        }
        across_ = gaussRule(points);
        u_ = cutFurther(u, analytic);
        v_ = cutFurther(v, analytic);
    }

    bool usable() const { return !across_.points.empty() && !edgeRule().kronrod.points.empty(); }

    // Adds the integral of f(point, normal) over the face to `sum`; the normal has the length of the surface element. False when the
    // face has an edge without a curve on its surface.
    template <std::size_t N, class F>
    bool add(const F& f, const std::array<double, N>& tolerance, std::array<double, N>& sum) const {
        if (face_.NbChildren() == 0) {
            // The whole surface: along its last u.
            const double end = u_.back();
            for (std::size_t i = 0; i + 1 < v_.size(); ++i)
                along<N>([&](double v) { return acrossTo<N>(f, end, v, 1.0); }, v_[i], v_[i + 1], kMaxHalvings, tolerance, sum);
            return true;
        }
        for (TopExp_Explorer it(face_, TopAbs_EDGE); it.More(); it.Next()) {
            const TopoDS_Edge edge = TopoDS::Edge(it.Current());
            if (edge.Orientation() != TopAbs_FORWARD && edge.Orientation() != TopAbs_REVERSED) continue;
            double first = 0.0, last = 0.0;
            const occ::handle<Geom2d_Curve> stored = BRep_Tool::CurveOnSurface(edge, face_, first, last);
            if (stored.IsNull()) return false;
            const double way = edge.Orientation() == TopAbs_REVERSED ? -1.0 : 1.0;
            const Geom2dAdaptor_Curve curve(stored, first, last);
            const std::vector<double> pieces = piecesOf(curve);
            const auto at = [&](double l) {
                gp_Pnt2d p;
                gp_Vec2d d;
                curve.D1(l, p, d);
                return acrossTo<N>(f, p.X(), p.Y(), way * d.Y());
            };
            for (std::size_t i = 0; i + 1 < pieces.size(); ++i) along<N>(at, pieces[i], pieces[i + 1], kMaxHalvings, tolerance, sum);
        }
        return true;
    }

private:
    std::vector<double> piecesOf(const Geom2dAdaptor_Curve& curve) const {
        NCollection_Array1<double> bounds(1, curve.NbIntervals(GeomAbs_CN) + 1);
        curve.Intervals(bounds, GeomAbs_CN);
        const GeomAbs_CurveType type = curve.GetType();
        if (type != GeomAbs_Line) return cutFurther(bounds, type != GeomAbs_BSplineCurve && type != GeomAbs_BezierCurve);
        // A straight edge in the parameter plane, the most common one: it crosses the knots of the surface at known places.
        std::vector<double> out = cutFurther(bounds, false);
        const double first = out.front(), last = out.back();
        const double v0 = curve.Value(first).Y(), v1 = curve.Value(last).Y();
        if (std::abs(v1 - v0) > 1e-12 * (std::abs(v_.back() - v_.front()) + 1e-300))
            for (const double v : v_) {
                const double l = first + (last - first) * (v - v0) / (v1 - v0);
                if (l > first && l < last) out.push_back(l);
            }
        std::sort(out.begin(), out.end());
        return out;
    }

    // The integral of f from the first u of the face to `end` at one v, times `factor`.
    template <std::size_t N, class F>
    std::array<double, N> acrossTo(const F& f, double end, double v, double factor) const {
        std::array<double, N> sum{};
        if (factor == 0.0) return sum;
        const double vIn = std::clamp(v, v_.front(), v_.back());
        const double side = reversed_ ? -1.0 : 1.0;
        for (std::size_t i = 0; i + 1 < u_.size() && u_[i] < end; ++i) {
            // An edge may run a rounding error beyond the last u.
            const double from = u_[i], to = std::min(u_[i + 1], end);
            const double middle = 0.5 * (from + to), half = 0.5 * (to - from);
            for (std::size_t k = 0; k < across_.points.size(); ++k) {
                gp_Pnt p;
                gp_Vec du, dv;
                surface_.D1(middle + half * across_.points[k], vIn, p, du, dv);
                const std::array<double, N> value = f(p.XYZ(), du.Crossed(dv).XYZ() * side);
                const double w = factor * half * across_.weights[k];
                for (std::size_t n = 0; n < N; ++n) sum[n] += w * value[n];
            }
        }
        return sum;
    }

    // The integral of g from a to b, halved until the two rules agree.
    template <std::size_t N, class G>
    void along(const G& g, double a, double b, int halvings, const std::array<double, N>& tolerance, std::array<double, N>& sum) const {
        if (!(b > a)) return;
        const RulePair& rule = edgeRule();
        const double middle = 0.5 * (a + b), half = 0.5 * (b - a);
        std::array<double, N> fine{}, coarse{};
        for (std::size_t k = 0; k < rule.kronrod.points.size(); ++k) {
            const std::array<double, N> value = g(middle + half * rule.kronrod.points[k]);
            for (std::size_t n = 0; n < N; ++n) {
                fine[n] += half * rule.kronrod.weights[k] * value[n];
                coarse[n] += half * rule.gaussWeights[k] * value[n];
            }
        }
        bool agree = true;
        for (std::size_t n = 0; n < N; ++n) agree = agree && !(std::abs(fine[n] - coarse[n]) > tolerance[n]);
        if (agree || halvings == 0) {
            for (std::size_t n = 0; n < N; ++n) sum[n] += fine[n];
            return;
        }
        along<N>(g, a, middle, halvings - 1, tolerance, sum);
        along<N>(g, middle, b, halvings - 1, tolerance, sum);
    }

    TopoDS_Face face_;
    BRepAdaptor_Surface surface_;
    bool reversed_;
    Rule across_;
    std::vector<double> u_, v_;
};

template <std::size_t N, class F>
std::optional<std::array<double, N>> overFaces(const TopoDS_Shape& shape, const std::array<double, N>& tolerance, const F& f) {
    std::array<double, N> sum{};
    try {
        for (TopExp_Explorer it(shape, TopAbs_FACE); it.More(); it.Next()) {
            const TopoDS_Face face = TopoDS::Face(it.Current());
            // A face inside the material or without a surface bounds nothing.
            if (face.Orientation() != TopAbs_FORWARD && face.Orientation() != TopAbs_REVERSED) continue;
            if (BRep_Tool::Surface(face).IsNull()) continue;
            const FaceIntegral integral(face);
            if (!integral.usable() || !integral.template add<N>(f, tolerance, sum)) return std::nullopt;
        }
    } catch (const Standard_Failure&) {
        return std::nullopt;
    }
    for (const double v : sum)
        if (!std::isfinite(v)) return std::nullopt;
    return sum;
}

} // namespace

std::optional<VolumeMoments> volumeMoments(const TopoDS_Shape& shape, const gp_Pnt& from, double volume, double size) {
    const double zeroth = kAccuracy * std::abs(volume), first = zeroth * size, second = first * size;
    const VolumeMoments tolerance{zeroth, first, first, first, second, second, second, second, second, second};
    const gp_XYZ origin = from.XYZ();
    // The cone between a surface element and `from` (the divergence theorem for the fields r, x r and x y r).
    return overFaces<10>(shape, tolerance, [&](const gp_XYZ& point, const gp_XYZ& normal) {
        const gp_XYZ r = point - origin;
        const double cone = r * normal;
        const double x = r.X(), y = r.Y(), z = r.Z();
        return VolumeMoments{cone / 3.0,         cone * x / 4.0,     cone * y / 4.0,     cone * z / 4.0,     cone * x * x / 5.0,
                             cone * y * y / 5.0, cone * z * z / 5.0, cone * x * y / 5.0, cone * x * z / 5.0, cone * y * z / 5.0};
    });
}

std::optional<AreaMoments> areaMoments(const TopoDS_Shape& faces, const gp_Pnt& from, double area, double size) {
    const double zeroth = kAccuracy * std::abs(area), first = zeroth * size;
    const gp_XYZ origin = from.XYZ();
    return overFaces<4>(faces, AreaMoments{zeroth, first, first, first}, [&](const gp_XYZ& point, const gp_XYZ& normal) {
        const gp_XYZ r = point - origin;
        const double element = normal.Modulus();
        return AreaMoments{element, element * r.X(), element * r.Y(), element * r.Z()};
    });
}

} // namespace hc::inspect
