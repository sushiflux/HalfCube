// Mirrors and patterns: the plan of their equations (sketch_relations.hpp) and their mapping onto planegcs.
#include "sketch/sketch_relations.hpp"

#include "sketch/sketch_system.hpp"

#include "generated/protocol.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <numbers>
#include <optional>
#include <set>

namespace hc::sketch {

namespace {

// A full turn of a circular pattern spreads its copies over the whole circle; a smaller angle runs from the first to the last.
bool fullTurn(double angle) { return std::abs(angle - 2.0 * std::numbers::pi) < 1e-9; }

bool sameValue(double a, double b) { return std::abs(a - b) <= 1e-9 * std::max(1.0, std::max(std::abs(a), std::abs(b))); }

// One relation group while planning: the elements it maps and its equations (indices into the plan).
struct Group {
    std::vector<std::string> sources;
    std::vector<std::string> copies;
    std::vector<std::size_t> equations;
};

// The points that carry an element (for a spline the points that determine it).
std::vector<std::string> elementPoints(const Sketch& s, const std::string& id) {
    if (s.point(id)) return {id};
    if (const Line* l = s.line(id)) return {l->p1, l->p2};
    if (const Circle* c = s.circle(id)) return {c->center};
    if (const Arc* a = s.arc(id)) return {a->center, a->start, a->end};
    if (const Ellipse* e = s.ellipse(id)) return {e->center, e->majorEnd, e->minorEnd};
    if (const EllipseArc* e = s.ellipseArc(id)) return {e->center, e->majorEnd, e->minorEnd, e->start, e->end};
    if (const Spline* sp = s.spline(id)) return determiningSplinePoints(*sp);
    if (const Conic* k = s.conic(id)) return {k->start, k->apex, k->end};
    if (const Text* t = s.text(id)) return {t->anchor, t->direction};
    return {};
}

// A gradient row over the copy coordinates of one group: (variable, factor).
using GradientRow = std::vector<std::pair<std::size_t, double>>;

// Selection threshold: a row whose part independent of the rows kept before is shorter than this (rows normalised to 1) is
// dependent. Groups whose connected coordinates exceed kMaxSelected are left as planned (no selection; planegcs then sees any
// redundancy, as without the selection).
constexpr double kIndependent = 1e-6;
constexpr std::size_t kMaxSelected = 600;

// The words for one equation's owner, for a refusal: Constraint "k5" (symmetricCurves) or Pattern "m2".
std::string ownerWords(const Sketch& s, const RelationEquation& e) {
    return e.pattern ? "Pattern \"" + ownerId(s, e) + "\"" : "Constraint \"" + ownerId(s, e) + "\" (symmetricCurves)";
}

// Refuses a group that makes one copy (a point, or a circle, arc, ellipse or text for its radius, minor radius or turn) the
// image of two different sources. Its rows on the copy would be kept once: the rank test below takes the second pair for a
// repetition and drops it, although it says something new (that both sources have one image, i.e. lie on top of each other),
// so the solver would never see it. The app never makes such a group; a document written by hand can.
void refuseDoublePairs(const Sketch& s, const Group& group, const std::vector<RelationEquation>& equations) {
    std::map<std::string, const RelationEquation*> sourceOf;
    for (std::size_t index : group.equations) {
        const RelationEquation& e = equations[index];
        const bool point = e.kind == RelationKind::MirrorPair || e.kind == RelationKind::PatternPair;
        const bool curve = e.kind == RelationKind::EqualRadius || e.kind == RelationKind::EqualMinor || e.kind == RelationKind::TextTurn;
        if (!point && !curve) continue;
        const auto [it, added] = sourceOf.try_emplace((point ? "point " : "curve ") + e.b, &e);
        if (added || it->second->a == e.a) continue;
        const RelationEquation& first = *it->second;
        const std::string what = ownerWords(s, first) + (ownerId(s, first) == ownerId(s, e) ? "" : " and " + ownerWords(s, e));
        const std::string place = e.pattern ? "in one instance" : "about the same line \"" + e.axis + "\"";
        std::vector<std::string> refs{ownerId(s, first)};
        if (ownerId(s, e) != refs.front()) refs.push_back(ownerId(s, e));
        refs.insert(refs.end(), {e.b, first.a, e.a});
        // Before the throw: the refs are moved into the exception, and the order in which arguments are built is unspecified.
        const char* verb = refs.size() == 4 ? " makes" : " make";
        throw SketchUnsupported(what + verb + " \"" + e.b + "\" the copy of two different " + (point ? "points" : "elements") +
                                    ", \"" + first.a + "\" and \"" + e.a + "\", " + place + "; a copy has exactly one source there. Remove one of them.",
                                std::move(refs));
    }
}

void selectRows(const Sketch& s, const Group& group, std::vector<RelationEquation>& equations) {
    refuseDoublePairs(s, group, equations);
    std::set<std::string> sourcePoints;
    for (const std::string& id : group.sources)
        for (const std::string& p : elementPoints(s, id)) sourcePoints.insert(p);
    // The coordinates of the copies (x at an even index, y after it) and the radii of copy circles.
    std::map<std::string, std::size_t> point, radius;
    std::size_t count = 0;
    const auto addPoint = [&](const std::string& id) {
        if (sourcePoints.count(id) || isReserved(id) || !s.point(id) || point.count(id)) return;
        point[id] = count;
        count += 2;
    };
    for (const std::string& id : group.copies) {
        for (const std::string& p : elementPoints(s, id)) addPoint(p);
        if (s.circle(id)) radius[id] = count++;
    }
    const auto at = [&](const std::string& id) {
        const Point* p = s.point(id);
        return std::array<double, 2>{p ? p->x : 0.0, p ? p->y : 0.0};
    };
    // Adds factor * (gx, gy) on the coordinates of a point when they are copy coordinates.
    const auto onPoint = [&](GradientRow& row, const std::string& id, double gx, double gy) {
        const auto it = point.find(id);
        if (it == point.end()) return;
        row.emplace_back(it->second, gx);
        row.emplace_back(it->second + 1, gy);
    };
    // The gradient of "point p lies on the ellipse of centre c, major axis end m and minor axis end n" over the copy coordinates:
    // f = ((p - c).(m - c) / |m - c|^2)^2 + ((p - c).(n - c) / |n - c|^2)^2 - 1, by central differences (only its direction matters).
    const auto onEllipseRow = [&](const std::string& center, const std::string& majorEnd, const std::string& minorEnd, const std::string& p) {
        const std::array<std::string, 4> ids{center, majorEnd, minorEnd, p};
        std::array<double, 8> v{};
        for (std::size_t k = 0; k < 4; ++k) {
            const auto xy = at(ids[k]);
            v[2 * k] = xy[0];
            v[2 * k + 1] = xy[1];
        }
        const auto f = [](const std::array<double, 8>& q) {
            const double px = q[6] - q[0], py = q[7] - q[1];
            const double mx = q[2] - q[0], my = q[3] - q[1], nx = q[4] - q[0], ny = q[5] - q[1];
            const double mm = mx * mx + my * my, nn = nx * nx + ny * ny;
            if (mm == 0.0 || nn == 0.0) return 0.0;
            const double u = (px * mx + py * my) / mm, w = (px * nx + py * ny) / nn;
            return u * u + w * w - 1.0;
        };
        double scale = 1.0;
        for (double x : v) scale = std::max(scale, std::abs(x));
        const double h = 1e-6 * scale;
        GradientRow row;
        for (std::size_t k = 0; k < 8; ++k) {
            std::array<double, 8> plus = v, minus = v;
            plus[k] += h;
            minus[k] -= h;
            const double g = (f(plus) - f(minus)) / (2.0 * h);
            if (g == 0.0) continue;
            const auto it = point.find(ids[k / 2]);
            if (it != point.end()) row.emplace_back(it->second + (k % 2), g);
        }
        return row;
    };
    // The copy curves' own equations, eliminated down to their points: an arc's ends at the same distance from its centre, an
    // ellipse's minor axis end at right angles to the major axis, an ellipse arc's too and its two ends on its ellipse, a text's
    // direction point at its advance from the anchor.
    std::vector<GradientRow> internal;
    const auto ellipseAxes = [&](GradientRow& row, const std::string& center, const std::string& majorEnd, const std::string& minorEnd) {
        const auto c = at(center), m = at(majorEnd), n = at(minorEnd);
        onPoint(row, minorEnd, m[0] - c[0], m[1] - c[1]);
        onPoint(row, majorEnd, n[0] - c[0], n[1] - c[1]);
        onPoint(row, center, 2.0 * c[0] - m[0] - n[0], 2.0 * c[1] - m[1] - n[1]);
    };
    for (const std::string& id : group.copies) {
        if (const EllipseArc* e = s.ellipseArc(id)) {
            GradientRow axes;
            ellipseAxes(axes, e->center, e->majorEnd, e->minorEnd);
            if (!axes.empty()) internal.push_back(std::move(axes));
            for (const std::string* end : {&e->start, &e->end}) {
                GradientRow row = onEllipseRow(e->center, e->majorEnd, e->minorEnd, *end);
                if (!row.empty()) internal.push_back(std::move(row));
            }
            continue;
        }
        GradientRow row;
        if (const Arc* a = s.arc(id)) {
            const auto c = at(a->center), p = at(a->start), q = at(a->end);
            onPoint(row, a->start, 2.0 * (p[0] - c[0]), 2.0 * (p[1] - c[1]));
            onPoint(row, a->end, -2.0 * (q[0] - c[0]), -2.0 * (q[1] - c[1]));
            onPoint(row, a->center, 2.0 * (q[0] - p[0]), 2.0 * (q[1] - p[1]));
        } else if (const Ellipse* e = s.ellipse(id)) {
            ellipseAxes(row, e->center, e->majorEnd, e->minorEnd);
        } else if (const Text* t = s.text(id)) {
            const auto an = at(t->anchor), d = at(t->direction);
            const double len = std::hypot(d[0] - an[0], d[1] - an[1]);
            if (len > 0.0) {
                onPoint(row, t->direction, (d[0] - an[0]) / len, (d[1] - an[1]) / len);
                onPoint(row, t->anchor, -(d[0] - an[0]) / len, -(d[1] - an[1]) / len);
            }
        }
        if (!row.empty()) internal.push_back(std::move(row));
    }
    // The candidate rows of each equation (one or two), over the copy coordinates.
    const auto candidates = [&](const RelationEquation& e) {
        std::vector<GradientRow> rows;
        switch (e.kind) {
        case RelationKind::MirrorPair: {
            double tx = 1.0, ty = 0.0;
            if (e.axis == kAxisV) tx = 0.0, ty = 1.0;
            else if (const Line* l = s.line(e.axis)) {
                const auto a = at(l->p1), b = at(l->p2);
                const double len = std::hypot(b[0] - a[0], b[1] - a[1]);
                if (len > 0.0) tx = (b[0] - a[0]) / len, ty = (b[1] - a[1]) / len;
            }
            GradientRow along, across;
            onPoint(along, e.b, tx, ty);
            onPoint(across, e.b, -ty, tx);
            rows = {along, across};
            break;
        }
        case RelationKind::PatternPair: {
            GradientRow x, y;
            onPoint(x, e.b, 1.0, 0.0);
            onPoint(y, e.b, 0.0, 1.0);
            rows = {x, y};
            break;
        }
        case RelationKind::EqualRadius: {
            GradientRow row;
            if (const auto it = radius.find(e.b); it != radius.end()) row.emplace_back(it->second, 1.0);
            else if (const Arc* a = s.arc(e.b)) {
                const auto c = at(a->center), p = at(a->start);
                const double len = std::hypot(p[0] - c[0], p[1] - c[1]);
                if (len > 0.0) {
                    onPoint(row, a->start, (p[0] - c[0]) / len, (p[1] - c[1]) / len);
                    onPoint(row, a->center, -(p[0] - c[0]) / len, -(p[1] - c[1]) / len);
                }
            }
            rows = {row};
            break;
        }
        case RelationKind::EqualMinor: {
            GradientRow row;
            const Ellipse* whole = s.ellipse(e.b);
            const EllipseArc* piece = s.ellipseArc(e.b);
            if (whole || piece) {
                const std::string& centerId = whole ? whole->center : piece->center;
                const std::string& minorId = whole ? whole->minorEnd : piece->minorEnd;
                const auto c = at(centerId), n = at(minorId);
                const double len = std::hypot(n[0] - c[0], n[1] - c[1]);
                if (len > 0.0) {
                    onPoint(row, minorId, (n[0] - c[0]) / len, (n[1] - c[1]) / len);
                    onPoint(row, centerId, -(n[0] - c[0]) / len, -(n[1] - c[1]) / len);
                }
            }
            rows = {row};
            break;
        }
        case RelationKind::TextTurn: {
            GradientRow row;
            if (const Text* t = s.text(e.b)) {
                const auto a = at(t->anchor), d = at(t->direction);
                const double w0 = d[0] - a[0], w1 = d[1] - a[1], len2 = w0 * w0 + w1 * w1;
                if (len2 > 0.0) {
                    onPoint(row, t->direction, -w1 / len2, w0 / len2);
                    onPoint(row, t->anchor, w1 / len2, -w0 / len2);
                }
            }
            rows = {row};
            break;
        }
        case RelationKind::OnAxis:
        case RelationKind::AtCentre: break;
        }
        return rows;
    };

    // Coordinates joined by any row form one component; the rank test runs per component.
    std::vector<std::size_t> parent(count);
    for (std::size_t i = 0; i < count; ++i) parent[i] = i;
    const auto find = [&](std::size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    const auto join = [&](const GradientRow& row) {
        for (const auto& [v, f] : row) parent[find(v)] = find(row.front().first);
    };
    for (std::size_t i = 0; i + 1 < count; i += 2) parent[find(i + 1)] = find(i);  // x and y of a point (radii pair with themselves)
    for (const GradientRow& row : internal) join(row);
    std::vector<std::vector<GradientRow>> rowsOf(equations.size());
    for (std::size_t index : group.equations) {
        rowsOf[index] = candidates(equations[index]);
        for (const GradientRow& row : rowsOf[index])
            if (!row.empty()) join(row);
    }
    std::map<std::size_t, std::vector<std::size_t>> members;  // component root -> its coordinates
    for (std::size_t i = 0; i < count; ++i) members[find(i)].push_back(i);

    // Gram-Schmidt per component: an orthonormal basis of the rows kept so far, in the component's own coordinates.
    struct Basis {
        std::map<std::size_t, std::size_t> local;
        std::vector<std::vector<double>> vectors;
        bool skip = false;
    };
    std::map<std::size_t, Basis> bases;
    for (const auto& [root, coords] : members) {
        Basis& b = bases[root];
        b.skip = coords.size() > kMaxSelected;
        for (std::size_t k = 0; k < coords.size(); ++k) b.local[coords[k]] = k;
    }
    // The part of a row independent of the basis (normalised row), or an empty vector for a row without copy coordinates.
    const auto independent = [&](const GradientRow& row, Basis*& basis) {
        basis = nullptr;
        if (row.empty()) return std::vector<double>{};
        basis = &bases.at(find(row.front().first));
        std::vector<double> v(basis->local.size(), 0.0);
        for (const auto& [var, f] : row) v[basis->local.at(var)] += f;
        double norm = 0.0;
        for (double x : v) norm += x * x;
        norm = std::sqrt(norm);
        if (norm == 0.0) return std::vector<double>(v.size(), 0.0);
        for (double& x : v) x /= norm;
        for (const std::vector<double>& u : basis->vectors) {
            double d = 0.0;
            for (std::size_t k = 0; k < v.size(); ++k) d += u[k] * v[k];
            for (std::size_t k = 0; k < v.size(); ++k) v[k] -= d * u[k];
        }
        return v;
    };
    const auto lengthOf = [](const std::vector<double>& v) {
        double n = 0.0;
        for (double x : v) n += x * x;
        return std::sqrt(n);
    };
    const auto keep = [&](std::vector<double> v, Basis& basis) {
        const double n = lengthOf(v);
        for (double& x : v) x /= n;
        basis.vectors.push_back(std::move(v));
    };
    for (const GradientRow& row : internal) {
        Basis* basis = nullptr;
        std::vector<double> v = independent(row, basis);
        if (basis && !basis->skip && lengthOf(v) > kIndependent) keep(std::move(v), *basis);
    }
    for (std::size_t index : group.equations) {
        RelationEquation& e = equations[index];
        const std::vector<GradientRow>& rows = rowsOf[index];
        if (rows.empty()) continue;  // OnAxis, AtCentre: always kept
        // The larger independent part first, so a point pair keeps its better conditioned row when only one is needed.
        std::vector<std::pair<std::size_t, double>> order;
        std::vector<Basis*> owners(rows.size(), nullptr);
        std::vector<std::vector<double>> parts(rows.size());
        for (std::size_t r = 0; r < rows.size(); ++r) {
            parts[r] = independent(rows[r], owners[r]);
            order.emplace_back(r, owners[r] ? lengthOf(parts[r]) : 1.0);
        }
        std::stable_sort(order.begin(), order.end(), [](const auto& x, const auto& y) { return x.second > y.second; });
        unsigned kept = 0;
        for (const auto& entry : order) {
            const std::size_t r = entry.first;
            Basis* basis = owners[r];
            if (!basis || basis->skip) {
                kept |= 1u << r;
                continue;
            }
            std::vector<double> v = independent(rows[r], basis);
            if (lengthOf(v) > kIndependent) {
                keep(std::move(v), *basis);
                kept |= 1u << r;
            }
        }
        e.rows = kept;
    }
}

class Planner {
public:
    explicit Planner(const Sketch& s) : s_(s) {}

    void mirror(std::size_t index) {
        const Constraint& c = s_.constraints[index];
        if (c.refs.size() != 3)
            throw SketchError("Constraint \"" + c.id + "\" (" + nameOf(c.type) + ") needs 3 references, got " + std::to_string(c.refs.size()) + ".");
        if (!s_.isLine(c.refs[2]))
            throw SketchError("Constraint \"" + c.id + "\" (symmetricCurves) mirrors about a line; reference 3 is \"" + c.refs[2] + "\".");
        if (c.refs[0] == c.refs[2] || c.refs[1] == c.refs[2])
            throw SketchUnsupported("Constraint \"" + c.id + "\" (symmetricCurves) mirrors the line \"" + c.refs[2] + "\" about itself.", {c.id, c.refs[2]});
        if (c.refs[0] == c.refs[1])
            throw SketchUnsupported("Constraint \"" + c.id + "\" (symmetricCurves) names \"" + c.refs[0] + "\" as source and copy.", {c.id, c.refs[0]});
        Context ctx;
        ctx.pattern = false;
        ctx.owner = index;
        ctx.group = "m|" + c.refs[2];
        ctx.axis = c.refs[2];
        ctx.what = "Constraint \"" + c.id + "\" (symmetricCurves)";
        ctx.ownerId = c.id;
        ctx.groupIndex = groupOf(ctx.group);
        groups_[ctx.groupIndex].sources.push_back(c.refs[0]);
        groups_[ctx.groupIndex].copies.push_back(c.refs[1]);
        pair(c.refs[0], c.refs[1], ctx);
    }

    void pattern(std::size_t index) {
        const Pattern& p = s_.patterns[index];
        for (std::size_t n = 0; n < p.instances.size(); ++n) {
            const PatternInstance& inst = p.instances[n];
            if (inst.suppressed) continue;
            if (inst.copies.size() != p.sources.size())
                throw SketchError("Pattern \"" + p.id + "\": instance " + std::to_string(n) + " has " + std::to_string(inst.copies.size()) + " copies for " +
                                  std::to_string(p.sources.size()) + " sources.");
            const PatternMotion motion = patternMotion(p, inst);
            Context ctx;
            ctx.pattern = true;
            ctx.owner = index;
            ctx.group = "p|" + std::to_string(index) + "|" + std::to_string(n);
            ctx.circular = p.kind == PatternKind::Circular;
            ctx.dx = motion.dx;
            ctx.dy = motion.dy;
            ctx.angle = motion.angle;
            ctx.center = p.center;
            ctx.what = "Pattern \"" + p.id + "\"";
            ctx.ownerId = p.id;
            ctx.groupIndex = groupOf(ctx.group);
            Group& group = groups_[ctx.groupIndex];
            group.sources.insert(group.sources.end(), p.sources.begin(), p.sources.end());
            group.copies.insert(group.copies.end(), inst.copies.begin(), inst.copies.end());
            for (std::size_t k = 0; k < p.sources.size(); ++k) pair(p.sources[k], inst.copies[k], ctx);
        }
    }

    // Row selection (sketch_relations.hpp): per group, the rows that are independent of the copy curves' own equations and of
    // the rows kept before them.
    void select() {
        for (const Group& g : groups_) selectRows(s_, g, plan.equations);
    }

    RelationPlan plan;

private:
    struct Context {
        bool pattern = false;
        std::size_t owner = 0;
        std::size_t groupIndex = 0;
        std::string group;  // one mirror axis, or one instance of one pattern
        std::string axis;
        bool circular = false;
        double dx = 0.0, dy = 0.0, angle = 0.0;
        std::string center;
        std::string what;
        std::string ownerId;  // the constraint or pattern
    };

    RelationEquation make(RelationKind kind, const std::string& a, const std::string& b, const Context& ctx) const {
        RelationEquation e;
        e.kind = kind;
        e.pattern = ctx.pattern;
        e.owner = ctx.owner;
        e.a = a;
        e.b = b;
        e.axis = ctx.axis;
        e.circular = ctx.circular;
        e.dx = ctx.dx;
        e.dy = ctx.dy;
        e.angle = ctx.angle;
        e.center = ctx.center;
        e.group = ctx.groupIndex;
        return e;
    }

    std::size_t groupOf(const std::string& key) {
        const auto [it, inserted] = groupIndex_.emplace(key, groups_.size());
        if (inserted) groups_.emplace_back();
        return it->second;
    }

    void add(const std::string& key, RelationEquation e) {
        if (!seen_.insert(key).second) return;
        groups_[e.group].equations.push_back(plan.equations.size());
        plan.equations.push_back(std::move(e));
    }

    // A pair of points: source a, copy b.
    void points(const std::string& a, const std::string& b, const Context& ctx) {
        if (!ctx.pattern) {
            if (a == b) add(ctx.group + "|on|" + a, make(RelationKind::OnAxis, a, a, ctx));
            else add(ctx.group + "|" + std::min(a, b) + "|" + std::max(a, b), make(RelationKind::MirrorPair, a, b, ctx));
            return;
        }
        if (a == b) {
            if (!ctx.circular) {
                if (std::abs(ctx.dx) < 1e-12 && std::abs(ctx.dy) < 1e-12) return;
                throw SketchUnsupported(ctx.what + " moves the point \"" + a + "\" onto itself; a copy needs points of its own.", {ctx.ownerId, a});
            }
            if (a == ctx.center) return;  // the centre is its own image
            add(ctx.group + "|at|" + a, make(RelationKind::AtCentre, a, a, ctx));
            return;
        }
        add(ctx.group + "|" + a + "|" + b, make(RelationKind::PatternPair, a, b, ctx));
    }

    void curveEquation(RelationKind kind, const std::string& a, const std::string& b, const Context& ctx) {
        add(ctx.group + "|" + nameOf(kind) + "|" + a + "|" + b, make(kind, a, b, ctx));
    }

    [[noreturn]] void differ(const std::string& a, const std::string& b, const Context& ctx, const std::string& why) const {
        throw SketchUnsupported(ctx.what + " makes \"" + b + "\" the copy of \"" + a + "\", " + why, {ctx.ownerId, a, b});
    }

    void pair(const std::string& a, const std::string& b, const Context& ctx) {
        if (s_.point(a) && s_.point(b)) {
            points(a, b, ctx);
        } else if (const Line* la = s_.line(a)) {
            const Line* lb = s_.line(b);
            if (!lb) differ(a, b, ctx, "which is no line.");
            points(la->p1, lb->p1, ctx);
            points(la->p2, lb->p2, ctx);
        } else if (const Circle* ca = s_.circle(a)) {
            const Circle* cb = s_.circle(b);
            if (!cb) differ(a, b, ctx, "which is no circle.");
            points(ca->center, cb->center, ctx);
            curveEquation(RelationKind::EqualRadius, a, b, ctx);
        } else if (const Arc* aa = s_.arc(a)) {
            const Arc* ab = s_.arc(b);
            if (!ab) differ(a, b, ctx, "which is no arc.");
            // A mirror turns the direction of the arc around: the copy runs counter-clockwise from the image of the source's end.
            points(aa->start, ctx.pattern ? ab->start : ab->end, ctx);
            points(aa->end, ctx.pattern ? ab->end : ab->start, ctx);
            points(aa->center, ab->center, ctx);
            curveEquation(RelationKind::EqualRadius, a, b, ctx);
        } else if (const Ellipse* ea = s_.ellipse(a)) {
            const Ellipse* eb = s_.ellipse(b);
            if (!eb) differ(a, b, ctx, "which is no ellipse.");
            points(ea->center, eb->center, ctx);
            points(ea->majorEnd, eb->majorEnd, ctx);
            curveEquation(RelationKind::EqualMinor, a, b, ctx);
        } else if (const EllipseArc* xa = s_.ellipseArc(a)) {
            const EllipseArc* xb = s_.ellipseArc(b);
            if (!xb) differ(a, b, ctx, "which is no ellipse arc.");
            // As an ellipse, then the ends like those of an arc (a mirror turns the direction around). The minor radius before the
            // ends, so the row selection keeps it and one row per end (each end lies on the ellipse already).
            points(xa->center, xb->center, ctx);
            points(xa->majorEnd, xb->majorEnd, ctx);
            curveEquation(RelationKind::EqualMinor, a, b, ctx);
            points(xa->start, ctx.pattern ? xb->start : xb->end, ctx);
            points(xa->end, ctx.pattern ? xb->end : xb->start, ctx);
        } else if (const Spline* sa = s_.spline(a)) {
            const Spline* sb = s_.spline(b);
            if (!sb) differ(a, b, ctx, "which is no spline.");
            congruent(*sa, *sb, ctx);
            const std::vector<std::string> pa = determiningSplinePoints(*sa), pb = determiningSplinePoints(*sb);
            for (std::size_t i = 0; i < pa.size(); ++i) points(pa[i], pb[i], ctx);
        } else if (const Conic* ka = s_.conic(a)) {
            const Conic* kb = s_.conic(b);
            if (!kb) differ(a, b, ctx, "which is no conic.");
            if (!sameValue(ka->rho, kb->rho)) differ(a, b, ctx, "but its rho differs; a copy has the rho of its source.");
            points(ka->start, kb->start, ctx);
            points(ka->apex, kb->apex, ctx);
            points(ka->end, kb->end, ctx);
        } else if (const Text* ta = s_.text(a)) {
            const Text* tb = s_.text(b);
            if (!tb) differ(a, b, ctx, "which is no text.");
            if (!ctx.pattern) throw SketchUnsupported(ctx.what + " mirrors the text \"" + a + "\"; a text is never mirrored.", {ctx.ownerId, a, b});
            if (!sameValue(ta->advance, tb->advance)) differ(a, b, ctx, "but its advance differs; a copy has the advance of its source.");
            points(ta->anchor, tb->anchor, ctx);
            curveEquation(RelationKind::TextTurn, a, b, ctx);
        } else {
            throw SketchError(ctx.what + " names \"" + a + "\", which is no point, curve or text of the sketch.");
        }
    }

    void congruent(const Spline& a, const Spline& b, const Context& ctx) const {
        if (a.degree != b.degree || a.poles.size() != b.poles.size() || a.mults != b.mults || a.periodic != b.periodic || a.fit.size() != b.fit.size() ||
            a.freeStart != b.freeStart || a.freeEnd != b.freeEnd || a.knots.size() != b.knots.size())
            differ(a.id, b.id, ctx, "but it is built differently (degree, poles, multiplicities, fit points or free ends); a copy is built like its source.");
        for (std::size_t i = 0; i < a.knots.size(); ++i)
            if (!sameValue(a.knots[i], b.knots[i])) differ(a.id, b.id, ctx, "but its knots differ; a copy has the knots of its source.");
    }

    const Sketch& s_;
    std::set<std::string> seen_;
    std::map<std::string, std::size_t> groupIndex_;
    std::vector<Group> groups_;
};

} // namespace

const char* nameOf(RelationKind k) {
    switch (k) {
    case RelationKind::MirrorPair: return "mirrorPair";
    case RelationKind::OnAxis: return "onAxis";
    case RelationKind::PatternPair: return "patternPair";
    case RelationKind::AtCentre: return "atCentre";
    case RelationKind::EqualRadius: return "equalRadius";
    case RelationKind::EqualMinor: return "equalMinor";
    case RelationKind::TextTurn: return "textTurn";
    }
    return "relation";
}

PatternMotion patternMotion(const Pattern& p, const PatternInstance& instance) {
    PatternMotion m;
    const double i = instance.index.empty() ? 0.0 : static_cast<double>(instance.index[0]);
    if (p.kind == PatternKind::Rectangular) {
        const double j = instance.index.size() > 1 ? static_cast<double>(instance.index[1]) : 0.0;
        m.dx = i * p.spacing1 * std::cos(p.direction1) + j * p.spacing2 * std::cos(p.direction2);
        m.dy = i * p.spacing1 * std::sin(p.direction1) + j * p.spacing2 * std::sin(p.direction2);
    } else {
        const double steps = fullTurn(p.angle) ? static_cast<double>(p.count1) : static_cast<double>(std::max<std::int64_t>(1, p.count1 - 1));
        m.angle = i * p.angle / steps;
    }
    return m;
}

std::vector<std::string> determiningSplinePoints(const Spline& sp) {
    if (!sp.isFit()) return sp.poles;
    std::vector<SplineFit> fit = sp.fit;
    std::sort(fit.begin(), fit.end(), [](const SplineFit& x, const SplineFit& y) { return x.knot < y.knot; });
    std::vector<std::string> out;
    for (const SplineFit& f : fit)
        if (std::find(out.begin(), out.end(), f.point) == out.end()) out.push_back(f.point);
    if (!sp.periodic && sp.poles.size() >= 3) {
        if (sp.freeStart) out.push_back(sp.poles[1]);
        if (sp.freeEnd) out.push_back(sp.poles[sp.poles.size() - 2]);
    }
    return out;
}

RelationPlan planRelations(const Sketch& s) {
    Planner planner(s);
    for (std::size_t i = 0; i < s.constraints.size(); ++i)
        if (s.constraints[i].type == ConstraintType::SymmetricCurves && s.constraints[i].driving) planner.mirror(i);
    for (std::size_t i = 0; i < s.patterns.size(); ++i) planner.pattern(i);
    planner.select();
    return std::move(planner.plan);
}

const std::string& ownerId(const Sketch& s, const RelationEquation& e) { return e.pattern ? s.patterns[e.owner].id : s.constraints[e.owner].id; }

namespace {

// Every point an element uses, each once, without the fixed references.
std::vector<std::string> pointsUsed(const Sketch& s, const std::string& id) {
    std::vector<std::string> pts;
    if (s.point(id)) pts = {id};
    else if (const Line* l = s.line(id)) pts = {l->p1, l->p2};
    else if (const Circle* c = s.circle(id)) pts = {c->center};
    else if (const Arc* a = s.arc(id)) pts = {a->center, a->start, a->end};
    else if (const Ellipse* e = s.ellipse(id)) pts = {e->center, e->majorEnd, e->minorEnd};
    else if (const EllipseArc* x = s.ellipseArc(id)) pts = {x->center, x->majorEnd, x->minorEnd, x->start, x->end};
    else if (const Spline* sp = s.spline(id)) {
        pts = sp->poles;
        for (const SplineFit& f : sp->fit) pts.push_back(f.point);
    } else if (const Conic* k = s.conic(id)) pts = {k->start, k->apex, k->end};
    else if (const Text* t = s.text(id)) pts = {t->anchor, t->direction};
    pts.erase(std::remove_if(pts.begin(), pts.end(), [](const std::string& p) { return isReserved(p); }), pts.end());
    return pts;
}

// The unknowns of an element besides its points (protocol constants copiedValues*).
std::size_t ownValues(const Sketch& s, const std::string& id) {
    if (s.point(id)) return 0;  // its two coordinates are counted as a point
    if (s.line(id)) return protocol::kCopiedValuesLine;
    if (s.circle(id)) return protocol::kCopiedValuesCircle;
    if (s.arc(id)) return protocol::kCopiedValuesArc;
    if (s.ellipse(id)) return protocol::kCopiedValuesEllipse;
    if (s.ellipseArc(id)) return protocol::kCopiedValuesEllipseArc;
    if (s.spline(id)) return protocol::kCopiedValuesSpline;
    if (s.conic(id)) return protocol::kCopiedValuesConic;
    if (s.text(id)) return protocol::kCopiedValuesText;
    return 0;
}

std::size_t presentPlaces(const Pattern& p) {
    return static_cast<std::size_t>(std::count_if(p.instances.begin(), p.instances.end(), [](const PatternInstance& i) { return !i.suppressed; }));
}

} // namespace

std::size_t copiedValuesPerPlace(const Sketch& s, const Pattern& p) {
    std::set<std::string> points;
    std::size_t own = 0;
    for (const std::string& id : p.sources) {
        for (std::string& pt : pointsUsed(s, id)) points.insert(std::move(pt));
        own += ownValues(s, id);
    }
    return protocol::kCopiedValuesPoint * points.size() + own;
}

std::size_t copiedValues(const Sketch& s) {
    std::size_t total = 0;
    for (const Pattern& p : s.patterns) total += copiedValuesPerPlace(s, p) * presentPlaces(p);
    return total;
}

std::optional<PatternValuesOverrun> patternValuesOverrun(const Sketch& s) {
    std::vector<std::size_t> values;
    std::size_t total = 0;
    for (const Pattern& p : s.patterns) {
        values.push_back(copiedValuesPerPlace(s, p) * presentPlaces(p));
        total += values.back();
    }
    if (total <= protocol::kMaxPatternCopiedValues) return std::nullopt;
    PatternValuesOverrun o;
    o.total = total;
    std::size_t running = 0;
    for (std::size_t i = 0; i < values.size(); ++i) {
        running += values[i];
        if (running > protocol::kMaxPatternCopiedValues) {
            o.pattern = i;
            break;
        }
    }
    o.perPlace = copiedValuesPerPlace(s, s.patterns[o.pattern]);
    const std::size_t others = total - values[o.pattern];
    const std::size_t room = others < protocol::kMaxPatternCopiedValues ? protocol::kMaxPatternCopiedValues - others : 0;
    const std::size_t copies = o.perPlace > 0 ? room / o.perPlace : room;
    o.maxPlaces = std::min<std::size_t>(copies + 1, protocol::kMaxPatternInstances);
    return o;
}

// ------------------------------------------------------------------------------------------------ copies placed after the solve

namespace {

// Elements by id (Sketch's lookups walk the lists; a sketch with hundreds of copies needs them by the thousand).
template <typename T>
std::map<std::string, T*> byId(std::vector<T>& list) {
    std::map<std::string, T*> m;
    for (T& e : list) m.emplace(e.id, &e);
    return m;
}

template <typename T>
T* lookup(const std::map<std::string, T*>& m, const std::string& id) {
    const auto it = m.find(id);
    return it == m.end() ? nullptr : it->second;
}

struct ElementIndex {
    explicit ElementIndex(const Sketch& sketch) {
        Sketch& s = const_cast<Sketch&>(sketch);  // only read through the const accessors below
        points = byId(s.points);
        lines = byId(s.lines);
        circles = byId(s.circles);
        arcs = byId(s.arcs);
        ellipses = byId(s.ellipses);
        ellipseArcs = byId(s.ellipseArcs);
        splines = byId(s.splines);
        conics = byId(s.conics);
        texts = byId(s.texts);
    }
    const Point* point(const std::string& id) const { return lookup(points, id); }
    const Line* line(const std::string& id) const { return lookup(lines, id); }
    const Circle* circle(const std::string& id) const { return lookup(circles, id); }
    const Arc* arc(const std::string& id) const { return lookup(arcs, id); }
    const Ellipse* ellipse(const std::string& id) const { return lookup(ellipses, id); }
    const EllipseArc* ellipseArc(const std::string& id) const { return lookup(ellipseArcs, id); }
    const Spline* spline(const std::string& id) const { return lookup(splines, id); }
    const Conic* conic(const std::string& id) const { return lookup(conics, id); }
    const Text* text(const std::string& id) const { return lookup(texts, id); }

    std::map<std::string, Point*> points;
    std::map<std::string, Line*> lines;
    std::map<std::string, Circle*> circles;
    std::map<std::string, Arc*> arcs;
    std::map<std::string, Ellipse*> ellipses;
    std::map<std::string, EllipseArc*> ellipseArcs;
    std::map<std::string, Spline*> splines;
    std::map<std::string, Conic*> conics;
    std::map<std::string, Text*> texts;
};

// Collects the pairs of one place; false when a copy is not built like its source or a copy point would follow two source points.
class PairCollector {
public:
    explicit PairCollector(const ElementIndex& s) : s_(s) {}

    bool element(const std::string& a, const std::string& b) {
        if (s_.point(a)) return s_.point(b) && point(a, b);
        if (const Line* la = s_.line(a)) {
            const Line* lb = s_.line(b);
            return lb && point(la->p1, lb->p1) && point(la->p2, lb->p2);
        }
        if (const Circle* ca = s_.circle(a)) {
            const Circle* cb = s_.circle(b);
            if (!cb || !point(ca->center, cb->center)) return false;
            out.rounds.emplace_back(a, b);
            return true;
        }
        if (const Arc* aa = s_.arc(a)) {
            const Arc* ab = s_.arc(b);
            if (!ab || !point(aa->start, ab->start) || !point(aa->end, ab->end) || !point(aa->center, ab->center)) return false;
            out.rounds.emplace_back(a, b);
            out.curves.emplace_back(a, b);
            return true;
        }
        if (const Ellipse* ea = s_.ellipse(a)) {
            const Ellipse* eb = s_.ellipse(b);
            if (!eb || !point(ea->center, eb->center) || !point(ea->majorEnd, eb->majorEnd) || !point(ea->minorEnd, eb->minorEnd)) return false;
            out.curves.emplace_back(a, b);
            return true;
        }
        if (const EllipseArc* xa = s_.ellipseArc(a)) {
            const EllipseArc* xb = s_.ellipseArc(b);
            if (!xb || !point(xa->center, xb->center) || !point(xa->majorEnd, xb->majorEnd) || !point(xa->minorEnd, xb->minorEnd) ||
                !point(xa->start, xb->start) || !point(xa->end, xb->end))
                return false;
            out.curves.emplace_back(a, b);
            return true;
        }
        if (const Spline* sa = s_.spline(a)) {
            const Spline* sb = s_.spline(b);
            if (!sb || sa->degree != sb->degree || sa->poles.size() != sb->poles.size() || sa->mults != sb->mults || sa->periodic != sb->periodic ||
                sa->fit.size() != sb->fit.size() || sa->freeStart != sb->freeStart || sa->freeEnd != sb->freeEnd || sa->knots.size() != sb->knots.size())
                return false;
            for (std::size_t i = 0; i < sa->knots.size(); ++i)
                if (!sameValue(sa->knots[i], sb->knots[i])) return false;
            for (std::size_t i = 0; i < sa->poles.size(); ++i)
                if (!point(sa->poles[i], sb->poles[i])) return false;
            for (std::size_t i = 0; i < sa->fit.size(); ++i)
                if (sa->fit[i].knot != sb->fit[i].knot || !point(sa->fit[i].point, sb->fit[i].point)) return false;
            return true;
        }
        if (const Conic* ka = s_.conic(a)) {
            const Conic* kb = s_.conic(b);
            return kb && sameValue(ka->rho, kb->rho) && point(ka->start, kb->start) && point(ka->apex, kb->apex) && point(ka->end, kb->end);
        }
        if (const Text* ta = s_.text(a)) {
            const Text* tb = s_.text(b);
            return tb && sameValue(ta->advance, tb->advance) && point(ta->anchor, tb->anchor) && point(ta->direction, tb->direction);
        }
        return false;
    }

    CopyPairs out;

private:
    // A copy point follows exactly one source point; a point that is its own image (or a reserved one) is no copy point of its own.
    bool point(const std::string& a, const std::string& b) {
        if (a == b || isReserved(a) || isReserved(b) || !s_.point(a) || !s_.point(b)) return false;
        const auto [it, added] = sourceOf_.emplace(b, a);
        if (!added) return it->second == a;
        out.points.emplace_back(a, b);
        return true;
    }

    const ElementIndex& s_;
    std::map<std::string, std::string> sourceOf_;
};

std::optional<CopyPairs> pairsOf(const ElementIndex& index, const Pattern& pattern, const PatternInstance& instance) {
    if (instance.suppressed || instance.copies.size() != pattern.sources.size()) return std::nullopt;
    PairCollector collect(index);
    for (std::size_t k = 0; k < pattern.sources.size(); ++k)
        if (!collect.element(pattern.sources[k], instance.copies[k])) return std::nullopt;
    return std::move(collect.out);
}

} // namespace

std::optional<CopyPairs> copyPairs(const Sketch& s, const Pattern& pattern, const PatternInstance& instance) {
    return pairsOf(ElementIndex(s), pattern, instance);
}

std::optional<DetachedCopies> detachCopies(const Sketch& s, const std::set<std::string>& pinned) {
    if (s.patterns.empty()) return std::nullopt;
    // Everything that holds an element or point from outside its own place: constraints and dimensions (any), sources and centres of
    // patterns, the caller's pins; and an element that is the copy in more than one place.
    std::set<std::string> held(pinned.begin(), pinned.end());
    for (const Constraint& c : s.constraints) held.insert(c.refs.begin(), c.refs.end());
    std::map<std::string, int> copyCount;
    for (const Pattern& p : s.patterns) {
        held.insert(p.sources.begin(), p.sources.end());
        // The points of a source are held too: a copy point that is also a source point is no point of its own.
        for (const std::string& id : p.sources)
            for (std::string& pt : pointsUsed(s, id)) held.insert(std::move(pt));
        if (p.kind == PatternKind::Circular) held.insert(p.center);
        for (const PatternInstance& inst : p.instances)
            for (const std::string& id : inst.copies) ++copyCount[id];
    }
    for (const auto& [id, n] : copyCount)
        if (n > 1) held.insert(id);
    // The elements that use each point.
    std::map<std::string, std::vector<const std::string*>> users;
    const auto use = [&](const std::string& element, std::initializer_list<const std::string*> pts) {
        for (const std::string* pt : pts) users[*pt].push_back(&element);
    };
    for (const Line& l : s.lines) use(l.id, {&l.p1, &l.p2});
    for (const Circle& c : s.circles) use(c.id, {&c.center});
    for (const Arc& a : s.arcs) use(a.id, {&a.center, &a.start, &a.end});
    for (const Ellipse& e : s.ellipses) use(e.id, {&e.center, &e.majorEnd, &e.minorEnd});
    for (const EllipseArc& e : s.ellipseArcs) use(e.id, {&e.center, &e.majorEnd, &e.minorEnd, &e.start, &e.end});
    for (const Spline& sp : s.splines) {
        for (const std::string& pt : sp.poles) users[pt].push_back(&sp.id);
        for (const SplineFit& f : sp.fit) users[f.point].push_back(&sp.id);
    }
    for (const Conic& k : s.conics) use(k.id, {&k.start, &k.apex, &k.end});
    for (const Text& t : s.texts) use(t.id, {&t.anchor, &t.direction});

    const ElementIndex index(s);
    DetachedCopies d;
    std::set<std::string> removed;  // copy elements and copy points of the detached places
    for (std::size_t pi = 0; pi < s.patterns.size(); ++pi) {
        const Pattern& p = s.patterns[pi];
        for (std::size_t ii = 0; ii < p.instances.size(); ++ii) {
            const PatternInstance& inst = p.instances[ii];
            if (inst.suppressed) continue;
            std::optional<CopyPairs> pairs = pairsOf(index, p, inst);
            if (!pairs) continue;
            const std::set<std::string> own(inst.copies.begin(), inst.copies.end());
            const auto fixedElement = [&](const std::string& id) {
                if (const Point* q = index.point(id)) return q->fixed;
                if (const Line* l = index.line(id)) return l->fixed;
                if (const Circle* c = index.circle(id)) return c->fixed;
                if (const Arc* a = index.arc(id)) return a->fixed;
                if (const Ellipse* e = index.ellipse(id)) return e->fixed;
                if (const EllipseArc* e = index.ellipseArc(id)) return e->fixed;
                if (const Spline* sp = index.spline(id)) return sp->fixed;
                return false;
            };
            bool free = std::none_of(inst.copies.begin(), inst.copies.end(), [&](const std::string& id) { return held.count(id) > 0 || fixedElement(id); });
            for (std::size_t k = 0; free && k < pairs->points.size(); ++k) {
                const std::string& b = pairs->points[k].second;
                if (held.count(b) || index.point(b)->fixed) free = false;
                else if (const auto it = users.find(b); it != users.end())
                    free = std::all_of(it->second.begin(), it->second.end(), [&](const std::string* e) { return own.count(*e) > 0; });
            }
            if (!free) continue;
            removed.insert(inst.copies.begin(), inst.copies.end());
            for (const auto& pr : pairs->points) removed.insert(pr.second);
            d.places.push_back({pi, ii, std::move(*pairs)});
        }
    }
    if (d.places.empty()) return std::nullopt;

    // The reduced sketch: the same lists without what the detached places own, their instances suppressed.
    Sketch& r = d.reduced;
    r = s;
    const auto drop = [&removed](auto& list) {
        list.erase(std::remove_if(list.begin(), list.end(), [&removed](const auto& e) { return removed.count(e.id) > 0; }), list.end());
    };
    drop(r.points);
    drop(r.lines);
    drop(r.circles);
    drop(r.arcs);
    drop(r.ellipses);
    drop(r.ellipseArcs);
    drop(r.splines);
    drop(r.conics);
    drop(r.texts);
    for (const DetachedPlace& place : d.places) {
        PatternInstance& inst = r.patterns[place.pattern].instances[place.instance];
        inst.suppressed = true;
        inst.copies.clear();
    }
    return d;
}

void placeCopies(const DetachedCopies& d, Sketch& g) {
    const std::map<std::string, Point*> points = byId(g.points);
    const std::map<std::string, Circle*> circles = byId(g.circles);
    const std::map<std::string, Arc*> arcs = byId(g.arcs);
    for (const DetachedPlace& place : d.places) {
        const Pattern& p = g.patterns[place.pattern];
        const PatternMotion motion = patternMotion(p, p.instances[place.instance]);
        double cx = 0.0, cy = 0.0;
        if (p.kind == PatternKind::Circular && p.center != kOrigin) {
            const Point* c = points.at(p.center);
            cx = c->x;
            cy = c->y;
        }
        const double cs = std::cos(motion.angle), sn = std::sin(motion.angle);
        for (const auto& [a, b] : place.pairs.points) {
            const Point* from = points.at(a);
            Point* to = points.at(b);
            if (p.kind == PatternKind::Rectangular) {
                to->x = from->x + motion.dx;
                to->y = from->y + motion.dy;
            } else {
                const double dx = from->x - cx, dy = from->y - cy;
                to->x = cx + cs * dx - sn * dy;
                to->y = cy + sn * dx + cs * dy;
            }
        }
        for (const auto& [a, b] : place.pairs.rounds) {
            if (const Circle* from = lookup(circles, a)) circles.at(b)->radius = from->radius;
            else if (const Arc* fromArc = lookup(arcs, a)) arcs.at(b)->radius = fromArc->radius;
        }
    }
}

// ------------------------------------------------------------------------------------------------ offset dimensions

const char* nameOf(OffsetRowKind k) {
    switch (k) {
    case OffsetRowKind::Parallel: return "parallel";
    case OffsetRowKind::LineDistance: return "lineDistance";
    case OffsetRowKind::Concentric: return "concentric";
    case OffsetRowKind::RadiusDifference: return "radiusDifference";
    case OffsetRowKind::LineNormal: return "lineNormal";
    case OffsetRowKind::ArcNormal: return "arcNormal";
    }
    return "row";
}

namespace {

// One pair of source and copy of an offset dimension, with the end points of both by role (a line p1, p2; an arc start, end).
struct OffsetPair {
    std::string source;
    std::string copy;
    bool lines = false;
    std::vector<std::string> copyEnds;    // empty for a circle
    std::vector<std::string> sourceEnds;  // empty where the source has no ends (an axis, a circle)
};

std::array<double, 2> positionOf(const Sketch& s, const std::string& id) {
    const Point* p = s.point(id);
    return p ? std::array<double, 2>{p->x, p->y} : std::array<double, 2>{0.0, 0.0};
}

// Direction of a line (axes included), not normalised.
std::array<double, 2> directionOf(const Sketch& s, const std::string& id) {
    if (id == kAxisU) return {1.0, 0.0};
    if (id == kAxisV) return {0.0, 1.0};
    const Line* l = s.line(id);
    const auto a = positionOf(s, l->p1), b = positionOf(s, l->p2);
    return {b[0] - a[0], b[1] - a[1]};
}

std::string centreOf(const Sketch& s, const std::string& id) {
    if (const Circle* c = s.circle(id)) return c->center;
    return s.arc(id)->center;
}

double radiusAt(const Sketch& s, const std::string& id) {
    if (const Circle* c = s.circle(id)) return c->radius;
    const Arc* a = s.arc(id);
    const auto m = positionOf(s, a->center), p = positionOf(s, a->start);
    return std::hypot(p[0] - m[0], p[1] - m[1]);
}

// The direction of the source of a pair at its end of the given role (a line its direction, an arc the tangent there).
std::array<double, 2> sourceTangentAt(const Sketch& s, const OffsetPair& pr, std::size_t role) {
    if (pr.lines) return directionOf(s, pr.source);
    const auto m = positionOf(s, centreOf(s, pr.source)), p = positionOf(s, pr.sourceEnds[role]);
    return {m[1] - p[1], p[0] - m[0]};
}

// A smooth joint: the sources of two pairs meet at their ends of the given roles and run on without a kink there (tangent:
// collinear lines, a line and a tangent arc, two tangent arcs, two arcs about one centre). Judged at the current geometry.
bool smoothJoint(const Sketch& s, const OffsetPair& a, std::size_t ra, const OffsetPair& b, std::size_t rb) {
    if (a.sourceEnds.empty() || b.sourceEnds.empty()) return false;
    const auto p = positionOf(s, a.sourceEnds[ra]), q = positionOf(s, b.sourceEnds[rb]);
    const double scale = std::max({1.0, std::abs(p[0]), std::abs(p[1])});
    if (std::hypot(p[0] - q[0], p[1] - q[1]) > 1e-7 * scale) return false;
    const auto u = sourceTangentAt(s, a, ra), v = sourceTangentAt(s, b, rb);
    const double n = std::hypot(u[0], u[1]) * std::hypot(v[0], v[1]);
    if (!(n > 0.0) || std::abs(u[0] * v[1] - u[1] * v[0]) > 1e-7 * n) return false;
    // Parallel is not enough: the two must run on in one direction, not back over each other. Each tangent turned to point out of
    // its curve into the joint (along the curve at its end, against it at its start); running on, the two point against each other.
    const double su = ra == 1 ? 1.0 : -1.0, sv = rb == 1 ? 1.0 : -1.0;
    return su * sv * (u[0] * v[0] + u[1] * v[1]) < 0.0;
}

} // namespace

std::vector<OffsetRow> planOffset(const Sketch& s, const Constraint& c) {
    const std::string what = "Dimension \"" + c.id + "\" (offset)";
    if (c.refs.size() < 2 || c.refs.size() % 2 != 0)
        throw SketchError(what + " needs pairs of source and copy (an even number of references, at least 2), got " + std::to_string(c.refs.size()) + ".");
    const auto round = [&s](const std::string& id) { return s.circle(id) != nullptr || s.arc(id) != nullptr; };
    std::vector<OffsetPair> pairs;
    std::set<std::string> seen;
    for (std::size_t n = 0; n < c.refs.size(); n += 2) {
        OffsetPair pr{c.refs[n], c.refs[n + 1], false, {}, {}};
        for (const std::string* id : {&pr.source, &pr.copy})
            if (!seen.insert(*id).second) throw SketchError(what + " names \"" + *id + "\" a second time; every curve is in one pair at most.");
        if (isReserved(pr.copy)) throw SketchError(what + " has the copy \"" + pr.copy + "\", which is fixed; the copy of an offset is an own curve of the sketch.");
        if (s.isLine(pr.source) && s.line(pr.copy)) {
            pr.lines = true;
            const Line* k = s.line(pr.copy);
            pr.copyEnds = {k->p1, k->p2};
            if (const Line* q = s.line(pr.source)) pr.sourceEnds = {q->p1, q->p2};
        } else if (round(pr.source) && round(pr.copy)) {
            if (const Arc* k = s.arc(pr.copy)) pr.copyEnds = {k->start, k->end};
            if (const Arc* q = s.arc(pr.source)) pr.sourceEnds = {q->start, q->end};
        } else {
            throw SketchError(what + " pairs \"" + pr.source + "\" with \"" + pr.copy + "\"; an offset pairs a line with a line, or two of circle and arc.");
        }
        pairs.push_back(std::move(pr));
    }

    // End points of copies that are joined: the same point, or two points that driving coincident constraints join, directly or
    // through a chain (detail::JoinedPoints, the rule the tangent and curvature joints follow too). The application creates copies
    // that share their joint points; a chain appears when such a joint is later rebuilt through another point.
    detail::JoinedPoints points(s);
    const auto joined = [&points](const std::string& a, const std::string& b) { return points.same(a, b); };

    // Runs of copies that continue each other smoothly (union-find; the root is the first pair of the run). join() tells whether
    // the two were in one run already, so that the joint closes a loop.
    std::vector<std::size_t> parent(pairs.size());
    for (std::size_t i = 0; i < parent.size(); ++i) parent[i] = i;
    const auto find = [&parent](std::size_t i) {
        while (parent[i] != i) i = parent[i] = parent[parent[i]];
        return i;
    };
    const auto join = [&](std::size_t a, std::size_t b) {
        const std::size_t ra = find(a), rb = find(b);
        if (ra < rb) parent[rb] = ra;
        else if (rb < ra) parent[ra] = rb;
        return ra == rb;
    };
    // The normal row through the source end of a pair at a role, for the copy point given; none where the source has no end
    // there, or where the copy end is the source end itself.
    const auto normal = [](const OffsetPair& pr, std::size_t role, const std::string& copyPoint) -> std::optional<OffsetRow> {
        if (pr.sourceEnds.empty() || pr.sourceEnds[role] == copyPoint) return std::nullopt;
        OffsetRow row;
        row.kind = pr.lines ? OffsetRowKind::LineNormal : OffsetRowKind::ArcNormal;
        row.source = pr.source;
        row.copy = pr.copy;
        row.point = copyPoint;
        row.sourcePoint = pr.sourceEnds[role];
        return row;
    };
    std::vector<OffsetRow> normals;
    struct Closing {
        std::size_t normal;  // index into normals
        std::size_t first;   // the earlier pair at the joint
        std::size_t later;   // the later pair at the joint
    };
    std::vector<Closing> closing;  // the smooth joints that close a loop
    for (std::size_t i = 0; i < pairs.size(); ++i)
        for (std::size_t k = 0; k < pairs[i].copyEnds.size(); ++k) {
            const std::string& end = pairs[i].copyEnds[k];
            bool shared = false;
            for (std::size_t j = 0; j < pairs.size(); ++j) {
                if (j == i) continue;
                for (std::size_t l = 0; l < pairs[j].copyEnds.size(); ++l) {
                    if (!joined(end, pairs[j].copyEnds[l])) continue;
                    shared = true;
                    // A smooth joint once (from its earlier pair): the normal of the later copy's source at its matching end.
                    // Without such a normal (the copy end is the source end) the two stay separate runs with their own values.
                    if (j > i && smoothJoint(s, pairs[i], k, pairs[j], l)) {
                        std::optional<OffsetRow> row = normal(pairs[j], l, pairs[j].copyEnds[l]);
                        if (!row) row = normal(pairs[i], k, end);
                        if (!row) continue;
                        if (join(i, j)) closing.push_back({normals.size(), i, j});
                        normals.push_back(std::move(*row));
                    }
                }
            }
            if (!shared)
                if (std::optional<OffsetRow> row = normal(pairs[i], k, end)) normals.push_back(std::move(*row));
        }

    // Which copy of a run keeps the value row, and what a closed loop changes. Why: at a smooth joint the plain rows (a value row
    // per copy, no normal) meet where two copies touch tangentially, a double root that the rank check reads as a free degree of
    // freedom (or a conflict) once the joint is exact, as the app creates copies. With a normal at every smooth joint and one value
    // row per run, every joint point is a crossing of a curve with a normal instead. In a loop the last joint follows from the
    // others, one row too many, taken out where no double root comes back:
    // - a line in the loop keeps the value row and loses its parallel row (both its ends are fixed across the normals);
    // - a loop of arcs only, whose two copies at the closing joint share their centre point: nothing; the arc rules of the two
    //   copies already repeat each other there (both pass through both joints about one centre);
    // - any other loop of arcs only: the later copy at the closing joint puts its centre on that joint's normal (which runs through
    //   the source centres of both arcs) instead of onto its source centre: its circle then runs through its two joint points with
    //   the centre on a line across them. Where its centre is already held by another copy of the dimension, the closing normal goes
    //   instead (one double root left there, about 1e-5 mm as the tangency without a joint, sketch_curves.cpp).
    // Further closing joints of one run (copies branching) lose their normal.
    std::vector<std::size_t> owner(pairs.size());
    for (std::size_t i = 0; i < pairs.size(); ++i) owner[i] = find(i);
    std::set<std::size_t> noParallel, dropped, looped;
    std::map<std::size_t, Closing> centreOnNormal;  // pair -> the closing joint whose normal carries its centre
    for (const Closing& cl : closing) {
        const std::size_t run = find(cl.first);
        if (!looped.insert(run).second) {
            dropped.insert(cl.normal);
            continue;
        }
        std::size_t line = pairs.size();
        for (std::size_t i = 0; i < pairs.size() && line == pairs.size(); ++i)
            if (find(i) == run && pairs[i].lines) line = i;
        if (line < pairs.size()) {
            for (std::size_t i = 0; i < pairs.size(); ++i)
                if (find(i) == run) owner[i] = line;
            noParallel.insert(line);
        } else if (centreOf(s, pairs[cl.first].copy) != centreOf(s, pairs[cl.later].copy)) {
            centreOnNormal.emplace(cl.later, cl);
        }
    }

    std::vector<OffsetRow> rows;
    std::set<std::pair<std::string, std::string>> centres;
    for (std::size_t i = 0; i < pairs.size(); ++i) {
        const OffsetPair& pr = pairs[i];
        const bool first = owner[i] == i;  // the copy of its run that keeps the value row
        OffsetRow row;
        row.source = pr.source;
        row.copy = pr.copy;
        if (pr.lines) {
            row.kind = OffsetRowKind::Parallel;
            if (!noParallel.count(i)) rows.push_back(row);
            if (first) {
                row.kind = OffsetRowKind::LineDistance;
                row.point = s.line(pr.copy)->p1;
                rows.push_back(row);
            }
            continue;
        }
        const std::string sourceCentre = centreOf(s, pr.source), copyCentre = centreOf(s, pr.copy);
        const bool ownCentre = sourceCentre != copyCentre && centres.emplace(sourceCentre, copyCentre).second;
        if (const auto it = centreOnNormal.find(i); it != centreOnNormal.end()) {
            const bool heldElsewhere = !ownCentre || std::any_of(pairs.begin(), pairs.end(), [&](const OffsetPair& o) {
                return &o != &pr && !o.lines && centreOf(s, o.copy) == copyCentre;
            });
            if (heldElsewhere) {
                dropped.insert(it->second.normal);
            } else {
                row.kind = OffsetRowKind::ArcNormal;
                row.point = copyCentre;
                row.sourcePoint = normals[it->second.normal].sourcePoint;
                rows.push_back(row);
                row.point.clear();
                row.sourcePoint.clear();
            }
            if (!heldElsewhere) {
                if (first) {
                    row.kind = OffsetRowKind::RadiusDifference;
                    row.inward = radiusAt(s, pr.copy) < radiusAt(s, pr.source);
                    rows.push_back(row);
                }
                continue;
            }
        }
        if (ownCentre) {
            row.kind = OffsetRowKind::Concentric;
            row.sourcePoint = sourceCentre;
            row.point = copyCentre;
            rows.push_back(row);
        }
        if (first) {
            row.kind = OffsetRowKind::RadiusDifference;
            row.point.clear();
            row.sourcePoint.clear();
            row.inward = radiusAt(s, pr.copy) < radiusAt(s, pr.source);
            rows.push_back(row);
        }
    }
    for (std::size_t n = 0; n < normals.size(); ++n)
        if (!dropped.count(n)) rows.push_back(normals[n]);
    return rows;
}

namespace detail {

std::size_t relationParameters(const Sketch& s, const RelationPlan& plan) {
    std::size_t n = 0;
    for (const Pattern& p : s.patterns)
        if (p.kind == PatternKind::Circular) n += 1 + (p.center == kOrigin ? 2U : 0U);
    for (const RelationEquation& e : plan.equations) {
        // Only the selected rows (sketch_relations.hpp) get their constants.
        if (e.kind == RelationKind::PatternPair && !e.circular) n += (e.rows & 1u) + ((e.rows >> 1) & 1u);
        if (e.kind == RelationKind::TextTurn) n += e.rows & 1u;
    }
    return n;
}

double* PlanegcsModel::radiusOf(const std::string& id) {
    if (auto c = circles_.find(id); c != circles_.end()) return c->second.rad;
    return arcs_.at(id).rad;
}

// q = sum of factor * parameter, with factors that add up to 1, as one ConstraintWeightedLinearCombination whose weights are
// all the constant one. Parameters that occur twice are merged (planegcs takes the gradient of the first occurrence only), and
// q on the right side is moved to the left.
void PlanegcsModel::addLinear(double* q, std::vector<std::pair<double*, double>> terms, double* one, int tag) {
    std::vector<std::pair<double*, double>> merged;
    for (const auto& [p, f] : terms) {
        auto it = std::find_if(merged.begin(), merged.end(), [p = p](const auto& m) { return m.first == p; });
        if (it == merged.end()) merged.emplace_back(p, f);
        else it->second += f;
    }
    if (auto self = std::find_if(merged.begin(), merged.end(), [q](const auto& m) { return m.first == q; }); self != merged.end()) {
        const double rest = 1.0 - self->second;
        merged.erase(self);
        if (std::abs(rest) < 1e-12) return;  // the motion leaves this coordinate where it is
        for (auto& m : merged) m.second /= rest;
    }
    merged.erase(std::remove_if(merged.begin(), merged.end(), [](const auto& m) { return std::abs(m.second) < 1e-15; }), merged.end());
    if (merged.empty()) return;
    std::vector<double*> pvec{q};
    std::vector<double> factors;
    for (const auto& m : merged) {
        pvec.push_back(m.first);
        factors.push_back(m.second);
    }
    for (std::size_t i = 0; i < merged.size(); ++i) pvec.push_back(one);
    auto* c = new GCS::ConstraintWeightedLinearCombination(merged.size(), pvec, factors);
    c->setTag(tag);
    sys().addConstraint(c);
}

void PlanegcsModel::addRelationEquation(const RelationEquation& e, int tag) {
    const bool first = (e.rows & 1u) != 0, second = (e.rows & 2u) != 0;
    switch (e.kind) {
    case RelationKind::MirrorPair: {
        // planegcs' P2PSymmetric about a line is exactly these two rows: along the axis, then the midpoint on it.
        GCS::Point& a = points_.at(e.a);
        GCS::Point& b = points_.at(e.b);
        GCS::Line& axis = lines_.at(e.axis);
        if (first) sys().addConstraintPerpendicular(a, b, axis.p1, axis.p2, tag, true);
        if (second) sys().addConstraintMidpointOnLine(a, b, axis.p1, axis.p2, tag, true);
        return;
    }
    case RelationKind::OnAxis: sys().addConstraintPointOnLine(points_.at(e.a), lines_.at(e.axis), tag, true); return;
    case RelationKind::EqualRadius:
        if (first) sys().addConstraintEqual(radiusOf(e.a), radiusOf(e.b), tag, true);
        return;
    case RelationKind::EqualMinor:
        if (first) sys().addConstraintEqual(radminOf(e.a), radminOf(e.b), tag, true);
        return;
    case RelationKind::TextTurn: {
        if (!first) return;
        const Text* a = sketch_.text(e.a);
        const Text* b = sketch_.text(e.b);
        GCS::Line la, lb;
        la.p1 = points_.at(a->anchor);
        la.p2 = points_.at(a->direction);
        lb.p1 = points_.at(b->anchor);
        lb.p2 = points_.at(b->direction);
        sys().addConstraintL2LAngle(la, lb, constant(e.angle), tag, true);
        return;
    }
    case RelationKind::PatternPair:
    case RelationKind::AtCentre:
        // Mapped in addPatterns, which owns the constants of the pattern.
        throw std::logic_error("sketch solver: a pattern equation outside addPatterns");
    }
}

void PlanegcsModel::addMirror(std::size_t constraintIndex, int tag) {
    const auto it = mirrorEquations_.find(constraintIndex);
    if (it == mirrorEquations_.end()) return;
    for (std::size_t i : it->second) addRelationEquation(plan_.equations[i], tag);
}

void PlanegcsModel::addPatterns() {
    const Sketch& s = sketch_;
    for (std::size_t p = 0; p < s.patterns.size(); ++p) {
        const Pattern& pattern = s.patterns[p];
        select(pattern.id);
        // Conflicts name the pattern: its tag follows the tags of the constraints.
        const int tag = static_cast<int>(s.constraints.size() + 1 + p);
        double* one = nullptr;
        GCS::Point centre;
        if (pattern.kind == PatternKind::Circular) {
            one = constant(1.0);
            if (pattern.center == kOrigin) centre = GCS::Point(constant(0.0 - zero_.x), constant(0.0 - zero_.y));
            else centre = points_.at(pattern.center);
        }
        for (const RelationEquation& e : plan_.equations) {
            if (!e.pattern || e.owner != p) continue;
            switch (e.kind) {
            case RelationKind::PatternPair: {
                GCS::Point& a = points_.at(e.a);
                GCS::Point& b = points_.at(e.b);
                const bool x = (e.rows & 1u) != 0, y = (e.rows & 2u) != 0;
                if (!e.circular) {
                    if (x) sys().addConstraintDifference(a.x, b.x, constant(e.dx), tag, true);
                    if (y) sys().addConstraintDifference(a.y, b.y, constant(e.dy), tag, true);
                } else {
                    // b = R(angle) (a - c) + c, one linear equation per coordinate with constant factors adding up to 1.
                    const double cs = std::cos(e.angle), sn = std::sin(e.angle);
                    if (x) addLinear(b.x, {{a.x, cs}, {a.y, -sn}, {centre.x, 1.0 - cs}, {centre.y, sn}}, one, tag);
                    if (y) addLinear(b.y, {{a.x, sn}, {a.y, cs}, {centre.x, -sn}, {centre.y, 1.0 - cs}}, one, tag);
                }
                break;
            }
            case RelationKind::AtCentre: sys().addConstraintP2PCoincident(points_.at(e.a), centre, tag, true); break;
            case RelationKind::MirrorPair:
            case RelationKind::OnAxis:
            case RelationKind::EqualRadius:
            case RelationKind::EqualMinor:
            case RelationKind::TextTurn: addRelationEquation(e, tag); break;
            }
        }
    }
}

void PlanegcsModel::addOffset(const Constraint& c, int tag) {
    // One value for every row of the dimension (its constant of block entry 9).
    double* value = constant(c.value);
    for (const OffsetRow& row : planOffset(planAt_, c)) {
        switch (row.kind) {
        case OffsetRowKind::Parallel: sys().addConstraintParallel(lines_.at(row.source), lines_.at(row.copy), tag, true); break;
        case OffsetRowKind::LineDistance: sys().addConstraintP2LDistance(points_.at(row.point), lines_.at(row.source), value, tag, true); break;
        case OffsetRowKind::Concentric: sys().addConstraintP2PCoincident(points_.at(row.sourcePoint), points_.at(row.point), tag, true); break;
        case OffsetRowKind::RadiusDifference:
            // planegcs' difference: second - first = value.
            if (row.inward) sys().addConstraintDifference(radiusOf(row.copy), radiusOf(row.source), value, tag, true);
            else sys().addConstraintDifference(radiusOf(row.source), radiusOf(row.copy), value, tag, true);
            break;
        case OffsetRowKind::LineNormal: {
            GCS::Line& source = lines_.at(row.source);
            sys().addConstraintPerpendicular(source.p1, source.p2, points_.at(row.sourcePoint), points_.at(row.point), tag, true);
            break;
        }
        case OffsetRowKind::ArcNormal:
            sys().addConstraintPointOnLine(points_.at(row.point), arcs_.at(row.source).center, points_.at(row.sourcePoint), tag, true);
            break;
        }
    }
}

} // namespace detail

} // namespace hc::sketch
