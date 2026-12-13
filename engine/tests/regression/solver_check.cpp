// The independent checker of the catalogue: every geometric condition is recomputed from the solved coordinates with plain
// formulas (distances, angles, rational B-spline evaluation); it contains no solver code and shares nothing with the engine's own
// check (sketch_check.cpp), so a wrong solution cannot pass by being wrong the same way twice.
#include "solver_catalogue.hpp"

#include <algorithm>
#include <cmath>
#include <numbers>
#include <set>
#include <sstream>
#include <stdexcept>

namespace hc::regression {

namespace {

using Vec = std::array<double, 2>;
constexpr double kTwoPi = 2.0 * std::numbers::pi;

Vec sub(Vec a, Vec b) { return {a[0] - b[0], a[1] - b[1]}; }
Vec add(Vec a, Vec b) { return {a[0] + b[0], a[1] + b[1]}; }
Vec mul(Vec a, double s) { return {a[0] * s, a[1] * s}; }
double dot(Vec a, Vec b) { return a[0] * b[0] + a[1] * b[1]; }
double cross(Vec a, Vec b) { return a[0] * b[1] - a[1] * b[0]; }
double len(Vec a) { return std::hypot(a[0], a[1]); }
Vec unit(Vec a) {
    const double l = len(a);
    return l == 0.0 ? Vec{0, 0} : Vec{a[0] / l, a[1] / l};
}
Vec rot90(Vec a) { return {-a[1], a[0]}; }

double wrapPi(double a) {
    double r = std::fmod(a, kTwoPi);
    if (r > std::numbers::pi) r -= kTwoPi;
    if (r <= -std::numbers::pi) r += kTwoPi;
    return r;
}
double wrap2Pi(double a) {
    double r = std::fmod(a, kTwoPi);
    if (r < 0) r += kTwoPi;
    return r;
}

std::string str(const Json& j, const char* key) { return j.at(key).get<std::string>(); }

std::string number(double v) {
    std::ostringstream os;
    os << v;
    return os.str();
}

std::string joined(const std::vector<std::string>& ids) {
    std::string s;
    for (std::size_t i = 0; i < ids.size(); ++i) s += (i ? "," : "") + ids[i];
    return s;
}

[[noreturn]] void fail(const std::string& message) { throw std::runtime_error(message); }

// ------------------------------------------------------------------------------------------------ the case and its geometry

class Ctx {
public:
    Ctx(const Json& caseDef, const Geometry& g) : g_(g) {
        for (const Json& e : caseDef.at("elements")) el_[str(e, "id")] = &e;
    }
    const Json& el(const std::string& id) const {
        const auto it = el_.find(id);
        if (it == el_.end()) fail("unknown element '" + id + "'");
        return *it->second;
    }
    Vec P(const std::string& id) const {
        if (str(el(id), "type") != "point") fail("element '" + id + "' is a " + str(el(id), "type") + ", point expected");
        const auto it = g_.points.find(id);
        if (it == g_.points.end()) fail("no solved coordinates for point '" + id + "'");
        return it->second;
    }
    std::array<Vec, 2> line(const std::string& id) const {
        const Json& e = el(id);
        if (str(e, "type") != "line") fail("element '" + id + "' is a " + str(e, "type") + ", line expected");
        return {P(str(e, "p1")), P(str(e, "p2"))};
    }
    bool isCurveWithCenter(const std::string& id) const {
        const std::string t = str(el(id), "type");
        return t == "circle" || t == "arc";
    }
    Vec center(const std::string& id) const { return P(str(el(id), "center")); }
    double radius(const std::string& id) const {
        const auto it = g_.radii.find(id);
        if (it == g_.radii.end()) fail("no solved radius for '" + id + "'");
        return it->second;
    }
    struct Arc {
        Vec c, s, e;
        double r;
    };
    Arc arc(const std::string& id) const {
        const Json& e = el(id);
        if (str(e, "type") != "arc") fail("element '" + id + "' is a " + str(e, "type") + ", arc expected");
        return {P(str(e, "center")), P(str(e, "start")), P(str(e, "end")), radius(id)};
    }
    struct Spline {
        const Json* spec;
        std::vector<Vec> poles;
    };
    Spline bspline(const std::string& id) const {
        const Json& e = el(id);
        if (str(e, "type") != "bspline") fail("element '" + id + "' is a " + str(e, "type") + ", bspline expected");
        Spline s{&e, {}};
        for (const Json& p : e.at("poles")) s.poles.push_back(P(p.get<std::string>()));
        return s;
    }

private:
    const Geometry& g_;
    std::map<std::string, const Json*> el_;
};

double distPointLine(Vec p, Vec a, Vec b) {
    const Vec d = sub(b, a);
    const double l = len(d);
    if (l == 0.0) return len(sub(p, a));
    return std::abs(cross(d, sub(p, a))) / l;
}

double arcSweep(Vec c, Vec s, Vec e) {
    const double d = wrap2Pi(std::atan2(e[1] - c[1], e[0] - c[0]) - std::atan2(s[1] - c[1], s[0] - c[0]));
    return d == 0.0 ? kTwoPi : d;
}

bool onArcSpan(Vec c, Vec s, Vec e, Vec p) {
    const double sw = arcSweep(c, s, e);
    const double a = wrap2Pi(std::atan2(p[1] - c[1], p[0] - c[0]) - std::atan2(s[1] - c[1], s[0] - c[0]));
    return a <= sw + 1e-12;
}

// ------------------------------------------------------------------------------------------------ B-splines
// Distinct knots and multiplicities as in the catalogue; evaluation by the algorithms of the NURBS book (A2.3, A4.2).

std::vector<double> flattenKnots(const Json& spec) {
    const std::vector<double> knots = spec.at("knots").get<std::vector<double>>();
    const std::vector<int> mult = spec.at("mult").get<std::vector<int>>();
    const int degree = spec.at("degree").get<int>();
    std::vector<double> flat;
    for (std::size_t i = 0; i < knots.size(); ++i)
        for (int j = 0; j < mult[i]; ++j) flat.push_back(knots[i]);
    if (spec.value("periodic", false)) {
        const double period = knots.back() - knots.front();
        const int c = degree + 1 - mult.front();
        const std::size_t n = flat.size();
        const auto lastMult = static_cast<std::size_t>(mult.back());
        const auto cc = static_cast<std::size_t>(c);
        std::vector<double> front(flat.begin() + static_cast<std::ptrdiff_t>(n - lastMult - cc), flat.begin() + static_cast<std::ptrdiff_t>(n - lastMult));
        std::vector<double> back(flat.begin() + mult.front(), flat.begin() + mult.front() + c);
        std::vector<double> all = front;
        all.insert(all.end(), flat.begin(), flat.end());
        all.insert(all.end(), back.begin(), back.end());
        for (std::size_t i = 0; i < cc; ++i) {
            all[i] -= period;
            all[all.size() - 1 - i] += period;
        }
        flat = all;
    }
    return flat;
}

std::array<double, 2> bsplineDomain(const Json& spec) {
    const std::vector<double> knots = spec.at("knots").get<std::vector<double>>();
    return {knots.front(), knots.back()};
}

std::size_t findSpan(const std::vector<double>& U, std::size_t p, double u) {
    const std::size_t hi = U.size() - p - 2;
    for (std::size_t i = p; i <= hi; ++i)
        if (U[i] <= u && u < U[i + 1]) return i;
    return hi;
}

// Basis functions and their derivatives up to order nd at u in the span k.
std::vector<std::vector<double>> dersBasis(const std::vector<double>& U, std::size_t k, double u, std::size_t p, std::size_t nd) {
    std::vector<std::vector<double>> ndu(p + 1, std::vector<double>(p + 1, 0.0));
    std::vector<double> left(p + 1, 0.0), right(p + 1, 0.0);
    ndu[0][0] = 1.0;
    for (std::size_t j = 1; j <= p; ++j) {
        left[j] = u - U[k + 1 - j];
        right[j] = U[k + j] - u;
        double saved = 0.0;
        for (std::size_t r = 0; r < j; ++r) {
            ndu[j][r] = right[r + 1] + left[j - r];
            const double temp = ndu[r][j - 1] / ndu[j][r];
            ndu[r][j] = saved + right[r + 1] * temp;
            saved = left[j - r] * temp;
        }
        ndu[j][j] = saved;
    }
    std::vector<std::vector<double>> ders(nd + 1, std::vector<double>(p + 1, 0.0));
    for (std::size_t j = 0; j <= p; ++j) ders[0][j] = ndu[j][p];
    std::vector<std::vector<double>> a(2, std::vector<double>(p + 1, 0.0));
    for (std::size_t r = 0; r <= p; ++r) {
        std::size_t s1 = 0, s2 = 1;
        a[0][0] = 1.0;
        for (std::size_t kk = 1; kk <= nd; ++kk) {
            double d = 0.0;
            const long rk = static_cast<long>(r) - static_cast<long>(kk);
            const long pk = static_cast<long>(p) - static_cast<long>(kk);
            if (static_cast<long>(r) >= static_cast<long>(kk)) {
                a[s2][0] = a[s1][0] / ndu[static_cast<std::size_t>(pk + 1)][static_cast<std::size_t>(rk)];
                d = a[s2][0] * ndu[static_cast<std::size_t>(rk)][static_cast<std::size_t>(pk)];
            }
            const long j1 = rk >= -1 ? 1 : -rk;
            const long j2 = static_cast<long>(r) - 1 <= pk ? static_cast<long>(kk) - 1 : static_cast<long>(p) - static_cast<long>(r);
            for (long j = j1; j <= j2; ++j) {
                a[s2][static_cast<std::size_t>(j)] =
                    (a[s1][static_cast<std::size_t>(j)] - a[s1][static_cast<std::size_t>(j - 1)]) / ndu[static_cast<std::size_t>(pk + 1)][static_cast<std::size_t>(rk + j)];
                d += a[s2][static_cast<std::size_t>(j)] * ndu[static_cast<std::size_t>(rk + j)][static_cast<std::size_t>(pk)];
            }
            if (static_cast<long>(r) <= pk) {
                a[s2][kk] = -a[s1][kk - 1] / ndu[static_cast<std::size_t>(pk + 1)][r];
                d += a[s2][kk] * ndu[r][static_cast<std::size_t>(pk)];
            }
            ders[kk][r] = d;
            std::swap(s1, s2);
        }
    }
    double r = static_cast<double>(p);
    for (std::size_t kk = 1; kk <= nd; ++kk) {
        for (std::size_t j = 0; j <= p; ++j) ders[kk][j] *= r;
        r *= static_cast<double>(p) - static_cast<double>(kk);
    }
    return ders;
}

double binom(std::size_t n, std::size_t k) {
    double r = 1.0;
    for (std::size_t i = 1; i <= k; ++i) r = (r * static_cast<double>(n - k + i)) / static_cast<double>(i);
    return r;
}

// [C, C', C''] of the rational curve at u (the derivatives up to nd).
std::vector<Vec> bsplineEval(const Json& spec, const std::vector<Vec>& poles, double u, std::size_t nd) {
    const auto p = static_cast<std::size_t>(spec.at("degree").get<int>());
    const std::vector<double> U = flattenKnots(spec);
    const std::vector<double> weights = spec.at("weights").get<std::vector<double>>();
    const std::size_t n = poles.size();
    const auto [u0, u1] = bsplineDomain(spec);
    const double uu = std::min(std::max(u, u0), u1);
    const std::size_t k = findSpan(U, p, uu);
    const auto ders = dersBasis(U, k, uu, p, std::min(nd, p));
    std::vector<std::array<double, 3>> Aw;
    for (std::size_t d = 0; d <= nd; ++d) {
        double x = 0, y = 0, w = 0;
        if (d <= p) {
            for (std::size_t j = 0; j <= p; ++j) {
                const std::size_t idx = (k - p + j) % n;
                const double wt = weights[idx], b = ders[d][j];
                x += b * wt * poles[idx][0];
                y += b * wt * poles[idx][1];
                w += b * wt;
            }
        }
        Aw.push_back({x, y, w});
    }
    std::vector<Vec> C;
    for (std::size_t d = 0; d <= nd; ++d) {
        double vx = Aw[d][0], vy = Aw[d][1];
        for (std::size_t i = 1; i <= d; ++i) {
            const double bin = binom(d, i);
            vx -= bin * Aw[i][2] * C[d - i][0];
            vy -= bin * Aw[i][2] * C[d - i][1];
        }
        C.push_back({vx / Aw[0][2], vy / Aw[0][2]});
    }
    return C;
}

// Smallest distance of a point to the curve: a coarse sampling, then a golden-section refinement.
double bsplineDistance(const Json& spec, const std::vector<Vec>& poles, Vec pt) {
    const auto [u0, u1] = bsplineDomain(spec);
    constexpr int N = 600;
    const auto at = [&](double u) { return len(sub(bsplineEval(spec, poles, u, 0)[0], pt)); };
    double bestU = u0, bestD = INFINITY;
    for (int i = 0; i <= N; ++i) {
        const double u = u0 + ((u1 - u0) * i) / N;
        const double d = at(u);
        if (d < bestD) {
            bestD = d;
            bestU = u;
        }
    }
    double a = std::max(u0, bestU - (u1 - u0) / N), b = std::min(u1, bestU + (u1 - u0) / N);
    const double g = (std::sqrt(5.0) - 1.0) / 2.0;
    for (int it = 0; it < 80; ++it) {
        const double c = b - g * (b - a), d = a + g * (b - a);
        if (at(c) < at(d)) b = d;
        else a = c;
    }
    return std::min(at((a + b) / 2.0), bestD);
}

// ------------------------------------------------------------------------------------------------ tangent and curvature at a junction

bool bsplineEndOf(const Ctx& ctx, const std::string& id, const std::string& pid, bool* atStart) {
    const Json& e = ctx.el(id);
    const Json& poles = e.at("poles");
    if (poles.front() == pid) {
        *atStart = true;
        return true;
    }
    if (poles.back() == pid) {
        *atStart = false;
        return true;
    }
    return false;
}

// Unit tangent of the curve at the junction point, pointing into the curve (away from the junction).
Vec interiorTangent(const Ctx& ctx, const std::string& id, const std::string& pid) {
    const Json& e = ctx.el(id);
    const std::string type = str(e, "type");
    const Vec p = ctx.P(pid);
    if (type == "line") {
        const auto [a, b] = ctx.line(id);
        if (str(e, "p1") == pid) return unit(sub(b, a));
        if (str(e, "p2") == pid) return unit(sub(a, b));
        fail("point '" + pid + "' is not an end point of line '" + id + "'");
    }
    if (type == "arc") {
        const Ctx::Arc a = ctx.arc(id);
        const Vec t = unit(rot90(sub(p, a.c)));
        if (str(e, "start") == pid) return t;
        if (str(e, "end") == pid) return mul(t, -1.0);
        fail("point '" + pid + "' is not an end point of arc '" + id + "'");
    }
    if (type == "circle") return unit(rot90(sub(p, ctx.center(id))));
    if (type == "bspline") {
        const Ctx::Spline s = ctx.bspline(id);
        bool atStart = false;
        if (!bsplineEndOf(ctx, id, pid, &atStart)) fail("point '" + pid + "' is not an end pole of bspline '" + id + "'");
        const auto [u0, u1] = bsplineDomain(*s.spec);
        const auto C = bsplineEval(*s.spec, s.poles, atStart ? u0 : u1, 1);
        const Vec t = unit(C[1]);
        return atStart ? t : mul(t, -1.0);
    }
    fail("tangent at a " + type + " is not implemented");
}

// Curvature vector (towards the centre of curvature, length |kappa|) at the junction point.
Vec curvatureVector(const Ctx& ctx, const std::string& id, const std::string& pid) {
    const Json& e = ctx.el(id);
    const std::string type = str(e, "type");
    if (type == "line") return {0, 0};
    if (type == "arc" || type == "circle") {
        const double r = ctx.radius(id);
        return mul(sub(ctx.center(id), ctx.P(pid)), 1.0 / (r * r));
    }
    if (type == "bspline") {
        const Ctx::Spline s = ctx.bspline(id);
        bool atStart = false;
        if (!bsplineEndOf(ctx, id, pid, &atStart)) fail("point '" + pid + "' is not an end pole of bspline '" + id + "'");
        const auto [u0, u1] = bsplineDomain(*s.spec);
        const auto C = bsplineEval(*s.spec, s.poles, atStart ? u0 : u1, 2);
        const double sp = len(C[1]);
        if (sp == 0.0) fail("zero speed at spline end");
        const Vec t = mul(C[1], 1.0 / sp);
        const Vec acc = sub(C[2], mul(t, dot(C[2], t)));
        return mul(acc, 1.0 / (sp * sp));
    }
    fail("curvature of a " + type + " is not implemented");
}

// ------------------------------------------------------------------------------------------------ dimensions and residuals

bool isAngular(const std::string& type) { return type == "angle" || type == "angle_line"; }

bool isDimensionType(const std::string& type) {
    static const std::set<std::string> kinds{"distance", "distance_point_line", "distance_x", "distance_y", "length", "angle", "angle_line", "radius", "diameter", "arc_length"};
    return kinds.count(type) > 0;
}

double measure(const Ctx& ctx, const Json& c) {
    const std::string type = str(c, "type");
    if (type == "distance") return len(sub(ctx.P(str(c, "p2")), ctx.P(str(c, "p1"))));
    if (type == "distance_point_line") {
        const auto [a, b] = ctx.line(str(c, "line"));
        return distPointLine(ctx.P(str(c, "point")), a, b);
    }
    if (type == "distance_x") return ctx.P(str(c, "p2"))[0] - ctx.P(str(c, "p1"))[0];
    if (type == "distance_y") return ctx.P(str(c, "p2"))[1] - ctx.P(str(c, "p1"))[1];
    if (type == "length") {
        const auto [a, b] = ctx.line(str(c, "line"));
        return len(sub(b, a));
    }
    if (type == "angle") {
        const auto [a1, b1] = ctx.line(str(c, "l1"));
        const auto [a2, b2] = ctx.line(str(c, "l2"));
        const Vec d1 = sub(b1, a1), d2 = sub(b2, a2);
        return wrapPi(std::atan2(d2[1], d2[0]) - std::atan2(d1[1], d1[0]));
    }
    if (type == "angle_line") {
        const auto [a, b] = ctx.line(str(c, "line"));
        return wrapPi(std::atan2(b[1] - a[1], b[0] - a[0]));
    }
    if (type == "radius") return ctx.radius(str(c, "curve"));
    if (type == "diameter") return 2.0 * ctx.radius(str(c, "curve"));
    if (type == "arc_length") {
        const Ctx::Arc a = ctx.arc(str(c, "arc"));
        return a.r * arcSweep(a.c, a.s, a.e);
    }
    fail("'" + type + "' is not a dimension");
}

struct Residual {
    std::string name;
    double value;
    char unit;  // 'l' length, 'a' angle, 'c' curvature
};

double angleBetweenLines(Vec d1, Vec d2) { return std::atan2(std::abs(cross(d1, d2)), std::abs(dot(d1, d2))); }

double pointOnCurveOffset(const Ctx& ctx, const std::string& pid, const std::string& cid) {
    const Json& e = ctx.el(cid);
    const std::string type = str(e, "type");
    const Vec p = ctx.P(pid);
    if (type == "line") {
        const auto [a, b] = ctx.line(cid);
        return distPointLine(p, a, b);
    }
    if (type == "circle" || type == "arc") return len(sub(p, ctx.center(cid))) - ctx.radius(cid);
    if (type == "bspline") {
        const Ctx::Spline s = ctx.bspline(cid);
        return bsplineDistance(*s.spec, s.poles, p);
    }
    fail("point_on_curve with a " + type + " is not implemented");
}

double tangentOffset(const Ctx& ctx, const std::string& aId, const std::string& bId) {
    const std::string ta = str(ctx.el(aId), "type"), tb = str(ctx.el(bId), "type");
    if (ta == "line" || tb == "line") {
        const std::string l = ta == "line" ? aId : bId, cc = ta == "line" ? bId : aId;
        const auto [p, q] = ctx.line(l);
        return distPointLine(ctx.center(cc), p, q) - ctx.radius(cc);
    }
    if (ctx.isCurveWithCenter(aId) && ctx.isCurveWithCenter(bId)) {
        const double d = len(sub(ctx.center(aId), ctx.center(bId)));
        const double r1 = ctx.radius(aId), r2 = ctx.radius(bId);
        const double ext = d - (r1 + r2), inner = d - std::abs(r1 - r2);
        return std::abs(ext) < std::abs(inner) ? ext : inner;
    }
    fail("tangent between " + ta + " and " + tb + " is not implemented");
}

double equalDiff(const Ctx& ctx, const std::string& aId, const std::string& bId) {
    const std::string ta = str(ctx.el(aId), "type"), tb = str(ctx.el(bId), "type");
    if (ta == "line" && tb == "line") {
        const auto [p, q] = ctx.line(aId);
        const auto [r, s] = ctx.line(bId);
        return len(sub(q, p)) - len(sub(s, r));
    }
    if (ctx.isCurveWithCenter(aId) && ctx.isCurveWithCenter(bId)) return ctx.radius(aId) - ctx.radius(bId);
    fail("equal between " + ta + " and " + tb + " is not implemented");
}

std::vector<Residual> residuals(const Ctx& ctx, const Json& c, double value, double fixX, double fixY) {
    std::vector<Residual> out;
    const auto R = [&out](const char* name, double v, char unit) { out.push_back({name, v, unit}); };
    const std::string type = str(c, "type");
    if (type == "horizontal" || type == "vertical") {
        Vec a, b;
        if (c.contains("line")) {
            const auto l = ctx.line(str(c, "line"));
            a = l[0];
            b = l[1];
        } else {
            a = ctx.P(str(c, "p1"));
            b = ctx.P(str(c, "p2"));
        }
        if (type == "horizontal") R("dy", a[1] - b[1], 'l');
        else R("dx", a[0] - b[0], 'l');
    } else if (type == "coincident") {
        R("dist", len(sub(ctx.P(str(c, "p1")), ctx.P(str(c, "p2")))), 'l');
    } else if (type == "point_on_curve") {
        R("offset", pointOnCurveOffset(ctx, str(c, "point"), str(c, "curve")), 'l');
    } else if (type == "tangent") {
        R("tangency", tangentOffset(ctx, str(c, "a"), str(c, "b")), 'l');
    } else if (type == "tangent_at") {
        R("join", len(sub(ctx.P(str(c, "p1")), ctx.P(str(c, "p2")))), 'l');
        const Vec t1 = interiorTangent(ctx, str(c, "a"), str(c, "p1")), t2 = interiorTangent(ctx, str(c, "b"), str(c, "p2"));
        R("tangent_dir", angleBetweenLines(t1, t2), 'a');
    } else if (type == "equal") {
        R("difference", equalDiff(ctx, str(c, "a"), str(c, "b")), 'l');
    } else if (type == "parallel" || type == "perpendicular") {
        const auto [a1, b1] = ctx.line(str(c, "l1"));
        const auto [a2, b2] = ctx.line(str(c, "l2"));
        const double th = angleBetweenLines(sub(b1, a1), sub(b2, a2));
        R("angle", type == "parallel" ? th : std::numbers::pi / 2.0 - th, 'a');
    } else if (type == "fix") {
        const Vec p = ctx.P(str(c, "point"));
        R("dx", p[0] - fixX, 'l');
        R("dy", p[1] - fixY, 'l');
    } else if (type == "midpoint") {
        const Vec p = ctx.P(str(c, "point"));
        if (c.contains("line")) {
            const auto [a, b] = ctx.line(str(c, "line"));
            const Vec m = mul(add(a, b), 0.5);
            R("dx", p[0] - m[0], 'l');
            R("dy", p[1] - m[1], 'l');
        } else {
            const Ctx::Arc a = ctx.arc(str(c, "arc"));
            R("on_circle", len(sub(p, a.c)) - a.r, 'l');
            R("equidistant", len(sub(p, a.s)) - len(sub(p, a.e)), 'l');
            R("on_span", onArcSpan(a.c, a.s, a.e, p) ? 0.0 : 1.0, 'l');
        }
    } else if (type == "concentric") {
        R("centers", len(sub(ctx.center(str(c, "a")), ctx.center(str(c, "b")))), 'l');
    } else if (type == "collinear") {
        const auto [a, b] = ctx.line(str(c, "l1"));
        const auto [p, q] = ctx.line(str(c, "l2"));
        R("p", distPointLine(p, a, b), 'l');
        R("q", distPointLine(q, a, b), 'l');
    } else if (type == "symmetric") {
        const Vec p1 = ctx.P(str(c, "p1")), p2 = ctx.P(str(c, "p2"));
        if (c.contains("line")) {
            const auto [a, b] = ctx.line(str(c, "line"));
            R("mid_on_axis", distPointLine(mul(add(p1, p2), 0.5), a, b), 'l');
            const Vec d = sub(p2, p1);
            R("perp", len(d) == 0.0 ? 0.0 : std::numbers::pi / 2.0 - angleBetweenLines(d, sub(b, a)), 'a');
        } else {
            const Vec cc = ctx.P(str(c, "center"));
            R("sum_x", p1[0] + p2[0] - 2.0 * cc[0], 'l');
            R("sum_y", p1[1] + p2[1] - 2.0 * cc[1], 'l');
        }
    } else if (type == "curvature") {
        R("join", len(sub(ctx.P(str(c, "p1")), ctx.P(str(c, "p2")))), 'l');
        const std::string a = str(c, "a"), b = str(c, "b"), p1 = str(c, "p1"), p2 = str(c, "p2");
        R("tangent_dir", angleBetweenLines(interiorTangent(ctx, a, p1), interiorTangent(ctx, b, p2)), 'a');
        R("curvature", len(sub(curvatureVector(ctx, a, p1), curvatureVector(ctx, b, p2))), 'c');
    } else if (type == "tangent_at_knot") {
        fail("tangent_at_knot is not evaluated by this checker (the cases that use it are not run)");
    } else if (type == "no_cusp") {
        const Vec t1 = interiorTangent(ctx, str(c, "a"), str(c, "p1")), t2 = interiorTangent(ctx, str(c, "b"), str(c, "p2"));
        R("cusp", std::max(0.0, dot(t1, t2)), 'a');
    } else if (isDimensionType(type)) {
        const double m = measure(ctx, c);
        if (isAngular(type)) R("error", wrapPi(m - value), 'a');
        else R("error", m - value, 'l');
    } else {
        fail("unknown constraint type '" + type + "'");
    }
    return out;
}

double tolFor(char unit, const Tolerances& tol) { return unit == 'l' ? tol.length : unit == 'a' ? tol.angle : tol.curvature; }

double signedArea2(const Ctx& ctx, const Json& ids) {
    std::vector<Vec> pts;
    for (const Json& i : ids) pts.push_back(ctx.P(i.get<std::string>()));
    double s = 0.0;
    for (std::size_t i = 0; i < pts.size(); ++i) {
        const Vec a = pts[i], b = pts[(i + 1) % pts.size()];
        s += a[0] * b[1] - a[1] * b[0];
    }
    return s;
}

// ------------------------------------------------------------------------------------------------ expectations

std::string idsText(const std::vector<std::string>& ids) { return "[" + joined(ids) + "]"; }

// An id set against its expectation: empty (default), exact, within (a subset with at least min and optionally exactly count ids) or any.
// Returns the problem text or an empty string.
std::string checkSet(const std::string& name, std::vector<std::string> actual, const Json* spec) {
    std::sort(actual.begin(), actual.end());
    actual.erase(std::unique(actual.begin(), actual.end()), actual.end());
    std::string mode = "empty";
    std::vector<std::string> ids;
    int min = 1;
    int count = -1;
    if (spec) {
        if (spec->is_array()) {
            mode = "exact";
            ids = spec->get<std::vector<std::string>>();
        } else {
            mode = spec->at("mode").get<std::string>();
            if (spec->contains("ids")) ids = (*spec)["ids"].get<std::vector<std::string>>();
            min = spec->value("min", 1);
            count = spec->value("count", -1);
        }
    }
    if (mode == "any") return "";
    if (mode == "empty") return actual.empty() ? "" : name + " should be empty but is " + idsText(actual);
    if (mode == "exact") {
        std::sort(ids.begin(), ids.end());
        return ids == actual ? "" : name + " expected exactly " + idsText(ids) + " but is " + idsText(actual);
    }
    if (mode == "within") {
        for (const std::string& a : actual)
            if (std::find(ids.begin(), ids.end(), a) == ids.end()) return name + " " + idsText(actual) + " contains ids outside " + idsText(ids);
        if (static_cast<int>(actual.size()) < min) return name + " expected at least " + std::to_string(min) + " id(s) out of " + idsText(ids) + " but is " + idsText(actual);
        if (count >= 0 && static_cast<int>(actual.size()) != count)
            return name + " expected exactly " + std::to_string(count) + " id(s) out of " + idsText(ids) + " but is " + idsText(actual);
        return "";
    }
    return "unknown set mode '" + mode + "' in the case file";
}

struct Problems {
    std::vector<std::string>& list;
    std::vector<std::string>& warnings;
    std::set<std::string> soft;
    void add(const std::string& m) { list.push_back(m); }
    // A mismatch of an expectation that may be marked soft (a known theoretical limit): only a warning then.
    void note(const std::string& kind, const std::string& m) {
        if (soft.count(kind)) warnings.push_back(kind + ": " + m);
        else list.push_back(m);
    }
};

// The geometry of one step against the case: values present, fixed points where they were, arcs consistent, every enabled
// constraint holds, every reference dimension reported with the measured value.
bool checkGeometry(const Json& caseDef, const StepResult& r, const EffectiveState& state, const Tolerances& tol, bool skipConstraints, const std::string& label,
                   std::vector<std::string>& problems) {
    const Ctx ctx(caseDef, r.geometry);
    for (const Json& e : caseDef.at("elements")) {
        const std::string id = str(e, "id"), type = str(e, "type");
        if (type == "point") {
            if (!r.geometry.points.count(id)) {
                problems.push_back(label + "missing coordinates of point " + id);
                return false;
            }
        } else if (type == "circle" || type == "arc") {
            const auto it = r.geometry.radii.find(id);
            if (it == r.geometry.radii.end()) {
                problems.push_back(label + "missing radius of " + type + " " + id);
                return false;
            }
            if (it->second <= 0.0) problems.push_back(label + type + " " + id + " has non-positive radius " + number(it->second));
        }
    }
    for (const Json& e : caseDef.at("elements"))
        if (str(e, "type") == "point" && e.value("fixed", false)) {
            const Vec p = ctx.P(str(e, "id"));
            if (std::hypot(p[0] - e.at("x").get<double>(), p[1] - e.at("y").get<double>()) > 1e-9)
                problems.push_back(label + "fixed point " + str(e, "id") + " moved from (" + number(e.at("x").get<double>()) + "," + number(e.at("y").get<double>()) + ") to (" + number(p[0]) + "," + number(p[1]) + ")");
        }
    for (const Json& e : caseDef.at("elements"))
        if (str(e, "type") == "arc") {
            const Ctx::Arc a = ctx.arc(str(e, "id"));
            const double ds = len(sub(a.s, a.c)) - a.r, de = len(sub(a.e, a.c)) - a.r;
            if (std::abs(ds) > tol.length) problems.push_back(label + "arc " + str(e, "id") + ": start point is " + number(ds) + " off its circle");
            if (std::abs(de) > tol.length) problems.push_back(label + "arc " + str(e, "id") + ": end point is " + number(de) + " off its circle");
        }
    for (const EffectiveConstraint& c : state) {
        if (!c.enabled || skipConstraints) continue;
        try {
            if (c.driving) {
                for (const Residual& res : residuals(ctx, c.def, c.value, c.x.value_or(0.0), c.y.value_or(0.0))) {
                    const double t = tolFor(res.unit, tol);
                    if (!(std::abs(res.value) <= t))
                        problems.push_back(label + "constraint " + c.id + " (" + str(c.def, "type") + ") violated: " + res.name + " = " + number(res.value) + " (tolerance " + number(t) + ")");
                }
            } else if (isDimensionType(str(c.def, "type"))) {
                const double m = measure(ctx, c.def);
                const auto it = r.driven.find(c.id);
                if (it == r.driven.end()) {
                    problems.push_back(label + "non-driving " + c.id + " (" + str(c.def, "type") + "): no value reported");
                } else {
                    const bool ang = isAngular(str(c.def, "type"));
                    const double diff = ang ? wrapPi(it->second - m) : it->second - m;
                    const double t = ang ? tol.angle : tol.length;
                    if (!(std::abs(diff) <= t))
                        problems.push_back(label + "non-driving " + c.id + " (" + str(c.def, "type") + "): reported " + number(it->second) + " but the geometry measures " + number(m) + " (diff " + number(diff) + ")");
                }
            }
        } catch (const std::exception& err) {
            problems.push_back(label + "constraint " + c.id + " (" + str(c.def, "type") + ") could not be evaluated: " + err.what());
        }
    }
    return true;
}

void runExtraChecks(const Json& list, const Json& caseDef, const Ctx& ctx, const Tolerances& tol, std::vector<std::string>& problems) {
    for (const Json& ch : list) {
        const std::string kind = str(ch, "kind");
        try {
            if (kind == "unchanged") {
                for (const Json& idj : ch.at("ids")) {
                    const std::string id = idj.get<std::string>();
                    for (const Json& e : caseDef.at("elements"))
                        if (str(e, "id") == id) {
                            const Vec p = ctx.P(id);
                            const double d = std::hypot(p[0] - e.at("x").get<double>(), p[1] - e.at("y").get<double>());
                            if (d > ch.value("tol", tol.length)) problems.push_back("point " + id + " should be unchanged but moved by " + number(d));
                        }
                }
            } else if (kind == "point_at") {
                const Vec p = ctx.P(str(ch, "point"));
                const double d = std::hypot(p[0] - ch.at("x").get<double>(), p[1] - ch.at("y").get<double>());
                if (d > ch.value("tol", tol.length)) problems.push_back("point " + str(ch, "point") + " is at (" + number(p[0]) + "," + number(p[1]) + ") but should be at (" + number(ch.at("x").get<double>()) + "," + number(ch.at("y").get<double>()) + ")");
            } else if (kind == "holds") {
                const Json& c = ch.at("constraint");
                for (const Residual& res : residuals(ctx, c, c.value("value", 0.0), c.value("x", 0.0), c.value("y", 0.0))) {
                    const double t = ch.value("tol", tolFor(res.unit, tol));
                    if (!(std::abs(res.value) <= t)) problems.push_back("check " + c.dump() + " fails: " + res.name + " = " + number(res.value));
                }
            } else if (kind == "orientation") {
                const double a = signedArea2(ctx, ch.at("points"));
                const double sign = a > 0 ? 1.0 : a < 0 ? -1.0 : 0.0;
                if (sign != ch.at("sign").get<double>()) problems.push_back("orientation of " + ch.at("points").dump() + " flipped: signed area*2 = " + number(a));
            } else if (kind == "on_arc_span") {
                const Ctx::Arc a = ctx.arc(str(ch, "arc"));
                if (!onArcSpan(a.c, a.s, a.e, ctx.P(str(ch, "point")))) problems.push_back("point " + str(ch, "point") + " is not on the angular span of arc " + str(ch, "arc"));
            } else if (kind == "closed_curve") {
                const Ctx::Spline s = ctx.bspline(str(ch, "bspline"));
                const auto [u0, u1] = bsplineDomain(*s.spec);
                const auto A = bsplineEval(*s.spec, s.poles, u0, 2), B = bsplineEval(*s.spec, s.poles, u1, 2);
                for (std::size_t d = 0; d <= 2; ++d) {
                    const double diff = len(sub(A[d], B[d]));
                    if (diff > 1e-6 * std::max(1.0, len(A[d]))) problems.push_back("periodic spline " + str(ch, "bspline") + " is not closed at derivative " + std::to_string(d) + " (diff " + number(diff) + ")");
                }
            } else if (kind != "max_jump") {
                problems.push_back("unknown check kind '" + kind + "' in the case file");
            }
        } catch (const std::exception& err) {
            problems.push_back("check '" + kind + "' could not be evaluated: " + err.what());
        }
    }
}

const Json* member(const Json& j, const char* key) { return j.is_object() && j.contains(key) ? &j[key] : nullptr; }

std::vector<std::string> statusOk(const Json* a, const Json* b) {
    for (const Json* j : {a, b})
        if (j && j->contains("status_ok")) return (*j)["status_ok"].get<std::vector<std::string>>();
    return {"Success"};
}

void checkSteps(const Json& caseDef, const CaseResult& result, const Tolerances& tol, std::vector<std::string>& problems) {
    const Json& steps = caseDef.at("steps");
    const Json& exp = caseDef.at("expect");
    if (result.steps.size() != steps.size() + 1) {
        problems.push_back("result has " + std::to_string(result.steps.size()) + " steps, the case needs " + std::to_string(steps.size() + 1));
        return;
    }
    std::vector<std::optional<Geometry>> prev(result.steps.size());
    for (std::size_t k = 0; k <= steps.size(); ++k) {
        const std::string label = "step " + std::to_string(k) + ": ";
        const StepResult& r = result.steps[k];
        const Json empty = Json::object();
        const Json* stepDef = k > 0 ? &steps[k - 1] : nullptr;
        const Json* se = stepDef && stepDef->contains("expect") ? &(*stepDef)["expect"] : (k == 0 && exp.contains("step0") ? &exp["step0"] : &empty);
        const EffectiveState state = effectiveState(caseDef, k);
        std::vector<std::string> local;
        const bool solvedExpected = se->value("solved", true);
        const bool geometryValid = !r.refused;
        const bool geometryOk = geometryValid && checkGeometry(caseDef, r, state, tol, !solvedExpected, "", local);
        const auto okList = statusOk(se, &exp);
        if (!solvedExpected) {
            if (r.status == "Success") local.push_back("status 'Success' but this step has no solution");
        } else if (std::find(okList.begin(), okList.end(), r.status) == okList.end()) {
            local.push_back("status '" + r.status + "' (engine: " + r.engineStatus + ") not in [" + joined(okList) + "]");
        }
        const Json* wantDof = se->contains("dof") ? &(*se)["dof"] : (k == 0 && exp.contains("step0") && exp["step0"].contains("dof") ? &exp["step0"]["dof"] : member(exp, "dof"));
        if (wantDof && !wantDof->is_null() && solvedExpected) {
            if (!r.hasDof) local.push_back("no dof reported for this step (expected " + wantDof->dump() + ")");
            else if (r.dof != wantDof->get<int>()) local.push_back("dof " + std::to_string(r.dof) + ", expected " + wantDof->dump());
        }
        const std::array<std::pair<const char*, const std::vector<std::string>*>, 3> sets{{{"conflicting", &r.conflicting}, {"redundant", &r.redundant}, {"partially_redundant", &r.partiallyRedundant}}};
        for (const auto& [name, actual] : sets)
            if (se->contains(name) || !actual->empty()) {
                const std::string m = checkSet(name, *actual, member(*se, name));
                if (!m.empty()) local.push_back(m);
            }
        if (geometryOk && solvedExpected) {
            const Ctx ctx(caseDef, r.geometry);
            if (se->contains("points"))
                for (const auto& [pid, xy] : (*se)["points"].items()) {
                    const Vec p = ctx.P(pid);
                    const double d = std::hypot(p[0] - xy[0].get<double>(), p[1] - xy[1].get<double>());
                    const double t = se->value("tol", tol.length);
                    if (d > t) local.push_back("point " + pid + " is at (" + number(p[0]) + "," + number(p[1]) + ") but should be at (" + number(xy[0].get<double>()) + "," + number(xy[1].get<double>()) + ") (off by " + number(d) + ", tolerance " + number(t) + ")");
                }
            Json extra = Json::array();
            if (caseDef.contains("step_checks"))
                for (const Json& c : caseDef["step_checks"]) extra.push_back(c);
            if (se->contains("checks"))
                for (const Json& c : (*se)["checks"]) extra.push_back(c);
            runExtraChecks(extra, caseDef, ctx, tol, local);
            if (k > 0 && prev[k - 1] && caseDef.contains("step_checks"))
                for (const Json& ch : caseDef["step_checks"]) {
                    if (str(ch, "kind") != "max_jump") continue;
                    const Ctx before(caseDef, *prev[k - 1]);
                    for (const Json& pid : ch.at("points")) {
                        const Vec a = before.P(pid.get<std::string>()), b = ctx.P(pid.get<std::string>());
                        const double d = std::hypot(a[0] - b[0], a[1] - b[1]);
                        if (d > ch.at("max").get<double>()) local.push_back("point " + pid.get<std::string>() + " jumped " + number(d) + " between step " + std::to_string(k - 1) + " and " + std::to_string(k) + " (limit " + number(ch.at("max").get<double>()) + "): flip or mirror");
                    }
                }
        }
        if (geometryOk) prev[k] = r.geometry;
        for (const std::string& m : local) problems.push_back(label + m);
    }
}

} // namespace

double measureDimension(const Json& caseDef, const Geometry& geometry, const Json& constraint) {
    const Ctx ctx(caseDef, geometry);
    return measure(ctx, constraint);
}

std::vector<std::string> checkCase(const Json& caseDef, const CaseResult& result, const Tolerances& base, std::vector<std::string>& warnings) {
    std::vector<std::string> problems;
    Tolerances tol = base;
    if (caseDef.contains("tol")) {
        tol.length = caseDef["tol"].value("length", tol.length);
        tol.angle = caseDef["tol"].value("angle", tol.angle);
        tol.curvature = caseDef["tol"].value("curvature", tol.curvature);
    }
    const Json& exp = caseDef.at("expect");
    Problems pr{problems, warnings, {}};
    if (exp.contains("soft"))
        for (const Json& s : exp["soft"]) pr.soft.insert(s.get<std::string>());

    if (caseDef.contains("steps") && !caseDef["steps"].empty()) {
        checkSteps(caseDef, result, tol, problems);
        return problems;
    }
    if (result.steps.size() != 1) {
        problems.push_back("no result");
        return problems;
    }
    const StepResult& r = result.steps[0];
    const bool solvedExpected = exp.value("solved", true);
    const auto okList = statusOk(&exp, nullptr);
    if (solvedExpected) {
        if (std::find(okList.begin(), okList.end(), r.status) == okList.end()) pr.note("status", "status '" + r.status + "' (engine: " + r.engineStatus + ") not in [" + joined(okList) + "]");
    } else if (r.status == "Success") {
        problems.push_back("status 'Success' although the case has no solution (conflict expected)");
    }
    const std::array<std::pair<const char*, const std::vector<std::string>*>, 3> sets{{{"conflicting", &r.conflicting}, {"redundant", &r.redundant}, {"partially_redundant", &r.partiallyRedundant}}};
    for (const auto& [name, actual] : sets) {
        const std::string m = checkSet(name, *actual, member(exp, name));
        if (!m.empty()) pr.note(name, m);
    }
    std::set<std::string> nondriving;
    for (const Json& c : caseDef.at("constraints"))
        if (!c.value("driving", true)) nondriving.insert(str(c, "id"));
    for (const auto& [name, actual] : sets)
        for (const std::string& id : *actual)
            if (nondriving.count(id)) problems.push_back("non-driving constraint " + id + " is reported as " + name);
    if (exp.contains("dof") && !exp["dof"].is_null()) {
        if (!r.hasDof) pr.note("dof", "no dof reported (expected " + exp["dof"].dump() + ")");
        else if (r.dof != exp["dof"].get<int>()) pr.note("dof", "dof " + std::to_string(r.dof) + ", expected " + exp["dof"].dump());
    }
    if (solvedExpected && !r.refused) {
        const EffectiveState state = effectiveState(caseDef, 0);
        if (checkGeometry(caseDef, r, state, tol, false, "", problems)) {
            const Ctx ctx(caseDef, r.geometry);
            if (exp.contains("checks")) runExtraChecks(exp["checks"], caseDef, ctx, tol, problems);
            if (exp.contains("driven"))
                for (const auto& [id, v] : exp["driven"].items()) {
                    const auto it = r.driven.find(id);
                    bool angular = false;
                    for (const Json& c : caseDef.at("constraints"))
                        if (str(c, "id") == id) angular = isAngular(str(c, "type"));
                    const double t = angular ? tol.angle : tol.length;
                    const double want = v.get<double>();
                    if (it == r.driven.end() || std::abs(angular ? wrapPi(it->second - want) : it->second - want) > t)
                        problems.push_back("driven value of " + id + " is " + (it == r.driven.end() ? std::string("missing") : number(it->second)) + ", expected " + number(want));
                }
        }
    }
    return problems;
}

} // namespace hc::regression
