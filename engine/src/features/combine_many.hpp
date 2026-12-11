// Combining many tool bodies with one target in as few booleans as possible instead of one for each tool.
//
// A boolean with its checks costs time for the whole growing body, so one for every tool takes a time that grows with the square of their
// number (100 holes 5 s, 600 holes 4 minutes). Tools that lie clear of each other do not know of each other: taken together they give the same
// body in one boolean.
//
// The names must come out the same, too, because documents refer to parts by them. A part of the body that is cut into pieces gets its numbers
// by the order of the cuts (f2:end#2#1), so such a result is not taken; neither is one where parts of different bodies became one. What is left
// are parts that keep their name, parts that are gone, new ones named after their neighbours, and parts of one tool in pieces (the wall of a hole
// through both sides of a tube), numbered by where they lie. For those the order of tools that lie clear of each other makes no difference:
// whatever one of them divides or removes lies next to that tool alone.
//
// What can differ is the order of the lists of the body (the kernel's order of its parts). It decides a name only where parts of one body become one
// later, or pieces lie in one place, and every such decision is counted (naming::decidedByOrder). Here a run with one is not taken, and one that
// comes after a run starts the whole again without runs. For the steps after this one InTurn::together says that the order can differ; the
// rebuild then has this step made once more one tool after the other (model/model.cpp). The kernel's own order of the parts of the shape
// (wires, the edges in a wire, the faces in a shell) differs between both ways as well; putInOrder below makes it the same.
#pragma once

#include "features/combine_ops.hpp"
#include "model/geometry.hpp"

#include <cstddef>
#include <functional>
#include <optional>
#include <span>

namespace hc::features {

// A cut that does not reach into the body: the tool is left out, or it ends the whole like a tool that fails.
enum class Misses { Skip, Stop };

struct InTurn {
    std::optional<model::BodyShape> body;       // after the last tool; nothing when no tool reached it (cut) or one failed
    std::optional<protocol::StepCheck> check;   // of the last body made; when there is none, of the last tool that missed or of the one that failed
    std::optional<std::size_t> stoppedAt;       // the tool that failed or, with Misses::Stop, missed
    std::optional<protocol::Problem> problem;   // why it failed; nothing when it missed
    int combines = 0;                           // how many times combine() ran, also in vain
    bool together = false;                      // the body comes from at least one run made together
};

// Joins or cuts the tools one after the other in the order given, each on the body the ones before left: the body, its names and the problem
// with the tool it belongs to are those of combine() with each tool in turn. Runs of tools for which one boolean certainly gives the same are
// made together, in rounds where some of them overlap or nearly touch (their bounding boxes). A tool that divides an edge, a tool that fails
// and the tools around it are taken alone, so one such tool among many costs little. oneByOne: no runs at all.
//
// paramsOf(i): the parameters for tool i; a run uses those of its first tool. Throws EngineError(cancelled) like combine().
InTurn combineInTurn(const model::BodyShape& target, std::span<const model::BodyShape> tools, CombineOp op, Misses misses,
                     const std::function<CombineParams(std::size_t)>& paramsOf, bool oneByOne = false);

// Puts the parts of a body that target and tools were combined into in an order that depends only on what came in and on the names. A face
// the target or a tool brought along unchanged stays as it is. A face the combining built keeps the order of the face it comes from (the one
// of its name or the one it is a piece of): a wire with that face's edges their order there, any other wire runs round from the first edge of
// that face still in it, else from the smallest name; the outer wire first, then those that go back to a wire of that face, then the new ones.
// The faces of a shell, and the shells and solids, go by the place of the face they come from (the target's first, then each tool's), then by
// name. One boolean for many tools and one for each of them give the same faces in other orders, and later kernel operations depend on it (a
// fillet that failed on the one crashed on the other), so combineInTurn puts every body on the way in this order (the next tool meets the same
// shape both ways) from as many tools on as it takes together. Geometry, names and directions stay; nothing changes on a body with a face
// without a name, nor in a face with an edge without one.
void putInOrder(model::BodyShape& body, const model::BodyShape& target, std::span<const model::BodyShape> tools);

} // namespace hc::features
