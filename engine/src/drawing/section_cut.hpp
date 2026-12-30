// Cutting one placed body for a section: a block in front of the cut, as large as the body and no larger, is taken away from a copy of it. The body itself is only read.
// With pockets it is one block for each of them, with the outline as its base, from the bottom of the pocket up to the front of the body.
//
// Everything is measured in the frame of the cut: along the cutting line, across it in the picture, and towards the eye. A body wholly behind the cut or wholly in front
// of it is told by its box and never reaches the kernel's boolean operations.
#pragma once

#include "drawing/views_hidden.hpp"
#include "features/sketch_project.hpp"
#include "model/geometry.hpp"

#include <TopLoc_Location.hxx>
#include <TopoDS_Shape.hxx>
#include <gp_Dir.hxx>

#include <memory>
#include <optional>
#include <string>
#include <unordered_set>
#include <vector>

namespace hc::drawing {

// A flat piece of the cut: at this distance towards the eye, up to this place along the line.
struct CutLeg {
    double at = 0.0, to = 0.0;
};

struct Cut {
    gp_Dir towards, along;  // across each other
    // In the order along the line; the first begins and the last one ends beyond every body.
    std::vector<CutLeg> legs;
    // Instead of legs: the places where the bodies are opened. u counts along the line and v across it, both from the origin of the model.
    std::vector<protocol::DrawingPocket> pockets;
};

// How far a body reaches along the line, across it and towards the eye.
struct CutReach {
    double low[3] = {}, high[3] = {};
};
CutReach reachOf(const TopoDS_Shape& placed, const Cut& cut);

// With pockets a body no pocket reaches into is Behind, and none is in Front: it is opened, not taken away.
enum class CutSide { Behind, Front, Across };
CutSide sideOf(const CutReach& reach, const Cut& cut);

// What is left of a body behind the cut.
struct CutBody {
    // Why there is none, for the log and tests; empty when the cut holds. Nothing may be left of a body that holds: its box can reach over the cut where it does not.
    std::string failure;
    // The copy at its place. Its edges have the name of the edge of the body they are a piece of, and those the cut or the wall of a pocket made that of the face it went through there.
    model::BodyShape shape;
    std::unique_ptr<BodyNames> names;
    // By the address of their name in shape: the edges between a cut face and the body, those where a face of the body breaks off at the wall of a pocket, and those where
    // nothing is drawn: between the pieces of the cut, and where the kernel divided a face the cut only touches.
    std::unordered_set<const std::string*> cutEdges, breakEdges, quietEdges;
    // The curves around each cut face, seen from the eye, with the name of the face that was cut there; none between two pieces of the cut.
    struct Border {
        features::PlaneCurve curve;
        const std::string* name = nullptr;
    };
    std::vector<std::vector<Border>> areas;
};

// volume: that of the whole body when it is known, else 0; measuring it can take longer than the cut. frame: the picture. Never throws for what the kernel cannot do. When stop answers true the result is of no use.
CutBody cutBody(const model::BodyShape& body, double volume, const TopLoc_Location& place, const CutReach& reach, const Cut& cut, const model::Frame& frame, const StopCheck& stop);

// The part of a body in front of the cut. Nothing when the kernel could not tell; an empty shape when there is none.
std::optional<TopoDS_Shape> partInFront(const TopoDS_Shape& placed, const CutReach& reach, const Cut& cut, const StopCheck& stop);

} // namespace hc::drawing
