// The shared pieces the construction definitions are made from (features/construction_defs.hpp, construction_ops.hpp): the line where
// two planes cross, the datum of a plane, and the references a definition reads as a face, a single curve or a chain (addFace,
// addCurve, addChain) with their keys and problems. Through the timeline a test kind stands in for constructionPlane and makes its
// plane from them the way a definition file does, so the pieces are checked whatever the built definitions do with them.
#include "features/construction_defs.hpp"
#include "features/datum_geometry.hpp"
#include "features/naming_fixture.hpp"
#include "model/model.hpp"

#include <gp_Ax1.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <doctest/doctest.h>

#include <cmath>
#include <memory>
#include <numbers>
#include <string>
#include <variant>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
namespace construction = hc::features::construction;

namespace {

void checkPnt(const gp_Pnt& p, double x, double y, double z) { CHECK(p.Distance(gp_Pnt(x, y, z)) < 1e-9); }
void checkDirection(const gp_Dir& d, double x, double y, double z) { CHECK(d.Angle(gp_Dir(x, y, z)) < 1e-9); }

// Stands in for constructionPlane: tangent (a face and a point), normalToCurve (a curve and a point), alongPath (a chain).
class SeamPlane final : public features::FeatureKind {
public:
    const char* type() const override { return "constructionPlane"; }
    bool buildsBodies() const override { return false; }
    void check(const protocol::Feature& f, features::DocumentScan& scan, const std::string& path) const override { builtin().check(f, scan, path); }
    std::vector<std::string> needs(const protocol::Feature& f, const features::StepContext& ctx) const override { return builtin().needs(f, ctx); }
    features::StepKey key(const protocol::Feature& feature, const features::StepContext& ctx) const override {
        const auto& f = features::as<protocol::ConstructionPlaneFeature>(feature);
        features::StepKey k;
        k.text = "test plane\n" + protocol::toJsonValue(f.definition).dump() + resolve(f, ctx)->key;
        return k;
    }
    features::StepOutcome build(const protocol::Feature& feature, const features::StepContext& ctx, const features::Resolved*) const override {
        const auto& f = features::as<protocol::ConstructionPlaneFeature>(feature);
        const auto resolved = resolve(f, ctx);
        if (resolved->problem) return construction::failedStep(*resolved->problem);
        const construction::GeomsResolved& g = construction::geomsOf(*resolved);
        const auto made = [&]() -> construction::Outcome {
            if (std::holds_alternative<protocol::PlaneTangentDefinition>(f.definition)) {
                const auto foot = features::datum::footOnFace(g.faces[0], *g.refs[0].point);
                if (!foot) return construction::Degenerate{"its point has no foot on the face", {}};
                return construction::planeDatum(foot->point, foot->normal);
            }
            if (std::holds_alternative<protocol::PlaneNormalToCurveDefinition>(f.definition)) {
                const auto foot = features::datum::footOnCurve(*g.curves[0].edge, *g.refs[0].point);
                if (!foot) return construction::Degenerate{"its point has no foot on the curve", {}};
                return construction::planeDatum(foot->point, foot->tangent);
            }
            const auto& d = std::get<protocol::PlaneAlongPathDefinition>(f.definition);
            const features::datum::ChainPosition place = features::datum::onChain(construction::edgesOf(g.chains[0]), d.position, d.flip.value_or(false));
            if (!place.at) return construction::Degenerate{"its position is not on the path", {{"length", place.length}}};
            return construction::planeDatum(place.at->Location(), place.at->Direction());
        };
        return construction::stepOutcome(made(), "Construction plane " + f.id, f.id);
    }

private:
    static const features::FeatureKind& builtin() { return *features::builtinRegistry().find("constructionPlane"); }
    static std::unique_ptr<construction::DefinitionResolved> resolve(const protocol::ConstructionPlaneFeature& f, const features::StepContext& ctx) {
        auto out = std::make_unique<construction::GeomsResolved>();
        const construction::DefinitionSite site{"Construction plane " + f.id, f.id};
        if (const auto* t = std::get_if<protocol::PlaneTangentDefinition>(&f.definition)) {
            construction::addFace(*out, t->face, ctx, site, "definition.face");
            construction::addGeom(*out, t->point, features::GeomWant::Point, ctx, site, "definition.point");
        } else if (const auto* n = std::get_if<protocol::PlaneNormalToCurveDefinition>(&f.definition)) {
            construction::addCurve(*out, n->curve, ctx, site, "definition.curve");
            construction::addGeom(*out, n->point, features::GeomWant::Point, ctx, site, "definition.point");
        } else {
            construction::addChain(*out, std::get<protocol::PlaneAlongPathDefinition>(f.definition).path, ctx, site, "definition.path");
        }
        return out;
    }
};

struct Fixture {
    SeamPlane plane;
    ReplacedRegistry kinds{&plane};
    model::Model m{kinds.registry()};
    std::int64_t revision = 0;
    Reply sync(const Json& doc) { return syncModel(m, doc, ++revision); }
};

Json planeStep(const std::string& id, const Json& definition) {
    return {{"id", id}, {"type", "constructionPlane"}, {"name", id}, {"component", "root"}, {"visible", true}, {"definition", definition}};
}
Json faceRef(const char* b, const char* f) { return {{"body", b}, {"face", f}}; }
Json edge(const char* b, const char* e) { return {{"kind", "bodyEdge"}, {"edge", {{"body", b}, {"edge", e}}}}; }
Json vertex(const char* b, const char* v) { return {{"kind", "bodyVertex"}, {"vertex", {{"body", b}, {"vertex", v}}}}; }
const Json kOrigin{{"kind", "originPoint"}};
Json distanceAlong(double d) { return {{"mode", "distance"}, {"distance", mm(d)}}; }

// The box b1 (60 x 40 x 10 at the origin), a cylinder b2 (radius 5 at (100, 0), height 10; sketch f3, extrusion f4), then the steps.
Json withCylinder(const Json& steps) {
    Json all = Json::array({sketchStep("f3", disc("1", 100, 0, 5)), profileExtrude("f4", "f3", "c1", 10, "newBody", "b2")});
    for (const Json& s : steps) all.push_back(s);
    return boxDocument(all, Json::array({body("b2", "f4")}));
}

bool cached(const Reply& r, const char* id) { return stepResult(r, id).value("cached", false); }

void checkDatum(const Reply& r, const char* id, const gp_Pnt& origin, const gp_Dir& direction) {
    INFO("step " << id << ": " << stepResult(r, id).dump());
    REQUIRE(stateOf(r, id) == "ok");
    const Json& d = stepResult(r, id)["datum"];
    checkPnt(gp_Pnt(d["origin"]["x"].get<double>(), d["origin"]["y"].get<double>(), d["origin"]["z"].get<double>()), origin.X(), origin.Y(), origin.Z());
    checkDirection(gp_Dir(d["direction"]["x"].get<double>(), d["direction"]["y"].get<double>(), d["direction"]["z"].get<double>()), direction.X(), direction.Y(), direction.Z());
}

} // namespace

TEST_CASE("construction seam: the line where two planes cross, its direction and its point") {
    // z = 2 and x = 3, their points 10 mm away along y in opposite directions: the line x = 3, z = 2, its point midway at y = 0.
    const auto line = construction::crossingLine(gp_Pln(gp_Pnt(0, -10, 2), gp_Dir(0, 0, 1)), gp_Pln(gp_Pnt(3, 10, 0), gp_Dir(1, 0, 0)));
    REQUIRE(line);
    checkPnt(line->Location(), 3, 0, 2);
    checkDirection(line->Direction(), 0, 1, 0);  // z x x = y

    // 1 degree apart, crossing in the line x = 5, z = 0.
    const double a = std::numbers::pi / 180.0;
    const auto flat = construction::crossingLine(gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), gp_Pln(gp_Pnt(5, 8, 0), gp_Dir(std::sin(a), 0, std::cos(a))));
    REQUIRE(flat);
    checkPnt(flat->Location(), 5, 4, 0);
    checkDirection(flat->Direction(), 0, 1, 0);

    // Parallel, facing the same way or opposite, and one plane twice: no line.
    const gp_Pln ground(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1));
    CHECK_FALSE(construction::crossingLine(ground, gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(0, 0, 1))));
    CHECK_FALSE(construction::crossingLine(ground, gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(0, 0, -1))));
    CHECK_FALSE(construction::crossingLine(ground, ground));
    CHECK_FALSE(construction::crossingLine(ground, gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(1e-8, 0, 1))));

    // Nearly parallel and apart: the line lies far outside the model, which the step's outcome names.
    const auto distant = construction::crossingLine(ground, gp_Pln(gp_Pnt(0, 0, 5), gp_Dir(1e-6, 0, 1)));
    REQUIRE(distant);
    const features::StepOutcome out = construction::stepOutcome(construction::axisDatum(*distant), "Construction axis f3", "f3");
    REQUIRE(out.status.problem);
    CHECK(out.status.problem->code == "extent_exceeded");
}

TEST_CASE("construction seam: the datum of a plane is its point and its normal") {
    const features::StepOutcome out = construction::stepOutcome(construction::planeDatum(gp_Pnt(1, 2, 3), gp_Dir(0, 3, 4)), "Construction plane f3", "f3");
    REQUIRE(out.status.state == "ok");
    REQUIRE(out.status.datum);
    CHECK(out.status.datum->kind == "plane");
    CHECK(out.status.datum->origin.z == 3.0);
    REQUIRE(out.status.datum->direction);
    CHECK(out.status.datum->direction->y == doctest::Approx(0.6));
    CHECK(out.status.datum->direction->z == doctest::Approx(0.8));
}

TEST_CASE("construction seam: a face is read as it lies in its body, again whenever the body changed, and only then") {
    Fixture t;
    const Json doc = withCylinder(Json::array({planeStep("f5", {{"kind", "tangent"}, {"face", faceRef("b2", "f4:side:c1")}, {"point", kOrigin}}),
                                               planeStep("f6", {{"kind", "tangent"}, {"face", faceRef("b1", "f2:start")}, {"point", vertex("b1", "f2:end:p3")}})}));
    const Reply r = t.sync(doc);
    // The side of the cylinder nearest to the origin; the bottom of the box faces down, out of the material.
    checkDatum(r, "f5", gp_Pnt(95, 0, 0), gp_Dir(-1, 0, 0));
    checkDatum(r, "f6", gp_Pnt(60, 40, 0), gp_Dir(0, 0, -1));
    CHECK(cached(t.sync(doc), "f5"));
    // The radius of the cylinder: its face moved, the plane on the box did not.
    Json wider = doc;
    stepOf(wider, "f3")["sketch"] = disc("1", 100, 0, 8);
    const Reply w = t.sync(wider);
    CHECK_FALSE(cached(w, "f5"));
    CHECK(cached(w, "f6"));
    checkDatum(w, "f5", gp_Pnt(92, 0, 0), gp_Dir(-1, 0, 0));
}

TEST_CASE("construction seam: a lost face is named with its field, and the first problem in the order of the fields is the step's") {
    Fixture t;
    const Reply r = t.sync(withCylinder(Json::array({planeStep("f5", {{"kind", "tangent"}, {"face", faceRef("b2", "f4:side:c9")}, {"point", vertex("b1", "f2:end:p9")}}),
                                                     planeStep("f6", {{"kind", "tangent"}, {"face", faceRef("b2", "f4:end")}, {"point", vertex("b1", "f2:end:p9")}}),
                                                     planeStep("f7", {{"kind", "normalToCurve"}, {"curve", edge("b1", "f2:end:l9")}, {"point", kOrigin}}),
                                                     planeStep("f8", {{"kind", "alongPath"},
                                                                      {"path", Json::array({edge("b1", "f2:end:l1"), edge("b1", "f2:end:l9")})},
                                                                      {"position", distanceAlong(5)}})})));
    checkLost(r, "f5", "definition.face");
    checkLost(r, "f6", "definition.point");
    checkLost(r, "f7", "definition.curve");
    checkLost(r, "f8", "definition.path[1]");
}

TEST_CASE("construction seam: a single curve and a chain of body edges follow the box; a position beyond the path has the path's length") {
    Fixture t;
    // Around the corner p2 (60, 0) of the box's top: along l1 towards it, then along l2.
    const Json path = Json::array({edge("b1", "f2:end:l1"), edge("b1", "f2:end:l2")});
    const Json doc = withCylinder(Json::array({planeStep("f5", {{"kind", "normalToCurve"}, {"curve", edge("b2", "f4:end:c1")}, {"point", kOrigin}}),
                                               planeStep("f6", {{"kind", "alongPath"}, {"path", path}, {"position", distanceAlong(70)}}),
                                               planeStep("f7", {{"kind", "alongPath"}, {"path", path}, {"position", distanceAlong(70)}, {"flip", true}}),
                                               planeStep("f8", {{"kind", "alongPath"}, {"path", path}, {"position", distanceAlong(101)}})}));
    const Reply r = t.sync(doc);
    REQUIRE(stateOf(r, "f5") == "ok");
    const Json& foot = stepResult(r, "f5")["datum"];
    CHECK(foot["origin"]["x"].get<double>() == doctest::Approx(95.0));
    CHECK(foot["origin"]["z"].get<double>() == doctest::Approx(10.0));
    CHECK(std::abs(foot["direction"]["y"].get<double>()) == doctest::Approx(1.0));
    checkDatum(r, "f6", gp_Pnt(60, 10, 10), gp_Dir(0, 1, 0));
    checkDatum(r, "f7", gp_Pnt(30, 0, 10), gp_Dir(-1, 0, 0));
    CHECK(problemOf(r, "f8") == "datum_degenerate");
    CHECK(stepResult(r, "f8")["problem"]["values"]["length"].get<double>() == doctest::Approx(100.0));

    // A taller box moves the path, not the circle of the cylinder.
    Json taller = doc;
    stepOf(taller, "f2")["distance"] = mm(30.0);
    const Reply h = t.sync(taller);
    CHECK(cached(h, "f5"));
    CHECK_FALSE(cached(h, "f6"));
    checkDatum(h, "f6", gp_Pnt(60, 10, 30), gp_Dir(0, 1, 0));
}
