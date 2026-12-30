#include "drawing/views_curves.hpp"

#include <BndLib_Add2dCurve.hxx>
#include <Bnd_Box2d.hxx>
#include <Geom2d_BSplineCurve.hxx>
#include <NCollection_Array1.hxx>
#include <gp_Vec2d.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <numbers>
#include <tuple>
#include <utility>

namespace hc::drawing {

namespace {

using Curve = features::PlaneCurve;
using Kind = Curve::Kind;

// Lines this close (mm) are one line: what is left of an exact projection after rounding.
constexpr double kSameLine = 1e-6;
constexpr double kTurn = 2.0 * std::numbers::pi;

// The curve a piece runs along, and from where to where: along a line in mm, around a circle or an ellipse as an angle, always rising.
struct Course {
    enum class Along { Line, Round, None } along = Along::None;
    // Line: its direction and distance from the origin. Round: centre, direction of the long axis, long and short radius.
    double key[6] = {};
    double from = 0.0, to = 0.0;
    double tolerance = kSameLine;  // in the unit of from and to
};

double angleOf(const Curve& c, const gp_Pnt2d& p) {
    if (c.kind == Kind::Circle || c.kind == Kind::Arc) return std::atan2(p.Y() - c.center.Y(), p.X() - c.center.X());
    const double x = p.X() - c.center.X(), y = p.Y() - c.center.Y();
    return std::atan2((-x * c.axis.Y() + y * c.axis.X()) / c.minor, (x * c.axis.X() + y * c.axis.Y()) / c.major);
}

Course courseOf(const Curve& c) {
    Course out;
    if (c.kind == Kind::Line) {
        gp_Vec2d d(c.start, c.end);
        const double length = d.Magnitude();
        if (length <= kSameLine) return out;
        d /= length;
        if (d.X() < -1e-9 || (std::abs(d.X()) <= 1e-9 && d.Y() < 0.0)) d.Reverse();
        out.along = Course::Along::Line;
        out.key[0] = d.X();
        out.key[1] = d.Y();
        out.key[2] = c.start.X() * d.Y() - c.start.Y() * d.X();
        const double a = c.start.X() * d.X() + c.start.Y() * d.Y(), b = c.end.X() * d.X() + c.end.Y() * d.Y();
        out.from = std::min(a, b);
        out.to = std::max(a, b);
        return out;
    }
    if (c.kind == Kind::Point || c.kind == Kind::Spline) return out;
    const bool circle = c.kind == Kind::Circle || c.kind == Kind::Arc;
    out.along = Course::Along::Round;
    out.key[0] = c.center.X();
    out.key[1] = c.center.Y();
    out.key[2] = circle ? c.radius : c.major;
    out.key[3] = circle ? c.radius : c.minor;
    if (!circle) {
        // The same ellipse with its axis the other way round.
        const bool turned = c.axis.X() < -1e-9 || (std::abs(c.axis.X()) <= 1e-9 && c.axis.Y() < 0.0);
        out.key[4] = turned ? -c.axis.X() : c.axis.X();
        out.key[5] = turned ? -c.axis.Y() : c.axis.Y();
        if (turned) out.from = std::numbers::pi;
    }
    const double shift = out.from;
    out.tolerance = kSameLine / std::max(out.key[3], kSameLine);
    if (c.kind == Kind::Circle || c.kind == Kind::Ellipse) {
        out.from = 0.0;
        out.to = kTurn;
        return out;
    }
    out.from = std::fmod(angleOf(c, c.start) + shift + 2.0 * kTurn, kTurn);
    out.to = std::fmod(angleOf(c, c.end) + shift + 2.0 * kTurn, kTurn);
    if (out.to <= out.from + 1e-12) out.to += kTurn;
    return out;
}

bool sameCourse(const Course& a, const Course& b) {
    if (a.along != b.along) return false;
    if (a.along == Course::Along::Line)
        // The direction may differ by what moves the ends of the shorter one by less than the tolerance.
        return std::abs(a.key[0] * b.key[1] - a.key[1] * b.key[0]) * (std::max(std::abs(a.from), std::abs(a.to)) + 1.0) < kSameLine && std::abs(a.key[2] - b.key[2]) < kSameLine;
    for (int i = 0; i < 4; ++i)
        if (std::abs(a.key[i] - b.key[i]) > kSameLine) return false;
    // The direction only matters as far as the ellipse is no circle.
    return std::abs(a.key[4] * b.key[5] - a.key[5] * b.key[4]) * std::abs(a.key[2] - a.key[3]) < kSameLine;
}

bool sameSpline(const Curve& a, const Curve& b) {
    if (a.kind != Kind::Spline || b.kind != Kind::Spline || a.poles.size() != b.poles.size() || a.degree != b.degree || a.weights.size() != b.weights.size() || a.mults != b.mults) return false;
    const std::size_t n = a.poles.size();
    const auto same = [&](bool back) {
        for (std::size_t i = 0; i < n; ++i) {
            const std::size_t j = back ? n - 1 - i : i;
            if (a.poles[i].Distance(b.poles[j]) > kSameLine) return false;
            if (!a.weights.empty() && std::abs(a.weights[i] - b.weights[j]) > 1e-9) return false;
        }
        const double la = a.knots.back() - a.knots.front(), lb = b.knots.back() - b.knots.front();
        for (std::size_t i = 0; i < a.knots.size(); ++i) {
            const double x = (a.knots[i] - a.knots.front()) / la;
            const double y = back ? (b.knots.back() - b.knots[b.knots.size() - 1 - i]) / lb : (b.knots[i] - b.knots.front()) / lb;
            if (std::abs(x - y) > 1e-9) return false;
        }
        return true;
    };
    return !a.knots.empty() && a.knots.size() == b.knots.size() && (same(false) || same(true));
}

// A coarse grid over what tells two courses apart, so that only neighbours are compared.
using Cell = std::pair<long long, long long>;
Cell cellOf(const Curve& c, const Course& k) {
    const auto grid = [](double v) { return std::llround(v / (100.0 * kSameLine)); };
    if (k.along == Course::Along::Line) return {grid(k.key[2]), std::llround(std::atan2(k.key[1], k.key[0]) * 1e4)};
    if (k.along == Course::Along::Round) return {grid(k.key[0]), grid(k.key[1])};
    if (c.kind == Kind::Spline && !c.poles.empty()) return {grid(c.poles.front().X() + c.poles.back().X()), grid(c.poles.front().Y() + c.poles.back().Y())};
    return {0, 0};
}

} // namespace

bool dropCovered(std::vector<Piece>& pieces, const StopCheck& stop) {
    std::vector<Course> courses;
    courses.reserve(pieces.size());
    std::map<Cell, std::vector<std::size_t>> visible;
    for (std::size_t i = 0; i < pieces.size(); ++i) {
        courses.push_back(courseOf(pieces[i].curve));
        if (pieces[i].visible) visible[cellOf(pieces[i].curve, courses.back())].push_back(i);
    }
    const auto covered = [&](std::size_t i) {
        const Course& own = courses[i];
        const Cell cell = cellOf(pieces[i].curve, own);
        std::vector<std::pair<double, double>> over;
        for (long long x = cell.first - 1; x <= cell.first + 1; ++x)
            for (long long y = cell.second - 1; y <= cell.second + 1; ++y) {
                const auto it = visible.find({x, y});
                if (it == visible.end()) continue;
                for (const std::size_t j : it->second) {
                    if (own.along == Course::Along::None) {
                        if (sameSpline(pieces[i].curve, pieces[j].curve)) return true;
                        continue;
                    }
                    const Course& other = courses[j];
                    if (!sameCourse(own, other)) continue;
                    over.emplace_back(other.from, other.to);
                    if (own.along == Course::Along::Round)
                        for (const double turn : {-kTurn, kTurn}) over.emplace_back(other.from + turn, other.to + turn);
                }
            }
        std::sort(over.begin(), over.end());
        double at = own.from + own.tolerance;
        for (const auto& [from, to] : over) {
            if (from > at) return false;
            at = std::max(at, to + own.tolerance);
            if (at >= own.to) return true;
        }
        return false;
    };
    // Decided before anything is moved: what is moved away could not be compared any more.
    std::vector<bool> keep(pieces.size(), true);
    for (std::size_t i = 0; i < pieces.size(); ++i) {
        if (pieces[i].visible) continue;
        if (stop && stop()) return false;
        keep[i] = !covered(i);
    }
    std::vector<Piece> kept;
    kept.reserve(pieces.size());
    for (std::size_t i = 0; i < pieces.size(); ++i)
        if (keep[i]) kept.push_back(std::move(pieces[i]));
    pieces = std::move(kept);
    return true;
}

std::optional<protocol::DrawingBox> boxAround(const std::vector<Piece>& pieces) {
    std::optional<protocol::DrawingBox> box;
    const auto add = [&](double u, double v) {
        if (!box) {
            box.emplace();
            box->minU = box->maxU = u;
            box->minV = box->maxV = v;
            return;
        }
        box->minU = std::min(box->minU, u);
        box->maxU = std::max(box->maxU, u);
        box->minV = std::min(box->minV, v);
        box->maxV = std::max(box->maxV, v);
    };
    for (const Piece& p : pieces) {
        const Curve& c = p.curve;
        if (c.kind == Kind::Spline) {
            NCollection_Array1<gp_Pnt2d> poles(1, static_cast<int>(c.poles.size()));
            NCollection_Array1<double> weights(1, static_cast<int>(c.poles.size()));
            NCollection_Array1<double> knots(1, static_cast<int>(c.knots.size()));
            NCollection_Array1<int> mults(1, static_cast<int>(c.mults.size()));
            for (int i = 1; i <= poles.Length(); ++i) {
                poles(i) = c.poles[static_cast<std::size_t>(i - 1)];
                weights(i) = c.weights.empty() ? 1.0 : c.weights[static_cast<std::size_t>(i - 1)];
            }
            for (int i = 1; i <= knots.Length(); ++i) {
                knots(i) = c.knots[static_cast<std::size_t>(i - 1)];
                mults(i) = c.mults[static_cast<std::size_t>(i - 1)];
            }
            const occ::handle<Geom2d_BSplineCurve> spline = new Geom2d_BSplineCurve(poles, weights, knots, mults, c.degree, c.periodic);
            Bnd_Box2d around;
            BndLib_Add2dCurve::AddOptimal(spline, spline->FirstParameter(), spline->LastParameter(), 1e-4, around);
            around.SetGap(0.0);
            double x0 = 0.0, y0 = 0.0, x1 = 0.0, y1 = 0.0;
            around.Get(x0, y0, x1, y1);
            add(x0, y0);
            add(x1, y1);
            continue;
        }
        if (c.kind == Kind::Point) add(c.start.X(), c.start.Y());
        if (c.kind == Kind::Line || c.kind == Kind::Arc || c.kind == Kind::EllipseArc) {
            add(c.start.X(), c.start.Y());
            add(c.end.X(), c.end.Y());
        }
        if (c.kind == Kind::Point || c.kind == Kind::Line) continue;
        // The four points where a circle or an ellipse is furthest out, as far as the arc runs through them.
        const bool circle = c.kind == Kind::Circle || c.kind == Kind::Arc;
        const double a = circle ? c.radius : c.major, b = circle ? c.radius : c.minor, ax = circle ? 1.0 : c.axis.X(), ay = circle ? 0.0 : c.axis.Y();
        const double from = angleOf(c, c.start);
        double sweep = c.kind == Kind::Circle || c.kind == Kind::Ellipse ? kTurn : std::fmod(angleOf(c, c.end) - from + 2.0 * kTurn, kTurn);
        if (sweep <= 0.0) sweep = kTurn;
        for (const double first : {std::atan2(-b * ay, a * ax), std::atan2(b * ax, a * ay)})
            for (const double t : {first, first + std::numbers::pi}) {
                if (sweep < kTurn && std::fmod(t - from + 3.0 * kTurn, kTurn) > sweep) continue;
                add(c.center.X() + a * std::cos(t) * ax - b * std::sin(t) * ay, c.center.Y() + a * std::cos(t) * ay + b * std::sin(t) * ax);
            }
    }
    return box;
}

void writeNumbers(const features::PlaneCurve& c, std::vector<double>& numbers) {
    const auto point = [&](const gp_Pnt2d& p) {
        numbers.push_back(p.X());
        numbers.push_back(p.Y());
    };
    switch (c.kind) {
    case Kind::Point: point(c.start); break;
    case Kind::Line:
        point(c.start);
        point(c.end);
        break;
    case Kind::Circle:
    case Kind::Arc:
        point(c.center);
        numbers.push_back(c.radius);
        if (c.kind == Kind::Circle) break;
        point(c.start);
        point(c.end);
        break;
    case Kind::Ellipse:
    case Kind::EllipseArc:
        point(c.center);
        numbers.insert(numbers.end(), {c.axis.X(), c.axis.Y(), c.major, c.minor});
        if (c.kind == Kind::Ellipse) break;
        point(c.start);
        point(c.end);
        break;
    case Kind::Spline:
        numbers.insert(numbers.end(), {static_cast<double>(c.degree), c.periodic ? 1.0 : 0.0, static_cast<double>(c.poles.size()), static_cast<double>(c.knots.size())});
        for (const gp_Pnt2d& p : c.poles) point(p);
        for (std::size_t i = 0; i < c.poles.size(); ++i) numbers.push_back(c.weights.empty() ? 1.0 : c.weights[i]);
        numbers.insert(numbers.end(), c.knots.begin(), c.knots.end());
        for (const int m : c.mults) numbers.push_back(m);
        break;
    }
}

} // namespace hc::drawing
