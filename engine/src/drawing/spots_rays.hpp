// What an eye that looks straight at a drawing sees at one place of it: a line of sight against the exact faces of the bodies.
//
// Everything lies in the frame of the view: x to the right, y up, z towards the eye.
#pragma once

#include "drawing/anchors_reach.hpp"

#include <BRepTopAdaptor_FClass2d.hxx>
#include <Geom_Surface.hxx>
#include <IntCurvesFace_Intersector.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Dir.hxx>
#include <gp_Pln.hxx>

#include <cstddef>
#include <memory>
#include <mutex>
#include <optional>
#include <vector>

namespace hc::drawing {

// A large freeform face is asked piece by piece, as the kernel goes through all of it for every line. The pieces are cut from its surface when the first line comes by.
struct SightPieces {
    struct Piece {
        Reach box;
        occ::handle<Geom_Surface> surface;
    };
    std::once_flag once;
    std::vector<Piece> list;  // empty: the face is asked as a whole
};

struct SightFace {
    std::size_t entry = 0;
    TopoDS_Face face;
    Reach box;                            // holds the face; it may be larger
    std::optional<gp_Pln> plane;          // of a flat face
    std::shared_ptr<SightPieces> pieces;  // of a freeform one
};

// The faces of a body in the frame of the view. entry: what hits on it are called by.
void addSightFaces(const TopoDS_Shape& shape, std::size_t entry, std::vector<SightFace>& out);

// Where the lines of sight meet each of the faces. What that takes is made when the first line comes by and kept, so one of these serves many bodies. Not to be used by
// two threads at a time.
class SightTools {
public:
    explicit SightTools(const std::vector<SightFace>& all) : all_(all), tools_(all.size()) {}

    const std::vector<SightFace>& all() const { return all_; }
    // How near to the eye the line of sight at (x, y) meets the face first; nothing where it goes past it.
    std::optional<double> depthOf(std::size_t face, double x, double y);

private:
    // A border inside another one of a flat face, in the coordinates of its plane.
    struct Hole {
        double low[2], high[2];
        std::unique_ptr<BRepTopAdaptor_FClass2d> inside;
    };
    // A flat face needs no intersector. Its outer border and each of its holes are asked apart: the kernel looks at all borders of a face for every place, which on a
    // perforated sheet takes a thousand times as long.
    struct Tool {
        std::unique_ptr<BRepTopAdaptor_FClass2d> inside;
        std::vector<Hole> holes;
        std::vector<std::unique_ptr<IntCurvesFace_Intersector>> meet;  // one per piece, or one for the whole face
    };
    static void prepareFlat(const SightFace& face, Tool& tool);

    const std::vector<SightFace>& all_;
    std::vector<std::unique_ptr<Tool>> tools_;
};

// Whether one body is seen, asked at many places of the picture.
class Sight {
public:
    // entry: the body. around: the box of its faces. Only what reaches over that box in the picture and is not wholly behind it is looked at.
    Sight(SightTools& tools, std::size_t entry, const Reach& around);

    // The face of the body the line of sight meets first (its place in the list); nothing where it goes past the body or meets another one before. Where another body
    // has a face at the very same place neither can be told to be in front, so the body is not seen there.
    std::optional<std::size_t> seenAt(double x, double y);

private:
    bool over(std::size_t face, double x, double y) const;

    SightTools& tools_;
    std::vector<std::size_t> own_;     // the nearest to the eye first
    std::vector<std::size_t> others_;  // the flat ones first, as they are quick to ask, then the nearest to the eye first
    std::optional<std::size_t> last_;  // what was in the way the last time: it mostly is at the next place too
};

} // namespace hc::drawing
