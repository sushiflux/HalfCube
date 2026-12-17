// The connected groups of a sketch: elements that share a point or that a constraint, a pattern or a curve ties together. Nothing in one
// group depends on anything in another, so a search (sketch_explain.cpp) and a solve (PlanegcsModel, sketch_system.hpp) may look at one
// group alone.
#pragma once

#include "sketch/sketch.hpp"

#include <cstddef>
#include <map>
#include <string>

namespace hc::sketch {

// Union-find over ids of elements, points, constraints and patterns.
class ElementGroups {
public:
    // The id that stands for the group of `id`; an id nothing was joined with is a group of its own.
    std::string find(const std::string& id);
    void join(const std::string& a, const std::string& b);

private:
    std::map<std::string, std::string> parent_;
};

// Joins every element with its points, every pattern with its sources, copies and centre, and every driving constraint with everything it
// refers to. Fixed references and fixed geometry (ids with @) are constants of the solver: a dependency never runs through them, so they
// join nothing.
ElementGroups connectedElements(const Sketch& s);

namespace detail {

// From this many unknowns (points, radii and arc angles) on, each connected group of the sketch gets a planegcs system of its own. The
// diagnosis of planegcs decomposes one matrix over all unknowns of a system, so its time grows with the third power of the whole sketch
// although its parts do not depend on each other; with a system per group it grows with the number of groups. planegcs solves group by
// group in any case (System::initSolution splits a system into its connected components), and the unknowns and equations of a group keep
// their order among themselves, so the solution is the same to the last bit. Smaller sketches gain nothing worth having (milliseconds).
inline constexpr std::size_t kGroupsApartFrom = 200;
// The value in use. Only tests change it, to compare both ways on one sketch.
std::size_t& groupsApartFrom();
// Below this many unknowns a sketch in which a group has a conflict or a redundancy is diagnosed once more as one system: which of
// several possible constraints planegcs names, and sets aside, depends on the order of its decomposition over the whole matrix. Above it
// (where planegcs itself changes to another decomposition, autoQRThreshold) that takes seconds, and the names are those of the group.
inline constexpr std::size_t kNamesFromWholeBelow = 1000;

} // namespace detail

} // namespace hc::sketch
