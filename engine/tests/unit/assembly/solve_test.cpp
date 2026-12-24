// assembly.solve apart from the linkages with a formula: every joint type in loops, contradictions and which joints they name, limits, dragging,
// many parts, places far from the origin, the order of the lists, cancelling and requests that make no sense.
#include "assembly/assembly_fixture.hpp"

#include "core/errors.hpp"
#include "inspect/inspect_fixture.hpp"

#include <set>

using namespace hc;
using namespace hc::testing;

namespace {

At nudged(Random& r, const At& at, double mm, double radians) {
    const Vec3 move = at.move + r.within(mm);
    return {move, (about(r.direction(), radians) * at.turn).normalized()};
}

std::vector<std::string> names(const protocol::AssemblyResult& r) {
    std::vector<std::string> out;
    for (const auto& c : r.conflicting) out.push_back(c.joint);
    return out;
}

std::string numbered(const char* kind, int n) { return kind + std::string(n < 10 ? "00" : n < 100 ? "0" : "") + std::to_string(n); }

// Many parts with many loops, one storey on the other: two leaning posts and a beam on them, a plate that a washer and the beam itself hold with
// three rigid joints (a loop of its own), and a flag that turns on the plate. Six parts and eight joints a storey.
Assembly tower(int storeys) {
    Assembly a;
    a.part("p000", {}, true);
    std::string below = "p000";
    int parts = 1, joints = 0;
    At base;
    const double lean = kPi / 2 + 0.2;
    for (int i = 0; i < storeys; ++i) {
        const std::string p1 = numbered("p", parts++), p2 = numbered("p", parts++), beam = numbered("p", parts++), washer = numbered("p", parts++), plate = numbered("p", parts++),
                          flag = numbered("p", parts++);
        const At top = base * At{turnZ(lean) * Vec3(50, 0, 0), Quat::Identity()};
        a.part(p1, base * turnZ(lean));
        a.part(p2, base * turnZ(lean, {60, 0, 0}));
        a.part(beam, top);
        a.part(washer, top * turnZ(0.0, {30, 0, 5}));
        a.part(plate, top * turnZ(0.0, {0, 0, 10}));
        a.part(flag, top * turnZ(0.4, {30, 0, 20}));
        a.joint(numbered("j", joints++), "revolute", below, frame(Vec3(0, 0, 0)), p1, frame(Vec3(0, 0, 0)), {lean});
        a.joint(numbered("j", joints++), "revolute", below, frame(Vec3(60, 0, 0)), p2, frame(Vec3(0, 0, 0)), {lean});
        a.joint(numbered("j", joints++), "revolute", p1, frame(Vec3(50, 0, 0)), beam, frame(Vec3(0, 0, 0)), {-lean});
        a.joint(numbered("j", joints++), "revolute", p2, frame(Vec3(50, 0, 0)), beam, frame(Vec3(60, 0, 0)), {-lean});
        a.joint(numbered("j", joints++), "rigid", beam, frame(Vec3(30, 0, 5)), washer, frame(Vec3(0, 0, 0)));
        a.joint(numbered("j", joints++), "rigid", washer, frame(Vec3(0, 0, 5)), plate, frame(Vec3(30, 0, 0)));
        a.joint(numbered("j", joints++), "rigid", beam, frame(Vec3(0, 0, 10)), plate, frame(Vec3(0, 0, 0)));
        a.joint(numbered("j", joints++), "revolute", plate, frame(Vec3(30, 0, 10)), flag, frame(Vec3(0, 0, 0)), {0.4});
        below = plate;
        base = top * At{{0, 0, 10}, Quat::Identity()};
    }
    return a;
}

} // namespace

TEST_CASE("assembly: every joint type holds in a loop, from places that are a little off") {
    Random r(7);
    int solved = 0;
    for (const std::string& type : jointTypes()) {
        for (int round = 0; round < 12; ++round) {
            CAPTURE(type);
            CAPTURE(round);
            // A ring of three to six parts; the first joint has the type under test, the others any.
            Assembly a;
            const std::size_t count = 3 + r.below(4);
            for (std::size_t i = 0; i < count; ++i) a.part("p" + std::to_string(i), r.place(150.0), i == 0);
            for (std::size_t i = 0; i < count; ++i) {
                const std::string other = i == 0 ? type : jointTypes()[r.below(7)];
                fittingJoint(a, r, "j" + std::to_string(i), other, "p" + std::to_string(i), "p" + std::to_string((i + 1) % count));
            }
            const auto exact = a.ask();
            CHECK(worstGap(exact) < 1e-9);
            const bool fits = exact.status == "solved" || exact.status == "redundant";
            CHECK(fits);
            for (const auto& j : a.c.joints)
                for (std::size_t i = 0; i < j.values.size(); ++i) CHECK(std::abs(valueOf(exact, j.id, i) - j.values[i]) < 1e-8);  // read back as they were put in
            for (auto& p : a.c.parts)
                if (!p.fixed) p.place = wire(nudged(r, read(p.place), 3.0, 0.05));
            const auto got = a.ask();
            CHECK(worstGap(got) < 1e-6);
            if (got.status == "solved" || got.status == "redundant") ++solved;
        }
    }
    CHECK(solved == 84);
}

TEST_CASE("assembly: a rigid joint in a loop ends the right way round, also from half a turn off") {
    // Two plates face to face and a bolt through both: every joint is rigid, so the only answer is the one of the frames.
    for (const Vec3& axis : {Vec3(1, 0, 0), Vec3(0, 1, 0), Vec3(0, 0, 1), Vec3(1, 1, 0)}) {
        for (const double angle : {kPi, kPi - 1e-9, 3.0}) {
            CAPTURE(angle);
            Assembly a;
            a.part("a", {}, true);
            a.part("b", {{5, 5, 5}, about(axis, angle)});
            a.part("c", {{0, 0, 30}, about(axis, -angle)});
            a.joint("j1", "rigid", "a", frame(Vec3(0, 0, 10)), "b", frame(Vec3(0, 0, 0), -Vec3::UnitZ(), Vec3::UnitX())).flip = true;
            a.joint("j2", "rigid", "a", frame(Vec3(20, 0, 10)), "c", frame(Vec3(0, 0, 0)));
            a.joint("j3", "rigid", "b", frame(Vec3(20, 0, 0)), "c", frame(Vec3(0, 0, 0)));
            const auto r = a.ask();
            REQUIRE(r.status == "redundant");
            CHECK(*r.dof == 0);
            CHECK(*r.redundant == 6);
            CHECK(worstGap(r) < 1e-9);
            CHECK((placeOf(r, "b").move - Vec3(0, 0, 10)).norm() < 1e-9);
            CHECK(placeOf(r, "b").turn.angularDistance(Quat::Identity()) < 1e-9);
            CHECK(placeOf(r, "c").turn.angularDistance(Quat::Identity()) < 1e-9);
        }
    }
}

TEST_CASE("assembly: a loop that cannot close names the joints of the contradiction and leaves the parts") {
    SUBCASE("a linkage with a coupler that is far too long") {
        FourBar bar;
        Assembly a = bar.at(0.8);
        a.joint("j3").frameB = frame(Vec3(400, 0, 0));
        // Parts that have nothing to do with it: one hangs on the crank, one linkage stands beside it.
        a.part("flag", turnZ(0.8, {10, 0, 0}));
        a.joint("a0", "rigid", "crank", frame(Vec3(10, 0, 0)), "flag", frame(Vec3(0, 0, 0)));
        Assembly other = bar.at(0.8, {{0, 500, 0}, Quat::Identity()});
        for (auto& p : other.c.parts) {
            p.id = "x" + p.id;
            a.c.parts.push_back(p);
        }
        for (auto& j : other.c.joints) {
            j.id = "x" + j.id;
            j.a = "x" + j.a;
            j.b = "x" + j.b;
            a.c.joints.push_back(j);
        }
        a.drive("xj1", 1.0);
        const auto r = a.ask();
        REQUIRE(r.status == "contradictory");
        CHECK(names(r) == std::vector<std::string>{"j1", "j2", "j3", "j4"});
        double open = 0.0;
        for (const auto& c : r.conflicting) open += c.distance;
        CHECK(open > 100.0);  // 400 is longer than 100 + 30 + 70 by 200
        CHECK_FALSE(r.dof.has_value());
        for (const std::string id : {"crank", "coupler", "rocker", "flag"}) CHECK(placeOf(r, id).move == a.at(id).move);
        CHECK(valueOf(r, "xj1") == 1.0);  // the other linkage is solved all the same
    }
    SUBCASE("only the joints that matter are named") {
        // Two rigid joints that want the same part at two places; the others in the loop have no share in it.
        Assembly b;
        b.part("a", {}, true);
        b.part("b", {});
        b.part("c", {});
        b.joint("j1", "rigid", "a", frame(Vec3(0, 0, 0)), "b", frame(Vec3(0, 0, 0)));
        b.joint("j2", "rigid", "a", frame(Vec3(0, 0, 0)), "b", frame(Vec3(7, 0, 0)));
        b.joint("j3", "ball", "b", frame(Vec3(0, 0, 0)), "c", frame(Vec3(0, 0, 0)), {0, 0, 0});
        b.joint("j4", "planar", "a", frame(Vec3(0, 0, 0)), "c", frame(Vec3(0, 0, 0)), {0, 0, 0});
        const auto got = b.ask();
        REQUIRE(got.status == "contradictory");
        CHECK(names(got) == std::vector<std::string>{"j1", "j2"});
    }
    SUBCASE("among many parts, and in two places at once") {
        Assembly b = tower(8);
        b.joint("j026").frameB = frame(Vec3(0, 0, 0), Vec3::UnitX(), Vec3::UnitY());  // a hinge of storey four lies across the others
        b.joint("j045").frameB = frame(Vec3(30, 1, 0));                               // the washer of storey six holds the plate a millimetre beside
        const auto got = b.ask();
        REQUIRE(got.status == "contradictory");
        const auto named = names(got);
        CHECK(named.size() <= 7);
        CHECK(std::find(named.begin(), named.end(), "j026") != named.end());
        CHECK(std::vector<std::string>(named.end() - 3, named.end()) == std::vector<std::string>{"j044", "j045", "j046"});
        for (const std::string& n : named) CHECK_MESSAGE((n >= "j024" && n <= "j046"), n);
    }
    SUBCASE("between two fixed parts") {
        Assembly b;
        b.part("a", {}, true);
        b.part("b", {{0, 0, 1}, Quat::Identity()}, true);
        b.joint("j1", "rigid", "a", frame(Vec3(0, 0, 0)), "b", frame(Vec3(0, 0, 0)));
        b.joint("j2", "slider", "a", frame(Vec3(0, 0, 0)), "b", frame(Vec3(0, 0, 0)), {0});
        const auto got = b.ask();
        REQUIRE(got.status == "contradictory");
        CHECK(names(got) == std::vector<std::string>{"j1"});
        CHECK(got.conflicting[0].distance == doctest::Approx(1.0));
        CHECK(valueOf(got, "j2") == 1.0);
    }
}

TEST_CASE("assembly: joints outside loops keep their values and what hangs on them goes along") {
    FourBar bar;
    Assembly a = bar.at(0.5);
    a.part("arm", a.at("coupler") * turnZ(0.7, {45, 0, 0}));
    a.part("tip", a.at("arm") * At{{20, 0, 3}, Quat::Identity()});
    a.joint("a1", "revolute", "coupler", frame(Vec3(45, 0, 0)), "arm", frame(Vec3(0, 0, 0)), {0.7});
    a.joint("a2", "slider", "arm", frame(Vec3(20, 0, 0)), "tip", frame(Vec3(0, 0, 0)), {3.0});
    a.drive("j1", 2.5);
    auto r = a.go();
    REQUIRE(r.status == "redundant");
    CHECK(valueOf(r, "a1") == 0.7);
    CHECK(valueOf(r, "a2") == 3.0);
    CHECK(*r.dof == 3);
    const At expected = placeOf(r, "coupler") * turnZ(0.7, {45, 0, 0}) * At{{20, 0, 3}, Quat::Identity()};
    CHECK((placeOf(r, "tip").move - expected.move).norm() < 1e-8);
    for (const auto& p : r.parts) {
        const int dof = p.id == "ground" ? 0 : p.id == "arm" ? 2 : p.id == "tip" ? 3 : 1;
        CHECK_MESSAGE(*p.dof == dof, p.id);
    }
    // A value of such a joint that is driven is taken at once, over any number of turns, and cut to its limits.
    a.joint("j1").drive.reset();
    a.drive("a1", 40.0);
    r = a.go();
    CHECK(valueOf(r, "a1") == 40.0);
    protocol::AssemblyLimit limit;
    limit.max = 2.0;
    a.joint("a1").limits = std::vector<protocol::AssemblyLimit>{limit};
    r = a.go();
    CHECK(valueOf(r, "a1") == 2.0);
    CHECK(r.status == "redundant");
}

TEST_CASE("assembly: limits in a loop stop the movement and let go again") {
    FourBar bar;
    Assembly a = bar.at(0.5);
    // The rocker may go as far as it is when the crank stands at 1.4.
    const double start = wrapped(bar.angles(0.5).first), end = wrapped(bar.angles(1.4).first);
    protocol::AssemblyLimit limit;
    if (end < start) limit.min = end;
    else limit.max = end;
    a.joint("j4").values = {start};
    a.joint("j4").limits = std::vector<protocol::AssemblyLimit>{limit};
    a.drive("j1", 2.0);
    auto r = a.go();
    REQUIRE(r.status == "unreachable");
    CHECK(std::abs(valueOf(r, "j1") - 1.4) < 1e-5);
    CHECK(std::abs(valueOf(r, "j4") - end) < 1e-5);
    CHECK(worstGap(r) < 1e-6);
    a.drive("j1", 0.9);
    r = a.go();
    CHECK(r.status == "redundant");
    CHECK(valueOf(r, "j1") == 0.9);

    // Dragging against it stands still at the limit.
    a.joint("j1").drive.reset();
    for (const double theta : {1.1, 1.3, 1.6, 2.2}) {
        CAPTURE(theta);
        a.drag("crank", {30, 0, 0}, {30 * std::cos(theta), 30 * std::sin(theta), 0});
        r = a.go();
        REQUIRE(r.status == "redundant");
        CHECK(std::abs(valueOf(r, "j1") - std::min(theta, 1.4)) < 1e-5);
        CHECK(worstGap(r) < 1e-6);
    }
    CHECK(valueOf(r, "j4") == end);
    a.drag("crank", {30, 0, 0}, {30 * std::cos(1.0), 30 * std::sin(1.0), 0});
    r = a.go();
    CHECK(std::abs(valueOf(r, "j1") - 1.0) < 1e-7);
}

TEST_CASE("assembly: the ball joint's limits are the cone of its axis and the turn about it") {
    Assembly a;
    a.part("base", {}, true);
    a.part("stick", {});
    a.joint("j1", "ball", "base", frame(Vec3(0, 0, 0)), "stick", frame(Vec3(0, 0, 0)), {0, 0, 0});
    protocol::AssemblyBallLimits ball;
    ball.cone = 0.5;
    ball.twistMin = -0.2;
    ball.twistMax = 0.2;
    a.joint("j1").ball = ball;
    a.drag("stick", {0, 0, 100}, {100, 0, 20});
    const auto r = a.go();
    const Vec3 tip = placeOf(r, "stick") * Vec3(0, 0, 100);
    CHECK((tip - 100.0 * Vec3(std::sin(0.5), 0, std::cos(0.5))).norm() < 1e-3);
    // Along the edge of the cone: the movement is not stuck at the limit but follows it.
    a.drag("stick", {0, 0, 100}, {0, 100, 20});
    const auto s = a.go();
    CHECK((placeOf(s, "stick") * Vec3(0, 0, 100) - 100.0 * Vec3(0, std::sin(0.5), std::cos(0.5))).norm() < 1e-2);
    CHECK(worstGap(s) < 1e-9);
}

TEST_CASE("assembly: dragging brings the point as near as the joints allow, and every step is a valid position") {
    SUBCASE("an arm of two links") {
        Assembly a;
        a.part("base", {}, true);
        a.part("upper", turnZ(0.3));
        a.part("lower", turnZ(0.9, turnZ(0.3) * Vec3(60, 0, 0)));
        a.part("hand", a.at("lower") * turnZ(0.5, {40, 0, 0}));
        a.joint("j1", "revolute", "base", frame(Vec3(0, 0, 0)), "upper", frame(Vec3(0, 0, 0)), {0.3});
        a.joint("j2", "revolute", "upper", frame(Vec3(60, 0, 0)), "lower", frame(Vec3(0, 0, 0)), {0.6});
        a.joint("j3", "revolute", "lower", frame(Vec3(40, 0, 0)), "hand", frame(Vec3(0, 0, 0)), {0.5});
        a.drag("lower", {40, 0, 0}, {20, 70, 0});
        auto r = a.go();
        CHECK(*r.dragDistance < 1e-6);
        CHECK(valueOf(r, "j3") == 0.5);  // hangs on the dragged part
        // Out of reach, and beside the plane the arm moves in: stretched towards the target.
        a.drag("lower", {40, 0, 0}, {300, 300, 50});
        r = a.go();
        const Vec3 tip = placeOf(r, "lower") * Vec3(40, 0, 0);
        CHECK((tip - 100.0 * Vec3(1, 1, 0).normalized()).norm() < 1e-2);
        CHECK(worstGap(r) < 1e-9);
        CHECK(*r.dragDistance == doctest::Approx((tip - Vec3(300, 300, 50)).norm()).epsilon(1e-12));
    }
    SUBCASE("a linkage follows a circling pointer") {
        FourBar bar;
        Assembly a = bar.at(0.3);
        double crank = 0.3;
        for (int i = 1; i <= 60; ++i) {
            CAPTURE(i);
            const double phi = 0.3 + 2.0 * kPi * i / 30.0;
            a.drag("crank", {30, 0, 0}, {50 * std::cos(phi), 50 * std::sin(phi), 8});  // twice around, outside the circle of the pin
            a.c.diagnose = false;
            const auto r = a.go();
            REQUIRE(r.status == "solved");
            CHECK(worstGap(r) < 1e-9);
            CHECK(std::abs(valueOf(r, "j1") - phi) < 1e-4);
            CHECK(std::abs(valueOf(r, "j1") - crank) < 0.3);
            crank = valueOf(r, "j1");
            CHECK(std::abs(wrapped(valueOf(r, "j4") - bar.angles(crank).first)) < 1e-8);  // never in the other position
        }
    }
    SUBCASE("a driven value is held while something else is dragged") {
        Assembly a;
        a.part("base", {}, true);
        a.part("upper", turnZ(0.3));
        a.part("lower", turnZ(0.9, turnZ(0.3) * Vec3(60, 0, 0)));
        a.joint("j1", "revolute", "base", frame(Vec3(0, 0, 0)), "upper", frame(Vec3(0, 0, 0)), {0.3});
        a.joint("j2", "revolute", "upper", frame(Vec3(60, 0, 0)), "lower", frame(Vec3(0, 0, 0)), {0.6});
        a.drive("j1", 0.3);
        a.drag("lower", {40, 0, 0}, turnZ(0.3) * Vec3(60, 100, 0));
        const auto r = a.go();
        CHECK(valueOf(r, "j1") == 0.3);
        CHECK(valueOf(r, "j2") == doctest::Approx(kPi / 2).epsilon(1e-5));
    }
    SUBCASE("a part without a joint moves to the pointer without turning") {
        Assembly a;
        a.part("loose", {{10, 0, 0}, about(Vec3(1, 2, 3), 0.7)});
        a.drag("loose", {5, 0, 0}, {500, 40, -3});
        const auto r = a.go();
        CHECK(*r.dragDistance < 1e-9);
        CHECK(placeOf(r, "loose").turn.angularDistance(about(Vec3(1, 2, 3), 0.7)) < 1e-12);
        CHECK(*r.dof == 6);
    }
}

TEST_CASE("assembly: long ways are no trouble for small joints") {
    // Joints whose frames lie in the middle of their parts give no length to measure the steps by; the ways are hundreds of millimetres.
    SUBCASE("dragging along a slider") {
        Assembly a;
        a.part("rail", {}, true);
        a.part("cart", {});
        a.part("cross", {});
        a.joint("j1", "slider", "rail", frame(Vec3(0, 0, 0), Vec3::UnitX(), Vec3::UnitY()), "cart", frame(Vec3(0, 0, 0), Vec3::UnitX(), Vec3::UnitY()), {0});
        a.joint("j2", "slider", "cart", frame(Vec3(0, 0, 0), Vec3::UnitY(), Vec3::UnitZ()), "cross", frame(Vec3(0, 0, 0), Vec3::UnitY(), Vec3::UnitZ()), {0});
        a.drag("cross", {1, 2, 3}, {3001, -1998, 50});
        const auto r = a.ask();
        CHECK((placeOf(r, "cross").move - Vec3(3000, -2000, 0)).norm() < 1e-4);  // 50 mm beside the plane the distance is flat there
        CHECK(placeOf(r, "cart").move.x() == doctest::Approx(3000.0));
        CHECK(r.iterations < 100);
    }
    SUBCASE("driving a closed loop of sliders, and putting it together from far off") {
        Assembly a;
        a.part("frame", {}, true);
        a.part("x", {});
        a.part("y", {});
        a.part("table", {});
        const auto side = [](const Vec3& axis) { return frame(Vec3(0, 0, 0), axis, Vec3::UnitZ()); };
        a.joint("j1", "slider", "frame", side(Vec3::UnitX()), "x", side(Vec3::UnitX()), {0});
        a.joint("j2", "slider", "frame", side(Vec3::UnitY()), "y", side(Vec3::UnitY()), {0});
        a.joint("j3", "slider", "x", side(Vec3::UnitY()), "table", side(Vec3::UnitY()), {0});
        a.joint("j4", "slider", "y", side(Vec3::UnitX()), "table", side(Vec3::UnitX()), {0});
        a.drive("j1", 900.0);
        a.drive("j4", 900.0);
        const auto r = a.ask();
        CHECK(r.status == "redundant");
        CHECK((placeOf(r, "table").move - Vec3(900, 0, 0)).norm() < 1e-7);
        CHECK(*r.dof == 2);
        CHECK(r.iterations < 200);

        a.c.parts[3].place = wire(At{{800, -700, 600}, about(Vec3(1, 2, 3), 1.0)});
        a.joint("j1").drive.reset();
        a.joint("j4").drive.reset();
        const auto s = a.ask();
        CHECK(s.status == "redundant");
        CHECK(worstGap(s) < 1e-7);
    }
}

TEST_CASE("assembly: sixty parts with many loops, rigid joints among them") {
    Assembly a = tower(10);
    REQUIRE(a.c.parts.size() == 61);
    auto r = a.ask();
    REQUIRE(r.status == "redundant");
    CHECK(*r.dof == 20);  // each storey leans, each flag turns
    for (int i = 1; i <= 3; ++i) {
        a.drive("j000", kPi / 2 + 0.2 + 0.2 * i);
        a.drive("j032", kPi / 2 + 0.2 - 0.15 * i);
        r = a.go();
        REQUIRE(r.status == "redundant");
        CHECK(worstGap(r) < 1e-9);
        CHECK(valueOf(r, "j032") == kPi / 2 + 0.2 - 0.15 * i);
        for (int storey = 0; storey < 10; ++storey) CHECK(valueOf(r, numbered("j", storey * 8 + 7)) == 0.4);
    }
    for (auto& j : a.c.joints) j.drive.reset();
    a.drag("p059", {0, 0, 0}, a.at("p059").move + Vec3(40, -30, 0));
    r = a.go();
    CHECK(*r.dragDistance < 1e-5);
    CHECK(worstGap(r) < 1e-9);
}

TEST_CASE("assembly: the largest request is solved, and its motions are counted unless too many parts are in one knot of loops") {
    // A ring of hinges with parallel axes; the parts lie at random places of one plane, so it closes.
    const auto ring = [](int count) {
        Random r(77);
        Assembly a;
        for (int i = 0; i < count; ++i) a.part(numbered("p", i), turnZ(r.between(-3, 3), {r.between(-500, 500), r.between(-500, 500), 0}), i == 0);
        for (int i = 0; i < count; ++i) {
            const std::string p = numbered("p", i), q = numbered("p", (i + 1) % count);
            const At pin = turnZ(0.0, {r.between(-500, 500), r.between(-500, 500), 0});
            a.joint(numbered("j", i), "revolute", p, frame(a.at(p).inverse() * pin), q, frame(a.at(q).inverse() * pin), {0});
        }
        return a;
    };
    Assembly a = ring(500);
    a.drag("p250", {0, 0, 0}, a.at("p250").move + Vec3(10, 20, 0));
    const auto large = a.ask();
    CHECK(large.status == "solved");
    CHECK_FALSE(large.dof.has_value());
    CHECK_FALSE(large.parts[1].dof.has_value());
    CHECK(worstGap(large) < 1e-6);
    CHECK(*large.dragDistance < 1e-3);
    const auto small = ring(60).ask();
    CHECK(small.status == "redundant");
    CHECK(*small.dof == 57);
}

TEST_CASE("assembly: far from the origin the parts keep their places to each other") {
    const At far{{9.0e6, -8.0e6, 7.0e6}, about(Vec3(1, 1, 1), 0.8)};
    FourBar bar;
    Assembly near = bar.at(0.4), away = bar.at(0.4, far);
    near.drive("j1", 2.2);
    away.drive("j1", 2.2);
    const auto a = near.go(), b = away.go();
    REQUIRE(b.status == "redundant");
    for (const std::string id : {"crank", "coupler", "rocker"}) {
        const At ground = placeOf(b, "ground"), part = placeOf(b, id);
        CHECK((ground.turn.conjugate() * (part.move - ground.move) - placeOf(a, id).move).norm() < 2e-8);  // a number of this size has steps of 2e-9
        CHECK((ground.turn.conjugate() * part.turn).angularDistance(placeOf(a, id).turn) < 1e-9);
    }
}

TEST_CASE("assembly: the order of the lists does not change a single bit") {
    Random r(3);
    Assembly a = tower(4);
    a.drive("j000", 2.1);
    a.drag("p024", {0, 0, 0}, {100, 100, 60});
    const auto first = a.ask();
    for (int i = 0; i < 5; ++i) {
        r.shuffle(a.c.parts);
        r.shuffle(a.c.joints);
        CHECK(sameNumbers(first, a.ask()));
    }
}

TEST_CASE("assembly: a request can be cancelled, and it ends at its limit of steps") {
    Assembly a = tower(6);
    a.drive("j000", 2.6);
    int asked = 0;
    CHECK_THROWS_AS(assembly::solve(a.c, [&] { return ++asked > 5; }), EngineError);
    CHECK(asked == 6);
    const auto r = a.ask(7);
    CHECK(r.status == "unfinished");
    CHECK(r.iterations <= 7);
    CHECK(worstGap(r) < 1e-6);  // the places are valid all the same
}

TEST_CASE("assembly: any request gets an answer with finite numbers, and solved means solved") {
    Random r(11);
    std::set<std::string> seen;
    for (int round = 0; round < 400; ++round) {
        CAPTURE(round);
        Assembly a;
        const std::size_t parts = 1 + r.below(7);
        const std::size_t joints = r.below(10);
        const bool sane = r.unit() < 0.5;
        for (std::size_t i = 0; i < parts; ++i) {
            const At at = r.place(r.unit() < 0.1 ? 1e7 : 100.0);
            a.part("p" + std::to_string(i), at, r.unit() < 0.25);
        }
        for (std::size_t i = 0; i < joints && parts > 1; ++i) {
            const std::size_t x = r.below(parts);
            const std::size_t y = (x + 1 + r.below(parts - 1)) % parts;
            const std::string type = jointTypes()[r.below(7)];
            auto& j = fittingJoint(a, r, "j" + std::to_string(i), type, "p" + std::to_string(x), "p" + std::to_string(y));
            if (std::abs(j.frameB.origin.x) > 1e6 || std::abs(j.frameB.origin.y) > 1e6 || std::abs(j.frameB.origin.z) > 1e6) j.frameB = frame(r.place(50.0));
            if (!sane && r.unit() < 0.5) j.frameB = frame(r.place(r.unit() < 0.2 ? 1e6 : 50.0));
            for (double& v : j.values)
                if (!sane && r.unit() < 0.2) v = r.between(-1, 1) * (r.unit() < 0.5 ? 1e5 : 10.0);
            if (type != "ball" && r.unit() < 0.3) {
                std::vector<protocol::AssemblyLimit> limits(j.values.size());
                for (auto& l : limits) {
                    const double lo = r.between(-5, 5);
                    if (r.unit() < 0.5) l.min = lo;
                    if (r.unit() < 0.5) l.max = lo + r.between(0, 5);
                }
                j.limits = limits;
            }
            if (type == "ball" && r.unit() < 0.5) {
                protocol::AssemblyBallLimits b;
                b.cone = r.between(0, 3.5);
                b.twistMin = r.between(-3, 0);
                b.twistMax = r.between(0, 3);
                j.ball = b;
            }
            if (!j.values.empty() && type != "ball" && r.unit() < 0.2) {
                protocol::AssemblyDrive d;
                d.index = static_cast<std::int64_t>(r.below(j.values.size()));
                d.value = r.between(-100, 100);
                j.drive = std::vector<protocol::AssemblyDrive>{d};
            }
        }
        if (r.unit() < 0.4) {
            const Vec3 point = r.within(50), target = r.within(r.unit() < 0.2 ? 1e7 : 200.0);
            a.drag("p" + std::to_string(r.below(parts)), point, target);
        }
        if (!sane)
            for (auto& p : a.c.parts)
                if (std::abs(p.place.move.x) < 1e3) p.place = wire(nudged(r, read(p.place), 50.0, 2.0));
        const auto got = a.ask();
        seen.insert(got.status);
        for (const auto& p : got.parts)
            for (const double n : {p.place.move.x, p.place.move.y, p.place.move.z, p.place.turn.x, p.place.turn.y, p.place.turn.z, p.place.turn.w}) CHECK(std::isfinite(n));
        for (const auto& j : got.joints) {
            for (const double v : j.values) CHECK(std::isfinite(v));
            CHECK(std::isfinite(j.distance));
        }
        if (got.status != "contradictory" && got.status != "unfinished") CHECK(worstGap(got) < 2e-5);
        if (got.status == "contradictory") CHECK_FALSE(got.conflicting.empty());
        CHECK(sameNumbers(got, a.ask()));
        for (const auto& p : a.c.parts)
            if (p.fixed) CHECK(placeOf(got, p.id).move == read(p.place).move);
    }
    CHECK(seen.size() >= 3);
}

TEST_CASE("assembly: joints that fit are never called a contradiction, however many loops they form") {
    Random r(23);
    for (int round = 0; round < 200; ++round) {
        CAPTURE(round);
        Assembly a;
        const std::size_t parts = 3 + r.below(8);
        for (std::size_t i = 0; i < parts; ++i) a.part("p" + std::to_string(i), r.place(100.0), i == 0);
        for (std::size_t i = 0; i < parts + r.below(6); ++i) {
            const std::size_t x = i + 1 < parts ? r.below(i + 1) : r.below(parts);
            const std::size_t y = i + 1 < parts ? i + 1 : (x + 1 + r.below(parts - 1)) % parts;
            fittingJoint(a, r, "j" + std::to_string(i), jointTypes()[r.below(7)], "p" + std::to_string(x), "p" + std::to_string(y));
        }
        const bool far = round % 4 == 0;
        for (auto& p : a.c.parts)
            if (!p.fixed) p.place = wire(nudged(r, read(p.place), far ? 60.0 : 2.0, far ? 1.0 : 0.03));
        const auto got = a.ask();
        const bool holds = got.status == "solved" || got.status == "redundant";
        CHECK_MESSAGE(holds, got.status);
        CHECK(worstGap(got) < 2e-6);
    }
}

TEST_CASE("assembly: what makes no sense is refused with the reason") {
    const auto refused = [](const std::string& code, const std::string& text, auto change) {
        Assembly a = FourBar{}.at(0.4);
        change(a);
        try {
            (void)a.ask();
        } catch (const EngineError& e) {
            CHECK(e.code() == code);
            CHECK_MESSAGE(std::string(e.what()).find(text) != std::string::npos, e.what());
            return;
        }
        FAIL_CHECK("not refused: " << text);
    };
    const double none = std::numeric_limits<double>::quiet_NaN();
    refused("bad_message", "twice", [](Assembly& a) { a.part("crank", {}); });
    refused("bad_message", "twice", [](Assembly& a) { a.joint("j1").id = "j2"; });
    refused("bad_message", "nobody", [](Assembly& a) { a.joint("j1").b = "nobody"; });
    refused("bad_message", "itself", [](Assembly& a) { a.joint("j1").b = "ground"; });
    refused("bad_message", "0 values", [](Assembly& a) { a.joint("j1").values = {}; });
    refused("bad_message", "not finite", [&](Assembly& a) { a.joint("j1").values = {none}; });
    refused("bad_message", "too large", [](Assembly& a) { a.joint("j1").values = {1e300}; });
    refused("bad_message", "unit vectors", [](Assembly& a) { a.joint("j1").frameA.z = wire(Vec3(0, 0, 2)); });
    refused("bad_message", "perpendicular", [](Assembly& a) { a.joint("j1").frameA.x = wire(Vec3(0, 0, 1)); });
    refused("bad_message", "unit vectors", [&](Assembly& a) { a.joint("j1").frameA.x = wire(Vec3(none, 0, 1)); });
    refused("bad_message", "finite", [&](Assembly& a) { a.c.parts[1].place.move.x = none; });
    refused("bad_message", "length 1", [](Assembly& a) { a.c.parts[1].place.turn.w = 5; });
    refused("limit_exceeded", "farther away", [](Assembly& a) { a.joint("j1").frameA.origin.x = 1e9; });
    refused("bad_message", "does not have", [](Assembly& a) { a.drive("j1", 1.0, 1); });
    refused("bad_message", "nobody", [](Assembly& a) { a.drag("nobody", {0, 0, 0}, {0, 0, 0}); });
    refused("bad_message", "no ball joint", [](Assembly& a) { a.joint("j1").ball.emplace(); });
    refused("bad_message", "above its largest", [](Assembly& a) {
        protocol::AssemblyLimit l;
        l.min = 2.0;
        l.max = 1.0;
        a.joint("j1").limits = std::vector<protocol::AssemblyLimit>{l};
    });
    refused("bad_message", "at most 500", [](Assembly& a) {
        for (int i = 0; i < 500; ++i) a.part("many" + std::to_string(i), {});
    });
}

TEST_CASE("assembly: the command answers over the messages") {
    InspectClient client;
    const Json place{{"move", {{"x", 0}, {"y", 0}, {"z", 0}}}, {"turn", {{"x", 0}, {"y", 0}, {"z", 0}, {"w", 1}}}};
    const Json side{{"origin", {{"x", 0}, {"y", 0}, {"z", 0}}}, {"z", {{"x", 0}, {"y", 0}, {"z", 1}}}, {"x", {{"x", 1}, {"y", 0}, {"z", 0}}}};
    Json joint{{"id", "j1"}, {"type", "revolute"}, {"a", "i1"}, {"b", "i2"}, {"frameA", side}, {"frameB", side}};
    joint["values"] = Json::array({0});
    joint["drive"] = Json::array({Json{{"index", 0}, {"value", 1.5}}});
    Json command{{"type", "assembly.solve"}};
    command["parts"] = Json::array({Json{{"id", "i1"}, {"place", place}, {"fixed", true}}, Json{{"id", "i2"}, {"place", place}}});
    command["joints"] = Json::array({joint});
    const auto r = client.call(command);
    CHECK(r.header["type"] == "assemblyResult");
    CHECK(r.header["status"] == "solved");
    CHECK(r.header["dof"] == 1);
    CHECK(r.header["joints"][0]["values"][0] == 1.5);
    CHECK(r.header["parts"][1]["place"]["turn"]["z"].get<double>() == doctest::Approx(std::sin(0.75)));
    command["joints"][0]["type"] = "gear";
    CHECK(client.call(command).header["code"] == "bad_message");
}
