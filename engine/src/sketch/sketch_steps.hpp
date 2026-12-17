// Leading a sketch to changed dimensions in steps.
//
// planegcs starts from the stored places of the points. When a dimension moves a small figure by many times its own size, the first
// steps of its DogLeg solver pull on single points instead of carrying the figure along: the figure turns over (a distance has no
// sign, so a rectangle of the same width on the other side meets its dimensions too), folds up until a line or an arc has no length
// left, or is not found at all. Such a solve is done again along the way the dimensions went: from the values the sketch as stored
// measures to the ones asked for, each step from the solution of the step before, carried on in a straight line. The first step starts
// from the figure moved and grown as a whole. A solution that puts an offset copy on the wrong side or through its centre is one of the
// wrong ones too (an offset has no sign either), and is led the same way.
//
// This file holds what the solve (sketch_solver.cpp, solveInSteps) needs to know about the sketch; nothing here solves.
#pragma once

#include "sketch/sketch.hpp"

#include <cstddef>
#include <optional>
#include <vector>

namespace hc::sketch::detail {

// How the driving dimensions get from what the sketch measures to what they ask for.
struct DimensionWay {
    struct Change {
        std::size_t constraint = 0;  // index into Sketch::constraints
        double from = 0.0, to = 0.0;
    };
    std::vector<Change> changes;  // only dimensions that do not hold yet

    // The way of the dimension that changes most (mm or rad).
    double longest() const;

    // The sketch `at` with the dimensions at the place t of the way (0: as measured, 1: exactly as asked for).
    Sketch placed(Sketch at, const Sketch& asked, double t) const;
};

// The way of a sketch that holds in everything but the values of its dimensions: a solved sketch whose dimensions changed. Nothing when
// another constraint does not hold either (a constraint that is new, geometry that was moved) or no dimension changed; such a sketch has
// no way to follow.
std::optional<DimensionWay> dimensionWay(const Sketch& sketch);

// True when a part of the figure lies the other way round in `after` than in `before`, two states of one sketch: a line of its own runs
// against its old direction, two lines that share an end bend to the other side, or a point (or line) with a distance from a line has
// changed the side of that line.
bool turnedOver(const Sketch& before, const Sketch& after);

// The start of the first step of a way: `sketch` with every connected group of its figure moved and grown, as a whole, by `part` of
// what its dimensions ask for (least squares over its distances from fixed geometry and its own sizes). Why: the solver spreads a change
// over all unknowns, so a group that only has to move would be bent wherever a degree of freedom is left, and the next step would carry
// that on. Nothing has to hold at this start; the solve from it meets the constraints.
Sketch movedAlong(const Sketch& sketch, const DimensionWay& way, double part);

// The points and radii of `last`, carried on by `factor` times the way from `before` to `last`. Fixed geometry stays.
Sketch carriedOn(const Sketch& before, const Sketch& last, double factor);

} // namespace hc::sketch::detail
