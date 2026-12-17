// Curves as numbers (sketch_curves.hpp) and the planegcs side of the general curves: ellipses, splines, conics and texts with
// their hidden unknowns and internal equations, and the constraints that take these curves. The parameter order is the one of sketch_system.hpp.
#include "sketch/sketch_curves.hpp"

#include "sketch/sketch_system.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>

namespace hc::sketch {

namespace {

Vec2 pointOf(const Sketch& s, const std::string& id, const std::string& owner) {
    if (id == kOrigin) return {0.0, 0.0};
    const Point* p = s.point(id);
    if (!p) throw SketchError(owner + " refers to \"" + id + "\", which is no point of the sketch.");
    return {p->x, p->y};
}

// The knot vector with every knot repeated by its multiplicity; a periodic one padded at both ends by degree + 1 - mults[0]
// knots shifted by the period (as planegcs' BSpline::setupFlattenedKnots and OCCT do), so every span has degree + 1 poles.
std::vector<double> flatKnots(const std::vector<double>& knots, const std::vector<int>& mults, int degree, bool periodic) {
    std::vector<double> flat;
    for (std::size_t i = 0; i < knots.size(); ++i)
        for (int m = 0; m < mults[i]; ++m) flat.push_back(knots[i]);
    if (periodic) {
        const double period = knots.back() - knots.front();
        const int c = degree + 1 - mults.front();
        const auto n = static_cast<std::ptrdiff_t>(flat.size());
        const auto last = static_cast<std::ptrdiff_t>(mults.back());
        std::vector<double> front(flat.begin() + (n - last - c), flat.begin() + (n - last));
        std::vector<double> back(flat.begin() + mults.front(), flat.begin() + mults.front() + c);
        for (double& k : front) k -= period;
        for (double& k : back) k += period;
        flat.insert(flat.end(), back.begin(), back.end());
        flat.insert(flat.begin(), front.begin(), front.end());
    }
    return flat;
}

} // namespace

EllipseShape ellipseShape(const Sketch& s, const Ellipse& e) {
    const std::string owner = "Ellipse \"" + e.id + "\"";
    const Vec2 c = pointOf(s, e.center, owner), m = pointOf(s, e.majorEnd, owner), n = pointOf(s, e.minorEnd, owner);
    EllipseShape out;
    out.center = c;
    out.a = std::hypot(m.x - c.x, m.y - c.y);
    out.b = std::hypot(n.x - c.x, n.y - c.y);
    out.major = out.a > 0.0 ? Vec2{(m.x - c.x) / out.a, (m.y - c.y) / out.a} : Vec2{1.0, 0.0};
    return out;
}

Ellipse wholeEllipse(const EllipseArc& e) { return Ellipse{e.id, e.center, e.majorEnd, e.minorEnd, e.construction, e.fixed}; }

EllipseShape ellipseShape(const Sketch& s, const EllipseArc& e) { return ellipseShape(s, wholeEllipse(e)); }

double ellipseParameter(const EllipseShape& e, Vec2 p) {
    const double dx = p.x - e.center.x, dy = p.y - e.center.y;
    const double along = dx * e.major.x + dy * e.major.y;
    const double across = -dx * e.major.y + dy * e.major.x;
    return std::atan2(e.b > 0.0 ? across / e.b : across, e.a > 0.0 ? along / e.a : along);
}

Vec2 ellipsePoint(const EllipseShape& e, double t) {
    const double u = e.a * std::cos(t), v = e.b * std::sin(t);
    return {e.center.x + u * e.major.x - v * e.major.y, e.center.y + u * e.major.y + v * e.major.x};
}

Vec2 ellipseTangent(const EllipseShape& e, double t) {
    const double u = -e.a * std::sin(t), v = e.b * std::cos(t);
    return {u * e.major.x - v * e.major.y, u * e.major.y + v * e.major.x};
}

Vec2 ellipseFocus(const EllipseShape& e) {
    const double f = std::sqrt(std::max(0.0, e.a * e.a - e.b * e.b));
    return {e.center.x + f * e.major.x, e.center.y + f * e.major.y};
}

double ellipseResidual(const EllipseShape& e, Vec2 p) {
    const Vec2 f1 = ellipseFocus(e);
    const Vec2 f2{2.0 * e.center.x - f1.x, 2.0 * e.center.y - f1.y};
    return 0.5 * (std::hypot(p.x - f1.x, p.y - f1.y) + std::hypot(p.x - f2.x, p.y - f2.y)) - e.a;
}

double conicApexWeight(double rho) { return rho / (1.0 - rho); }

Vec2 SplineShape::value(double u) const {
    const int p = degree;
    const std::vector<double> flat = flatKnots(knots, mults, degree, periodic);
    const auto n = poles.size();
    u = std::clamp(u, first(), last());
    // The span k with flat[k] <= u < flat[k + 1], between the first and the last span of the curve.
    const auto lastSpan = static_cast<int>(flat.size()) - p - 2;
    int k = p;
    while (k < lastSpan && u >= flat[static_cast<std::size_t>(k + 1)]) ++k;
    // de Boor in homogeneous coordinates (x w, y w, w).
    std::vector<std::array<double, 3>> d(static_cast<std::size_t>(p + 1));
    for (int i = 0; i <= p; ++i) {
        const std::size_t j = static_cast<std::size_t>(k - p + i) % n;
        d[static_cast<std::size_t>(i)] = {poles[j].x * weights[j], poles[j].y * weights[j], weights[j]};
    }
    for (int r = 1; r <= p; ++r)
        for (int j = p; j >= r; --j) {
            const double lo = flat[static_cast<std::size_t>(j + k - p)];
            const double hi = flat[static_cast<std::size_t>(j + 1 + k - r)];
            const double alpha = hi > lo ? (u - lo) / (hi - lo) : 0.0;
            for (int c = 0; c < 3; ++c)
                d[static_cast<std::size_t>(j)][static_cast<std::size_t>(c)] =
                    (1.0 - alpha) * d[static_cast<std::size_t>(j - 1)][static_cast<std::size_t>(c)] + alpha * d[static_cast<std::size_t>(j)][static_cast<std::size_t>(c)];
        }
    const auto& h = d[static_cast<std::size_t>(p)];
    return {h[0] / h[2], h[1] / h[2]};
}

SplineShape splineShape(const Sketch& s, const Spline& sp) {
    SplineShape out;
    out.degree = sp.degree;
    for (const std::string& id : sp.poles) out.poles.push_back(pointOf(s, id, "Spline \"" + sp.id + "\""));
    out.weights.assign(sp.poles.size(), 1.0);
    out.knots = sp.knots;
    out.mults = sp.mults;
    out.periodic = sp.periodic;
    return out;
}

SplineShape conicShape(const Sketch& s, const Conic& c) {
    const std::string owner = "Conic \"" + c.id + "\"";
    SplineShape out;
    out.degree = 2;
    out.poles = {pointOf(s, c.start, owner), pointOf(s, c.apex, owner), pointOf(s, c.end, owner)};
    out.weights = {1.0, conicApexWeight(c.rho), 1.0};
    out.knots = {0.0, 1.0};
    out.mults = {3, 3};
    return out;
}

namespace {

// Squared distance of p from the curve point at u.
double distance2(const SplineShape& shape, Vec2 p, double u) {
    const Vec2 v = shape.value(u);
    return (v.x - p.x) * (v.x - p.x) + (v.y - p.y) * (v.y - p.y);
}

// The coarse samples of the projection: 32 per knot span, from first to last.
int projectionSamples(const SplineShape& shape) { return 32 * static_cast<int>(std::max<std::size_t>(1, shape.knots.size())); }

// A golden section search for the nearest parameter within one sample step either side of the sample u (whose squared distance is
// d); the sample itself when the search ends no nearer.
double refineSample(const SplineShape& shape, Vec2 p, double u, double d, double step) {
    const double u0 = shape.first(), u1 = shape.last();
    double a = std::max(u0, u - step), b = std::min(u1, u + step);
    const double g = (std::sqrt(5.0) - 1.0) / 2.0;
    double c = b - g * (b - a), e = a + g * (b - a);
    for (int i = 0; i < 80 && b - a > 1e-15 * std::max(1.0, std::abs(u1 - u0)); ++i) {
        if (distance2(shape, p, c) < distance2(shape, p, e)) b = e;
        else a = c;
        c = b - g * (b - a);
        e = a + g * (b - a);
    }
    const double refined = 0.5 * (a + b);
    return distance2(shape, p, refined) < d ? refined : u;
}

// The smallest squared distance on [a, b], sampled in `parts` steps. A step may hold a minimum when the slope of the distance turns
// from falling to rising across it, or when one of its ends is a local minimum of the samples; such a step is sampled again in 16
// parts, `levels` times, the last time searched by the golden section within it and one step either side. The slope matters: near the
// tip of a hairpin the distance to a point on one branch can rise from sample to sample while it dips to zero between two of them,
// so no sample is a local minimum next to the point; the slope at those samples still falls before the dip and rises after it.
double nearestIn(const SplineShape& shape, Vec2 p, double a, double b, std::size_t parts, int levels) {
    const double u0 = shape.first(), u1 = shape.last();
    const double sub = (b - a) / static_cast<double>(parts);
    const double h = sub * 1e-4;
    std::vector<double> ds(parts + 1), slope(parts + 1);
    for (std::size_t i = 0; i <= parts; ++i) {
        const double u = a + sub * static_cast<double>(i);
        ds[i] = distance2(shape, p, u);
        slope[i] = distance2(shape, p, std::min(u1, u + h)) - distance2(shape, p, std::max(u0, u - h));
    }
    double best = *std::min_element(ds.begin(), ds.end());
    const auto low = [&](std::size_t k) { return (k == 0 || ds[k] <= ds[k - 1]) && (k == parts || ds[k] <= ds[k + 1]); };
    for (std::size_t i = 0; i < parts; ++i) {
        if (!((slope[i] <= 0.0 && slope[i + 1] >= 0.0) || low(i) || low(i + 1))) continue;
        const double l = a + sub * static_cast<double>(i), r = l + sub;
        if (levels > 0) {
            best = std::min(best, nearestIn(shape, p, l, r, 16, levels - 1));
            continue;
        }
        double ga = std::max(u0, l - sub), gb = std::min(u1, r + sub);
        const double g = (std::sqrt(5.0) - 1.0) / 2.0;
        double c = gb - g * (gb - ga), e = ga + g * (gb - ga);
        for (int k = 0; k < 80 && gb - ga > 1e-15 * std::max(1.0, std::abs(u1 - u0)); ++k) {
            if (distance2(shape, p, c) < distance2(shape, p, e)) gb = e;
            else ga = c;
            c = gb - g * (gb - ga);
            e = ga + g * (gb - ga);
        }
        best = std::min(best, distance2(shape, p, 0.5 * (ga + gb)));
    }
    return best;
}

} // namespace

double nearestParameter(const SplineShape& shape, Vec2 p) {
    const double u0 = shape.first(), u1 = shape.last();
    // Coarse samples per knot span, then a golden section search around the best one (the start value of a hidden curve parameter).
    const int samples = projectionSamples(shape);
    const double step = (u1 - u0) / samples;
    double best = u0, bestD = distance2(shape, p, u0);
    for (int i = 1; i <= samples; ++i) {
        const double u = u0 + step * i;
        const double d = distance2(shape, p, u);
        if (d < bestD) {
            best = u;
            bestD = d;
        }
    }
    return refineSample(shape, p, best, bestD, step);
}

double distanceToCurve(const SplineShape& shape, Vec2 p) {
    // Every step of the samples that may hold a minimum is refined (nearestIn), not only the one at the nearest sample: where a curve
    // comes back close to itself (a hairpin), a point on one branch between two of its samples can lie nearer to a sample of the other
    // branch, and the search around that one ends on the wrong branch.
    return std::sqrt(nearestIn(shape, p, shape.first(), shape.last(), static_cast<std::size_t>(projectionSamples(shape)), 2));
}

std::array<double, 3> naturalEndFactors(const Spline& sp, bool atStart) {
    // The first derivative of a clamped spline has the poles Q_i = p (P_{i+1} - P_i) / span(i) with span(i) = t[i+p+1] - t[i+1];
    // the second derivative at an end is zero when the two Q at that end are equal.
    const std::vector<double> t = flatKnots(sp.knots, sp.mults, sp.degree, false);
    const int p = sp.degree;
    const auto span = [&](std::size_t i) { return t[i + static_cast<std::size_t>(p) + 1] - t[i + 1]; };
    const std::size_t m = sp.poles.size();
    const double a = atStart ? span(0) : span(m - 3);
    const double b = atStart ? span(1) : span(m - 2);
    return {1.0 / a, -(1.0 / a + 1.0 / b), 1.0 / b};
}

namespace detail {

// ------------------------------------------------------------------------------------------------ curves in planegcs

void PlanegcsModel::addCurves() {
    const Sketch& s = sketch_;
    // Ellipses: centre, majorEnd and minorEnd are points of the sketch; focus 1 and the minor radius are hidden unknowns,
    // tied to the axis ends by four internal alignment equations (tag 0). A fixed ellipse (projected) has the same three
    // parameters as constants and no equations: its points are constants too, so nothing would be left to solve in them.
    for (const Ellipse& e : s.ellipses) {
        select(e.id);
        const EllipseShape shape = ellipseShape(s, e);
        const Vec2 f = ellipseFocus(shape);
        const auto value = [&](double v) { return e.fixed ? constant(v) : unknown(v); };
        GCS::Ellipse g;
        g.center = points_.at(e.center);
        // The same expression as always for own curves, so their parameters keep their order in the block.
        g.focus1 = e.fixed ? GCS::Point(constant(f.x - zero_.x), constant(f.y - zero_.y)) : GCS::Point(unknown(f.x - zero_.x), unknown(f.y - zero_.y));
        g.radmin = value(shape.b);
        ellipses_[e.id] = g;
    }
    for (const Ellipse& e : s.ellipses) {
        if (e.fixed) continue;
        select(e.id);
        GCS::Ellipse& g = ellipses_.at(e.id);
        GCS::Point& major = points_.at(e.majorEnd);
        GCS::Point& minor = points_.at(e.minorEnd);
        sys().addConstraintInternalAlignmentPoint2Ellipse(g, major, GCS::EllipsePositiveMajorX, 0, true);
        sys().addConstraintInternalAlignmentPoint2Ellipse(g, major, GCS::EllipsePositiveMajorY, 0, true);
        sys().addConstraintInternalAlignmentPoint2Ellipse(g, minor, GCS::EllipsePositiveMinorX, 0, true);
        sys().addConstraintInternalAlignmentPoint2Ellipse(g, minor, GCS::EllipsePositiveMinorY, 0, true);
    }
    // Ellipse arcs: the whole ellipse as above, plus start and end angle as hidden unknowns (the parameter t of the
    // ellipse from majorEnd, counter-clockwise, end > start) tied to the start and end points by planegcs' arc of ellipse rules
    // (FreeCAD's ArcOfEllipse: four equations, tag 0). Parameters per arc: focus 1 x, y, minor radius, start angle, end angle.
    for (const EllipseArc& e : s.ellipseArcs) {
        select(e.id);
        const EllipseShape shape = ellipseShape(s, e);
        const Vec2 f = ellipseFocus(shape);
        const double startAngle = ellipseParameter(shape, {*points_.at(e.start).x + zero_.x, *points_.at(e.start).y + zero_.y});
        double endAngle = ellipseParameter(shape, {*points_.at(e.end).x + zero_.x, *points_.at(e.end).y + zero_.y});
        if (endAngle <= startAngle) endAngle += 2.0 * std::numbers::pi;
        // A fixed ellipse arc (projected): the same five parameters as constants, no equations (as a fixed ellipse).
        const auto value = [&](double v) { return e.fixed ? constant(v) : unknown(v); };
        GCS::ArcOfEllipse g;
        g.center = points_.at(e.center);
        // The same expression as always for own curves, so their parameters keep their order in the block.
        g.focus1 = e.fixed ? GCS::Point(constant(f.x - zero_.x), constant(f.y - zero_.y)) : GCS::Point(unknown(f.x - zero_.x), unknown(f.y - zero_.y));
        g.radmin = value(shape.b);
        g.startAngle = value(startAngle);
        g.endAngle = value(endAngle);
        g.start = points_.at(e.start);
        g.end = points_.at(e.end);
        ellipseArcs_[e.id] = g;
    }
    for (const EllipseArc& e : s.ellipseArcs) {
        if (e.fixed) continue;
        select(e.id);
        GCS::ArcOfEllipse& g = ellipseArcs_.at(e.id);
        GCS::Point& major = points_.at(e.majorEnd);
        GCS::Point& minor = points_.at(e.minorEnd);
        sys().addConstraintInternalAlignmentPoint2Ellipse(g, major, GCS::EllipsePositiveMajorX, 0, true);
        sys().addConstraintInternalAlignmentPoint2Ellipse(g, major, GCS::EllipsePositiveMajorY, 0, true);
        sys().addConstraintInternalAlignmentPoint2Ellipse(g, minor, GCS::EllipsePositiveMinorX, 0, true);
        sys().addConstraintInternalAlignmentPoint2Ellipse(g, minor, GCS::EllipsePositiveMinorY, 0, true);
        sys().addConstraintArcOfEllipseRules(g, 0, true);
    }
    // Splines: the poles are points of the sketch; weights (1) and knots are constants. An open spline starts and ends at its
    // end poles (aliases, no parameters of their own). A fixed spline (projected) differs only in that its poles are fixed points.
    for (const Spline& sp : s.splines) {
        GCS::BSpline b;
        for (const std::string& id : sp.poles) b.poles.push_back(points_.at(id));
        for (std::size_t i = 0; i < sp.poles.size(); ++i) b.weights.push_back(constant(1.0));
        for (double k : sp.knots) b.knots.push_back(constant(k));
        b.mult = sp.mults;
        b.degree = sp.degree;
        b.periodic = sp.periodic;
        b.start = b.poles.front();
        b.end = sp.periodic ? b.poles.front() : b.poles.back();
        b.knotpointGeoids.assign(sp.knots.size(), -2000);
        b.setupFlattenedKnots();
        splines_[sp.id] = b;
        // The natural ends of a fit point spline need a constant zero as the left side of their equation (counted per spline).
        if (sp.isFit() && !sp.periodic && !(sp.freeStart && sp.freeEnd)) naturalZero_[sp.id] = constant(0.0);
    }
    for (const Spline& sp : s.splines) {
        if (!sp.isFit()) continue;
        select(sp.id);
        GCS::BSpline& b = splines_.at(sp.id);
        const std::size_t last = sp.knots.size() - 1;
        for (const SplineFit& f : sp.fit) {
            if (!sp.periodic && (f.knot == 0 || f.knot == last)) continue;  // the end fit points are the end poles
            if (sp.periodic && f.knot == last) continue;                     // the same point as at the first knot
            GCS::Point& p = points_.at(f.point);
            if (sp.periodic && f.knot == 0) addPeriodicStartKnotPoint(b, p);
            else sys().addConstraintInternalAlignmentKnotPoint(b, p, static_cast<unsigned>(f.knot), 0, true);
        }
        if (sp.periodic) continue;
        // Natural ends: the second derivative at an end is zero, a linear equation in the first or last three poles.
        for (const bool atStart : {true, false}) {
            if (atStart ? sp.freeStart : sp.freeEnd) continue;
            const std::array<double, 3> f = naturalEndFactors(sp, atStart);
            const std::size_t first = atStart ? 0 : sp.poles.size() - 3;
            for (const bool y : {false, true}) {
                std::vector<double*> pvec{naturalZero_.at(sp.id)};
                for (std::size_t j = 0; j < 3; ++j) pvec.push_back(y ? b.poles[first + j].y : b.poles[first + j].x);
                for (std::size_t j = 0; j < 3; ++j) pvec.push_back(b.weights[first + j]);
                auto* c = new GCS::ConstraintWeightedLinearCombination(3, pvec, {f[0], f[1], f[2]});
                c->setTag(0);
                c->setInternalAlignment(GCS::Constraint::Alignment::InternalAlignment);
                sys().addConstraint(c);
            }
        }
    }
    // Conics: a rational quadratic Bezier curve (degree 2, knots 0 and 1 with multiplicity 3) with the weights 1, rho / (1 - rho), 1.
    for (const Conic& c : s.conics) {
        GCS::BSpline b;
        b.poles = {points_.at(c.start), points_.at(c.apex), points_.at(c.end)};
        b.weights = {constant(1.0), constant(conicApexWeight(c.rho)), constant(1.0)};
        b.knots = {constant(0.0), constant(1.0)};
        b.mult = {3, 3};
        b.degree = 2;
        b.periodic = false;
        b.start = b.poles.front();
        b.end = b.poles.back();
        b.knotpointGeoids.assign(2, -2000);
        b.setupFlattenedKnots();
        splines_[c.id] = b;
    }
    // Texts: anchor and direction keep the advance as their distance (tag 0), so the text moves and turns but never stretches.
    for (const Text& t : s.texts) {
        select(t.id);
        sys().addConstraintP2PDistance(points_.at(t.anchor), points_.at(t.direction), constant(t.advance), 0, true);
    }
}

// The fit point at the first knot of a periodic spline: the same weighted sum of poles as planegcs'
// addConstraintInternalAlignmentKnotPoint, without the coincidences with the spline's start and end it adds for that knot
// (a periodic spline here has no start and end points of its own).
void PlanegcsModel::addPeriodicStartKnotPoint(GCS::BSpline& b, GCS::Point& p) {
    std::size_t numpoles = static_cast<std::size_t>(b.degree - b.mult[0] + 1);
    if (numpoles == 0) numpoles = 1;
    std::vector<double> factors(numpoles, 1.0 / static_cast<double>(numpoles));
    if (numpoles > 1)
        for (std::size_t i = 0; i < numpoles; ++i) factors[i] = b.getLinCombFactor(*b.knots[0], static_cast<std::size_t>(b.degree), i);
    for (const bool y : {false, true}) {
        std::vector<double*> pvec{y ? p.y : p.x};
        for (std::size_t i = 0; i < numpoles; ++i) pvec.push_back(y ? b.poles[i % b.poles.size()].y : b.poles[i % b.poles.size()].x);
        for (std::size_t i = 0; i < numpoles; ++i) pvec.push_back(b.weights[i % b.poles.size()]);
        auto* c = new GCS::ConstraintWeightedLinearCombination(numpoles, pvec, factors);
        c->setTag(0);
        c->setInternalAlignment(GCS::Constraint::Alignment::InternalAlignment);
        sys().addConstraint(c);
    }
}

// Fixing a curve: the parameters that determine it are held at their current values, with the constraint's tag.
void PlanegcsModel::fixCurve(const Constraint& c, int tag) {
    const std::string& r = c.refs[0];
    const auto hold = [&](double* p) { sys().addConstraintEqual(p, constant(*p), tag, true); };
    if (auto a = arcs_.find(r); a != arcs_.end()) {
        fixPoint(a->second.center, tag);
        hold(a->second.rad);
        hold(a->second.startAngle);
        hold(a->second.endAngle);
    } else if (auto e = ellipses_.find(r); e != ellipses_.end()) {
        fixPoint(e->second.center, tag);
        hold(e->second.focus1.x);
        hold(e->second.focus1.y);
        hold(e->second.radmin);
    } else if (auto ea = ellipseArcs_.find(r); ea != ellipseArcs_.end()) {
        fixPoint(ea->second.center, tag);
        hold(ea->second.focus1.x);
        hold(ea->second.focus1.y);
        hold(ea->second.radmin);
        hold(ea->second.startAngle);
        hold(ea->second.endAngle);
    } else if (const Spline* sp = sketch_.spline(r)) {
        for (const std::string& id : determiningSplinePoints(*sp)) fixPoint(points_.at(id), tag);
    } else if (const Conic* k = sketch_.conic(r)) {
        for (const std::string* id : {&k->start, &k->apex, &k->end}) fixPoint(points_.at(*id), tag);
    } else {
        throw SketchError("Constraint \"" + c.id + "\" (fix) needs a point, line, circle, arc, ellipse, ellipse arc, spline or conic of the sketch, got \"" + r +
                          "\".");
    }
}

// ------------------------------------------------------------------------------------------------ constraints on curves

void PlanegcsModel::addTangent(const Constraint& c, int tag) {
    const Sketch& s = sketch_;
    if (const std::optional<TangentJoint> joint = tangentJoint(s, c)) {
        addJointTangent(c, *joint, tag);
        return;
    }
    const std::string& a = c.refs[0];
    const std::string& b = c.refs[1];
    if (lines_.count(a)) {
        GCS::Line& l = lines_.at(a);
        if (auto ar = arcs_.find(b); ar != arcs_.end()) sys().addConstraintTangent(l, ar->second, tag, true);
        else if (auto ci = circles_.find(b); ci != circles_.end()) sys().addConstraintTangent(l, ci->second, tag, true);
        else if (auto el = ellipses_.find(b); el != ellipses_.end()) sys().addConstraintTangent(l, el->second, tag, true);
        // An ellipse arc that does not end on the line: tangent to its whole ellipse, as an arc to its whole circle.
        else if (auto ea = ellipseArcs_.find(b); ea != ellipseArcs_.end()) sys().addConstraintTangent(l, static_cast<GCS::Ellipse&>(ea->second), tag, true);
        else unsupportedTangent(c);
        return;
    }
    const auto ca = circles_.find(a), cb = circles_.find(b);
    const auto aa = arcs_.find(a), ab = arcs_.find(b);
    if (ca != circles_.end() && cb != circles_.end()) sys().addConstraintTangent(ca->second, cb->second, tag, true);
    else if (ca != circles_.end() && ab != arcs_.end()) sys().addConstraintTangent(ca->second, ab->second, tag, true);
    else if (aa != arcs_.end() && cb != circles_.end()) sys().addConstraintTangent(cb->second, aa->second, tag, true);
    else if (aa != arcs_.end() && ab != arcs_.end()) sys().addConstraintTangent(aa->second, ab->second, tag, true);
    else unsupportedTangent(c);
}

void PlanegcsModel::addJointTangent(const Constraint& c, const TangentJoint& joint, int tag) {
    // Where both curves end at one point (the same point or two coincident ones): the angle between them there is 0 or pi,
    // chosen from the current geometry and then locked, as FreeCAD's endpoint-to-endpoint tangency. The plain distance form
    // has a double root here and converges only to about the square root of the solver tolerance.
    GCS::Curve& c1 = curve(c, 0);
    GCS::Curve& c2 = curve(c, 1);
    GCS::Point& p1 = points_.at(joint.first);
    GCS::Point& p2 = points_.at(joint.second);
    double angle = joint.first == joint.second ? sys().calculateAngleViaPoint(c1, c2, p1) : sys().calculateAngleViaPoint(c1, c2, p1, p2);
    while (angle > std::numbers::pi) angle -= 2.0 * std::numbers::pi;
    while (angle < -std::numbers::pi) angle += 2.0 * std::numbers::pi;
    double* locked = constant(std::abs(angle) > std::numbers::pi / 2.0 ? std::numbers::pi : 0.0);
    if (joint.first == joint.second) sys().addConstraintAngleViaPoint(c1, c2, p1, locked, tag, true);
    else sys().addConstraintAngleViaTwoPoints(c1, c2, p1, p2, locked, tag, true);
}

// ------------------------------------------------------------------------------------------------ curvature and polygon

CurveEnd PlanegcsModel::curveEnd(const std::string& id, const std::string& at) {
    CurveEnd e;
    if (const Line* l = sketch_.line(id)) {
        GCS::Line& g = lines_.at(id);
        const bool start = l->p1 == at;
        GCS::Point& joint = start ? g.p1 : g.p2;
        GCS::Point& other = start ? g.p2 : g.p1;
        e.kind = CurveEndKind::Line;
        e.params = {joint.x, joint.y, other.x, other.y};
    } else if (const Arc* a = sketch_.arc(id)) {
        GCS::Arc& g = arcs_.at(id);
        GCS::Point& q = a->start == at ? g.start : g.end;
        e.kind = CurveEndKind::Arc;
        e.params = {g.center.x, g.center.y, g.rad, q.x, q.y};
    } else if (const EllipseArc* ea = sketch_.ellipseArc(id)) {
        GCS::ArcOfEllipse& g = ellipseArcs_.at(id);
        e.kind = CurveEndKind::EllipseArc;
        e.params = {g.center.x, g.center.y, g.focus1.x, g.focus1.y, g.radmin, ea->start == at ? g.startAngle : g.endAngle};
    } else {
        // An open spline or a conic (both are planegcs B-splines here): the three poles nearest the joint, their weights (constants)
        // and the spans of the knot vector seen from the joint.
        GCS::BSpline& b = splines_.at(id);
        const Spline* sp = sketch_.spline(id);
        const Conic* k = sketch_.conic(id);
        const bool start = sp ? sp->poles.front() == at : k->start == at;
        const std::size_t n = b.poles.size();
        e.kind = sp ? CurveEndKind::Spline : CurveEndKind::Conic;
        for (std::size_t i = 0; i < 3; ++i) {
            const std::size_t j = start ? i : n - 1 - i;
            e.params.push_back(b.poles[j].x);
            e.params.push_back(b.poles[j].y);
            e.weights[i] = *b.weights[j];
        }
        e.degree = b.degree;
        e.spans = endSpans(b.flattenedknots, b.degree, start);
    }
    return e;
}

// A curvature constraint (curvature_constraint.hpp): the tangent row and the own curvature row; two arcs as concentric; a line
// against an always curved curve is named as conflicting by the diagnosis; without a shared end point the sketch is unsupported.
void PlanegcsModel::addCurvature(const Constraint& c, int tag) {
    const CurvatureJoint joint = curvatureJoint(sketch_, c);
    switch (joint.form) {
    case CurvatureForm::NoJoint:
        throw SketchUnsupported("Constraint \"" + c.id + "\" (curvature) between \"" + c.refs[0] + "\" and \"" + c.refs[1] +
                                    "\" cannot be solved in this form: curvature joins two curves with ends (a line, an arc, an ellipse arc, an open "
                                    "spline or a conic) where they end at one point (the same point, or two points joined by coincident "
                                    "constraints, directly or through a chain); a circle, an ellipse and a closed spline have no ends.",
                                {c.id, c.refs[0], c.refs[1]});
    case CurvatureForm::ArcArc:
        // The shared end point is given by the joint; concentric puts both arcs on one circle (two rows, the tag of the constraint).
        sys().addConstraintP2PCoincident(arcs_.at(c.refs[0]).center, arcs_.at(c.refs[1]).center, tag, true);
        return;
    case CurvatureForm::LineAndCurved: impossibleCurvature_.push_back(c.id); return;
    case CurvatureForm::Row: {
        addJointTangent(c, TangentJoint{joint.first, joint.second}, tag);
        auto* row = new ConstraintCurvatureJoint(curveEnd(c.refs[0], joint.first), curveEnd(c.refs[1], joint.second));
        row->setTag(tag);
        sys().addConstraint(row);
        return;
    }
    }
}

// A polygon: every corner on the circle and every side as long as the next, all rows with the tag of the
// polygon. The document checks the chain when it reads it; a direct caller gets the same refusal here.
void PlanegcsModel::addPolygon(const Constraint& c, int tag) {
    GCS::Circle& k = C(c, 0);
    const std::size_t n = c.refs.size() - 1;
    for (std::size_t i = 1; i <= n; ++i) {
        L(c, i);  // throws for anything but a line
        const Line* l = sketch_.line(c.refs[i]);
        const Line* next = sketch_.line(c.refs[i == n ? 1 : i + 1]);
        if (!l || !next || l->fixed)
            throw SketchError("Constraint \"" + c.id + "\" (polygon) needs own lines of the sketch as its sides, got \"" + c.refs[i] + "\".");
        if (l->p2 != next->p1)
            throw SketchError("Constraint \"" + c.id + "\" (polygon) needs its lines in chain order: \"" + c.refs[i] + "\" ends at \"" + l->p2 +
                              "\", the next side starts at \"" + next->p1 + "\".");
    }
    for (std::size_t i = 1; i <= n; ++i) sys().addConstraintPointOnCircle(lines_.at(c.refs[i]).p1, k, tag, true);
    for (std::size_t i = 1; i < n; ++i) sys().addConstraintEqualLength(lines_.at(c.refs[i]), lines_.at(c.refs[i + 1]), tag, true);
}

// A tangency without an equation of the solver depends on what the sketch holds (deleting the coincidence that joined a spline
// to the other curve brings it about), so it is a problem of the sketch, never a broken document (SketchUnsupported).
void PlanegcsModel::unsupportedTangent(const Constraint& c) const {
    throw SketchUnsupported("Constraint \"" + c.id + "\" (tangent) between \"" + c.refs[0] + "\" and \"" + c.refs[1] +
                                "\" cannot be solved in this form: two lines are never tangent (use collinear), an ellipse is tangent only to a "
                                "line, and an ellipse arc, a spline or a conic is tangent to another curve than a line only where it ends at an end "
                                "point of the other curve (the same point, or two points joined by coincident constraints, directly or through a chain).",
                            {c.id, c.refs[0], c.refs[1]});
}

void PlanegcsModel::addCurveConstraint(const Constraint& c, int tag) {
    switch (c.type) {
    case ConstraintType::MidpointArc: {
        GCS::Arc& a = A(c, 1);
        GCS::Point& p = Pt(c, 0);
        // The point is the arc's own curve point at the middle angle u = (start angle + end angle) / 2: a hidden unknown tied to
        // both angles by one linear equation, and the arc's parametric equation at u (two equations). The perpendicular bisector
        // of the chord together with the circle has two solutions, the middle of the arc and the opposite point of the circle,
        // and the solver took the opposite one from a start on that side; this binding has only the middle. Net it is two
        // equations, as before.
        double* u = unknown(0.5 * (*a.startAngle + *a.endAngle));
        addLinear(u, {{a.startAngle, 0.5}, {a.endAngle, 0.5}}, constant(1.0), tag);
        sys().addConstraintCurveValue(p, a, u, tag, true);
        return;
    }
    case ConstraintType::Concentric: sys().addConstraintP2PCoincident(centre(c, 0), centre(c, 1), tag, true); return;
    case ConstraintType::PointOnArc: sys().addConstraintPointOnArc(Pt(c, 0), A(c, 1), tag, true); return;
    case ConstraintType::PointOnEllipse: sys().addConstraintPointOnEllipse(Pt(c, 0), E(c, 1), tag, true); return;
    case ConstraintType::PointOnSpline: {
        GCS::Point& p = Pt(c, 0);
        GCS::BSpline& b = B(c, 1);
        // The curve parameter of the point is a hidden unknown, starting at the foot of the point on the curve.
        const std::string& curveId = c.refs[1];
        const SplineShape shape = sketch_.spline(curveId) ? splineShape(sketch_, *sketch_.spline(curveId)) : conicShape(sketch_, *sketch_.conic(curveId));
        double* u = unknown(nearestParameter(shape, {*p.x + zero_.x, *p.y + zero_.y}));
        sys().addConstraintPointOnBSpline(p, b, u, tag, true);
        // planegcs leaves u unbounded: beyond the range it extends the last polynomial piece, a point that no longer lies on the
        // drawn curve. The solver checks the range after solving (beyondEnd).
        curveParameters_.push_back({{c.id, c.refs[0], curveId}, u, shape.first(), shape.last()});
        return;
    }
    case ConstraintType::EqualArc: {
        const auto a0 = arcs_.find(c.refs[0]), a1 = arcs_.find(c.refs[1]);
        if (a0 != arcs_.end() && a1 != arcs_.end()) sys().addConstraintEqualRadius(a0->second, a1->second, tag, true);
        else if (a1 != arcs_.end()) sys().addConstraintEqualRadius(C(c, 0), a1->second, tag, true);
        else if (a0 != arcs_.end()) sys().addConstraintEqualRadius(C(c, 1), a0->second, tag, true);
        else A(c, 0);  // throws: no arc among them
        return;
    }
    case ConstraintType::EqualEllipse: sys().addConstraintEqualRadii(E(c, 0), E(c, 1), tag, true); return;
    case ConstraintType::ArcLength: sys().addConstraintArcLength(A(c, 0), constant(c.value), tag, true); return;
    case ConstraintType::MajorRadius: {
        const Ellipse e = ellipseRef(c, 0);
        sys().addConstraintP2PDistance(points_.at(e.center), points_.at(e.majorEnd), constant(c.value), tag, true);
        return;
    }
    case ConstraintType::MinorRadius: {
        const Ellipse e = ellipseRef(c, 0);
        sys().addConstraintP2PDistance(points_.at(e.center), points_.at(e.minorEnd), constant(c.value), tag, true);
        return;
    }
    default: throw std::logic_error("sketch solver: addCurveConstraint called for " + std::string(nameOf(c.type)));
    }
}

std::optional<BeyondEnd> PlanegcsModel::beyondEnd() const {
    for (const CurveParameter& k : curveParameters_) {
        // Slack for the solver's convergence where the point sits exactly at an end (on the end pole): far below any length a
        // sketch shows (knots are mm of chord length; a conic runs from 0 to 1).
        const double slack = 1e-7 * std::max(1.0, k.last - k.first);
        if (!(*k.u >= k.first - slack && *k.u <= k.last + slack)) return k.names;
    }
    return std::nullopt;
}

GCS::Arc& PlanegcsModel::A(const Constraint& c, std::size_t i) {
    const auto it = arcs_.find(c.refs[i]);
    if (it == arcs_.end()) throw SketchError(refName(c) + "an arc as reference " + std::to_string(i + 1) + ", got \"" + c.refs[i] + "\".");
    return it->second;
}

// An ellipse, or an ellipse arc as its whole ellipse (planegcs' ArcOfEllipse is an Ellipse).
GCS::Ellipse& PlanegcsModel::E(const Constraint& c, std::size_t i) {
    if (const auto it = ellipses_.find(c.refs[i]); it != ellipses_.end()) return it->second;
    if (const auto it = ellipseArcs_.find(c.refs[i]); it != ellipseArcs_.end()) return it->second;
    throw SketchError(refName(c) + "an ellipse or ellipse arc as reference " + std::to_string(i + 1) + ", got \"" + c.refs[i] + "\".");
}

Ellipse PlanegcsModel::ellipseRef(const Constraint& c, std::size_t i) {
    E(c, i);  // throws for anything else
    if (const EllipseArc* a = sketch_.ellipseArc(c.refs[i])) return wholeEllipse(*a);
    return *sketch_.ellipse(c.refs[i]);
}

double* PlanegcsModel::radminOf(const std::string& id) {
    if (const auto it = ellipses_.find(id); it != ellipses_.end()) return it->second.radmin;
    return ellipseArcs_.at(id).radmin;
}

GCS::BSpline& PlanegcsModel::B(const Constraint& c, std::size_t i) {
    const auto it = splines_.find(c.refs[i]);
    if (it == splines_.end())
        throw SketchError(refName(c) + "a spline or conic as reference " + std::to_string(i + 1) + ", got \"" + c.refs[i] + "\".");
    return it->second;
}

GCS::Point& PlanegcsModel::centre(const Constraint& c, std::size_t i) {
    const std::string& r = c.refs[i];
    if (const Circle* ci = sketch_.circle(r)) return points_.at(ci->center);
    if (const Arc* a = sketch_.arc(r)) return points_.at(a->center);
    if (const Ellipse* e = sketch_.ellipse(r)) return points_.at(e->center);
    if (const EllipseArc* e = sketch_.ellipseArc(r)) return points_.at(e->center);
    throw SketchError(refName(c) + "a circle, arc, ellipse or ellipse arc as reference " + std::to_string(i + 1) + ", got \"" + r + "\".");
}

GCS::Curve& PlanegcsModel::curve(const Constraint& c, std::size_t i) {
    const std::string& r = c.refs[i];
    if (auto it = lines_.find(r); it != lines_.end()) return it->second;
    if (auto it = arcs_.find(r); it != arcs_.end()) return it->second;
    if (auto it = circles_.find(r); it != circles_.end()) return it->second;
    if (auto it = ellipses_.find(r); it != ellipses_.end()) return it->second;
    if (auto it = ellipseArcs_.find(r); it != ellipseArcs_.end()) return it->second;
    if (auto it = splines_.find(r); it != splines_.end()) return it->second;
    throw SketchError(refName(c) + "a curve as reference " + std::to_string(i + 1) + ", got \"" + r + "\".");
}

} // namespace detail

} // namespace hc::sketch
