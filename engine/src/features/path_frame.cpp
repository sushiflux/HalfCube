#include "features/path_frame.hpp"

#include <BRepBuilderAPI_FindPlane.hxx>
#include <Geom_Plane.hxx>
#include <Precision.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>

namespace hc::features {

void setPathFrame(BRepOffsetAPI_MakePipeShell& shell, const TopoDS_Wire& path, PathFrame frame) {
    if (frame == PathFrame::Corrected) {
        shell.SetMode(false);
        return;
    }
    // In its plane a path turns about one direction only, so the frame that keeps this direction is exact and as smooth as the path.
    const BRepBuilderAPI_FindPlane plane(path, Precision::Confusion());
    if (plane.Found()) shell.SetMode(plane.Plane()->Pln().Axis().Direction());
    else shell.SetDiscreteMode();
}

} // namespace hc::features
