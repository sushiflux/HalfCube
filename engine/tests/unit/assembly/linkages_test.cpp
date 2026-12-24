// assembly.solve against linkages whose positions are known by formula: the four-bar linkage over a full turn in both of its positions, the
// slider-crank with its dead points, the parallelogram and the Bennett linkage, whose loops have more equations than they need.
#include "assembly/assembly_fixture.hpp"

using namespace hc;
using namespace hc::testing;

namespace {

// How far the answer is from the formula, mm, at both ends of the two links that are not driven.
double offFormula(const FourBar& bar, const protocol::AssemblyResult& r, double theta) {
    const auto [rocker, coupler] = bar.angles(theta);
    const At expectedRocker = turnZ(rocker, {bar.ground, 0, 0});
    const At expectedCoupler = turnZ(coupler, {bar.crank * std::cos(theta), bar.crank * std::sin(theta), 0});
    double out = 0.0;
    for (const double x : {0.0, 70.0}) {
        out = std::max(out, (placeOf(r, "rocker") * Vec3(x, 0, 0) - expectedRocker * Vec3(x, 0, 0)).norm());
        out = std::max(out, (placeOf(r, "coupler") * Vec3(x, 0, 0) - expectedCoupler * Vec3(x, 0, 0)).norm());
    }
    return out;
}

} // namespace

TEST_CASE("assembly: a four-bar linkage follows the formula over a full turn and stays in its position") {
    for (const double side : {1.0, -1.0}) {
        for (const int steps : {8, 72}) {
            CAPTURE(side);
            CAPTURE(steps);
            FourBar bar;
            bar.side = side;
            Assembly a = bar.at(0.3);
            const At ground = a.at("ground");
            double worst = 0.0;
            for (int i = 1; i <= steps; ++i) {
                const double theta = 0.3 + 2.0 * kPi * i / steps;
                a.drive("j1", theta);
                const auto r = a.go();
                REQUIRE(r.status == "redundant");
                CHECK(valueOf(r, "j1") == theta);  // a driven value that is reached comes back as it was given, over whole turns too
                CHECK(*r.dof == 1);
                CHECK(*r.redundant == 3);  // four hinges in space: 20 equations, 17 of them independent
                worst = std::max(worst, offFormula(bar, r, theta));
                CHECK(worstGap(r) < 1e-9);
            }
            CHECK(worst < 1e-8);
            CHECK(a.at("ground").move == ground.move);
            CHECK(a.at("ground").turn.coeffs() == ground.turn.coeffs());
        }
    }
}

TEST_CASE("assembly: one request can turn a crank several times, and the angles count the turns") {
    FourBar bar;
    Assembly a = bar.at(0.3);
    a.drive("j1", 0.3 + 6.0 * kPi);
    const auto r = a.go();
    REQUIRE(r.status == "redundant");
    CHECK(offFormula(bar, r, 0.3) < 1e-8);
    // The crank turns against the coupler three times, the rocker only swings.
    const auto [rocker, coupler] = bar.angles(0.3);
    CHECK(valueOf(r, "j2") == doctest::Approx(coupler - 0.3 - 6.0 * kPi).epsilon(1e-10));
    CHECK(valueOf(r, "j4") == doctest::Approx(rocker).epsilon(1e-10));
}

TEST_CASE("assembly: a solved linkage comes back with the same numbers") {
    FourBar bar;
    const Assembly a = bar.at(1.1);
    const auto first = a.ask();
    REQUIRE(first.status == "redundant");
    for (const auto& p : a.c.parts) {
        CHECK(placeOf(first, p.id).move == read(p.place).move);
        CHECK(placeOf(first, p.id).turn.coeffs() == read(p.place).turn.coeffs());
    }
}

TEST_CASE("assembly: a slider-crank follows the formula through both dead points") {
    const double r = 25.0, l = 80.0, e = 10.0;  // e: how far the slider runs beside the axis of the crank
    const auto sliderX = [&](double theta) { return r * std::cos(theta) + std::sqrt(l * l - std::pow(e - r * std::sin(theta), 2.0)); };
    const auto build = [&](double theta) {
        Assembly a;
        const double x = sliderX(theta);
        const Vec3 pin(r * std::cos(theta), r * std::sin(theta), 0.0);
        const double rod = std::atan2(e - pin.y(), x - pin.x());
        a.part("frame", {}, true);
        a.part("crank", turnZ(theta));
        a.part("rod", turnZ(rod, pin));
        a.part("slider", turnZ(0.0, {x, e, 0.0}));
        a.joint("j1", "revolute", "frame", frame(Vec3(0, 0, 0)), "crank", frame(Vec3(0, 0, 0)), {theta});
        a.joint("j2", "revolute", "crank", frame(Vec3(r, 0, 0)), "rod", frame(Vec3(0, 0, 0)), {rod - theta});
        a.joint("j3", "revolute", "rod", frame(Vec3(l, 0, 0)), "slider", frame(Vec3(0, 0, 0)), {-rod});
        a.joint("j4", "slider", "frame", frame(Vec3(0, e, 0), Vec3::UnitX(), Vec3::UnitY()), "slider", frame(Vec3(0, 0, 0), Vec3::UnitX(), Vec3::UnitY()), {x});
        return a;
    };
    SUBCASE("driven by the crank") {
        Assembly a = build(0.2);
        for (int i = 1; i <= 36; ++i) {
            const double theta = 0.2 + 2.0 * kPi * i / 36.0;
            a.drive("j1", theta);
            const auto got = a.go();
            REQUIRE(got.status == "redundant");
            CHECK(std::abs(valueOf(got, "j4") - sliderX(theta)) < 1e-8);
            CHECK((placeOf(got, "slider").move - Vec3(sliderX(theta), e, 0)).norm() < 1e-8);
            CHECK(*got.dof == 1);
        }
    }
    SUBCASE("driven by the slider up to the dead point and no further") {
        Assembly a = build(0.6);
        const double farthest = std::sqrt((r + l) * (r + l) - e * e);
        a.drive("j4", farthest - 0.01);
        auto got = a.go();
        CHECK(got.status == "redundant");
        CHECK(valueOf(got, "j4") == farthest - 0.01);
        CHECK(sliderX(valueOf(got, "j1")) == doctest::Approx(farthest - 0.01).epsilon(1e-10));
        CHECK(valueOf(got, "j1") > std::asin(e / (r + l)));  // still on the side of the dead point it came from

        a.drive("j4", farthest + 5.0);
        got = a.go();
        REQUIRE(got.status == "unreachable");
        REQUIRE(got.unreached.size() == 1);
        CHECK(got.unreached[0].joint == "j4");
        CHECK(got.unreached[0].wanted == farthest + 5.0);
        CHECK(std::abs(got.unreached[0].reached - farthest) < 1e-4);
        CHECK(got.unreached[0].reached == valueOf(got, "j4"));
        CHECK(worstGap(got) < 1e-6);
        CHECK(got.conflicting.empty());

        // And back again.
        a.drive("j4", 70.0);
        got = a.go();
        CHECK(got.status == "redundant");
        CHECK(sliderX(valueOf(got, "j1")) == doctest::Approx(70.0).epsilon(1e-9));
    }
}

TEST_CASE("assembly: a parallelogram is redundant but consistent and stays a parallelogram through its flat positions") {
    FourBar bar;
    bar.ground = bar.coupler = 100.0;
    bar.crank = bar.rocker = 40.0;
    const auto build = [&](double theta) {
        Assembly a = bar.at(0.5);  // only for the joints
        a.c.parts[1].place = wire(turnZ(theta));
        a.c.parts[2].place = wire(turnZ(0.0, {40 * std::cos(theta), 40 * std::sin(theta), 0}));
        a.c.parts[3].place = wire(turnZ(theta, {100, 0, 0}));
        a.joint("j1").values = a.joint("j4").values = {theta};
        a.joint("j2").values = a.joint("j3").values = {-theta};
        return a;
    };
    SUBCASE("turned around") {
        for (const double stepSize : {2.0 * kPi / 36.0, 2.0 * kPi / 7.0}) {
            CAPTURE(stepSize);
            double theta = 0.4;
            Assembly a = build(theta);
            for (int i = 1; i <= 36; ++i) {
                theta += stepSize;
                a.drive("j1", theta);
                const auto r = a.go();
                REQUIRE(r.status == "redundant");
                CHECK(*r.dof == 1);
                CHECK(*r.redundant == 3);
                CHECK(std::abs(valueOf(r, "j4") - theta) < 1e-8);
                CHECK(placeOf(r, "coupler").turn.angularDistance(Quat::Identity()) < 1e-8);
            }
        }
    }
    SUBCASE("a third link beside the other two adds equations, not a contradiction") {
        Assembly a = build(0.7);
        a.part("third", turnZ(0.7, {30, 0, 0}));
        a.joint("j5", "revolute", "ground", frame(Vec3(30, 0, 0)), "third", frame(Vec3(0, 0, 0)), {0.7});
        a.joint("j6", "revolute", "third", frame(Vec3(40, 0, 0)), "coupler", frame(Vec3(30, 0, 0)), {-0.7});
        a.drive("j1", 2.4);
        const auto r = a.go();
        CHECK(r.status == "redundant");
        CHECK(*r.dof == 1);
        CHECK(*r.redundant == 7);  // 30 equations, 24 unknowns, 1 motion
        CHECK(std::abs(valueOf(r, "j5") - 2.4) < 1e-8);
    }
    SUBCASE("in a flat position the count of the motions is that of the positions next to it") {
        const auto r = build(0.0).ask();
        CHECK(r.status == "redundant");
        CHECK(*r.dof == 1);
    }
}

TEST_CASE("assembly: a Bennett linkage moves although it has no right to by the count of its equations") {
    // Four hinges in space. Opposite links are alike: lengths a, b and twists alpha, beta of the axes with a / sin(alpha) = b / sin(beta).
    const double alpha = 0.6, beta = 1.3, a0 = 50.0, b0 = a0 * std::sin(beta) / std::sin(alpha);
    const std::vector<std::pair<double, double>> links{{a0, alpha}, {b0, beta}, {a0, alpha}, {b0, beta}};
    const auto second = [&](double theta) { return 2.0 * std::atan2(std::sin((beta + alpha) / 2.0), std::sin((beta - alpha) / 2.0) * std::tan(theta / 2.0)); };
    const auto far = [&](std::size_t i) { return At{{links[i].first, 0, 0}, about(Vec3::UnitX(), links[i].second)}; };
    const auto angles = [&](double theta) { return std::vector<double>{theta, second(theta), 2.0 * kPi - theta, 2.0 * kPi - second(theta)}; };
    const double start = 1.0;
    At whole;
    for (std::size_t i = 0; i < 4; ++i) whole = whole * turnZ(angles(start)[i]) * far(i);
    REQUIRE(whole.move.norm() < 1e-10);  // the formula closes the loop
    REQUIRE(whole.turn.angularDistance(Quat::Identity()) < 1e-10);

    Assembly a;
    At now;
    for (std::size_t i = 0; i < 4; ++i) {
        // Link i starts at its hinge with link i - 1; link 3 is the fixed one.
        now = now * turnZ(angles(start)[i]);
        a.part("l" + std::to_string(i), now, i == 3);
        now = now * far(i);
    }
    for (std::size_t i = 0; i < 4; ++i) {
        const std::size_t before = (i + 3) % 4;
        a.joint("j" + std::to_string(i), "revolute", "l" + std::to_string(before), frame(far(before)), "l" + std::to_string(i), frame(Vec3(0, 0, 0)), {wrapped(angles(start)[i])});
    }
    for (int i = 1; i <= 12; ++i) {
        const double theta = start + 0.15 * i;
        a.drive("j0", theta);
        const auto r = a.go();
        REQUIRE(r.status == "redundant");
        CHECK(*r.dof == 1);
        CHECK(*r.redundant == 3);
        CHECK(std::abs(wrapped(valueOf(r, "j1") - second(theta))) < 1e-8);
        CHECK(worstGap(r) < 1e-9);
    }
}
