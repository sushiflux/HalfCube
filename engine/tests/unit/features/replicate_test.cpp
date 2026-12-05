// The shared copy helper of patterns and mirrors (features/replicate.hpp) without a document: the copy word, the copies of several
// sources at several places in their order with their names and checks (a move, a mirror and a scale), a copy that fails its check
// by name, the search for a copy that touches nothing, and a cancel. Sources from a document and the operations are tested through
// the pattern step (pattern_test.cpp, pattern_naming_test.cpp).
#include "core/errors.hpp"
#include "features/naming_fixture.hpp"
#include "features/replicate.hpp"
#include "naming/copy.hpp"

#include <BRepGProp.hxx>
#include <GProp_GProps.hxx>
#include <gp_Ax2.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <string>
#include <vector>

using namespace hc;
using namespace hc::testing::naming;

namespace {

features::ReplicaSource source(const std::string& object, const model::BodyShape& shape, double volume) {
    features::ReplicaSource s;
    s.object = object;
    s.shape = shape;
    s.volume = volume;
    s.faces = 6;
    s.solids = 1;
    return s;
}

features::ReplicaPlace moved(double dx, const std::string& place) {
    features::ReplicaPlace p;
    p.trsf.SetTranslation(gp_Vec(dx, 0, 0));
    p.word = features::copyWord("f9", place);
    p.label = "place " + place;
    p.refs = {place};
    return p;
}

double volume(const TopoDS_Shape& s) {
    GProp_GProps g;
    BRepGProp::VolumeProperties(s, g);
    return g.Mass();
}

bool hasName(const std::vector<model::Named>& list, const std::string& name) {
    return std::any_of(list.begin(), list.end(), [&](const model::Named& n) { return n.name == name; });
}

} // namespace

TEST_CASE("replicate: the copy word is the step and the place; it never holds the characters of names") {
    CHECK(features::copyWord("f9", "3") == "f9.3");
    CHECK(features::copyWord("f9", "2.1") == "f9.2.1");
    CHECK(features::copyWord("f12", "m") == "f12.m");
    CHECK_THROWS_AS(features::copyWord("f9", ""), EngineError);
    CHECK_THROWS_AS(features::copyWord("f9", "1@2"), EngineError);
    CHECK_THROWS_AS(features::copyWord("f9", "a:b"), EngineError);
}

TEST_CASE("replicate: every source at every place, place by place, each named and checked against its source") {
    const model::BodyShape a = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    const model::BodyShape b = namedBox("f3", gp_Pnt(0, 20, 0), gp_Pnt(5, 30, 4));
    const std::vector<features::ReplicaSource> sources{source("b1", a, 1000.0), source("b2", b, 200.0)};
    features::ReplicaPlace mirror;
    mirror.trsf.SetMirror(gp_Ax2(gp_Pnt(-5, 0, 0), gp_Dir(1, 0, 0)));
    mirror.word = features::copyWord("f9", "m");
    mirror.label = "the mirror image";
    features::ReplicaPlace twice;
    twice.trsf.SetScale(gp_Pnt(0, 0, 0), 2.0);
    twice.word = features::copyWord("f9", "4");
    twice.label = "place 4";
    const std::vector<features::ReplicaPlace> places{moved(30, "1"), mirror, twice};

    const features::Replicas r = features::makeReplicas(sources, places, "f9", "Pattern f9");
    REQUIRE(r.ok());
    REQUIRE(r.tools.size() == 6);
    REQUIRE(r.checks.size() == 6);
    // tools[k]: source k % 2 at place k / 2.
    CHECK(hasName(r.tools[0].faces, "f2:x0@f9.1"));
    CHECK(hasName(r.tools[1].faces, "f3:x0@f9.1"));
    CHECK(hasName(r.tools[2].faces, "f2:x0@f9.m"));
    CHECK(hasName(r.tools[3].edges, "f3:x0|y0@f9.m"));
    CHECK(hasName(r.tools[5].vertices, "f3:x0|y0|z0@f9.4"));
    CHECK(r.tools[0].history.step == "f9");
    CHECK(volume(r.tools[2].shape) == doctest::Approx(1000.0));
    // A scale factor of 2 gives 8 times the volume, and the check expects exactly that.
    CHECK(r.checks[4].volume == doctest::Approx(8000.0));
    REQUIRE(r.checks[4].expectedVolume.has_value());
    CHECK(*r.checks[4].expectedVolume == doctest::Approx(8000.0));
    CHECK(r.checks[5].valid);
}

TEST_CASE("replicate: a copy that does not match its source fails by name; nothing is handed on") {
    const model::BodyShape a = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    // The source claims another volume than it has: its first copy fails the plausibility check.
    const features::Replicas r = features::makeReplicas({source("b1", a, 900.0)}, {moved(30, "1"), moved(60, "2")}, "f9", "Pattern f9");
    REQUIRE_FALSE(r.ok());
    CHECK(r.problem->code == "result_implausible");
    CHECK(r.problem->message.find("Pattern f9 (copy of b1 at place 1)") != std::string::npos);
    CHECK(r.tools.empty());
    REQUIRE(r.check.has_value());
    CHECK(r.check->volume == doctest::Approx(1000.0));
}

TEST_CASE("replicate: the first copy that touches neither the target nor a copy before it") {
    const model::BodyShape target = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    const auto box = [](double x0, double x1, const std::string& w) {
        return hc::naming::transformedCopy(namedBox("f3", gp_Pnt(x0, 0, 0), gp_Pnt(x1, 10, 10)), gp_Trsf(), w, "f9");
    };
    // 10..20 touches the target, 20..30 touches that one, 40..50 touches nothing.
    CHECK_FALSE(features::firstDetachedCopy(target, {box(10, 20, "1"), box(20, 30, "2")}).has_value());
    const auto loose = features::firstDetachedCopy(target, {box(10, 20, "1"), box(40, 50, "3"), box(20, 30, "2")});
    REQUIRE(loose.has_value());
    CHECK(*loose == 1);
    // Overlapping counts as touching.
    CHECK_FALSE(features::firstDetachedCopy(target, {box(5, 15, "1")}).has_value());
}

TEST_CASE("replicate: a cancel stops the copies and the search") {
    const model::BodyShape a = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    try {
        (void)features::makeReplicas({source("b1", a, 1000.0)}, {moved(30, "1")}, "f9", "Pattern f9", [] { return true; });
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(e.code() == "cancelled");
    }
    try {
        (void)features::firstDetachedCopy(a, {hc::naming::transformedCopy(a, gp_Trsf(), "1", "f9")}, [] { return true; });
        FAIL("not cancelled");
    } catch (const EngineError& e) {
        CHECK(e.code() == "cancelled");
    }
    CHECK_THROWS_AS(features::makeReplicas({}, {moved(30, "1")}, "f9", "Pattern f9"), EngineError);
}

TEST_CASE("replicate: the copy limit counts places times the solids of every source, not places times objects") {
    const model::BodyShape a = namedBox("f2", gp_Pnt(0, 0, 0), gp_Pnt(10, 10, 10));
    // A body (one solid) and the tool bodies of a step that are 500 solids (all the copies of an earlier pattern, as one source).
    features::ReplicaSource one = source("b1", a, 1000.0);
    features::ReplicaSource many = source("f9", a, 1000.0);
    many.solids = 500;
    // A source without a solid still costs a copy.
    features::ReplicaSource none = source("f7", a, 0.0);
    none.solids = 0;
    CHECK(features::replicaSolids({one}, 999) == 999.0);
    CHECK(features::replicaSolids({one, many}, 2) == 1002.0);
    CHECK(features::replicaSolids({none}, 3) == 3.0);

    // Up to the limit nothing is said; one more is pattern_too_many with the count and the limit, naming the step.
    CHECK_FALSE(features::replicaCountProblem({one}, 1000, "Pattern f12", "f12", "copies"));
    CHECK_FALSE(features::replicaCountProblem({many}, 2, "Pattern f12", "f12", "copies"));
    const auto over = features::replicaCountProblem({many}, 3, "Pattern f12", "f12", "copies");
    REQUIRE(over);
    CHECK(over->code == protocol::problem::kPatternTooMany);
    REQUIRE(over->refs);
    CHECK(*over->refs == std::vector<std::string>{"f12"});
    REQUIRE(over->values);
    CHECK(over->values->at("copies") == 1500.0);
    CHECK(over->values->at("allowed") == 1000.0);
    CHECK(over->message.find("Pattern f12 would make 1500 solids as copies (3 places times 500 solids") != std::string::npos);
    // A mirror has one place: two sources of 501 solids each are over the limit.
    many.solids = 501;
    const auto mirrored = features::replicaCountProblem({many, many}, 1, "Mirror f13", "f13", "mirror images");
    REQUIRE(mirrored);
    CHECK(mirrored->values->at("copies") == 1002.0);
    CHECK(mirrored->message.find("(1 place times 1002 solids") != std::string::npos);
}
