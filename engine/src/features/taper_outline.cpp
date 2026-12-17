#include "features/taper_outline.hpp"

#include "features/feature.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRepBuilderAPI_MakeWire.hxx>
#include <BRepTools.hxx>
#include <BRepTools_WireExplorer.hxx>
#include <BRep_Builder.hxx>
#include <GeomAPI_Interpolate.hxx>
#include <GeomAPI_PointsToBSpline.hxx>
#include <Geom_BSplineCurve.hxx>
#include <Geom_Circle.hxx>
#include <NCollection_HArray1.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Vertex.hxx>
#include <gp_Circ.hxx>
#include <gp_Pnt.hxx>
#include <gp_Vec.hxx>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <utility>
#include <vector>

namespace hc::features {

namespace {

// Steps from the loop to its moved outline: each corner is followed from where it is, and closing is looked for at each.
constexpr int kSteps = 32;
// Points the moved free curve goes through, for each stretch of the curve without a knot and at the least; and points for looking at a curve
// (curvature, crossings).
constexpr int kPointsPerStretch = 24;
constexpr int kLeastPoints = 64;
constexpr int kMostPoints = 600;
constexpr int kLookPoints = 24;
// Two curves that meet at less than this angle (rad) continue each other: the corner stays on the normal they share.
constexpr double kSmooth = 1e-4;
// The ends of two neighbours may be this far apart (mm); one vertex covers them.
constexpr double kMeetMm = 1e-5;

// One curve of the loop, walked in the direction of the loop by s, which is the parameter of the curve itself (or its negative, where the
// edge runs against its curve), so a moved point has the s of the point it comes from.
struct Wall {
    enum class Kind { Line, Arc, Free } kind = Kind::Free;
    BRepAdaptor_Curve curve;
    bool against = false;
    double s0 = 0.0, s1 = 0.0;
    gp_Vec up;  // the normal of the plane, so that tangent x up points out of the region

    double own(double s) const { return against ? -s : s; }

    // Position and the first two derivatives by s. A free curve goes on along its tangent.
    void at(double s, gp_Pnt& p, gp_Vec& d1, gp_Vec& d2) const {
        const double in = kind == Kind::Free ? std::clamp(s, s0, s1) : s;
        curve.D2(own(in), p, d1, d2);
        if (against) d1.Reverse();
        if (in != s) {
            p.Translate(d1 * (s - in));
            d2 = gp_Vec(0, 0, 0);
        }
    }
    // The point moved outwards by d, and its derivative by s.
    gp_Pnt moved(double s, double d, gp_Vec* by = nullptr) const {
        gp_Pnt p;
        gp_Vec d1, d2;
        at(s, p, d1, d2);
        const double speed = d1.Magnitude();
        const gp_Vec out = d1.Crossed(up) / speed;
        if (by) *by = d1 * (1.0 + d * turn(d1, d2, speed));
        return p.Translated(out * d);
    }
    // The curvature, positive where the curve turns to the left, towards the region: the moved curve is longer by 1 + d times it.
    double turn(const gp_Vec& d1, const gp_Vec& d2, double speed) const { return d1.Crossed(d2).Dot(up) / (speed * speed * speed); }
    gp_Vec out(double s) const {
        gp_Pnt p;
        gp_Vec d1, d2;
        at(s, p, d1, d2);
        return d1.Crossed(up).Normalized();
    }
};

// Where each wall starts and ends (its s) when the outline is moved by d. corner[i] lies between the walls i and i + 1.
struct State {
    double d = 0.0;
    std::vector<std::pair<double, double>> corner;  // s on the wall i, s on the wall after it
};

struct Range {
    double from = 0.0, to = 0.0;
};

Range rangeOf(const State& at, std::size_t i) { return {at.corner[(i + at.corner.size() - 1) % at.corner.size()].second, at.corner[i].first}; }

bool smoothAt(const Wall& a, const Wall& b) { return a.out(a.s1).Angle(b.out(b.s0)) < kSmooth; }

// The corners at the distance d, each followed from `near`. Nothing when two neighbours do not meet there.
std::optional<State> stateAt(const std::vector<Wall>& walls, const State& near, double d) {
    State out{d, near.corner};
    for (std::size_t i = 0; i < walls.size(); ++i) {
        const Wall& a = walls[i];
        const Wall& b = walls[(i + 1) % walls.size()];
        if (smoothAt(a, b)) continue;
        auto& [s, t] = out.corner[i];
        bool met = false;
        for (int k = 0; k < 30 && !met; ++k) {
            gp_Vec da, db;
            const gp_Pnt pa = a.moved(s, d, &da), pb = b.moved(t, d, &db);
            const gp_Vec gap(pa, pb);
            if (gap.Magnitude() < 1e-10) {
                met = true;
                break;
            }
            // da * x - db * y = gap, in the plane.
            const double det = da.Crossed(db).Dot(a.up);
            if (std::abs(det) < 1e-12 * da.Magnitude() * db.Magnitude() || da.Magnitude() < Precision::Confusion() || db.Magnitude() < Precision::Confusion()) return std::nullopt;
            s += gap.Crossed(db).Dot(a.up) / det;
            t += gap.Crossed(da).Dot(a.up) / det;
            if (!std::isfinite(s) || !std::isfinite(t)) return std::nullopt;
        }
        if (!met && a.moved(s, d).Distance(b.moved(t, d)) > 1e-8) return std::nullopt;
    }
    return out;
}

// Whether the outline is still one: every wall has a length and goes forwards, and no two of them cross.
bool stillOpen(const std::vector<Wall>& walls, const State& at) {
    std::vector<gp_Pnt> points;
    for (std::size_t i = 0; i < walls.size(); ++i) {
        const Wall& w = walls[i];
        const Range r = rangeOf(at, i);
        if (!(r.to > r.from)) return false;
        const int n = w.kind == Wall::Kind::Line ? 1 : kLookPoints;
        for (int k = 0; k <= n; ++k) {
            const double s = r.from + (r.to - r.from) * k / n;
            gp_Vec by;
            gp_Pnt p0;
            gp_Vec d1, d2;
            const gp_Pnt p = w.moved(s, at.d, &by);
            w.at(s, p0, d1, d2);
            if (!(by.Dot(d1) > 1e-9 * d1.SquareMagnitude())) return false;
            if (k < n) points.push_back(p);
        }
    }
    const gp_Vec& up = walls.front().up;
    const auto side = [&](const gp_Pnt& a, const gp_Pnt& b, const gp_Pnt& c) { return gp_Vec(a, b).Crossed(gp_Vec(a, c)).Dot(up); };
    const std::size_t n = points.size();
    for (std::size_t i = 0; i < n; ++i)
        for (std::size_t j = i + 2; j < n; ++j) {
            if (i == 0 && j == n - 1) continue;
            const gp_Pnt &a = points[i], &b = points[i + 1], &c = points[j], &e = points[(j + 1) % n];
            if (side(a, b, c) * side(a, b, e) < 0.0 && side(c, e, a) * side(c, e, b) < 0.0) return false;
        }
    return true;
}

// Where on the moved wall the point belongs that the loft joins to s on the wall itself: right above it, except near an end that a corner
// has moved. Only there the loft leaves the taper, and the shorter that stretch is, the less of the wall it touches; it keeps at least four
// times the shift, and `least` (some of the points the curve is made through), as far as the curve has room for it.
double above(const Wall& w, const Range& r, double s, double least) {
    const double shift0 = r.from - w.s0, shift1 = r.to - w.s1, half = 0.5 * (w.s1 - w.s0);
    const auto fade = [&](double x, double shift) {
        const double width = std::min(half, std::max(least, 4.0 * std::abs(shift)));
        if (shift == 0.0 || x >= width) return 0.0;
        const double q = 1.0 - x / width;
        return q * q * (3.0 - 2.0 * q);
    };
    return s + shift0 * fade(s - w.s0, shift0) + shift1 * fade(w.s1 - s, shift1);
}

// One curve through the points at their parameters: with few knots where it stays within kMeetMm of every point, since each knot is a strip of its own
// for every later measurement of the wall, else the cubic exactly through them.
occ::handle<Geom_BSplineCurve> curveThrough(const occ::handle<NCollection_HArray1<gp_Pnt>>& points, const occ::handle<NCollection_HArray1<double>>& places) {
    try {
        const GeomAPI_PointsToBSpline near(points->Array1(), places->Array1(), 3, 8, GeomAbs_C2, 0.1 * kMeetMm);
        if (near.IsDone()) {
            const occ::handle<Geom_BSplineCurve>& curve = near.Curve();
            bool close = std::abs(curve->FirstParameter() - places->First()) < 1e-12 && std::abs(curve->LastParameter() - places->Last()) < 1e-12;
            for (int i = points->Lower(); i <= points->Upper() && close; ++i) close = curve->Value(places->Value(i)).Distance(points->Value(i)) <= kMeetMm;
            if (close) return curve;
        }
    } catch (const Standard_Failure&) {
        // The cubic below takes over.
    }
    GeomAPI_Interpolate through(points, places, false, Precision::Confusion());
    through.Perform();
    return through.IsDone() ? through.Curve() : occ::handle<Geom_BSplineCurve>();
}

struct Made {
    TopoDS_Wire wire;
    double off = 0.0;  // how far the walls of the loft to it lie from the taper, where they are half way up
};

// The outline as a wire: the edges share their vertices and run the way the loop does.
Made wireOf(const std::vector<Wall>& walls, const State& at) {
    const BRep_Builder builder;
    const std::size_t n = walls.size();
    std::vector<TopoDS_Vertex> corners(n);
    for (std::size_t i = 0; i < n; ++i) {
        const gp_Pnt a = walls[i].moved(at.corner[i].first, at.d), b = walls[(i + 1) % n].moved(at.corner[i].second, at.d);
        const double apart = a.Distance(b);
        if (apart > kMeetMm) return {};
        builder.MakeVertex(corners[i], a, std::max(Precision::Confusion(), 2.0 * apart + Precision::Confusion()));
    }
    Made out;
    BRepBuilderAPI_MakeWire wire;
    for (std::size_t i = 0; i < n; ++i) {
        const Wall& w = walls[i];
        const Range r = rangeOf(at, i);
        const TopoDS_Vertex &from = corners[(i + n - 1) % n], &to = corners[i];
        TopoDS_Edge edge;
        if (w.kind == Wall::Kind::Line) {
            BRepBuilderAPI_MakeEdge made(from, to);
            if (!made.IsDone()) return {};
            edge = made.Edge();
        } else if (w.kind == Wall::Kind::Arc) {
            gp_Circ circle = w.curve.Circle();
            const double radius = gp_Vec(circle.Location(), w.moved(r.from, at.d)).Magnitude();
            if (!(radius > Precision::Confusion())) return {};
            circle.SetRadius(radius);
            const double a = w.own(w.against ? r.to : r.from), b = w.own(w.against ? r.from : r.to);
            BRepBuilderAPI_MakeEdge made(occ::handle<Geom_Curve>(new Geom_Circle(circle)), w.against ? to : from, w.against ? from : to, a, b);
            if (!made.IsDone()) return {};
            edge = made.Edge();
            if (w.against) edge.Reverse();
        } else {
            const int count = std::clamp(kPointsPerStretch * w.curve.NbIntervals(GeomAbs_C3), kLeastPoints, kMostPoints);
            const double step = (w.s1 - w.s0) / count;
            auto points = occ::handle<NCollection_HArray1<gp_Pnt>>(new NCollection_HArray1<gp_Pnt>(1, count + 1));
            auto places = occ::handle<NCollection_HArray1<double>>(new NCollection_HArray1<double>(1, count + 1));
            double last = r.from;
            for (int k = 0; k <= count; ++k) {
                const double s = k < count ? w.s0 + step * k : w.s1;
                const double t = above(w, r, s, 4.0 * step);
                // A curve that loses more at its ends than it has room to make up for would run back.
                if (k > 0 && !(t > last)) return {};
                last = t;
                const gp_Pnt p = w.moved(t, at.d);
                points->SetValue(k + 1, p);
                places->SetValue(k + 1, s);
                // The wall of the loft half way up, and how far that point is from the curve the taper has at that height: along the normal there.
                gp_Pnt low;
                gp_Vec d1, d2;
                w.at(s, low, d1, d2);
                const gp_Pnt middle(0.5 * (low.XYZ() + p.XYZ()));
                double u = 0.5 * (s + t);
                for (int round = 0; round < 4; ++round) {
                    gp_Vec by;
                    const gp_Pnt q = w.moved(u, 0.5 * at.d, &by);
                    if (by.SquareMagnitude() < Precision::SquareConfusion()) break;
                    u += gp_Vec(q, middle).Dot(by) / by.SquareMagnitude();
                }
                out.off = std::max(out.off, w.moved(u, 0.5 * at.d).Distance(middle));
            }
            const occ::handle<Geom_BSplineCurve> curve = curveThrough(points, places);
            if (curve.IsNull()) return {};
            BRepBuilderAPI_MakeEdge made(curve, from, to, w.s0, w.s1);
            if (!made.IsDone()) return {};
            edge = made.Edge();
        }
        wire.Add(edge);
        if (!wire.IsDone()) return {};
    }
    out.wire = wire.Wire();
    return out;
}

} // namespace

MovedOutline movedOutline(const TopoDS_Face& region, const gp_Dir& normal, double grow) {
    MovedOutline out;
    out.why = "the kernel could not move the outline";
    try {
        const TopoDS_Wire loop = BRepTools::OuterWire(region);
        std::vector<Wall> walls;
        for (BRepTools_WireExplorer e(loop, region); e.More(); e.Next()) {
            Wall w;
            w.curve.Initialize(e.Current());
            const GeomAbs_CurveType type = w.curve.GetType();
            w.kind = type == GeomAbs_Line ? Wall::Kind::Line : type == GeomAbs_Circle ? Wall::Kind::Arc : Wall::Kind::Free;
            w.against = e.Current().Orientation() == TopAbs_REVERSED;
            w.s0 = w.against ? -w.curve.LastParameter() : w.curve.FirstParameter();
            w.s1 = w.against ? -w.curve.FirstParameter() : w.curve.LastParameter();
            w.up = gp_Vec(normal);
            walls.push_back(std::move(w));
        }
        if (walls.size() < 2) return out;
        // Which way the loop runs: twice its area, positive when it has the region on the left.
        double area = 0.0;
        const gp_Pnt first = walls.front().moved(walls.front().s0, 0.0);
        for (const Wall& w : walls)
            for (int k = 0; k < kLookPoints; ++k) {
                const double s = w.s0 + (w.s1 - w.s0) * k / kLookPoints, t = w.s0 + (w.s1 - w.s0) * (k + 1) / kLookPoints;
                area += gp_Vec(first, w.moved(s, 0.0)).Crossed(gp_Vec(first, w.moved(t, 0.0))).Dot(w.up);
            }
        if (area < 0.0)
            for (Wall& w : walls) w.up.Reverse();

        State now;
        for (std::size_t i = 0; i < walls.size(); ++i) {
            const Wall& next = walls[(i + 1) % walls.size()];
            if (walls[i].out(walls[i].s1).Angle(next.out(next.s0)) > 3.14159265358979323846 - 1e-3) {
                out.why = "two of its curves meet in a tip without an angle, which has no place to move to";
                return out;
            }
            now.corner.emplace_back(walls[i].s1, next.s0);
        }
        State half;
        for (int k = 1; k <= kSteps; ++k) {
            const double d = grow * k / kSteps;
            std::optional<State> next = stateAt(walls, now, d);
            if (!next || !stillOpen(walls, *next)) {
                // Between the last distance that worked and this one: as close as it can be told.
                State good = now;
                double bad = d;
                bool parted = !next;
                for (int i = 0; i < 30; ++i) {
                    const double mid = 0.5 * (good.d + bad);
                    std::optional<State> there = stateAt(walls, good, mid);
                    if (there && stillOpen(walls, *there)) good = std::move(*there);
                    else {
                        bad = mid;
                        parted = !there;
                    }
                }
                if (parted) {
                    out.why = "two neighbouring curves no longer meet when they are moved by more than " + shortNumber(std::abs(good.d)) + " mm";
                    return out;
                }
                out.closesAt = std::abs(good.d);
                out.why = "the outline closes when it is moved by " + shortNumber(*out.closesAt) + " mm";
                return out;
            }
            now = std::move(*next);
            if (k == kSteps / 2) half = now;
        }
        Made end = wireOf(walls, now), middle = wireOf(walls, half);
        if (end.off > kTaperWallMm) {
            out.why = "a curved wall would lie " + shortNumber(end.off) + " mm beside the taper next to a corner";
            return out;
        }
        out.end = std::move(end.wire);
        out.half = std::move(middle.wire);
        if (out.ok()) out.why.clear();
        return out;
    } catch (const Standard_Failure&) {
        return out;
    }
}

} // namespace hc::features
