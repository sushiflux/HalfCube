// A plate with a row of slots whose copies overlap, for the tests of steps that copy the tool bodies of other steps (mirror_test.cpp,
// pattern_test.cpp): the plate b1 100 x 40 x 10 from (0, -20, 0), a slot 16 mm long cut through it (f3, f4) and a pattern of that cut
// along +x (f5, 4 places). With a spacing below 16 mm neighbouring slots overlap, so the pattern's copies taken as one tool (a mirror or
// a pattern of the step f5) are solids that overlap each other.
#pragma once

#include "timeline_support.hpp"

#include <cmath>
#include <numbers>
#include <set>
#include <string>

namespace hc::testing::slots {

inline constexpr double kPlate = 100.0 * 40.0 * 10.0;

// The volume of one slot cut through the plate: (12 x 4 + pi 2^2) x 10.
inline constexpr double kSlot = (48.0 + 4.0 * std::numbers::pi) * 10.0;

// Neighbouring slots 14 apart overlap in a lens: the two half circles of radius 2 whose centres lie 2 apart share the area
// 2 r^2 acos(d / 2r) - (d / 2) sqrt(4 r^2 - d^2) = 8 pi / 3 - 2 sqrt(3), times the thickness 10.
inline const double kLens14 = (8.0 * std::numbers::pi / 3.0 - 2.0 * std::sqrt(3.0)) * 10.0;

// The 18 face names of the 3 copies of the row (places 1 to 3 of f5) as a step copies them: <face>@f5.<place>@<copy word>.
inline std::set<std::string> rowCopyFaces(const std::string& word) {
    std::set<std::string> out;
    for (const char* place : {"1", "2", "3"})
        for (const char* face : {"f4:start", "f4:end", "f4:side:ls1", "f4:side:ls2", "f4:side:as1", "f4:side:as2"})
            out.insert(std::string(face) + "@f5." + place + "@" + word);
    return out;
}

// boxDocument's rectangle 100 x 40 moved down by 20, its corner fixed there instead of on the origin.
inline Json plate() {
    Json s = rectangle(100.0, 40.0);
    for (Json& p : s["points"]) p["y"] = p["y"].get<double>() - 20.0;
    s["constraints"].back() = constraint("k5", "fix", {"p1"});
    return s;
}

// A slot 16 mm long overall: straight from x 50 to 62 at y 3 (ls1) and y 7 (ls2), half circles of radius 2 around (62, 5) (as1) and
// (50, 5) (as2). Every point fixed.
inline Json slot() {
    Json s{{"points", Json::array({point("cs1", 62, 5), point("cs2", 50, 5), point("ss1", 50, 3), point("ss2", 62, 3), point("es2", 62, 7), point("es1", 50, 7)})},
           {"lines", Json::array({line("ls1", "ss1", "ss2"), line("ls2", "es2", "es1")})},
           {"circles", Json::array()},
           {"arcs", Json::array({Json{{"id", "as1"}, {"center", "cs1"}, {"start", "ss2"}, {"end", "es2"}, {"construction", false}},
                                 Json{{"id", "as2"}, {"center", "cs2"}, {"start", "es1"}, {"end", "ss1"}, {"construction", false}}})},
           {"constraints", Json::array()}};
    int k = 0;
    for (const char* p : {"cs1", "cs2", "ss1", "ss2", "es2", "es1"}) s["constraints"].push_back(constraint("ks" + std::to_string(++k), "fix", {p}));
    return s;
}

inline const char* const kSlotRegion = "as1,as2,ls1,ls2";

// A rectangular pattern of the given steps along the origin axis: count places, spacing apart, cut from b1.
inline Json patternOfSteps(const std::string& id, const Json& objects, const char* axis, int count, double spacing) {
    return Json{{"id", id},
                {"type", "pattern"},
                {"name", id},
                {"component", "root"},
                {"source", "steps"},
                {"objects", objects},
                {"layout", "rectangular"},
                {"direction1", {{"kind", "originAxis"}, {"axis", axis}}},
                {"count1", {{"value", count}}},
                {"distribution", "spacing"},
                {"spacing1", mm(spacing)},
                {"operation", "cut"},
                {"body", "b1"}};
}

// The plate, the slot cut through it (f4) and the row of 4 slots spacing apart (f5), then the given steps; listed: the bodies they create.
inline Json slotRowDocument(double spacing, const Json& more = Json::array(), const Json& listed = Json::array()) {
    Json steps = Json::array({sketchStep("f3", slot()), profileExtrude("f4", "f3", kSlotRegion, 10, "cut", "b1"), patternOfSteps("f5", Json::array({"f4"}), "x", 4, spacing)});
    for (const Json& s : more) steps.push_back(s);
    return boxDocument(steps, listed, plate());
}

} // namespace hc::testing::slots
