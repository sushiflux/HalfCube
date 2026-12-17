#include "sketch/sketch_steps.hpp"

#include "sketch/sketch_check.hpp"
#include "sketch/sketch_groups.hpp"
#include "sketch/sketch_solver.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <map>
#include <numbers>
#include <string>
#include <utility>

namespace hc::sketch::detail {

namespace {

// A dimension that is off by less than this (mm or rad) has not changed.
constexpr double kUnchanged = 1e-9;
// Two lines that bend by less than this (sine of the angle) have no side they bend to.
constexpr double kStraight = 1e-3;

using Vec = std::array<double, 2>;

double cross(const Vec& a, const Vec& b) { return a[0] * b[1] - a[1] * b[0]; }
double dot(const Vec& a, const Vec& b) { return a[0] * b[0] + a[1] * b[1]; }

std::optional<Vec> placeOf(const Sketch& s, const std::string& id) {
    if (id == kOrigin) return Vec{0.0, 0.0};
    const Point* p = s.point(id);
    return p ? std::optional<Vec>(Vec{p->x, p->y}) : std::nullopt;
}

struct Ray {
    Vec at, along;  // along: a unit vector
};

// A line with its direction; nothing for a line without length.
std::optional<Ray> rayOf(const Sketch& s, const std::string& id) {
    if (id == kAxisU) return Ray{{0.0, 0.0}, {1.0, 0.0}};
    if (id == kAxisV) return Ray{{0.0, 0.0}, {0.0, 1.0}};
    const Line* l = s.line(id);
    if (!l) return std::nullopt;
    const std::optional<Vec> a = placeOf(s, l->p1), b = placeOf(s, l->p2);
    if (!a || !b) return std::nullopt;
    const double dx = (*b)[0] - (*a)[0], dy = (*b)[1] - (*a)[1], length = std::hypot(dx, dy);
    if (!(length > kUnchanged)) return std::nullopt;
    return Ray{*a, {dx / length, dy / length}};
}

bool isAngle(ConstraintType t) { return t == ConstraintType::LineAngle || t == ConstraintType::LineLineAngle; }

// The side of the line the constraint measures from that its first reference lies on: the signed distance. Nothing for other constraints.
std::optional<double> sideOf(const Sketch& s, const Constraint& c) {
    std::optional<Vec> p;
    if (c.type == ConstraintType::DistancePointLine && c.refs.size() == 2) {
        p = placeOf(s, c.refs[0]);
    } else if (c.type == ConstraintType::DistanceLineLine && c.refs.size() == 2) {
        if (const std::optional<Ray> first = rayOf(s, c.refs[0])) p = first->at;
    }
    if (!p) return std::nullopt;
    const std::optional<Ray> line = rayOf(s, c.refs[1]);
    if (!line) return std::nullopt;
    return cross(line->along, Vec{(*p)[0] - line->at[0], (*p)[1] - line->at[1]});
}

// The distance the copies of an offset dimension have, measured at its first pair; nothing when that pair has none. Whether the other
// pairs have it too is for the caller to check (unsatisfiedBy).
std::optional<double> offsetDistance(const Sketch& s, const Constraint& c) {
    if (c.refs.size() < 2) return std::nullopt;
    const std::string &source = c.refs[0], &copy = c.refs[1];
    if (const std::optional<Ray> k = rayOf(s, copy)) {
        const std::optional<Ray> q = rayOf(s, source);
        if (!q) return std::nullopt;
        return std::abs(cross(q->along, Vec{k->at[0] - q->at[0], k->at[1] - q->at[1]}));
    }
    const auto radius = [&s](const std::string& id) -> std::optional<double> {
        if (const Circle* round = s.circle(id)) return round->radius;
        const Arc* a = s.arc(id);
        if (!a) return std::nullopt;
        const std::optional<Vec> m = placeOf(s, a->center), p = placeOf(s, a->start);
        return m && p ? std::optional<double>(std::hypot((*p)[0] - (*m)[0], (*p)[1] - (*m)[1])) : std::nullopt;
    };
    const std::optional<double> rk = radius(copy), rq = radius(source);
    if (!rk || !rq) return std::nullopt;
    return std::abs(*rk - *rq);
}

} // namespace

double DimensionWay::longest() const {
    double most = 0.0;
    for (const Change& c : changes) most = std::max(most, std::abs(c.to - c.from));
    return most;
}

Sketch DimensionWay::placed(Sketch at, const Sketch& asked, double t) const {
    for (const Change& c : changes) at.constraints[c.constraint].value = t >= 1.0 ? asked.constraints[c.constraint].value : c.from + (c.to - c.from) * t;
    return at;
}

std::optional<DimensionWay> dimensionWay(const Sketch& sketch) {
    DimensionWay way;
    Sketch held = sketch;
    for (std::size_t i = 0; i < sketch.constraints.size(); ++i) {
        const Constraint& c = sketch.constraints[i];
        if (!c.driving || !hasValue(c.type)) continue;
        // An offset keeps the distance of several curves at once: the one its first pair has, when every other pair has it too.
        const std::optional<double> measured = c.type == ConstraintType::Offset ? offsetDistance(sketch, c) : measure(sketch, c);
        if (!measured || !std::isfinite(*measured)) return std::nullopt;
        const double from = *measured;
        // An angle goes the short way round.
        const double change = isAngle(c.type) ? std::remainder(c.value - from, 2.0 * std::numbers::pi) : c.value - from;
        if (!(std::abs(change) > kUnchanged)) continue;
        way.changes.push_back({i, from, from + change});
        held.constraints[i].value = from;
    }
    if (way.changes.empty() || unsatisfiedBy(held)) return std::nullopt;
    return way;
}

bool turnedOver(const Sketch& before, const Sketch& after) {
    std::map<std::string, std::vector<std::pair<const Line*, double>>> ends;  // point -> its lines, +1 for a line that starts there, -1 for one that ends
    for (const Line& l : before.lines) {
        const std::optional<Ray> was = rayOf(before, l.id), is = rayOf(after, l.id);
        if (!was || !is) continue;
        if (!l.fixed && dot(was->along, is->along) < 0.0) return true;
        ends[l.p1].push_back({&l, 1.0});
        ends[l.p2].push_back({&l, -1.0});
    }
    for (const auto& [point, lines] : ends)
        for (std::size_t i = 1; i < lines.size(); ++i) {
            const Line &a = *lines[i - 1].first, &b = *lines[i].first;
            if (a.fixed && b.fixed) continue;
            const double was = cross(rayOf(before, a.id)->along, rayOf(before, b.id)->along), is = cross(rayOf(after, a.id)->along, rayOf(after, b.id)->along);
            if (std::abs(was) > kStraight && std::abs(is) > kStraight && (was > 0.0) != (is > 0.0)) return true;
        }
    for (const Constraint& c : before.constraints) {
        if (!c.driving) continue;
        const std::optional<double> was = sideOf(before, c), is = sideOf(after, c);
        if (was && is && std::abs(*was) > kUnchanged && std::abs(*is) > kUnchanged && (*was > 0.0) != (*is > 0.0)) return true;
    }
    return false;
}

Sketch movedAlong(const Sketch& sketch, const DimensionWay& way, double part) {
    std::map<std::size_t, double> changed;  // constraint -> how much its value changes on the whole way
    for (const DimensionWay::Change& c : way.changes) changed.emplace(c.constraint, c.to - c.from);
    const auto fixed = [&sketch](const std::string& id) {
        if (isReserved(id)) return true;
        const Point* p = sketch.point(id);
        const Line* l = sketch.line(id);
        return (p && p->fixed) || (l && l->fixed);
    };
    // Per group the move (x, y) and the growth that its dimensions ask for, by least squares. The growth is taken in mm at the distance
    // `size` from the middle of the group, so the three unknowns weigh the same.
    struct Group {
        Vec middle{0.0, 0.0};
        double size = 0.0;
        std::size_t points = 0;
        bool held = false;  // a fix constraint holds a part of it
        std::array<std::array<double, 4>, 3> rows{};  // the normal equations, the right side last

        void add(const std::array<double, 3>& factors, double by) {
            for (std::size_t i = 0; i < 3; ++i) {
                for (std::size_t j = 0; j < 3; ++j) rows[i][j] += factors[i] * factors[j];
                rows[i][3] += factors[i] * by;
            }
        }
        std::array<double, 3> solved() const {
            std::array<std::array<double, 4>, 3> m = rows;
            const double trace = m[0][0] + m[1][1] + m[2][2];
            if (held || !(trace > 0.0)) return {0.0, 0.0, 0.0};
            // What no dimension asks for stays 0: a trace of a pull towards 0 in every unknown keeps the equations solvable.
            for (std::size_t i = 0; i < 3; ++i) m[i][i] += 1e-9 * trace;
            for (std::size_t i = 0; i < 3; ++i)
                for (std::size_t k = 0; k < 3; ++k) {
                    if (k == i) continue;
                    const double f = m[k][i] / m[i][i];
                    for (std::size_t j = i; j < 4; ++j) m[k][j] -= f * m[i][j];
                }
            return {m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]};
        }
    };
    ElementGroups elements = connectedElements(sketch);
    std::map<std::string, Group> groups;
    for (const Point& p : sketch.points) {
        if (p.fixed) continue;
        Group& g = groups[elements.find(p.id)];
        g.middle[0] += p.x;
        g.middle[1] += p.y;
        ++g.points;
    }
    for (auto& [id, g] : groups)
        for (double& v : g.middle) v /= static_cast<double>(g.points);
    for (const Point& p : sketch.points) {
        if (p.fixed) continue;
        Group& g = groups.at(elements.find(p.id));
        g.size = std::max(g.size, std::hypot(p.x - g.middle[0], p.y - g.middle[1]));
    }
    for (std::size_t i = 0; i < sketch.constraints.size(); ++i) {
        const Constraint& c = sketch.constraints[i];
        if (!c.driving || c.refs.empty()) continue;
        const bool two = c.refs.size() == 2;
        const bool firstFixed = fixed(c.refs[0]), secondFixed = two && fixed(c.refs[1]);
        if (firstFixed && (!two || secondFixed)) continue;
        const auto group = groups.find(elements.find(c.refs[firstFixed ? 1 : 0]));
        if (group == groups.end()) continue;
        Group& g = group->second;
        if (c.type == ConstraintType::Fix) {
            g.held = true;
            continue;
        }
        const auto it = changed.find(i);
        const double by = it == changed.end() ? 0.0 : it->second;
        if (!firstFixed && !secondFixed) {
            // A size of the group itself grows with it.
            if (hasValue(c.type) && !isAngle(c.type) && g.size > kUnchanged) g.add({0.0, 0.0, (c.value - by) / g.size}, by);
            continue;
        }
        // A distance from fixed geometry: the moving end goes along `along` by as much as the distance grows.
        const auto pull = [&](const Vec& along, const std::string& id) {
            std::optional<Vec> at = placeOf(sketch, id);
            if (const std::optional<Ray> line = rayOf(sketch, id)) at = line->at;
            if (at) g.add({along[0], along[1], g.size > kUnchanged ? dot(along, {(*at)[0] - g.middle[0], (*at)[1] - g.middle[1]}) / g.size : 0.0}, by);
        };
        const std::string& moving = c.refs[firstFixed ? 1 : 0];
        const double away = firstFixed ? 1.0 : -1.0;  // DistanceX and DistanceY run from the first reference to the second
        switch (c.type) {
        case ConstraintType::DistanceX: pull({away, 0.0}, moving); break;
        case ConstraintType::DistanceY: pull({0.0, away}, moving); break;
        case ConstraintType::DistancePointLine:
        case ConstraintType::DistanceLineLine: {
            const std::optional<double> side = sideOf(sketch, c);  // of the first reference, left of the line above 0
            const std::optional<Ray> line = rayOf(sketch, c.refs[1]);
            if (!side || !line || std::abs(*side) <= kUnchanged) break;
            const double sign = (*side > 0.0 ? 1.0 : -1.0) * (firstFixed ? -1.0 : 1.0);
            pull({-line->along[1] * sign, line->along[0] * sign}, moving);
            break;
        }
        case ConstraintType::Coincident:
            pull({1.0, 0.0}, moving);
            pull({0.0, 1.0}, moving);
            break;
        default: break;  // only a start is wanted: the solve from it meets every constraint
        }
    }
    std::map<std::string, std::array<double, 3>> moves;
    for (const auto& [id, g] : groups) moves.emplace(id, g.solved());
    const auto growth = [&](const std::string& id) {  // the factor of the sizes of the group an element belongs to
        const std::string root = elements.find(id);
        const auto it = moves.find(root);
        return it == moves.end() || !(groups.at(root).size > kUnchanged) ? 1.0 : 1.0 + part * it->second[2] / groups.at(root).size;
    };
    Sketch out = sketch;
    for (Point& p : out.points) {
        if (p.fixed) continue;
        const std::string root = elements.find(p.id);
        const std::array<double, 3>& move = moves.at(root);
        const Vec& middle = groups.at(root).middle;
        const double factor = growth(p.id);
        p.x = middle[0] + factor * (p.x - middle[0]) + part * move[0];
        p.y = middle[1] + factor * (p.y - middle[1]) + part * move[1];
    }
    for (Circle& c : out.circles)
        if (!c.fixed) c.radius *= growth(c.id);
    for (Arc& a : out.arcs)
        if (!a.fixed) a.radius *= growth(a.id);
    return out;
}

Sketch carriedOn(const Sketch& before, const Sketch& last, double factor) {
    Sketch out = last;
    for (std::size_t i = 0; i < out.points.size(); ++i) {
        Point& p = out.points[i];
        if (p.fixed) continue;
        p.x += factor * (last.points[i].x - before.points[i].x);
        p.y += factor * (last.points[i].y - before.points[i].y);
    }
    // A radius never shrinks to nothing on the way: the next solve starts from at least half of it.
    for (std::size_t i = 0; i < out.circles.size(); ++i)
        if (!out.circles[i].fixed) out.circles[i].radius = std::max(0.5 * last.circles[i].radius, last.circles[i].radius + factor * (last.circles[i].radius - before.circles[i].radius));
    for (Arc& a : out.arcs) {
        if (a.fixed) continue;
        const std::optional<Vec> c = placeOf(out, a.center), p = placeOf(out, a.start);
        if (c && p) a.radius = std::hypot((*p)[0] - (*c)[0], (*p)[1] - (*c)[1]);
    }
    return out;
}

} // namespace hc::sketch::detail
