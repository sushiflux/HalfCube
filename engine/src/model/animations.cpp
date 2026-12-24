#include "model/animations.hpp"

#include "core/errors.hpp"
#include "features/feature.hpp"
#include "model/document.hpp"

#include <algorithm>
#include <cmath>
#include <string>
#include <type_traits>
#include <variant>

namespace hc::model {

namespace {

namespace err = protocol::err;

[[noreturn]] void bad(const std::string& message) { throw EngineError(err::kBadDocument, message); }

// How far the length of a stored turn may be from 1 (the application takes the same).
constexpr double kTurnTolerance = 1e-6;

std::string at(const std::string& list, std::size_t i) { return list + "[" + std::to_string(i) + "]"; }

// Unicode code points of a UTF-8 text: every byte but the continuation bytes.
std::size_t characterCount(const std::string& text) {
    return static_cast<std::size_t>(std::count_if(text.begin(), text.end(), [](char ch) { return (static_cast<unsigned char>(ch) & 0xC0u) != 0x80u; }));
}

double lengthOf(double x, double y, double z) { return std::hypot(x, y, z); }

// A value within the bounds its field has in the protocol. The generated reader checks those of whole numbers only.
void checkRange(double value, double min, double max, const std::string& path) {
    if (value < min) bad(path + " must be at least " + protocol::describeJson(min) + ", got " + protocol::describeJson(value) + ".");
    if (value > max) bad(path + " must be at most " + protocol::describeJson(max) + ", got " + protocol::describeJson(value) + ".");
}

// A camera that can be set: the rules and the sentences of poseProblems in app/src/document/views.ts.
void checkPose(const protocol::ViewPose& pose, const std::string& path) {
    const double dx = pose.eye.x - pose.target.x, dy = pose.eye.y - pose.target.y, dz = pose.eye.z - pose.target.z;
    const double distance = lengthOf(dx, dy, dz);
    if (distance == 0.0) bad(path + ".eye is the same point as " + path + ".target, so the camera has no direction to look in.");
    const auto& up = pose.up;
    const double upLength = lengthOf(up.x, up.y, up.z);
    if (upLength == 0.0) bad(path + ".up is the zero vector, so the camera has no up direction.");
    const double cross = lengthOf(dy * up.z - dz * up.y, dz * up.x - dx * up.z, dx * up.y - dy * up.x);
    if (cross <= 1e-9 * distance * upLength) bad(path + ".up points along the line of sight (parallel to eye - target), so the screen's up direction is undefined.");
    if (!(pose.orthoHeight > 0.0)) bad(path + ".orthoHeight must be greater than 0, got " + protocol::describeJson(pose.orthoHeight) + ".");
}

template <typename Move>
void checkMove(const Move& m, const std::string& path) {
    const std::string where = path + " (" + m.id + ")";
    if (m.id.empty()) bad(where + " has an empty id.");
    const std::int64_t end = m.start + m.duration;
    if (end > static_cast<std::int64_t>(protocol::kMaxAnimationEndMs))
        bad(where + " ends at " + std::to_string(end) + " ms; a move ends at most " + std::to_string(protocol::kMaxAnimationEndMs) + " ms after the beginning of the animation.");
    constexpr double amount = protocol::kMaxAnimationAmount;
    if constexpr (std::is_same_v<Move, protocol::AnimationJointMove>) checkRange(m.to, -amount, amount, path + ".to");
    if constexpr (std::is_same_v<Move, protocol::AnimationTurntableMove>) checkRange(m.by, -amount, amount, path + ".by");
    if constexpr (std::is_same_v<Move, protocol::AnimationExplodeMove>) {
        checkRange(m.to, 0.0, 1.0, path + ".to");
        if (m.from) checkRange(*m.from, 0.0, 1.0, path + ".from");
    }
    if constexpr (std::is_same_v<Move, protocol::AnimationPlaceMove>) {
        const auto& q = m.turn;
        if (!(std::abs(std::sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) - 1.0) <= kTurnTolerance)) bad(where + ".turn has not the length 1; a turn is a unit quaternion.");
        checkModelExtent(m.offset.x, path + ".offset.x");
        checkModelExtent(m.offset.y, path + ".offset.y");
        checkModelExtent(m.offset.z, path + ".offset.z");
    }
    if constexpr (std::is_same_v<Move, protocol::AnimationTextMove>) {
        if (m.text.empty()) bad(where + ".text is empty.");
        const std::size_t chars = characterCount(m.text);
        if (chars > protocol::kMaxAnimationTextChars)
            bad(where + ".text has " + std::to_string(chars) + " characters; a text has at most " + std::to_string(protocol::kMaxAnimationTextChars) + ".");
    }
}

} // namespace

void claimAnimationIds(const protocol::HalfCubeDocument& doc, features::DocumentScan& scan) {
    if (!doc.animations) return;
    for (std::size_t i = 0; i < doc.animations->size(); ++i) {
        const protocol::Animation& a = (*doc.animations)[i];
        const std::string path = at("document.animations", i);
        scan.claim(a.id, path);
        for (std::size_t k = 0; k < a.moves.size(); ++k)
            std::visit([&](const auto& m) { scan.claim(m.id, at(path + ".moves", k)); }, a.moves[k]);
    }
}

void checkAnimations(const protocol::HalfCubeDocument& doc) {
    if (!doc.animations) return;
    if (doc.format < static_cast<std::int64_t>(protocol::kDocumentFormatAnimations))
        bad("document.animations belongs to the format version " + std::to_string(protocol::kDocumentFormatAnimations) + ", but the document has the version " + std::to_string(doc.format) + ".");
    const auto& list = *doc.animations;
    if (list.size() > protocol::kMaxAnimations)
        bad("document.animations has " + std::to_string(list.size()) + " entries; a document has at most " + std::to_string(protocol::kMaxAnimations) + " animations.");
    for (std::size_t i = 0; i < list.size(); ++i) {
        const protocol::Animation& a = list[i];
        const std::string path = at("document.animations", i);
        const std::string where = path + " (" + a.id + ")";
        if (a.id.empty()) bad(where + " has an empty id.");
        if (a.name.empty()) bad(where + ".name is empty.");
        const std::size_t chars = characterCount(a.name);
        if (chars > protocol::kMaxAnimationNameChars)
            bad(where + ".name has " + std::to_string(chars) + " characters; a name has at most " + std::to_string(protocol::kMaxAnimationNameChars) + ".");
        if (a.startView) checkPose(*a.startView, where + ".startView");
        if (a.moves.size() > protocol::kMaxAnimationMoves)
            bad(where + ".moves has " + std::to_string(a.moves.size()) + " entries; an animation has at most " + std::to_string(protocol::kMaxAnimationMoves) + " moves.");
        for (std::size_t k = 0; k < a.moves.size(); ++k)
            std::visit([&](const auto& m) { checkMove(m, at(path + ".moves", k)); }, a.moves[k]);
    }
}

} // namespace hc::model
