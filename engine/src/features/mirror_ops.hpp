// The kernel part of the mirror step: where the mirror image goes. No document and no body is needed, so the
// tests can drive it with a plain plane; features/mirror.cpp reads the step, resolves the plane and hands the one place to the shared copy
// helper (features/replicate.hpp), which makes, names, checks and combines the images.
//
// The place. A mirror has exactly one place: the source mirrored at the plane. Its copy word is "<step>.m" (copyWord), so the image of
// f3:side:l2 made by the mirror f7 is f3:side:l2@f7.m, whichever position the object has in the step's list of objects and whatever else
// the step mirrors. The word is the same for every object, so the names of the images of a step never depend on one another.
#pragma once

#include "features/replicate.hpp"

#include <gp_Pln.hxx>
#include <gp_Trsf.hxx>

#include <string>

namespace hc::features {

// The reflection at the plane (any point goes to the point as far on the other side). It reverses the orientation of a solid; the copy helper
// (naming::transformedCopy) turns the faces so the image is a proper solid again.
gp_Trsf mirrorAbout(const gp_Pln& plane);

// The one place of a mirror step: the reflection, the copy word "<step>.m" and the label for messages.
ReplicaPlace mirrorPlace(const std::string& step, const gp_Pln& plane);

} // namespace hc::features
