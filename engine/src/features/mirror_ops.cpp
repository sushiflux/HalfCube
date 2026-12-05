#include "features/mirror_ops.hpp"

#include <gp_Ax2.hxx>

namespace hc::features {

gp_Trsf mirrorAbout(const gp_Pln& plane) {
    gp_Trsf t;
    // gp_Trsf::SetMirror(gp_Ax2) mirrors at the plane through the origin of the Ax2 spanned by its X and Y directions, so the direction of the
    // Ax2 is the normal of the mirror plane. The plane's own axis is exactly that normal; the X direction the constructor picks is of no
    // consequence.
    t.SetMirror(gp_Ax2(plane.Location(), plane.Axis().Direction()));
    return t;
}

ReplicaPlace mirrorPlace(const std::string& step, const gp_Pln& plane) {
    ReplicaPlace p;
    p.trsf = mirrorAbout(plane);
    p.word = copyWord(step, "m");
    p.label = "the mirror image";
    return p;
}

} // namespace hc::features
