// The proof that two curves come close nowhere but at the crossings found (model/curve_contacts.hpp), which lets curves::intersect leave out
// OCCT's search for touching places; the assignment of holes; and cancelling inside findRegions. Work is counted, never timed, so a slow or
// busy machine gives the same answers.
#include "core/errors.hpp"
#include "model/curve_contacts.hpp"
#include "model/profile_curves.hpp"
#include "model/profiles.hpp"

#include <doctest/doctest.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <numbers>
#include <string>
#include <vector>

using namespace hc;
using model::PlanePoint;
using model::curves::Hit;
using model::curves::PlaneCurve;

namespace {

constexpr double kPi = std::numbers::pi;
constexpr double kTouch = model::curves::kTouch;
constexpr double kCluster = model::curves::kCluster;

model::LoopEllipse ellipseAt(double x, double y, double major, double minor, double angle = 0.0) {
    model::LoopEllipse e;
    e.center = {x, y};
    e.axis = {std::cos(angle), std::sin(angle)};
    e.major = major;
    e.minor = minor;
    return e;
}

PlaneCurve ellipse(double x, double y, double major, double minor, double angle = 0.0) { return PlaneCurve::ellipse(ellipseAt(x, y, major, minor, angle)); }

struct Meeting {
    std::vector<Hit> hits;
    std::size_t searches = 0, piecePairs = 0;
};

Meeting meet(const PlaneCurve& a, const PlaneCurve& b, bool searchAlways = false) {
    auto& work = model::curves::intersectWork();
    const auto before = work;
    work.searchAlways = searchAlways;
    Meeting m;
    m.hits = model::curves::intersect(a, b, kTouch, kCluster);
    work.searchAlways = false;
    m.searches = work.searches - before.searches;
    m.piecePairs = work.piecePairs - before.piecePairs;
    return m;
}

// The places are those of the search that is always done.
void checkSameAsSearch(const PlaneCurve& a, const PlaneCurve& b) {
    const Meeting now = meet(a, b), reference = meet(a, b, true);
    CHECK(reference.searches == 1);
    REQUIRE(now.hits.size() == reference.hits.size());
    for (std::size_t i = 0; i < now.hits.size(); ++i) CHECK(std::hypot(now.hits[i].p.x - reference.hits[i].p.x, now.hits[i].p.y - reference.hits[i].p.y) <= kCluster);
}

void addPoint(sketch::Sketch& s, const std::string& id, double x, double y) { s.points.push_back({id, x, y, false}); }

void addEllipse(sketch::Sketch& s, const std::string& id, double x, double y, double major, double minor) {
    addPoint(s, id + "c", x, y);
    addPoint(s, id + "a", x + major, y);
    addPoint(s, id + "b", x, y + minor);
    s.ellipses.push_back({id, id + "c", id + "a", id + "b", false});
}

sketch::Sketch rowOfEllipses(int count, double spacing) {
    sketch::Sketch s;
    for (int i = 0; i < count; ++i) addEllipse(s, "e" + std::to_string(i + 1), i * spacing, 0.0, 15.0, 5.0);
    return s;
}

} // namespace

TEST_CASE("curve contacts: curves that cross need no search, and the crossings are the same") {
    model::LoopBSpline wave;
    wave.poles = {{-14, -3}, {-8, 9}, {-2, -9}, {5, 9}, {9, -8}, {16, 4}};
    wave.weights.assign(6, 1.0);
    wave.knots = {0, 1, 2, 3};
    wave.mults = {4, 1, 1, 4};
    wave.degree = 3;
    model::LoopBSpline conic;
    conic.poles = {{-7, -2}, {0, 13}, {7, -2}};
    conic.weights = {1.0, 1.5, 1.0};
    conic.knots = {0, 1};
    conic.mults = {3, 3};
    conic.degree = 2;
    const PlaneCurve e = ellipse(0, 0, 15, 5);
    const std::vector<std::pair<PlaneCurve, std::size_t>> others{
        {ellipse(5, 0, 15, 5), 2},          {ellipse(0, 0, 14, 4, kPi / 2.0), 4}, {ellipse(3, 1, 9, 6, 0.7), 4},           {PlaneCurve::circle({1, 0.5}, 8), 4},
        {PlaneCurve::line({-20, -3}, {20, 4}), 2}, {PlaneCurve::bspline(wave), 2},       {PlaneCurve::bspline(conic), 2}, {PlaneCurve::ellipseArc(ellipseAt(5, 0, 15, 5), 0.5, 3.0), 1}};
    for (std::size_t i = 0; i < others.size(); ++i) {
        CAPTURE(i);
        const Meeting m = meet(e, others[i].first);
        CHECK(m.searches == 0);
        CHECK(m.piecePairs < 1000);
        CHECK(m.hits.size() == others[i].second);
        checkSameAsSearch(e, others[i].first);
    }
    // Curves whose boxes overlap but that meet nowhere.
    CHECK(meet(e, ellipse(0, 0, 12, 3)).searches == 0);
    CHECK(meet(e, ellipse(0, 0, 12, 3)).hits.empty());
}

TEST_CASE("curve contacts: a touching place is found from outside and from inside, at every position and size") {
    for (const double scale : {1e-3, 1.0, 1e3})
        for (const double far : {0.0, 3e5}) {
            CAPTURE(scale);
            CAPTURE(far);
            const PlaneCurve e = ellipse(far, 0, 15 * scale, 5 * scale);
            const auto touchesAt = [&](const PlaneCurve& other, double x, double y) {
                CAPTURE(x);
                CAPTURE(y);
                const Meeting m = meet(e, other);
                REQUIRE_FALSE(m.hits.empty());
                // Along the common tangent the place is only as sharp as the curves are apart there: a second one can be found beside it.
                for (const Hit& h : m.hits) CHECK(std::hypot(h.p.x - far - x * scale, h.p.y - y * scale) <= 2e-3 * std::max(1.0, 2.0 * std::sqrt(scale)));
                // Curves that touch are searched, so nothing about them changes: the number of places is part of the names of regions.
                CHECK(m.searches == 1);
                const Meeting reference = meet(e, other, true);
                REQUIRE(m.hits.size() == reference.hits.size());
                for (std::size_t i = 0; i < m.hits.size(); ++i) {
                    CHECK(m.hits[i].ta == reference.hits[i].ta);
                    CHECK(m.hits[i].tb == reference.hits[i].tb);
                }
            };
            touchesAt(ellipse(far + 30 * scale, 0, 15 * scale, 5 * scale), 15, 0);           // the same ellipse beside it
            touchesAt(ellipse(far, 10 * scale, 15 * scale, 5 * scale), 0, 5);                // and above it
            touchesAt(ellipse(far + 12 * scale, 0, 3 * scale, 1 * scale), 15, 0);            // inside, sharper at the end
            touchesAt(ellipse(far, 3 * scale, 3 * scale, 2 * scale), 0, 5);                  // inside, at the flat side
            touchesAt(PlaneCurve::circle({far, 9 * scale}, 4 * scale), 0, 5);
            touchesAt(PlaneCurve::line({far - 20 * scale, -5 * scale}, {far + 7 * scale, -5 * scale}), 0, -5);
        }
}

TEST_CASE("curve contacts: closer than the touching distance is one place, further apart is none and needs no search") {
    const PlaneCurve e = ellipse(0, 0, 15, 5);
    for (const double gap : {1e-7, 5e-7, 9e-7}) {
        CAPTURE(gap);
        CHECK(meet(e, ellipse(0, 10 + gap, 15, 5)).hits.size() == meet(e, ellipse(0, 10 + gap, 15, 5), true).hits.size());
        CHECK_FALSE(meet(e, ellipse(0, 10 + gap, 15, 5)).hits.empty());
    }
    for (const double gap : {1.2e-6, 2e-6, 1e-5, 1e-3, 0.1}) {
        CAPTURE(gap);
        const Meeting m = meet(e, ellipse(0, 10 + gap, 15, 5));
        CHECK(m.hits.empty());
        CHECK(m.searches == 0);
        CHECK(m.piecePairs < 1000);
    }
}

TEST_CASE("curve contacts: the proof fails whenever a place is missing from the hits") {
    using model::curves::Contacts;
    using model::curves::nowhereElse;
    using model::curves::roundSpan;
    const auto spans = [](double x, double y, double a, double b) { return std::vector<model::curves::SmoothSpan>{roundSpan({x, y}, {a, 0}, {0, b}, 0.0, 2.0 * kPi)}; };
    const auto e = spans(0, 0, 15, 5);
    const double period = 2.0 * kPi;
    std::size_t pairs = 0;
    const auto proven = [&](const std::vector<model::curves::SmoothSpan>& other, const std::vector<Hit>& hits) {
        return nowhereElse({e, period}, {other, period}, hits, kTouch, kCluster, pairs) == Contacts::Known;
    };
    SUBCASE("a crossing") {
        const auto other = spans(5, 0, 15, 5);
        const std::vector<Hit> both = meet(ellipse(0, 0, 15, 5), ellipse(5, 0, 15, 5)).hits;
        REQUIRE(both.size() == 2);
        CHECK(proven(other, both));
        CHECK_FALSE(proven(other, {both[0]}));
        CHECK_FALSE(proven(other, {both[1]}));
        CHECK_FALSE(proven(other, {}));
    }
    SUBCASE("a touching place, also one that is not quite reached") {
        for (const double gap : {0.0, 1e-7, 9e-7}) {
            CAPTURE(gap);
            CHECK_FALSE(proven(spans(0, 10 + gap, 15, 5), {}));
            CHECK_FALSE(proven(spans(30 + gap, 0, 15, 5), {}));
            CHECK_FALSE(proven(spans(0, 3 - gap, 3, 2), {}));
        }
        CHECK(proven(spans(0, 10 + 1.2e-6, 15, 5), {}));
        CHECK(proven(spans(0, 3 - 1.2e-6, 3, 2), {}));
    }
    SUBCASE("curves on top of each other, after a bounded amount of work") {
        CHECK_FALSE(proven(e, {}));
        CHECK_FALSE(proven(e, {{0.0, 0.0, {15, 0}}, {kPi, kPi, {-15, 0}}}));
        CHECK_FALSE(proven(spans(1e-7, 0, 15, 5), {}));
        CHECK(pairs <= 3 * (model::curves::kMostPiecePairs + 1));
        // Told apart from curves that only touch.
        CHECK(nowhereElse({e, period}, {spans(1e-7, 0, 15, 5), period}, {}, kTouch, kCluster, pairs) == Contacts::Together);
        CHECK(nowhereElse({e, period}, {spans(0, 10, 15, 5), period}, {}, kTouch, kCluster, pairs) == Contacts::Open);
    }
    SUBCASE("a curve without bounds") { CHECK_FALSE(proven({}, {})); }
}

TEST_CASE("curve contacts: the bound of the third derivative holds for polynomial and rational pieces") {
    const auto check = [](const model::LoopBSpline& b, const model::curves::SmoothSpan& span) {
        const PlaneCurve c = PlaneCurve::bspline(b);
        const double h = 1e-3 * (span.t1 - span.t0);
        double most = 0.0;
        for (double t = span.t0; t + h <= span.t1; t += h) {
            PlanePoint p, d1, x, y;
            c.d2(t, p, d1, x);
            c.d2(t + h, p, d1, y);
            most = std::max(most, std::hypot(y.x - x.x, y.y - x.y) / h);
        }
        CHECK(span.third >= most * (1.0 - 1e-6));
        CHECK(most > 0.0);
    };
    for (const double weight : {0.25, 1.0, 1.5, 9.0}) {
        CAPTURE(weight);
        model::LoopBSpline b;
        b.poles = {{100, 50}, {104, 61}, {111, 49}, {113, 55}};
        b.weights = {1.0, weight, 1.0, 1.0};
        b.knots = {2, 5};
        b.mults = {4, 4};
        b.degree = 3;
        check(b, model::curves::bezierSpan(b.poles, b.weights, 2, 5));
        if (weight == 1.0) check(b, model::curves::bezierSpan(b.poles, {}, 2, 5));
    }
    CHECK_THROWS_AS(model::curves::bezierSpan({{0, 0}, {1, 1}}, {1.0, 0.0}, 0, 1), std::invalid_argument);
    CHECK_THROWS_AS(model::curves::bezierSpan(std::vector<PlanePoint>(11), {}, 0, 1), std::invalid_argument);
}

TEST_CASE("regions: 500 overlapping copies of an ellipse are searched only where they touch, 500 separate ones need no pair and no loop test") {
    auto& cuts = model::curves::intersectWork();
    auto& nesting = model::nestingWork();
    {
        const auto before = cuts;
        const auto r = model::findRegions(rowOfEllipses(500, 5.0));
        CHECK(r.regions.size() > 5000);  // the exact number hangs on the last digits where they touch
        CHECK(cuts.pairs - before.pairs == 2979);  // 499 + 498 + 497 + 496 + 495 + 494: the sixth neighbour touches
        CHECK(cuts.searches - before.searches == 494);  // before: every pair
        CHECK(cuts.piecePairs - before.piecePairs < 2979 * 500);
    }
    {
        const auto before = cuts;
        const auto was = nesting;
        const auto r = model::findRegions(rowOfEllipses(500, 31.0));
        CHECK(r.regions.size() == 500);
        for (const auto& region : r.regions) CHECK(region.holes.empty());
        CHECK(cuts.pairs == before.pairs);
        CHECK(nesting.tests == was.tests);
        CHECK(nesting.polygons == was.polygons);
    }
}

TEST_CASE("regions: the same regions and names as with the search done for every pair, also where curves lie on top of each other") {
    auto& work = model::curves::intersectWork();
    std::uint64_t state = 20261231;
    const auto next = [&](double lo, double hi) {  // the same numbers on every machine
        state = state * 6364136223846793005ULL + 1442695040888963407ULL;
        return lo + (hi - lo) * static_cast<double>(state >> 40) / static_cast<double>(1ULL << 24);
    };
    std::size_t regions = 0, searched = 0, pairs = 0;
    for (int n = 0; n < 60; ++n) {
        CAPTURE(n);
        sketch::Sketch s;
        const int copies = n % 3 == 0 ? 2 : 1;  // every third sketch has each of its curves twice
        for (int k = 0; k < 6; ++k) {
            const double x = next(-12, 12), y = next(-12, 12), major = next(6, 15), minor = major * next(0.2, 0.9);
            std::vector<std::pair<double, double>> poles;
            for (int i = 0; i < 6; ++i) poles.emplace_back(x - 12 + 5 * i, y + next(-9, 9));
            for (int c = 0; c < copies; ++c) {
                const std::string id = std::to_string(10 * k + c);
                if (k % 2 == 0) {
                    addEllipse(s, "e" + id, x, y, major, minor);
                    continue;
                }
                sketch::Spline spline;
                spline.id = "s" + id;
                for (std::size_t i = 0; i < poles.size(); ++i) {
                    addPoint(s, spline.id + "p" + std::to_string(i), poles[i].first, poles[i].second);
                    spline.poles.push_back(s.points.back().id);
                }
                spline.degree = 3;
                spline.knots = {0, 1, 2, 3};
                spline.mults = {4, 1, 1, 4};
                s.splines.push_back(spline);
            }
        }
        const auto before = work;
        const auto now = model::findRegions(s);
        pairs += work.pairs - before.pairs;
        searched += work.searches - before.searches;
        work.searchAlways = true;
        const auto reference = model::findRegions(s);
        work.searchAlways = false;
        regions += now.regions.size();
        REQUIRE(now.regions.size() == reference.regions.size());
        for (std::size_t i = 0; i < now.regions.size(); ++i) {
            CHECK(now.regions[i].key == reference.regions[i].key);
            CHECK(now.regions[i].area == doctest::Approx(reference.regions[i].area).epsilon(1e-9));
        }
    }
    CHECK(regions > 600);
    CHECK(searched < pairs);
}

TEST_CASE("regions: curves that run partly on top of each other keep their names") {
    // Eight waves, each a third of a period further on: the 4th and the 7th lie on the first except near its ends.
    sketch::Sketch s;
    for (int k = 0; k < 8; ++k) {
        sketch::Spline wave;
        wave.id = "s" + std::to_string(k + 1);
        for (int i = 0; i < 19; ++i) {
            addPoint(s, wave.id + "p" + std::to_string(i), k * 10.0 / 3.0 + 5 * i, i % 2 ? 8 : 0);
            wave.poles.push_back(s.points.back().id);
        }
        for (int i = 0; i <= 16; ++i) {
            wave.knots.push_back(i);
            wave.mults.push_back(i == 0 || i == 16 ? 4 : 1);
        }
        s.splines.push_back(wave);
    }
    auto& work = model::curves::intersectWork();
    const auto now = model::findRegions(s);
    work.searchAlways = true;
    const auto reference = model::findRegions(s);
    work.searchAlways = false;
    CHECK(now.regions.size() > 100);
    REQUIRE(now.regions.size() == reference.regions.size());
    for (std::size_t i = 0; i < now.regions.size(); ++i) CHECK(now.regions[i].key == reference.regions[i].key);
}

TEST_CASE("regions: ellipses inside each other each become the hole of the next larger one only") {
    sketch::Sketch s;
    const int count = 40;
    for (int i = 0; i < count; ++i) addEllipse(s, "e" + std::to_string(i + 1), 0.0, 0.0, 20.0 + i, 5.0 + i);
    addPoint(s, "m", 0, 0);
    s.circles.push_back({"c1", "m", 1.0, false, false});
    const auto was = model::nestingWork();
    const auto r = model::findRegions(s);
    REQUIRE(r.regions.size() == static_cast<std::size_t>(count + 1));
    for (int i = 0; i < count; ++i) {
        const std::string own = "e" + std::to_string(i + 1), key = own + "|" + (i == 0 ? std::string("c1") : "e" + std::to_string(i));
        CAPTURE(key);
        CHECK(std::any_of(r.regions.begin(), r.regions.end(), [&](const auto& region) { return region.key == key; }));
    }
    // One fine polygon per ellipse at most, and per group one loop around it, not all of them.
    CHECK(model::nestingWork().polygons - was.polygons <= static_cast<std::size_t>(count));
    CHECK(model::nestingWork().tests - was.tests <= static_cast<std::size_t>(2 * count));
}

TEST_CASE("regions: a cancel acts between two pairs of curves, in the hole assignment, and leaves nothing behind") {
    auto& cuts = model::curves::intersectWork();
    const sketch::Sketch s = rowOfEllipses(60, 5.0);
    int asked = 0;
    const auto whole = model::findRegions(s, {}, [&] {
        ++asked;
        return false;
    });
    CHECK(whole.regions.size() == model::findRegions(s).regions.size());
    CHECK(asked >= 339);  // at least once for every pair of ellipses that can meet
    for (const int stopAt : {1, 2, 100, 339, 700, asked / 2, asked - 1, asked}) {
        CAPTURE(stopAt);
        int calls = 0;
        const auto before = cuts.pairs;
        std::string code;
        try {
            model::findRegions(s, {}, [&] { return ++calls >= stopAt; });
        } catch (const EngineError& e) {
            code = e.code();
        }
        CHECK(code == "cancelled");
        CHECK(calls == stopAt);
        CHECK(cuts.pairs - before < static_cast<std::size_t>(stopAt));
    }
    // Lines and circles among themselves are quick: they ask every so many pairs.
    sketch::Sketch circles;
    for (int i = 0; i < 80; ++i) {
        addPoint(circles, "m" + std::to_string(i), i * 0.1, 0);
        circles.circles.push_back({"c" + std::to_string(i), "m" + std::to_string(i), 10.0, false, false});
    }
    int calls = 0;
    CHECK_THROWS_AS(model::findRegions(circles, {}, [&] { return ++calls >= 3; }), EngineError);
    CHECK(calls == 3);
    CHECK_THROWS_AS(model::findRegionsWithoutCrossings(circles, [] { return true; }), EngineError);
}
