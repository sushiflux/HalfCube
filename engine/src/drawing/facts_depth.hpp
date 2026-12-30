// How deep an opening is: the first material on a straight line from its middle into the body, measured on the exact faces.
#pragma once

#include "drawing/anchors_reach.hpp"

#include <BRepClass3d_SolidClassifier.hxx>
#include <BRepTopAdaptor_FClass2d.hxx>
#include <IntCurvesFace_Intersector.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Pln.hxx>
#include <gp_Pnt.hxx>

#include <functional>
#include <memory>
#include <optional>
#include <vector>

namespace hc::drawing {

class DepthFinder {
public:
    // body: with all its faces. `checkpoint` is called between two of them and may throw to stop (a cancel).
    DepthFinder(const TopoDS_Shape& body, std::function<void()> checkpoint);

    // From `middle`, which lies in the plane of the opening, along `axis` (0 to 2) towards its lower or higher end. 0 when there is material right behind the
    // middle (a pin that stands in the opening, or a border the middle of whose box lies outside it), nothing when there is none anywhere behind it.
    std::optional<double> behind(const gp_Pnt& middle, int axis, bool towardsLow);

private:
    struct Part {
        TopoDS_Face face;
        Reach box;                    // holds the face; it may be larger
        std::optional<gp_Pln> plane;  // of a flat face
        // Made when a line comes by. A flat face needs no intersector, and a perforated one with hundreds of borders is far faster without.
        std::unique_ptr<BRepTopAdaptor_FClass2d> inside;
        std::unique_ptr<IntCurvesFace_Intersector> meet;
    };

    bool material(const gp_Pnt& at);

    TopoDS_Shape body_;
    std::function<void()> checkpoint_;
    std::vector<Part> parts_;
    std::vector<gp_Pnt> corners_;
    std::unique_ptr<BRepClass3d_SolidClassifier> classifier_;
};

} // namespace hc::drawing
