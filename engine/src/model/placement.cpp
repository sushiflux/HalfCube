#include "model/placement.hpp"

#include "core/errors.hpp"

#include <gp_Quaternion.hxx>
#include <gp_Vec.hxx>

#include <array>
#include <cmath>
#include <cstddef>
#include <map>

namespace hc::model {

namespace {

// How far the length of a turn may be from 1 (occurrences.cpp takes the same for a stored one).
constexpr double kTurnTolerance = 1e-6;
// One place per level of components, each at most as far as a stored one, and the body itself.
constexpr double kMaxMove = (static_cast<double>(protocol::kMaxComponentDepth) + 1.0) * static_cast<double>(protocol::kMaxModelExtentMm);

std::array<double, 7> numbersOf(const protocol::OccurrencePlace& p) { return {p.move.x, p.move.y, p.move.z, p.turn.x, p.turn.y, p.turn.z, p.turn.w}; }

} // namespace

gp_Trsf trsfOf(const protocol::OccurrencePlace& place, const std::string& where) {
    for (const double n : numbersOf(place))
        if (!std::isfinite(n)) throw EngineError(protocol::err::kBadMessage, where + " has a number that is not finite.");
    const protocol::Quaternion& q = place.turn;
    const double length = std::sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    if (!(std::abs(length - 1.0) <= kTurnTolerance)) throw EngineError(protocol::err::kBadMessage, where + ".turn has not the length 1; a turn is a unit quaternion.");
    for (const double mm : {place.move.x, place.move.y, place.move.z})
        if (std::abs(mm) > kMaxMove)
            throw EngineError(protocol::err::kLimitExceeded, where + ".move is farther away than the places of all levels of components together can be.").withLimit(LimitInfo{"modelExtent", std::abs(mm), kMaxMove});
    gp_Trsf out;
    const gp_Vec move(place.move.x, place.move.y, place.move.z);
    // A place that only moves stays one for the kernel, which then keeps planes and axes exactly as they are.
    if (q.x == 0.0 && q.y == 0.0 && q.z == 0.0) out.SetTranslation(move);
    else out.SetTransformation(gp_Quaternion(q.x / length, q.y / length, q.z / length, q.w / length), move);
    return out;
}

bool samePlace(const protocol::OccurrencePlace& a, const protocol::OccurrencePlace& b) { return numbersOf(a) == numbersOf(b); }

std::vector<TopLoc_Location> locationsOf(const std::optional<std::vector<protocol::OccurrencePlace>>& at, std::size_t entries, const std::string& what) {
    std::vector<TopLoc_Location> out(entries);
    if (!at) return out;
    if (at->size() != entries)
        throw EngineError(protocol::err::kBadMessage, what + " names " + std::to_string(entries) + " bodies and " + std::to_string(at->size()) + " places; there is one place per body.");
    std::map<std::array<double, 7>, TopLoc_Location> known;
    for (std::size_t i = 0; i < entries; ++i) {
        const gp_Trsf trsf = trsfOf((*at)[i], what + ", at[" + std::to_string(i) + "]");  // checked first: a number that is none has no order in the map
        const auto [it, fresh] = known.try_emplace(numbersOf((*at)[i]));
        if (fresh && trsf.Form() != gp_Identity) it->second = TopLoc_Location(trsf);
        out[i] = it->second;
    }
    return out;
}

} // namespace hc::model
