#include "model/drawings.hpp"

#include "core/errors.hpp"
#include "drawing/outline.hpp"
#include "features/feature.hpp"
#include "file/checksum.hpp"
#include "model/drawing_sketches.hpp"
#include "model/links.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <map>
#include <numbers>
#include <optional>
#include <set>
#include <string>
#include <type_traits>
#include <variant>
#include <vector>

namespace hc::model {

namespace {

namespace err = protocol::err;

// The longest name of a drawing (app/src/document/drawings.ts, MAX_DRAWING_NAME_LENGTH). The application counts UTF-16 units, so no name it takes has more characters.
constexpr std::size_t kMaxNameChars = 80;

[[noreturn]] void bad(const std::string& message) { throw EngineError(err::kBadDocument, message); }

std::string at(const std::string& list, std::size_t i) { return list + "[" + std::to_string(i) + "]"; }

// Unicode code points of a UTF-8 text: every byte but the continuation bytes.
std::size_t characterCount(const std::string& text) {
    return static_cast<std::size_t>(std::count_if(text.begin(), text.end(), [](char ch) { return (static_cast<unsigned char>(ch) & 0xC0u) != 0x80u; }));
}

void checkCount(std::size_t count, std::size_t allowed, const std::string& path) {
    if (count > allowed) bad(path + " has " + std::to_string(count) + " entries; at most " + std::to_string(allowed) + " are allowed.");
}

void checkText(const std::string& text, std::size_t allowed, const std::string& path) {
    const std::size_t chars = characterCount(text);
    if (chars > allowed) bad(path + " has " + std::to_string(chars) + " characters; it has at most " + std::to_string(allowed) + ".");
    if (hasHiddenCharacter(text)) bad(path + " has a line break or another character that is not seen.");
}

void checkText(const std::optional<std::string>& text, const std::string& path) {
    if (text) checkText(*text, protocol::kMaxDrawingTextChars, path);
}

// Also false for a value that is not a number.
void checkOnPaper(double value, const std::string& path) {
    if (!(std::abs(value) <= static_cast<double>(protocol::kMaxDrawingPaperMm)))
        bad(path + " is " + protocol::describeJson(value) + "; on a sheet it is at most " + std::to_string(protocol::kMaxDrawingPaperMm) + " mm.");
}

void checkPoint(const protocol::DrawingPoint& p, const std::string& path) {
    checkOnPaper(p.x, path + ".x");
    checkOnPaper(p.y, path + ".y");
}

// A size or a place in the model: the range every number of a drawing in mm of the model has. Also false for a value that is not a number.
void checkInModel(double value, double low, const std::string& path) {
    if (!(value >= low && value <= 1e7)) bad(path + " is " + protocol::describeJson(value) + ", which is no place and no size in the model.");
}

void checkInModel(const std::optional<double>& value, const std::string& path) {
    if (value) checkInModel(*value, -1e7, path);
}

// Counts the references of a sheet, or of a whole drawing, to the model and checks the way of each. all: where those of the drawing are counted.
class References {
public:
    References(std::string path, std::size_t most, References* all = nullptr) : path_(std::move(path)), most_(most), all_(all) {}

    void add(const protocol::DrawingBodyRef& ref) {
        count();
        if (ref.path && ref.path->size() > protocol::kMaxComponentDepth)
            bad(path_ + ": a way to a body has " + std::to_string(ref.path->size()) + " occurrences; it has at most " + std::to_string(protocol::kMaxComponentDepth) + ".");
    }

    void add(const protocol::DrawingAnchor& anchor, const std::string& where) {
        std::visit(
            [&](const auto& a) {
                using Anchor = std::decay_t<decltype(a)>;
                if constexpr (std::is_same_v<Anchor, protocol::DrawingExtentAnchor>) {
                    if (!a.bodies) return count();
                    if (a.bodies->empty()) bad(where + ".bodies must not be empty.");
                    for (const auto& ref : *a.bodies) add(ref);
                } else {
                    add(a.at);
                }
            },
            anchor);
    }

private:
    void count() {
        if (++count_ > most_) bad(path_ + " has more than " + std::to_string(most_) + " references to the model.");
        if (all_) all_->count();
    }

    std::string path_;
    std::size_t most_;
    References* all_;
    std::size_t count_ = 0;
};

bool isEdgeOrFace(const protocol::DrawingAnchor& a) {
    return std::holds_alternative<protocol::DrawingEdgeAnchor>(a) || std::holds_alternative<protocol::DrawingFaceAnchor>(a);
}

// What an edge, a corner or a face is called, whichever side of it is meant: the same for two references to one thing. Not for an extent.
std::vector<std::string> thingKey(const protocol::DrawingAnchor& anchor) {
    std::vector<std::string> out;
    std::visit(
        [&](const auto& a) {
            using Anchor = std::decay_t<decltype(a)>;
            if constexpr (std::is_same_v<Anchor, protocol::DrawingExtentAnchor>) return;
            else {
                if constexpr (std::is_same_v<Anchor, protocol::DrawingEdgeAnchor>) out = {a.kind, a.edge, a.at.body};
                else if constexpr (std::is_same_v<Anchor, protocol::DrawingVertexAnchor>) out = {a.kind, a.vertex, a.at.body};
                else out = {a.kind, a.face, a.at.body};
                if (a.at.path) out.insert(out.end(), a.at.path->begin(), a.at.path->end());
            }
        },
        anchor);
    return out;
}

bool allOf(const std::string& text, std::size_t begin, std::size_t end, char low, char high) {
    return std::all_of(text.begin() + static_cast<std::ptrdiff_t>(begin), text.begin() + static_cast<std::ptrdiff_t>(end), [&](char c) { return c >= low && c <= high; });
}

// What a section, a detail or a datum is called.
bool isLetter(const std::string& text) { return !text.empty() && text.size() <= 2 && allOf(text, 0, text.size(), 'A', 'Z'); }

bool isBlank(const std::string& text) { return text.find_first_not_of(' ') == std::string::npos; }

// A tolerance class of ISO 286: one or two letters of one case, then one or two digits. Whether there are values for it is not asked here.
bool isFitCode(const std::string& code) {
    const std::size_t digits = std::min(code.find_first_of("0123456789"), code.size());
    const std::size_t grade = code.size() - digits;
    return digits >= 1 && digits <= 2 && grade >= 1 && grade <= 2 && allOf(code, digits, code.size(), '0', '9') && (allOf(code, 0, digits, 'A', 'Z') || allOf(code, 0, digits, 'a', 'z'));
}

bool isHoleCode(const std::string& code) { return code.front() >= 'A' && code.front() <= 'Z'; }

// The number of a dimension: how it is written, and how far the size may be off.
void checkTolerance(const protocol::DrawingDimension& d, const std::string& path) {
    if (d.full && d.kind != "diameter") bad(path + ".full belongs to a diameter only.");
    if (d.exact && (d.tolerance || d.bracket)) bad(path + ".exact does not go with a tolerance or brackets.");
    if (!d.tolerance) return;
    const std::string where = path + ".tolerance";
    if (d.bracket) bad(where + " does not go with brackets.");
    const auto value = [&](double n, const char* field) {
        checkInModel(n, -1e7, where + "." + field);
        if (d.kind == "angle" && std::abs(n) > 360.0) bad(where + " is more than 360 degrees.");
    };
    if (const auto* even = std::get_if<protocol::DrawingToleranceEven>(&*d.tolerance)) {
        value(even->value, "value");
        if (!(even->value > 0.0)) bad(where + ".value is not above 0.");
    } else if (const auto* range = std::get_if<protocol::DrawingToleranceRange>(&*d.tolerance)) {
        value(range->upper, "upper");
        value(range->lower, "lower");
        if (!(range->upper >= range->lower)) bad(where + ".upper lies below lower.");
    } else if (const auto* fit = std::get_if<protocol::DrawingToleranceFit>(&*d.tolerance)) {
        if (d.kind != "distance" && d.kind != "thickness" && d.kind != "diameter") bad(where + ".kind fit does not go with a " + d.kind + ".");
        if (!isFitCode(fit->code)) bad(where + ".code is no tolerance class such as H7 or g6.");
        if (fit->partner && !isFitCode(*fit->partner)) bad(where + ".partner is no tolerance class such as H7 or g6.");
        if (fit->partner && isHoleCode(*fit->partner) == isHoleCode(fit->code)) bad(where + ".partner goes with a hole when code is one of a shaft, and the other way round.");
    }
}

// What a text said about a hole.
void checkHoleNumbers(const std::optional<protocol::DrawingHoleNumbers>& said, const std::string& where) {
    if (!said) return;
    const protocol::DrawingHoleNumbers& hole = *said;
    const auto size = [&](const std::optional<double>& n, double most, const std::string& field) {
        if (n && !(*n >= 0.0 && *n <= most)) bad(where + field + " is " + protocol::describeJson(*n) + ", which is no size of a hole.");
    };
    size(hole.depth, 1e7, ".depth");
    size(hole.diameter, 1e7, ".diameter");
    if (hole.through && hole.depth) bad(where + ".depth does not go with through.");
    if (hole.whole.has_value() != hole.diameter.has_value()) bad(where + ".diameter " + (hole.whole ? "is missing; the whole text of a hole has one." : "belongs to the whole text of a hole only."));
    if (!hole.whole && (hole.sink || hole.thread)) bad(where + (hole.sink ? ".sink" : ".thread") + " belongs to the whole text of a hole only.");
    if (hole.sink) {
        size(hole.sink->diameter, 1e7, ".sink.diameter");
        size(hole.sink->depth, 1e7, ".sink.depth");
        size(hole.sink->angle, 180.0, ".sink.angle");
        if (hole.sink->depth.has_value() == hole.sink->angle.has_value()) bad(where + ".sink has either a depth or an angle.");
    }
    if (hole.thread) {
        size(hole.thread->pitch, 1e7, ".thread.pitch");
        size(hole.thread->length, 1e7, ".thread.length");
        if (isBlank(hole.thread->size)) bad(where + ".thread.size is empty.");
        checkText(hole.thread->size, protocol::kMaxDrawingTextChars, where + ".thread.size");
    }
}

void checkDimension(const protocol::DrawingDimension& d, const std::string& path, References& refs) {
    const bool distance = d.kind == "distance";
    const bool angle = d.kind == "angle";
    const bool between = distance || angle || d.kind == "thickness";
    const bool round = d.kind == "diameter" || d.kind == "radius";
    const bool chamfer = d.kind == "chamfer";
    if (between != d.b.has_value()) bad(path + ".b " + (between ? "is missing; a distance, a thickness and an angle have two ends." : "belongs to a distance, a thickness or an angle only."));
    if (d.axis && !distance) bad(path + ".axis belongs to a distance only.");
    const bool counts = round || chamfer;
    if (d.more && (!counts || d.more->empty())) bad(path + ".more " + (!counts ? "belongs to a diameter, a radius or a chamfer only." : "must not be empty."));
    if (!std::isfinite(d.was) || d.was < 0.0 || d.was > (angle ? 360.0 : 1e7)) bad(path + ".was is " + protocol::describeJson(d.was) + ", which is no size of a dimension.");
    if (chamfer != d.wasAngle.has_value()) bad(path + ".wasAngle " + (chamfer ? "is missing; a chamfer has an angle." : "belongs to a chamfer only."));
    if (d.wasAngle && !(*d.wasAngle >= 0.0 && *d.wasAngle <= 90.0)) bad(path + ".wasAngle is " + protocol::describeJson(*d.wasAngle) + ", which is no angle of a chamfer.");
    if (d.wasHole && d.kind != "diameter") bad(path + ".wasHole belongs to a diameter only.");
    checkHoleNumbers(d.wasHole, path + ".wasHole");
    if (d.ordinate && (!distance || !d.axis || d.textAt)) bad(path + ".ordinate goes with a distance along an axis only, and not with textAt.");
    if (chamfer) {
        const auto isFace = [](const protocol::DrawingAnchor& a) {
            const auto* face = std::get_if<protocol::DrawingFaceAnchor>(&a);
            return face && !face->side;
        };
        if (!isFace(d.a) || (d.more && !std::all_of(d.more->begin(), d.more->end(), isFace))) bad(path + ": a chamfer is attached to its face.");
    }
    const bool placed = distance ? std::holds_alternative<protocol::DrawingRowPlace>(d.place) || std::holds_alternative<protocol::DrawingLinePlace>(d.place)
                        : angle  ? std::holds_alternative<protocol::DrawingArcPlace>(d.place)
                                 : std::holds_alternative<protocol::DrawingLeaderPlace>(d.place);
    if (!placed) bad(path + ".place does not go with a " + d.kind + ".");
    if (const auto* line = std::get_if<protocol::DrawingLinePlace>(&d.place)) checkOnPaper(line->offset, path + ".place.offset");
    if (const auto* leader = std::get_if<protocol::DrawingLeaderPlace>(&d.place)) checkPoint(leader->to, path + ".place.to");
    if (const auto* arc = std::get_if<protocol::DrawingArcPlace>(&d.place)) {
        checkOnPaper(arc->radius, path + ".place.radius");
        if (!(arc->radius > 0.0)) bad(path + ".place.radius is not above 0.");
    }
    const auto anchor = [&](const protocol::DrawingAnchor& a, const std::string& where) {
        refs.add(a, where);
        if (angle && !isEdgeOrFace(a)) bad(where + ": an angle lies between edges and faces.");
        if (round && !isEdgeOrFace(a)) bad(where + ": a " + d.kind + " is attached to a round edge or face.");
    };
    anchor(d.a, path + ".a");
    if (d.b) anchor(*d.b, path + ".b");
    if (d.more)
        for (std::size_t i = 0; i < d.more->size(); ++i) anchor((*d.more)[i], at(path + ".more", i));
    checkTolerance(d, path);
    checkText(d.before, path + ".before");
    checkText(d.after, path + ".after");
}

bool isDerived(const protocol::DrawingView& v) { return v.kind == "section" || v.kind == "detail" || v.kind == "auxiliary"; }

bool isSide(const protocol::DrawingView& v) { return !isDerived(v) && v.kind != "pictorial"; }

// The name of a kind of view in a sentence.
std::string viewWords(const protocol::DrawingView& v) { return (v.kind == "auxiliary" ? "an auxiliary view" : "a " + v.kind); }

void checkName(const std::string& name, const std::string& path) {
    if (isBlank(name)) bad(path + " is empty.");
    checkText(name, kMaxNameChars, path);
}

void checkHold(const std::optional<protocol::DrawingHold>& hold, const std::string& path, References& refs, const char* field = ".hold") {
    if (!hold) return;
    const std::string where = path + field;
    if (std::holds_alternative<protocol::DrawingExtentAnchor>(hold->anchor)) bad(where + " hangs on an extent, which has no point.");
    refs.add(hold->anchor, where + ".anchor");
    checkInModel(hold->u, -1e7, where + ".u");
    checkInModel(hold->v, -1e7, where + ".v");
}

// The shortest way from a bend to the point behind it, in mm of the model.
constexpr double kLeastBendWay = 0.001;

// The bend of a line of one piece whose numbers are checked.
void checkBend(const protocol::DrawingCut& cut, const protocol::DrawingBend& bend, const std::string& path, References& refs) {
    if (cut.legs.size() > 1 || cut.half) bad(path + " goes with a line of one piece only, and not with half.");
    if (cut.end) bad(path + " does not go with end of the line; it has its own.");
    checkInModel(bend.at, -1e7, path + ".at");
    if (cut.start && !(*cut.start < bend.at)) bad(path + " does not lie behind the start of the line.");
    checkInModel(bend.to.u, -1e7, path + ".to.u");
    checkInModel(bend.to.v, -1e7, path + ".to.v");
    if (bend.end) {
        checkInModel(*bend.end, 0.0, path + ".end");
        if (!(*bend.end > 0.0)) bad(path + ".end is not above 0.");
    }
    checkHold(bend.hold, path, refs);
    checkHold(bend.toHold, path, refs, ".toHold");
    // The sine of the smallest angle the line turns off by, and of the largest one, 1 and 179 degrees; a little less, so that these two are taken.
    static const double leastSine = std::sin(std::numbers::pi / 180.0) - 1e-9;
    const double across = cut.legs.front().at;
    const double u = bend.to.u - (cut.along.u * bend.at - cut.along.v * across), v = bend.to.v - (cut.along.v * bend.at + cut.along.u * across);
    const double way = std::sqrt(u * u + v * v);
    if (!(way >= kLeastBendWay)) bad(path + ".to lies at the bend itself.");
    if (!(std::abs(cut.along.u * v - cut.along.v * u) / way >= leastSine)) bad(path + ".to: the line turns off by less than 1 or more than 179 degrees.");
}

void checkCut(const protocol::DrawingCut& cut, const std::string& path, References& refs) {
    if (!(std::abs(std::hypot(cut.along.u, cut.along.v) - 1.0) <= 1e-6)) bad(path + ".along has not the length 1.");
    if (cut.legs.empty() || cut.legs.size() > protocol::kMaxDrawingCutLegs)
        bad(path + ".legs holds " + std::to_string(cut.legs.size()) + " pieces; a cutting line has from 1 to " + std::to_string(protocol::kMaxDrawingCutLegs) + ".");
    std::optional<double> before;  // where the last piece begins, once there is one before it
    for (std::size_t i = 0; i < cut.legs.size(); ++i) {
        const auto& leg = cut.legs[i];
        const std::string where = at(path + ".legs", i);
        const bool last = i + 1 == cut.legs.size();
        if (last != !leg.to) bad(where + ".to " + (last ? "belongs to the pieces before the last one only." : "is missing; only the last piece has no end."));
        checkInModel(leg.at, -1e7, where + ".at");
        checkInModel(leg.to, where + ".to");
        if (leg.to && before && !(*leg.to > *before)) bad(where + ".to does not lie behind the piece before.");
        if (leg.to) before = leg.to;
        checkHold(leg.hold, where, refs);
    }
    checkInModel(cut.start, path + ".start");
    checkInModel(cut.end, path + ".end");
    if (cut.start && cut.legs.front().to && !(*cut.start < *cut.legs.front().to)) bad(path + ".start does not lie before the end of the first piece.");
    if (cut.end && ((before && !(*cut.end > *before)) || (cut.start && !(*cut.end > *cut.start)))) bad(path + ".end does not lie behind the beginning of the last piece.");
    if (cut.bend) checkBend(cut, *cut.bend, path + ".bend", refs);
    if (!cut.half) return;
    if (cut.legs.size() > 1) bad(path + ".half goes with a line of one piece only.");
    checkInModel(cut.half->at, -1e7, path + ".half.at");
    checkHold(cut.half->hold, path + ".half", refs);
}

void checkBrokenOut(const std::vector<protocol::DrawingBrokenOut>& list, const std::string& path, References& refs) {
    if (list.empty() || list.size() > protocol::kMaxDrawingBrokenOuts)
        bad(path + " holds " + std::to_string(list.size()) + " places; a view is broken out at from 1 to " + std::to_string(protocol::kMaxDrawingBrokenOuts) + ".");
    for (std::size_t i = 0; i < list.size(); ++i) {
        const auto& b = list[i];
        const std::string where = at(path, i);
        if (b.outline.size() < 3 || b.outline.size() > protocol::kMaxDrawingOutlinePoints)
            bad(where + ".outline has " + std::to_string(b.outline.size()) + " corners; an outline has from 3 to " + std::to_string(protocol::kMaxDrawingOutlinePoints) + ".");
        for (std::size_t k = 0; k < b.outline.size(); ++k) {
            checkInModel(b.outline[k].u, -1e7, at(where + ".outline", k) + ".u");
            checkInModel(b.outline[k].v, -1e7, at(where + ".outline", k) + ".v");
        }
        const auto issue = drawing::outlineIssue(b.outline);
        if (issue == drawing::OutlineIssue::Crosses) bad(where + ".outline crosses or touches itself.");
        if (issue == drawing::OutlineIssue::Flat) bad(where + ".outline encloses nothing.");
        checkHold(b.hold, where, refs);
        checkInModel(b.depth, -1e7, where + ".depth");
        if (!b.depthHold) continue;
        if (std::holds_alternative<protocol::DrawingExtentAnchor>(*b.depthHold)) bad(where + ".depthHold hangs on an extent, which has no point.");
        refs.add(*b.depthHold, where + ".depthHold");
    }
}

// The pieces that stay in the middle of a shortened view.
void checkKeep(const std::vector<protocol::DrawingStretch>& keep, const std::string& path) {
    if (keep.empty() || keep.size() > protocol::kMaxDrawingStretches)
        bad(path + " holds " + std::to_string(keep.size()) + " pieces; from 1 to " + std::to_string(protocol::kMaxDrawingStretches) + " stay in the middle.");
    for (std::size_t i = 0; i < keep.size(); ++i) {
        const std::string where = at(path, i);
        checkInModel(keep[i].from, -1e7, where + ".from");
        checkInModel(keep[i].to, -1e7, where + ".to");
        if (!(keep[i].to > keep[i].from)) bad(where + ".to does not lie behind from.");
        if (i > 0 && !(keep[i].from > keep[i - 1].to)) bad(where + ".from does not lie behind the piece before.");
    }
}

// What only views of some kinds have, and what each of them must have. from: the view it is taken from or placed beside, null when it names none of the sheet.
void checkDerived(const protocol::DrawingView& v, const protocol::DrawingView* from, const std::string& path, References& refs) {
    const bool derived = isDerived(v), section = v.kind == "section", detail = v.kind == "detail", auxiliary = v.kind == "auxiliary", pictorial = v.kind == "pictorial";
    // may: it can be there and need not.
    const auto belongs = [&](const char* field, bool there, bool wanted, const char* to, bool may = false) {
        if (there ? !wanted && !may : wanted) bad(path + "." + field + (wanted ? " is missing; " + viewWords(v) + " has one." : std::string(" belongs to ") + to + " only."));
    };
    belongs("letter", v.letter.has_value(), derived, "a section, a detail or an auxiliary view");
    belongs("cut", v.cut.has_value(), section, "a section");
    belongs("circle", v.circle.has_value(), detail, "a detail");
    belongs("scale", v.scale.has_value(), detail, "a detail, an auxiliary or a pictorial view", auxiliary || pictorial);
    belongs("facing", v.facing.has_value(), auxiliary, "an auxiliary view");
    belongs("explode", v.explode.has_value(), false, "a pictorial view", pictorial);
    belongs("shaded", v.shaded.has_value(), false, "a pictorial view", pictorial);
    if (v.letter && !isLetter(*v.letter)) bad(path + ".letter is not one or two letters from A to Z.");
    if (derived && !v.from) bad(path + ".from is missing; " + viewWords(v) + " is taken from another view.");
    if (from && (section || auxiliary) && !isSide(*from)) bad(path + ".from names a " + from->kind + " view; " + viewWords(v) + " is taken from one of the six sides.");
    if (from && detail && from->kind == "detail") bad(path + ".from names a detail; no detail is taken from another one.");
    if (from && detail && from->cut && from->cut->bend) bad(path + ".from names a section with a bend; no detail is taken from it.");
    if (from && !derived && isDerived(*from)) bad(path + ".from names " + viewWords(*from) + "; only the other views are placed beside each other.");
    if (v.cut) checkCut(*v.cut, path + ".cut", refs);
    if (v.circle) {
        checkInModel(v.circle->u, -1e7, path + ".circle.u");
        checkInModel(v.circle->v, -1e7, path + ".circle.v");
        checkInModel(v.circle->radius, 0.0, path + ".circle.radius");
        if (!(v.circle->radius > 0.0)) bad(path + ".circle.radius is not above 0.");
        checkHold(v.circle->hold, path + ".circle", refs);
    }
    if (v.shorten) {
        if (pictorial || detail) bad(path + ".shorten does not go with a " + v.kind + " view.");
        if (v.cut && v.cut->bend) bad(path + ".shorten does not go with a section that has a bend.");
        checkInModel(v.shorten->low, 0.0, path + ".shorten.low");
        checkInModel(v.shorten->high, 0.0, path + ".shorten.high");
        if (!(v.shorten->low > 0.0 && v.shorten->high > 0.0)) bad(path + ".shorten leaves nothing of an end.");
        if (v.shorten->keep) checkKeep(*v.shorten->keep, path + ".shorten.keep");
    }
    if (v.brokenOut) {
        if (!isSide(v) || v.shorten) bad(path + ".brokenOut goes with one of the six sides only, and not with one that is shortened.");
        checkBrokenOut(*v.brokenOut, path + ".brokenOut", refs);
    }
    if (v.facing) {
        if (v.facing->face.side) bad(path + ".facing.face has a side; a view looks at the whole face.");
        refs.add(v.facing->face.at);
        const auto& last = v.facing->last;
        if (!(std::abs(std::hypot(last.x, last.y, last.z) - 1.0) <= 1e-6)) bad(path + ".facing.last has not the length 1.");
    }
    if (v.explode) {
        if (!(v.explode->amount >= 0.0 && v.explode->amount <= 1.0)) bad(path + ".explode.amount is " + protocol::describeJson(v.explode->amount) + "; it lies from 0 to 1.");
        if (v.explode->noGuide && v.explode->noGuide->empty()) bad(path + ".explode.noGuide must not be empty.");
        if (v.explode->noGuide)
            for (const auto& ref : *v.explode->noGuide) refs.add(ref);
    }
}

using ViewsById = std::map<std::string, const protocol::DrawingView*>;

ViewsById byId(const std::vector<protocol::DrawingView>& views) {
    ViewsById out;
    for (const auto& v : views) out[v.id] = &v;
    return out;
}

const protocol::DrawingView* findView(const ViewsById& views, const std::string& id) {
    const auto it = views.find(id);
    return it == views.end() ? nullptr : it->second;
}

void checkViews(const std::vector<protocol::DrawingView>& views, const std::string& path, References& refs) {
    const ViewsById known = byId(views);
    std::set<std::string> letters;
    std::map<std::string, std::string> from;  // by view; empty: it stands by itself
    for (const auto& v : views) from[v.id] = v.from.value_or("");
    for (std::size_t i = 0; i < views.size(); ++i) {
        const auto& v = views[i];
        const std::string where = at(path, i);
        if (v.place) checkPoint(*v.place, where + ".place");
        for (const auto& line : v.shown) refs.add(line.at);
        for (const auto& line : v.sight) refs.add(line.at);
        for (const auto& lines : v.omitted) std::visit([&](const auto& l) { refs.add(l.at); }, lines);
        checkDerived(v, v.from ? findView(known, *v.from) : nullptr, where, refs);
        if (v.letter && !letters.insert(*v.letter).second) bad(path + " uses the letter " + *v.letter + " twice.");
        if (!v.from) continue;
        if (!from.count(*v.from)) bad(where + ".from names \"" + *v.from + "\", which is no view of this sheet.");
        // A way that is longer than there are views goes round in a circle.
        std::string way = v.id;
        for (std::size_t n = 0; n <= views.size() && !way.empty(); ++n) {
            const auto next = from.find(way);
            way = next == from.end() ? std::string() : next->second;
        }
        if (!way.empty()) bad(where + ".from leads back to where it started.");
    }
}

// The logo in the title block or another picture on a sheet.
void checkPicture(const protocol::SurfacePicture& picture, const std::string& path) {
    if (!file::isSha256Hex(picture.checksum)) bad(path + ".checksum is no checksum (64 lowercase hex characters).");
    if (picture.bytes > static_cast<std::int64_t>(protocol::kMaxDrawingLogoBytes))
        bad(path + " is " + std::to_string(picture.bytes) + " bytes long; a picture on a sheet has at most " + std::to_string(protocol::kMaxDrawingLogoBytes) + ".");
    if (std::max(picture.width, picture.height) > static_cast<std::int64_t>(protocol::kMaxDrawingLogoPixels))
        bad(path + " is " + std::to_string(picture.width) + " x " + std::to_string(picture.height) + " pixels large; a picture on a sheet is at most " +
            std::to_string(protocol::kMaxDrawingLogoPixels) + " pixels wide and high.");
}

void checkShare(double share, const std::string& path) {
    if (!(share >= 0.0 && share <= 1.0)) bad(path + " is " + protocol::describeJson(share) + "; it lies from 0 to 1.");
}

// The numbers of the parts and the notes with a line. parts: the ids of the rows of the parts list.
void checkMarks(const protocol::DrawingSheet& s, const std::string& path, const std::set<std::string>& parts, References& refs) {
    if (!s.balloons && !s.callouts) return;
    const ViewsById views = byId(s.views);
    if (s.balloons) {
        const std::string list = path + ".balloons";
        if (s.balloons->empty()) bad(list + " must not be empty.");
        checkCount(s.balloons->size(), protocol::kMaxDrawingBalloons, list);
        for (std::size_t i = 0; i < s.balloons->size(); ++i) {
            const auto& b = (*s.balloons)[i];
            const std::string where = at(list, i);
            const auto* view = findView(views, b.view);
            if (!view) bad(where + ".view names \"" + b.view + "\", which is no view of this sheet.");
            if (isDerived(*view)) bad(where + ".view names " + viewWords(*view) + ", which has no numbers.");
            if (!parts.count(b.part)) bad(where + ".part names \"" + b.part + "\", which is no part of the drawing.");
            const auto share = [](double n) { return n >= 0.0 && n <= 1.0; };
            if (b.tip && !(share(b.tip->u) && share(b.tip->v))) bad(where + ".tip lies outside of the body.");
            checkOnPaper(b.place.offset, where + ".place.offset");
            checkOnPaper(b.place.shift, where + ".place.shift");
            refs.add(b.at);
        }
    }
    if (s.callouts) {
        const std::string list = path + ".callouts";
        if (s.callouts->empty()) bad(list + " must not be empty.");
        checkCount(s.callouts->size(), protocol::kMaxDrawingCallouts, list);
        for (std::size_t i = 0; i < s.callouts->size(); ++i) {
            const auto& c = (*s.callouts)[i];
            const std::string where = at(list, i);
            if (!findView(views, c.view)) bad(where + ".view names \"" + c.view + "\", which is no view of this sheet.");
            checkShare(c.share, where + ".share");
            checkText(c.text, protocol::kMaxDrawingTextChars, where + ".text");
            if (isBlank(c.text)) bad(where + ".text must not be empty.");
            checkPoint(c.to, where + ".to");
            std::visit([&](const auto& spot) { refs.add(spot.at); }, c.spot);
        }
    }
}

// A radius or width on the paper.
void checkPaperSize(double value, const std::string& path) {
    if (!(value > 0.0 && value <= static_cast<double>(protocol::kMaxDrawingPaperMm)))
        bad(path + " is " + protocol::describeJson(value) + "; it is above 0 and at most " + std::to_string(protocol::kMaxDrawingPaperMm) + " mm.");
}

void checkPositive(double value, const std::string& path) {
    checkInModel(value, 0.0, path);
    if (!(value > 0.0)) bad(path + " is not above 0.");
}

// Written as 2026-12-31.
bool isDay(const std::string& text) {
    return text.size() == 10 && text[4] == '-' && text[7] == '-' && allOf(text, 0, 4, '0', '9') && allOf(text, 5, 7, '0', '9') && allOf(text, 8, 10, '0', '9');
}

void checkShape(const protocol::DrawingSheetShape& shape, const std::string& path) {
    if (const auto* circle = std::get_if<protocol::DrawingSheetCircle>(&shape)) {
        checkPoint(circle->centre, path + ".centre");
        checkPaperSize(circle->radius, path + ".radius");
    } else if (const auto* line = std::get_if<protocol::DrawingSheetLine>(&shape)) {
        checkPoint(line->a, path + ".a");
        checkPoint(line->b, path + ".b");
        const bool wide = line->a.x != line->b.x, high = line->a.y != line->b.y;
        if (line->kind == "line" ? !wide && !high : !wide || !high) bad(path + " has no size.");
    }
}

void checkSymbol(const protocol::DrawingFrameSymbol& s, const std::string& path) {
    checkPositive(s.value, path + ".value");
    if (s.datums && (s.datums->empty() || s.datums->size() > 3 || !std::all_of(s.datums->begin(), s.datums->end(), isLetter)))
        bad(path + ".datums are not from 1 to 3 times one or two letters from A to Z.");
}

void checkSymbol(const protocol::DrawingDatumSymbol& s, const std::string& path) {
    if (!isLetter(s.letter)) bad(path + ".letter is not one or two letters from A to Z.");
}

void checkSymbol(const protocol::DrawingSurfaceSymbol& s, const std::string& path) {
    if (s.parameter.has_value() != s.value.has_value()) bad(path + ".parameter and value go together.");
    if (s.parameter.has_value() == s.text.has_value()) bad(path + " has either a parameter with its value or a text.");
    if (s.value) checkPositive(*s.value, path + ".value");
    if (s.text && isBlank(*s.text)) bad(path + ".text must not be empty.");
    checkText(s.text, path + ".text");
}

// The other holes of a pitch circle.
void checkPitchCircle(const protocol::DrawingCentre& c, const std::string& path, References& refs) {
    const auto& more = *c.more;
    if (c.b) bad(path + ".more does not go with b.");
    if (more.size() < 2 || more.size() >= protocol::kMaxDrawingHoleRows)
        bad(path + " is a pitch circle through " + std::to_string(more.size() + 1) + " holes; it has from 3 to " + std::to_string(protocol::kMaxDrawingHoleRows) + ".");
    std::set<std::vector<std::string>> holes{thingKey(c.a)};
    for (std::size_t i = 0; i < more.size(); ++i) {
        const std::string where = at(path + ".more", i);
        if (!isEdgeOrFace(more[i])) bad(where + ": a pitch circle goes through round edges or faces, not through another thing.");
        if (!holes.insert(thingKey(more[i])).second) bad(where + " names a hole twice.");
        refs.add(more[i], where);
    }
}

void checkHoleTable(const protocol::DrawingHoleTable& t, const std::string& path, References& refs) {
    if (t.holes.empty() || t.holes.size() > protocol::kMaxDrawingHoleRows)
        bad(path + ".holes holds " + std::to_string(t.holes.size()) + " holes; a table has from 1 to " + std::to_string(protocol::kMaxDrawingHoleRows) + ".");
    const auto origin = [&](const protocol::DrawingAnchor& a, const char* field) {
        if (std::holds_alternative<protocol::DrawingExtentAnchor>(a)) bad(path + field + " is an extent, which has no point.");
        refs.add(a, path + field);
    };
    origin(t.originX, ".originX");
    if (t.originY) origin(*t.originY, ".originY");
    std::set<std::int64_t> numbers;
    for (std::size_t i = 0; i < t.holes.size(); ++i) {
        const auto& h = t.holes[i];
        const std::string where = at(path + ".holes", i);
        if (h.number < 1 || h.number > 9999) bad(where + ".number is " + std::to_string(h.number) + "; it lies from 1 to 9999.");
        if (!numbers.insert(h.number).second) bad(path + ".holes uses the number " + std::to_string(h.number) + " twice.");
        if (!isEdgeOrFace(h.at)) bad(where + ".at is no round edge or face.");
        refs.add(h.at, where + ".at");
        checkInModel(h.was.x, -1e7, where + ".was.x");
        checkInModel(h.was.y, -1e7, where + ".was.y");
        checkHoleNumbers(h.wasHole, where + ".wasHole");
    }
    checkPoint(t.place, path + ".place");
}

// What the user set and drew on a sheet by hand: centre lines, free shapes, pictures, symbols, tables of holes, signs of the table of changes and sketches.
// revisions: the ids of its rows.
void checkHand(const protocol::DrawingSheet& s, const std::string& path, const std::set<std::string>& revisions, References& refs) {
    const ViewsById views = byId(s.views);
    const auto onView = [&](const std::string& view, const std::string& where) {
        if (!findView(views, view)) bad(where + ".view names \"" + view + "\", which is no view of this sheet.");
    };
    // Calls check with every entry of a list that is there and its path.
    const auto each = [&](const auto& list, const char* name, std::size_t most, const auto& check) {
        if (!list) return;
        const std::string where = path + "." + name;
        if (list->empty()) bad(where + " must not be empty.");
        checkCount(list->size(), most, where);
        for (std::size_t i = 0; i < list->size(); ++i) check((*list)[i], at(where, i));
    };
    each(s.centres, "centres", protocol::kMaxDrawingCentres, [&](const protocol::DrawingCentre& c, const std::string& where) {
        onView(c.view, where);
        if (!c.b && !isEdgeOrFace(c.a)) bad(where + ".a: a centre mark is attached to a round edge or face, not to another thing.");
        refs.add(c.a, where + ".a");
        if (c.b) refs.add(*c.b, where + ".b");
        if (c.more) checkPitchCircle(c, where, refs);
    });
    each(s.shapes, "shapes", protocol::kMaxDrawingShapes, checkShape);
    each(s.pictures, "pictures", protocol::kMaxDrawingPictures, [&](const protocol::DrawingSheetPicture& p, const std::string& where) {
        checkPicture(p.picture, where + ".picture");
        checkPoint(p.at, where + ".at");
        checkPaperSize(p.width, where + ".width");
        if (p.made && !isDay(*p.made)) bad(where + ".made is no day such as 2026-12-31.");
    });
    each(s.symbols, "symbols", protocol::kMaxDrawingSymbols, [&](const protocol::DrawingSymbol& symbol, const std::string& where) {
        std::visit(
            [&](const auto& x) {
                onView(x.view, where);
                checkShare(x.share, where + ".share");
                checkPoint(x.to, where + ".to");
                if (x.was) checkPositive(*x.was, where + ".was");
                std::visit([&](const auto& spot) { refs.add(spot.at); }, x.spot);
                checkSymbol(x, where);
            },
            symbol);
    });
    std::set<std::string> tabled;
    each(s.holeTables, "holeTables", protocol::kMaxDrawingHoleTables, [&](const protocol::DrawingHoleTable& t, const std::string& where) {
        onView(t.view, where);
        if (!tabled.insert(t.view).second) bad(path + ".holeTables has two tables for the view \"" + t.view + "\".");
        checkHoleTable(t, where, refs);
    });
    each(s.revisionMarks, "revisionMarks", protocol::kMaxDrawingRevisionMarks, [&](const protocol::DrawingRevisionMark& m, const std::string& where) {
        if (!revisions.count(m.revision)) bad(where + ".revision names \"" + m.revision + "\", which is no row of the table of changes.");
        if (m.view) onView(*m.view, where);
        checkPoint(m.at, where + ".at");
    });
    each(s.sketches, "sketches", protocol::kMaxDrawingSketches, [&](const protocol::DrawingSheetSketch& x, const std::string& where) {
        if (x.view) {
            onView(*x.view, where);
            if (findView(views, *x.view)->kind == "pictorial") bad(where + ".view names a pictorial view; a sketch lies on one that is seen straight.");
        }
        checkSheetSketch(x, where);
        if (!x.refs) return;
        for (const auto& r : *x.refs) std::visit([&](const auto& anchor) { refs.add(anchor.at); }, r.anchor);
    });
}

// The size of a sheet that has one of its own.
void checkPaper(const protocol::DrawingSheet& s, const std::string& path) {
    const bool custom = s.paper == "custom";
    if (custom != s.size.has_value()) bad(path + ".size " + (custom ? "is missing; the paper custom has one." : "belongs to the paper custom only."));
    if (!s.size) return;
    const auto side = [&](double value, const char* field) {
        if (!(value >= static_cast<double>(protocol::kMinDrawingPaperMm) && value <= static_cast<double>(protocol::kMaxDrawingPaperMm)))
            bad(path + ".size." + field + " is " + protocol::describeJson(value) + "; a sheet is from " + std::to_string(protocol::kMinDrawingPaperMm) + " to " + std::to_string(protocol::kMaxDrawingPaperMm) + " mm.");
    };
    side(s.size->width, "width");
    side(s.size->height, "height");
    if (s.landscape ? s.size->width < s.size->height : s.size->width > s.size->height) bad(path + ".landscape does not go with the size of the paper.");
}

void checkRevisions(const std::vector<protocol::DrawingRevision>& rows, const std::string& path) {
    if (rows.empty() || rows.size() > protocol::kMaxDrawingRevisions)
        bad(path + " holds " + std::to_string(rows.size()) + " rows; a table of changes has from 1 to " + std::to_string(protocol::kMaxDrawingRevisions) + ".");
    for (std::size_t i = 0; i < rows.size(); ++i) {
        const auto& r = rows[i];
        const std::string where = at(path, i);
        if (isBlank(r.mark)) bad(where + ".mark must not be empty.");
        checkText(r.mark, protocol::kMaxDrawingTextChars, where + ".mark");
        checkText(r.text, protocol::kMaxDrawingTextChars, where + ".text");
        checkText(r.date, where + ".date");
        checkText(r.name, where + ".name");
    }
}

void checkParts(const std::vector<protocol::DrawingPart>& parts, const std::string& path) {
    if (parts.empty() || parts.size() > protocol::kMaxDrawingParts)
        bad(path + " holds " + std::to_string(parts.size()) + " rows; a parts list has from 1 to " + std::to_string(protocol::kMaxDrawingParts) + ".");
    std::set<std::int64_t> numbers;
    std::set<std::string> bodies;
    for (std::size_t i = 0; i < parts.size(); ++i) {
        const auto& p = parts[i];
        const std::string where = at(path, i);
        if (!numbers.insert(p.number).second) bad(path + " uses the number " + std::to_string(p.number) + " twice.");
        if (p.bodies.empty()) bad(where + ".bodies must not be empty.");
        for (const auto& b : p.bodies) {
            if (!bodies.insert(b).second) bad(path + " names the body \"" + b + "\" twice.");
            if (bodies.size() > protocol::kMaxDrawingPartBodies) bad(path + " names more than " + std::to_string(protocol::kMaxDrawingPartBodies) + " bodies.");
        }
        if (p.name) checkName(*p.name, where + ".name");
        if (!p.size) continue;
        const auto size = [&](double value, const char* field) { checkInModel(value, 0.0, where + ".size." + field); };
        if (const auto* board = std::get_if<protocol::DrawingBoardSize>(&*p.size)) {
            size(board->length, "length");
            size(board->width, "width");
            size(board->thickness, "thickness");
        } else if (const auto* round = std::get_if<protocol::DrawingRoundSize>(&*p.size)) {
            size(round->length, "length");
            size(round->diameter, "diameter");
        }
    }
}

void checkSheet(const protocol::DrawingSheet& s, const std::string& path, const std::set<std::string>& parts, const std::set<std::string>& revisions, References& refs) {
    if (s.name) checkName(*s.name, path + ".name");
    checkCount(s.views.size(), protocol::kMaxDrawingSheetViews, path + ".views");
    checkCount(s.dimensions.size(), protocol::kMaxDrawingDimensions, path + ".dimensions");
    checkCount(s.notes.size(), protocol::kMaxDrawingNotes, path + ".notes");
    if (s.list && (!s.views.empty() || !s.dimensions.empty() || s.balloons || s.callouts || s.centres || s.shapes || s.pictures || s.symbols || s.holeTables || s.revisionMarks || s.sketches || s.scale || s.target))
        bad(path + " is the sheet of the parts list and holds something else.");
    checkPaper(s, path);
    checkViews(s.views, path + ".views", refs);
    checkMarks(s, path, parts, refs);
    checkHand(s, path, revisions, refs);
    for (std::size_t i = 0; i < s.dimensions.size(); ++i) {
        const auto& d = s.dimensions[i];
        const std::string where = at(path + ".dimensions", i);
        const auto view = std::find_if(s.views.begin(), s.views.end(), [&](const auto& v) { return v.id == d.view; });
        if (view == s.views.end()) bad(where + ".view names \"" + d.view + "\", which is no view of this sheet.");
        if (d.arm && !(view->cut && view->cut->bend)) bad(where + ".arm goes with a section that has a bend only.");
        checkDimension(d, where, refs);
    }
    const auto& t = s.title;
    for (const auto& [name, text] : {std::pair{"title", &t.title}, {"material", &t.material}, {"edges", &t.edges}, {"tolerance", &t.tolerance}, {"name", &t.name}, {"date", &t.date}, {"number", &t.number}, {"revision", &t.revision}})
        checkText(*text, path + ".title." + name);
    if (t.general && t.tolerance) bad(path + ".title.general does not go with a tolerance in words.");
    if (const auto* even = t.general ? std::get_if<protocol::DrawingGeneralValue>(&*t.general) : nullptr) checkPositive(even->value, path + ".title.general.value");
    if (t.logo) checkPicture(*t.logo, path + ".title.logo");
    for (std::size_t i = 0; i < s.notes.size(); ++i) checkText(s.notes[i], protocol::kMaxDrawingTextChars, at(path + ".notes", i));
}

void checkFormat(const protocol::HalfCubeDocument& doc, const std::string& field) {
    if (doc.format < static_cast<std::int64_t>(protocol::kDocumentFormatSurfaces))
        bad(field + " belongs to the format version " + std::to_string(protocol::kDocumentFormatSurfaces) + ", but the document has the version " + std::to_string(doc.format) + ".");
}

} // namespace

void claimDrawingIds(const protocol::HalfCubeDocument& doc, features::DocumentScan& scan) {
    if (!doc.drawings) return;
    for (std::size_t i = 0; i < doc.drawings->size(); ++i) {
        const protocol::Drawing& d = (*doc.drawings)[i];
        const std::string path = at("document.drawings", i);
        scan.claim(d.id, path);
        for (std::size_t k = 0; k < d.sheets.size(); ++k) {
            const std::string sheet = at(path + ".sheets", k);
            scan.claim(d.sheets[k].id, sheet);
            for (std::size_t n = 0; n < d.sheets[k].views.size(); ++n) scan.claim(d.sheets[k].views[n].id, at(sheet + ".views", n));
            for (std::size_t n = 0; n < d.sheets[k].dimensions.size(); ++n) scan.claim(d.sheets[k].dimensions[n].id, at(sheet + ".dimensions", n));
            if (const auto& balloons = d.sheets[k].balloons)
                for (std::size_t n = 0; n < balloons->size(); ++n) scan.claim((*balloons)[n].id, at(sheet + ".balloons", n));
            if (const auto& callouts = d.sheets[k].callouts)
                for (std::size_t n = 0; n < callouts->size(); ++n) scan.claim((*callouts)[n].id, at(sheet + ".callouts", n));
            if (const auto& centres = d.sheets[k].centres)
                for (std::size_t n = 0; n < centres->size(); ++n) scan.claim((*centres)[n].id, at(sheet + ".centres", n));
            if (const auto& shapes = d.sheets[k].shapes)
                for (std::size_t n = 0; n < shapes->size(); ++n) scan.claim(std::visit([](const auto& x) { return x.id; }, (*shapes)[n]), at(sheet + ".shapes", n));
            if (const auto& pictures = d.sheets[k].pictures)
                for (std::size_t n = 0; n < pictures->size(); ++n) scan.claim((*pictures)[n].id, at(sheet + ".pictures", n));
            if (const auto& symbols = d.sheets[k].symbols)
                for (std::size_t n = 0; n < symbols->size(); ++n) scan.claim(std::visit([](const auto& x) { return x.id; }, (*symbols)[n]), at(sheet + ".symbols", n));
            if (const auto& tables = d.sheets[k].holeTables)
                for (std::size_t n = 0; n < tables->size(); ++n) scan.claim((*tables)[n].id, at(sheet + ".holeTables", n));
            if (const auto& marks = d.sheets[k].revisionMarks)
                for (std::size_t n = 0; n < marks->size(); ++n) scan.claim((*marks)[n].id, at(sheet + ".revisionMarks", n));
            // What is in a sketch is numbered in the sketch alone.
            if (const auto& sketches = d.sheets[k].sketches)
                for (std::size_t n = 0; n < sketches->size(); ++n) scan.claim((*sketches)[n].id, at(sheet + ".sketches", n));
        }
        if (d.parts)
            for (std::size_t k = 0; k < d.parts->size(); ++k) scan.claim((*d.parts)[k].id, at(path + ".parts", k));
        if (d.revisions)
            for (std::size_t k = 0; k < d.revisions->size(); ++k)
                if ((*d.revisions)[k].id) scan.claim(*(*d.revisions)[k].id, at(path + ".revisions", k));
    }
}

void checkDrawings(const protocol::HalfCubeDocument& doc) {
    if (doc.settings.projection) checkFormat(doc, "document.settings.projection");
    if (!doc.drawings) return;
    checkFormat(doc, "document.drawings");
    checkCount(doc.drawings->size(), protocol::kMaxDrawings, "document.drawings");
    for (std::size_t i = 0; i < doc.drawings->size(); ++i) {
        const protocol::Drawing& d = (*doc.drawings)[i];
        const std::string path = at("document.drawings", i);
        if (d.id.empty()) bad(path + " has an empty id.");
        checkName(d.name, path + ".name");
        if (d.sheets.empty() || d.sheets.size() > protocol::kMaxDrawingSheets)
            bad(path + ".sheets has " + std::to_string(d.sheets.size()) + " entries; a drawing has from 1 to " + std::to_string(protocol::kMaxDrawingSheets) + ".");
        std::set<std::string> parts;
        if (d.parts) {
            checkParts(*d.parts, path + ".parts");
            for (const auto& p : *d.parts) parts.insert(p.id);
        }
        if (std::count_if(d.sheets.begin(), d.sheets.end(), [](const auto& s) { return s.list.has_value(); }) > 1) bad(path + " has more than one sheet of the parts list.");
        std::set<std::string> revisions;
        if (d.revisions) {
            checkRevisions(*d.revisions, path + ".revisions");
            for (const auto& r : *d.revisions)
                if (r.id) revisions.insert(*r.id);
            for (std::size_t k = 0; k < d.sheets.size(); ++k)
                if (d.sheets[k].title.revision) bad(at(path + ".sheets", k) + ".title.revision does not go with a table of changes.");
        }
        References all(path, protocol::kMaxDrawingReferences);
        for (std::size_t k = 0; k < d.sheets.size(); ++k) {
            References refs(at(path + ".sheets", k), protocol::kMaxDrawingAnchors, &all);
            checkSheet(d.sheets[k], at(path + ".sheets", k), parts, revisions, refs);
        }
        if (d.leftOut) {
            if (!d.parts) bad(path + ".leftOut belongs to a drawing with a parts list only.");
            for (const auto& ref : *d.leftOut) all.add(ref);
        }
        if (!d.whole) continue;
        if (d.whole->empty()) bad(path + ".whole must not be empty.");
        for (const auto& ref : *d.whole) all.add(ref);
    }
}

} // namespace hc::model
