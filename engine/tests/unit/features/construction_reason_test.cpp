// The reasons of datum_degenerate (Problem.reason): the engine's list of them is the protocol's list, a reason travels with the problem and its values,
// and a refusal without a reason sends none. Which site sends which reason is checked next to each refusal (construction_<name>_test.cpp).
#include "features/construction_ops.hpp"

#include <doctest/doctest.h>

#include <set>
#include <string>

using namespace hc;
namespace construction = hc::features::construction;
using construction::Degenerate;
using construction::DegenerateReason;

TEST_CASE("every reason the engine can send has its own name, and the protocol accepts it") {
    std::set<std::string> seen;
    const auto reasons = construction::allDegenerateReasons();
    CHECK(reasons.size() >= 28);
    for (const DegenerateReason reason : reasons) {
        const char* code = construction::reasonCode(reason);
        REQUIRE(code != nullptr);
        INFO("reason " << code);
        CHECK(seen.insert(code).second);
        // The protocol reader refuses a reason that is not in its list, so a name that drifted from the protocol shows here.
        protocol::Json j = {{"code", "datum_degenerate"}, {"message", "m"}, {"reason", code}};
        protocol::Problem p;
        CHECK_NOTHROW(protocol::read(j, p, "test", "problem"));
        REQUIRE(p.reason.has_value());
        CHECK(*p.reason == code);
    }
    protocol::Json bad = {{"code", "datum_degenerate"}, {"message", "m"}, {"reason", "not_a_reason"}};
    protocol::Problem p;
    CHECK_THROWS(protocol::read(bad, p, "test", "problem"));
    CHECK(construction::reasonCode(DegenerateReason::Unspecified) == nullptr);
}

TEST_CASE("only the points of crossing curves carry a crossing count, in the protocol form of the datum") {
    features::ConstructionStepData d;
    d.kind = features::DatumKind::Point;
    CHECK_FALSE(features::toProtocol(d).crossings.has_value());
    d.crossings = 3;
    REQUIRE(features::toProtocol(d).crossings.has_value());
    CHECK(*features::toProtocol(d).crossings == 3);
    d.kind = features::DatumKind::Plane;
    d.crossings.reset();
    CHECK_FALSE(features::toProtocol(d).crossings.has_value());
}

TEST_CASE("a refusal carries its reason and values to the problem, one without a reason sends none") {
    const features::StepOutcome named =
        construction::stepOutcome(Degenerate{"its planes are parallel", {{"distance", 5.0}}, DegenerateReason::PlanesParallel}, "Construction axis f3", "f3");
    REQUIRE(named.status.problem.has_value());
    CHECK(named.status.problem->code == "datum_degenerate");
    REQUIRE(named.status.problem->reason.has_value());
    CHECK(*named.status.problem->reason == "planes_parallel");
    REQUIRE(named.status.problem->values.has_value());
    CHECK(named.status.problem->values->at("distance") == doctest::Approx(5.0));

    const features::StepOutcome unnamed = construction::stepOutcome(Degenerate{"it is odd", {}}, "Construction axis f3", "f3");
    REQUIRE(unnamed.status.problem.has_value());
    CHECK(unnamed.status.problem->code == "datum_degenerate");
    CHECK_FALSE(unnamed.status.problem->reason.has_value());
}
