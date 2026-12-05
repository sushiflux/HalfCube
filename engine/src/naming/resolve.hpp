// Resolving a stored reference to a face, edge or vertex of a body: a step stores the persistent name of the part it
// refers to (BodyFaceRef.face and the like), and at every rebuild that name is looked up on the body as the steps before
// the step left it. Exactly three rules, in this order, and nothing else:
//
//   1. a part carries exactly that name: it is the one;
//   2. no part carries the name, but there are pieces of it (the name with #1, #2 ... appended, also pieces of pieces,
//      see carry.hpp): a set of edges (a fillet, a chamfer) takes every piece, because together they are the whole former
//      part; a single reference (a sketch plane, the face of an extrusion) takes the piece only when there is just one,
//      otherwise it fails as ambiguous and names the pieces;
//   3. otherwise the reference is lost.
//
// Nothing is guessed: no part is chosen by its position, shape, size or similarity to the lost one, and a reference is
// never moved to another part on its own. A reference that fails stays as it is in the document until the user chooses
// the part again.
#pragma once

#include "generated/protocol.hpp"
#include "model/geometry.hpp"

#include <optional>
#include <string>
#include <unordered_map>
#include <vector>

namespace hc::naming {

using model::Named;

// What the stored reference stands for.
enum class RefUse {
    Single,  // exactly one part (a sketch plane, the face an extrusion starts from)
    Set,     // a set of edges, faces or vertices that may grow into its pieces (the edges of a fillet or a chamfer)
};

enum class RefKind { Face, Edge, Vertex };

// The protocol word of a kind: face, edge, vertex.
const char* kindWord(RefKind kind);

// Whether `candidate` is a piece of `name`: name followed by one or more groups # plus a number (f2:end#1, f2:end#1#2
// are pieces of f2:end; f2:end#1:l3 and f2:end1 are not).
bool isPieceOf(const std::string& candidate, const std::string& name);

struct Resolution {
    enum class Status {
        Found,      // parts holds the part (Single) or the parts (Set)
        Ambiguous,  // Single only: pieces holds the names of the pieces
        Lost,       // neither the name nor a piece of it exists
    };
    Status status = Status::Lost;
    std::vector<const Named*> parts;
    // Ambiguous: the pieces by their piece numbers (N#1, N#2, N#10 ...). Found through rule 2: the names of the parts taken.
    std::vector<std::string> pieces;
    bool throughPieces = false;  // found through rule 2

    bool found() const { return status == Status::Found; }
    // Single: the one part (null unless found).
    const Named* part() const { return found() && !parts.empty() ? parts.front() : nullptr; }
};

// The names of one kind of parts of a body, indexed for the three rules and for the shortest name of a part. The list
// must outlive the index.
class NameIndex {
public:
    explicit NameIndex(const std::vector<Named>& parts);

    Resolution resolve(const std::string& name, RefUse use) const;

    // The name a new reference to `part` stores: its name without trailing piece numbers when that shorter name resolves
    // as a single reference to this part alone (rule 2 with one piece), otherwise its full name. The shortest such name is
    // taken. Piece numbers follow the position of the pieces and change when a step before them changes, so a reference
    // keeps them only when it cannot do without. Unique for the body as indexed, which can change later; then rule 2
    // answers with a named failure, never with another part.
    std::string shortestName(const Named& part) const;

private:
    const std::vector<Named>& parts_;
    std::unordered_map<std::string, const Named*> exact_;
    // Every name a piece was cut from (the name with trailing piece numbers removed, each level) -> its pieces.
    std::unordered_map<std::string, std::vector<const Named*>> piecesOf_;
};

// A stored reference of a step, for the problem it fails with.
struct ReferenceSite {
    std::string what;    // the step for messages: "Extrusion f3", "Sketch f4"
    std::string step;    // its id
    std::string field;   // the path of the reference inside the step: "face", "plane.face"
    RefKind kind = RefKind::Face;
    std::string body;    // the body id
    std::string name;    // the stored name
    std::string action;  // what the user does about it, a sentence: "Choose the face again."
};

// The problem of a reference that was not found: reference_lost or reference_ambiguous, with refs [body, name] and
// Problem.reference naming the step, the field, the stored name and (ambiguous) the pieces. Nothing for a found one.
std::optional<protocol::Problem> referenceProblem(const Resolution& r, const ReferenceSite& site);

} // namespace hc::naming
