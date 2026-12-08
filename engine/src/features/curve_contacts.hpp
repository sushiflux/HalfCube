// Every place where a curve meets another curve or a plane, each once: the search behind the crossings of the construction points
// (features/datum_geometry.hpp). A missed place gives all later crossings another number, and the kernel's distance between two curves misses some
// of a wavy curve, so nothing here starts from guesses: the curves are halved into pieces, a piece is known to lie no farther than a worked out
// width from the straight line between its ends (the poles of a spline, the bend of a conic), and only pairs whose strips are too far apart are left
// out. What remains is searched from each pair of pieces that cannot be told from straight ones.
//
// What counts as one place: a stretch of the first curve all of which lies no farther than `tol` from the other. Two curves that overlap by less than
// that where they touch meet in two points (or in none, when they miss by less), next to each other and moving apart quickly with the last digits; the
// stretch around them is one, and its middle is the place, the same for a touch, a small overlap and a small gap. Where the first curve goes over to
// the other side, the place is the crossing itself.
#pragma once

#include <Geom_Curve.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <vector>

namespace hc::features::datum {

struct ContactCurve {
    occ::handle<Geom_Curve> curve;
    double first = 0, last = 0;
    double round = 0;  // once round a closed curve, in its parameter; 0 for one that is not closed
};

struct Contact {
    double u = 0;  // on the first curve
    double v = 0;  // on the second curve; 0 for a plane
    gp_Pnt point;  // halfway between the two curves; on the curve for a plane
};

// In no particular order. The curves must not lie on one another all along (nor the curve in the plane). Throws what the kernel throws
// (Standard_Failure).
std::vector<Contact> contactsOf(const ContactCurve& a, const ContactCurve& b, double tol);
std::vector<Contact> contactsOf(const ContactCurve& a, const gp_Pln& plane, double tol);

} // namespace hc::features::datum
