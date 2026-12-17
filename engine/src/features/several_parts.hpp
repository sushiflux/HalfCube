// One tool body from the parts of several regions (or profiles) of a step: the parts that touch become one solid, the others stay solids
// of the same body, and every face, edge and vertex has a name of its own.
//
// Where the names come from: a part names its faces after its curves and points, so two parts of one step can give the same name twice, for
// example the two cells of a grid of crossing lines that meet only at a corner. Where the parts are joined into each other such names often
// become one anyway. So the parts are put together with their plain names first. Only when that gives no body, it is done again with the
// names a part shares with an earlier one told apart, and then a mark stays only where the plain name really is there twice, at the later
// part. So every model that could be built with the plain names keeps exactly those, which stored references depend on, and a region added
// at the end of the list leaves the names of the ones before it as they are.
#pragma once

#include "core/errors.hpp"
#include "features/sketch_input.hpp"
#include "model/geometry.hpp"

#include <functional>
#include <optional>
#include <string>
#include <vector>

namespace hc::features {

// Runs `assemble` with the parts as they are. When parts share names and that gives no body (a name given twice, a lost name, a problem),
// runs it once more with the shared names told apart; a name that is still there twice then gets "+<hash of the region key>" at the later
// part, before the numbers of pieces ("f2:end#1" becomes "f2:end+1a2b3c4d#1"). The key is made of the ids of the curves around the region,
// so the mark stays while only dimensions or the place in the list change. regions: of the parts, in the same order. `assemble` must leave
// the parts' shapes unchanged. The second run's outcome counts when it has a body; otherwise the first one's, if it got as far as an outcome.
model::ExtrudeOutcome assembleParts(std::vector<model::BodyShape> parts, const std::vector<SketchProfile>& regions, const std::string& what,
                                    const std::function<model::ExtrudeOutcome(std::vector<model::BodyShape>)>& assemble);

// The parts joined where they touch (combine_ops.hpp), the rest side by side in one compound; names by the rule above. solids: how many
// solids the body has.
struct JoinedParts {
    std::optional<model::BodyShape> body;
    int solids = 0;
    std::optional<protocol::Problem> problem;
    std::optional<protocol::StepCheck> check;
};
// step: the id of the step; what: the step for messages. Throws EngineError and naming::NamingLost like combine.
JoinedParts joinTouchingParts(std::vector<model::BodyShape> parts, const std::vector<SketchProfile>& regions, const std::string& step, const std::string& what,
                              const CancelCheck& cancelled);

} // namespace hc::features
