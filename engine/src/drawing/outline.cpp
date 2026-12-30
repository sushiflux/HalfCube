#include "drawing/outline.hpp"

#include <algorithm>
#include <cmath>
#include <cstddef>

namespace hc::drawing {

namespace {

using Point = protocol::DrawingViewPoint;

// An outline has to enclose more than this, in square mm of the model.
constexpr double kLeastArea = 1e-6;

// On which side of the line from a to b the point c lies: above 0 to the left, below 0 to the right, 0 on it.
double sideOf(const Point& a, const Point& b, const Point& c) { return (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u); }

// Whether c, which lies on the line through a and b, lies between them.
bool between(const Point& a, const Point& b, const Point& c) {
    return std::min(a.u, b.u) <= c.u && c.u <= std::max(a.u, b.u) && std::min(a.v, b.v) <= c.v && c.v <= std::max(a.v, b.v);
}

// Whether the line from a to b and the one from c to d have a point in common, an end included.
bool linesMeet(const Point& a, const Point& b, const Point& c, const Point& d) {
    const double c1 = sideOf(a, b, c), d1 = sideOf(a, b, d), a2 = sideOf(c, d, a), b2 = sideOf(c, d, b);
    if (((c1 > 0.0 && d1 < 0.0) || (c1 < 0.0 && d1 > 0.0)) && ((a2 > 0.0 && b2 < 0.0) || (a2 < 0.0 && b2 > 0.0))) return true;
    return (c1 == 0.0 && between(a, b, c)) || (d1 == 0.0 && between(a, b, d)) || (a2 == 0.0 && between(c, d, a)) ||
           (b2 == 0.0 && between(c, d, b));
}

// Even-odd, for a point that lies on no line of the outline.
bool inside(const std::vector<Point>& outline, const Point& p) {
    bool in = false;
    for (std::size_t i = 0; i < outline.size(); ++i) {
        const Point &a = outline[i], &b = outline[(i + 1) % outline.size()];
        if ((a.v > p.v) != (b.v > p.v) && p.u < a.u + (p.v - a.v) / (b.v - a.v) * (b.u - a.u)) in = !in;
    }
    return in;
}

} // namespace

OutlineIssue outlineIssue(const std::vector<Point>& points) {
    const std::size_t n = points.size();
    const auto at = [&](std::size_t i) -> const Point& { return points[i % n]; };
    for (std::size_t i = 0; i < n; ++i)
        for (std::size_t k = i + 2; k < n; ++k)
            if ((k + 1) % n != i && linesMeet(at(i), at(i + 1), at(k), at(k + 1))) return OutlineIssue::Crosses;
    double twice = 0.0;
    for (std::size_t i = 1; i + 1 < n; ++i) twice += sideOf(at(0), at(i), at(i + 1));
    if (!(std::abs(twice) > 2.0 * kLeastArea)) return OutlineIssue::Flat;
    for (std::size_t i = 0; i < n; ++i) {
        const Point &a = at(i), &b = at(i + 1), &c = at(i + 2);
        const double side = sideOf(a, b, c);
        // Two lines after each other share a corner; more they share when the second one runs back along the first.
        if (side == 0.0 && (b.u - a.u) * (c.u - b.u) + (b.v - a.v) * (c.v - b.v) <= 0.0) return OutlineIssue::Crosses;
    }
    return OutlineIssue::None;
}

bool outlinesMeet(const std::vector<Point>& a, const std::vector<Point>& b) {
    for (std::size_t i = 0; i < a.size(); ++i)
        for (std::size_t k = 0; k < b.size(); ++k)
            if (linesMeet(a[i], a[(i + 1) % a.size()], b[k], b[(k + 1) % b.size()])) return true;
    // Without a common point one lies wholly inside the other or wholly outside.
    return inside(a, b.front()) || inside(b, a.front());
}

} // namespace hc::drawing
