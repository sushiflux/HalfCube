#include "naming/resolve.hpp"

#include <algorithm>
#include <cstdint>
#include <utility>

namespace hc::naming {

namespace {

bool isDigit(char c) { return c >= '0' && c <= '9'; }

// The positions of the '#' of the trailing piece numbers of a name, innermost (last) first: f2:end#1#2 gives the
// positions of "#2" and "#1"; a name without trailing piece numbers gives none.
std::vector<std::size_t> pieceCuts(const std::string& name) {
    std::vector<std::size_t> cuts;
    std::size_t end = name.size();
    for (;;) {
        std::size_t i = end;
        while (i > 0 && isDigit(name[i - 1])) --i;
        if (i == end || i < 2 || name[i - 1] != '#') break;
        cuts.push_back(i - 1);
        end = i - 1;
    }
    return cuts;
}

// The piece numbers after the first `from` characters of a piece name (f2:end#1#12 after "f2:end": 1, 12).
std::vector<std::uint64_t> pieceNumbers(const std::string& name, std::size_t from) {
    std::vector<std::uint64_t> out;
    for (std::size_t i = from; i < name.size();) {
        ++i;  // the '#'
        std::uint64_t n = 0;
        // Saturates instead of overflowing; piece numbers are small, this only keeps the order defined.
        for (; i < name.size() && isDigit(name[i]); ++i) n = n > (UINT64_MAX - 9) / 10 ? UINT64_MAX : n * 10 + static_cast<std::uint64_t>(name[i] - '0');
        out.push_back(n);
    }
    return out;
}

} // namespace

const char* kindWord(RefKind kind) {
    switch (kind) {
    case RefKind::Face: return "face";
    case RefKind::Edge: return "edge";
    case RefKind::Vertex: return "vertex";
    }
    return "face";
}

bool isPieceOf(const std::string& candidate, const std::string& name) {
    if (name.empty() || candidate.size() <= name.size() || candidate.compare(0, name.size(), name) != 0) return false;
    // The rest must be one or more groups of '#' and at least one digit.
    for (std::size_t i = name.size(); i < candidate.size();) {
        if (candidate[i] != '#') return false;
        const std::size_t digits = ++i;
        while (i < candidate.size() && isDigit(candidate[i])) ++i;
        if (i == digits) return false;
    }
    return true;
}

NameIndex::NameIndex(const std::vector<Named>& parts) : parts_(parts) {
    for (const Named& n : parts_) {
        exact_.emplace(n.name, &n);
        for (const std::size_t cut : pieceCuts(n.name)) piecesOf_[n.name.substr(0, cut)].push_back(&n);
        for (const std::string& name : n.absorbed) {
            absorbedBy_[name].push_back(&n);
            for (const std::size_t cut : pieceCuts(name)) absorbedBy_[name.substr(0, cut)].push_back(&n);
        }
    }
    for (auto& [name, by] : absorbedBy_) {
        std::sort(by.begin(), by.end(), [](const Named* a, const Named* b) { return a->name < b->name; });
        by.erase(std::unique(by.begin(), by.end()), by.end());
    }
    // Pieces by their numbers, so messages and sets do not depend on the order of the body's lists.
    for (auto& [base, pieces] : piecesOf_) {
        const std::size_t from = base.size();
        std::stable_sort(pieces.begin(), pieces.end(),
                         [from](const Named* a, const Named* b) { return pieceNumbers(a->name, from) < pieceNumbers(b->name, from); });
    }
}

Resolution NameIndex::resolve(const std::string& name, RefUse use) const {
    Resolution r;
    // Rule 1: the exact name.
    if (const auto it = exact_.find(name); it != exact_.end()) {
        r.status = Resolution::Status::Found;
        r.parts.push_back(it->second);
        return r;
    }
    // Rule 2: only pieces are left. Rule 3: it went into other parts.
    auto it = piecesOf_.find(name);
    if (it == piecesOf_.end()) {
        it = absorbedBy_.find(name);
        if (it == absorbedBy_.end()) return r;  // rule 4
    }
    const std::vector<const Named*>& pieces = it->second;
    for (const Named* p : pieces) r.pieces.push_back(p->name);
    if (use == RefUse::Set || pieces.size() == 1) {
        r.status = Resolution::Status::Found;
        r.parts = pieces;
        r.throughPieces = true;
    } else {
        r.status = Resolution::Status::Ambiguous;
    }
    return r;
}

std::string NameIndex::shortestName(const Named& part) const {
    const std::vector<std::size_t> cuts = pieceCuts(part.name);
    // Outermost cut first: the shortest name.
    for (auto c = cuts.rbegin(); c != cuts.rend(); ++c) {
        const std::string shorter = part.name.substr(0, *c);
        // Another part carries the shorter name itself: rule 1 would take that one.
        if (exact_.count(shorter)) continue;
        const auto it = piecesOf_.find(shorter);
        if (it != piecesOf_.end() && it->second.size() == 1 && it->second.front() == &part) return shorter;
    }
    return part.name;
}

std::optional<protocol::Problem> referenceProblem(const Resolution& r, const ReferenceSite& site) {
    if (r.found()) return std::nullopt;
    const std::string kind = kindWord(site.kind);
    protocol::Problem p;
    p.refs = std::vector<std::string>{site.body, site.name};
    protocol::ReferenceIssue issue;
    issue.step = site.step;
    issue.field = site.field;
    issue.kind = kind;
    issue.body = site.body;
    issue.name = site.name;
    if (r.status == Resolution::Status::Ambiguous) {
        std::string list;
        for (const std::string& n : r.pieces) list += (list.empty() ? "" : ", ") + n;
        p.code = protocol::problem::kReferenceAmbiguous;
        p.message = site.what + ": an earlier step cut the " + kind + " " + site.name + " of body " + site.body + " into " + std::to_string(r.pieces.size()) +
                    " pieces (" + list + "), and the step refers to exactly one " + kind + "; which piece is meant is not guessed. " + site.action;
        issue.pieces = r.pieces;
    } else {
        p.code = protocol::problem::kReferenceLost;
        p.message = site.what + ": body " + site.body + " has no " + kind + " " + site.name +
                    " and no piece of it at this point of the timeline (an earlier step removed it). " + site.action;
    }
    p.reference = std::move(issue);
    return p;
}

} // namespace hc::naming
