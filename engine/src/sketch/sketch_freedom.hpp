// What is still free in a solved sketch, in facts a person can read (the palette's "what is still missing").
//
// planegcs tells which parameters are dependent (can still move) per degree of freedom, but a parameter list is no answer to
// "why is my rectangle not green": eight point coordinates mean "the rectangle can still be moved and has no size". So the
// facts are derived from the motions themselves. At the solved geometry the constraints are linearised (a finite-difference
// Jacobian of every driving constraint, written out in sketch_freedom.cpp for each constraint type), and the null space of the
// Jacobian is the set of first-order motions the sketch still allows - the same freedom planegcs counts as degrees of freedom.
// Per connected shape (elements that share points or constraints) the rigid motions inside that space (move along u, along v,
// turn) are one statement each; what is left is told per element: the length or direction of a line, the radius of a circle or
// arc, the extent and the place of an arc on its circle, the radii and the turn of an ellipse, a point that moves against the rest.
// An arc, an ellipse and an elliptical arc are their points (centre, start, end, the ends of the axes); the equations that keep
// them a curve are rows of the Jacobian like the constraints, so their free motions are counted like planegcs counts them.
//
// Sketches with splines, conics or texts are not analysed (their poles, knots and internal equations are no part of this
// linearisation); mirrors and patterns of points, lines, circles and arcs are, through their equations (sketch_relations.hpp).
#pragma once

#include "sketch/sketch.hpp"

#include <string>
#include <vector>

namespace hc::sketch {

struct FreedomFact {
    // position, rotation, length, direction, radius, majorRadius, minorRadius, arcLength, slide, point (see the protocol type FreedomFact)
    std::string kind;
    // point, line, circle, arc, ellipse, rectangle, shape
    std::string shape;
    int moves = 0;  // position only: 2 = anywhere, 1 = along one direction
    std::vector<std::string> elements;
};

struct FreedomReport {
    bool analysed = false;          // false: not supported (splines, conics, texts) or not computable; the facts are empty then
    int freeMotions = 0;            // dimension of the null space over the whole sketch
    std::vector<FreedomFact> facts;  // in the order of the sketch
};

// `solved` is a solved sketch (its driving constraints hold). Throws nothing: an unsupported or failing analysis is
// reported as analysed = false.
FreedomReport analyseFreedom(const Sketch& solved);

} // namespace hc::sketch
