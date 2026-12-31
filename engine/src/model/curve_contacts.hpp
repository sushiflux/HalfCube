// Where two curves can come within touching distance of each other, decided with bounds instead of a search: a cheap proof that the
// crossings already found are all there is. curves::intersect (profile_curves.cpp) uses it to leave out OCCT's search for touching places,
// a global optimisation of about 10 ms for a pair of ellipses, wherever it could add nothing.
//
// Both curves are halved until every pair of pieces is settled:
// - further apart than the touching distance (a piece lies within |P''| h^2 / 8 of its chord, h its parameter length);
// - running in clearly different directions with a crossing already found in it: two such pieces meet at one place only;
// - or so short that a crossing already found stands for all of it.
// Anything else (a place nothing was found at, curves that touch, curves on top of each other, too many pieces) is no proof, and the caller
// searches as before. Curves that touch are always searched, also when the touch was found: they are within touching distance along about a
// thousandth of a millimetre, the search can end anywhere on it and report a second place there, and the names of the regions count the places.
#pragma once

#include "model/profiles.hpp"

#include <cstddef>
#include <vector>

namespace hc::model::curves {

struct Hit;

// A smooth piece of a curve over the parameters t0 .. t1: a circle or an ellipse (center + cos t axisA + sin t axisB), or a Bezier piece,
// polynomial or rational with positive weights.
struct SmoothSpan {
    double t0 = 0.0, t1 = 0.0;
    bool round = false;
    PlanePoint center, axisA, axisB;
    std::vector<PlanePoint> poles;
    std::vector<double> weights;  // empty: polynomial
    double third = 0.0;           // a bound of the third derivative over the whole span
};

// The highest degree of a Bezier piece the bounds are made for.
inline constexpr int kMostSpanDegree = 9;

SmoothSpan roundSpan(PlanePoint center, PlanePoint axisA, PlanePoint axisB, double t0, double t1);
// weights: empty for a polynomial piece. Throws std::invalid_argument for a degree above kMostSpanDegree or a weight that is not positive.
SmoothSpan bezierSpan(std::vector<PlanePoint> poles, std::vector<double> weights, double t0, double t1);

// One curve for the proof: its smooth pieces in parameter order; period 0 for a curve that is not closed.
struct SpanCurve {
    const std::vector<SmoothSpan>& spans;
    double period = 0.0;
};

// The most pairs of pieces one proof looks at. Usual pairs need 50 to 300; a pair that needs more is searched.
inline constexpr std::size_t kMostPiecePairs = 3000;

enum class Contacts {
    Known,     // proven: the curves come within touching distance of each other at the hits only
    Open,      // not proven: a place without a hit, or one where the curves touch
    Together,  // not proven, and the curves may run on top of each other: still within touching distance a little
               // further along, the same direction and curvature at one place, or too many pieces
};

// Whether every place where the curves come within `touch` of each other is one of `hits` (the crossings found so far, ta on a, tb on b),
// where places closer than `cluster` are one. pairs: raised by the pairs of pieces looked at.
Contacts nowhereElse(const SpanCurve& a, const SpanCurve& b, const std::vector<Hit>& hits, double touch, double cluster, std::size_t& pairs);

} // namespace hc::model::curves
