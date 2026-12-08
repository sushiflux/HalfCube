// The naming rules for the construction plane "tangentAngle": the plane follows its cylinder and its reference plane
// when a value before it changes (survives), reports reference_lost for a face or plane that is gone and never takes another one
// (loss), and a plane that nothing uses leaves the mesh keys of the bodies as they were (byte-identical keys). Through model.sync.
#include "features/construction_planes_fixture.hpp"

#include <doctest/doctest.h>

#include <string>

using namespace hc;
using namespace hc::testing;
using namespace hc::testing::naming;
using namespace hc::testing::planes;

namespace {

Json faceOfBox(const char* f) { return {{"kind", "bodyFace"}, {"face", faceRef("b1", f)}}; }

}

TEST_CASE("construction naming tangentAngle: the plane follows the cylinder when its disc changes and the box face it is counted from moves") {
    Client c;
    // The angle is counted from the right side of the box (x = 60, normal +x); the cylinder stands at (100, 0).
    Json doc = withDisc(100, 0, 5, Json::array({tangentAnglePlane("f5", "b2", "f4:side:c1", faceOfBox("f2:side:l2"), 0)}));
    const Reply before = c.sync(doc);
    REQUIRE(before.header["outcome"] == "ok");
    checkPlane(planeOf(before, "f5"), 105, 0, 5, 1, 0, 0);
    // A bigger disc moves the contact line, a higher cylinder the middle of the face.
    stepOf(doc, "f3")["sketch"] = disc("1", 100, 0, 8);
    stepOf(doc, "f4")["distance"] = mm(20.0);
    const Reply after = c.sync(doc);
    REQUIRE(after.header["outcome"] == "ok");
    checkResolved(after, "f5");
    checkPlane(planeOf(after, "f5"), 108, 0, 10, 1, 0, 0);
    // The box gets wider: its right side moves, its normal does not, so the plane stays.
    stepOf(doc, "f1")["sketch"]["constraints"][4]["value"] = mm(80.0);
    const Reply wider = c.sync(doc);
    REQUIRE(wider.header["outcome"] == "ok");
    checkPlane(planeOf(wider, "f5"), 108, 0, 10, 1, 0, 0);
}

TEST_CASE("construction naming tangentAngle: a face or reference plane that is gone is reference_lost, never another one") {
    Client c;
    // The face extrusion joins on the top face of the box and takes its name away.
    const Reply r = c.sync(withDisc(100, 0, 5, Json::array({faceExtrude("f8", "b1", "f2:end", 5), tangentAnglePlane("f5", "b2", "f4:side:c1", faceOfBox("f2:end"), 0),
                                                            tangentAnglePlane("f6", "b2", "f4:side:c1", faceOfBox("f2:side:l2"), 0)})));
    REQUIRE(r.header["type"] == "modelResult");
    checkLost(r, "f5", "definition.plane");
    checkResolved(r, "f6");
    // The cylinder's own face is lost when its body is made later than the step: the name has nothing yet.
    const Reply early = c.sync(boxDocument(Json::array({tangentAnglePlane("f5", "b1", "f2:side:l2", faceOfBox("f2:side:l1"), 0)})));
    checkRefused(early, "f5", "reference_unsuitable");
}

TEST_CASE("construction naming tangentAngle: a plane nobody uses leaves every mesh key as it was") {
    Client c;
    const Json without = withDisc(100, 0, 5, Json::array({faceExtrude("f8", "b1", "f2:end", 5)}));
    const Json with = withDisc(100, 0, 5, Json::array({tangentAnglePlane("f5", "b2", "f4:side:c1", originPlane("xz"), 30), faceExtrude("f8", "b1", "f2:end", 5)}));
    const Reply a = c.sync(without);
    Client fresh;
    const Reply b = fresh.sync(with);
    REQUIRE(a.header["outcome"] == "ok");
    REQUIRE(b.header["outcome"] == "ok");
    for (const char* body : {"b1", "b2"}) {
        CHECK(meshKeyOf(a, body) == meshKeyOf(b, body));
        CHECK(faceNames(a, body) == faceNames(b, body));
        CHECK(edgeNames(a, body) == edgeNames(b, body));
        CHECK(vertexNames(a, body) == vertexNames(b, body));
    }
}
