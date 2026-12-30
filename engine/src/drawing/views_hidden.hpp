// The lines of placed bodies seen in parallel projection, with every edge cut where a face hides it: the kernel's exact hidden-line removal, taken apart into its public
// pieces so that it can be stopped between two bodies and between two faces, and so that a face only works on the edges near it.
//
//   Scene::load   one body after the other: the outlines of its faces, its edges and faces in the kernel's record
//   Scene::hide   one hiding face after the other
//   Scene::read   the visible and hidden pieces of every edge, each with the persistent name of the edge or face it comes from
//
// The kernel tells where an edge is hidden; the curve of a piece is always the exact projection of the edge itself. Nothing here looks at a display mesh.
#pragma once

#include "core/errors.hpp"
#include "features/sketch_project.hpp"
#include "model/geometry.hpp"

#include <BRepTopAdaptor_Tool.hxx>
#include <HLRAlgo_EdgesBlock.hxx>
#include <HLRAlgo_Projector.hxx>
#include <HLRBRep_Data.hxx>
#include <HLRTopoBRep_OutLiner.hxx>
#include <NCollection_DataMap.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Dir.hxx>

#include <functional>
#include <map>
#include <memory>
#include <string>
#include <vector>

namespace hc::drawing {

// Where the named parts of a body are found again by the kernel shape a line comes from, and what is the same for every view of it. Made once per body, read by all views.
class BodyNames {
public:
    explicit BodyNames(const model::BodyShape& body);

    struct Edge {
        const std::string* name = nullptr;
        bool smooth = false;  // its two faces run into each other without a corner
    };
    // place: where the body lies. Null when the part is not one of the body.
    const Edge* edge(const TopoDS_Shape& part, const TopLoc_Location& place) const;
    const std::string* face(const TopoDS_Shape& part, const TopLoc_Location& place) const;
    std::size_t edgeCount() const { return edgeCount_; }

private:
    template <class T>
    struct Part {
        TopoDS_Shape shape;
        T value;
    };
    template <class T>
    using Parts = std::map<const TopoDS_TShape*, std::vector<Part<T>>>;
    template <class T>
    static const T* find(const Parts<T>& parts, const TopoDS_Shape& part, const TopLoc_Location& place);

    Parts<Edge> edges_;
    Parts<const std::string*> faces_;
    std::size_t edgeCount_ = 0;
};

// A body in the scene. entry: its place in the list of the command.
struct PlacedBody {
    std::size_t entry = 0;
    TopoDS_Shape shape;  // at its place
    TopLoc_Location place;
    const BodyNames* names = nullptr;
};

// Where a part of an edge or a face lies in the picture, and how near to the eye.
struct Extent {
    double low[3], high[3];
};

// From where the scene is seen: towards the eye, and to the right in the picture; both of length 1 and across each other.
struct Eye {
    gp_Dir towards, right;
};

enum class LineClass { Sharp, Smooth, Outline };

struct Piece {
    std::size_t entry = 0;
    LineClass kind = LineClass::Sharp;
    bool visible = false;
    const std::string* name = nullptr;  // null: none was found
    features::PlaneCurve curve;
};

struct Pieces {
    std::vector<Piece> list;
    // By entry: the outlines of freeform faces, also of hidden ones that were not asked for, and the pieces that could not be projected.
    std::map<std::size_t, std::size_t> freeform, lost;
};

// Asked between two bodies, between two faces and between two curves that are compared; true: stop. The caller knows why.
using StopCheck = std::function<bool()>;

class Scene {
public:
    Scene(std::vector<PlacedBody> bodies, const Eye& eye);

    // False: it was stopped and the scene is of no use any more. finished is called after every body.
    bool load(const StopCheck& stop, const std::function<void()>& finished = {});
    bool hide(const StopCheck& stop, const std::function<void()>& finished = {});
    // False: stopped, or there are more pieces than most.
    bool read(bool hidden, bool smooth, std::size_t most, Pieces& out, const StopCheck& stop) const;

    // The entries the kernel could not read; they are in no answer.
    const std::vector<std::size_t>& failed() const { return failed_; }

    // The kernel's record and the rows of each body in it, also for a record that was filled another way.
    struct Rows {
        std::size_t body = 0;  // index in the list given to the constructor
        occ::handle<HLRTopoBRep_OutLiner> outliner;
        int edgeFirst = 1, edgeLast = 0, faceFirst = 1, faceLast = 0;
        HLRAlgo_EdgesBlock::MinMaxIndices box{};
    };
    void adopt(const occ::handle<HLRBRep_Data>& data, std::vector<Rows> rows);
    const occ::handle<HLRBRep_Data>& data() const { return data_; }
    const std::vector<Rows>& rows() const { return rows_; }

private:
    void showAllThatFacesTheEye();
    bool hideExactlyBeneath(const StopCheck& stop);
    bool hideWhatWasMissed(int face, const std::vector<int>& near, const std::vector<Extent>& reach, const StopCheck& stop);

    std::vector<PlacedBody> bodies_;
    Eye eye_;
    HLRAlgo_Projector projector_;
    occ::handle<HLRBRep_Data> data_;
    std::vector<Rows> rows_;
    std::vector<std::size_t> failed_;
};

} // namespace hc::drawing
