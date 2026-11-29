// The two computing commands of protocol 2.
//   sketch.solve  stateless: sketch in, solved sketch (states, conflicts, reference dimensions, regions) out.
//   model.sync    the whole document in; the timeline is rebuilt in order, and every step whose resolved inputs are
//                 unchanged since the previous rebuild comes from the cache (one entry per step). The engine keeps no
//                 editing state: after a restart the client simply sends the document again.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/analysis.hpp"
#include "model/document.hpp"
#include "model/geometry.hpp"
#include "model/profiles.hpp"
#include "sketch/sketch_solver.hpp"

#include <cstdint>
#include <map>
#include <optional>
#include <string>
#include <vector>

namespace hc::model {

template <class Message>
struct Answer {
    Message message;
    std::vector<std::uint8_t> payload;
};

// Solves a sketch read from `path` (for messages). Maps sketch errors to EngineError(bad_document).
sketch::SolveResult solveAt(const sketch::Sketch& s, const std::string& path, const sketch::SolveOptions& options);

Answer<protocol::SketchSolveResult> solveSketch(const protocol::SketchSolveCommand& command, const CancelCheck& cancelled);

class Model {
public:
    Answer<protocol::ModelResult> sync(const protocol::ModelSyncCommand& command, const CancelCheck& cancelled);

    // Analysis data of bodies built by the last sync (zebra and curvature map; curvature comb). They read the cached
    // bodies and never change them or their display meshes.
    Answer<protocol::SurfaceCurvatureResult> surfaceCurvature(const protocol::AnalysisSurfaceCurvatureCommand& command, const CancelCheck& cancelled) const;
    Answer<protocol::EdgeCombResult> edgeComb(const protocol::AnalysisEdgeCombCommand& command, const CancelCheck& cancelled) const;

    // For tests: number of cached steps.
    std::size_t cachedSteps() const { return sketches_.size() + extrudes_.size(); }

private:
    struct SketchStep {
        std::string key;
        protocol::StepStatus status;
        bool usable = false;  // solved: its regions can be extruded
        sketch::Sketch solved;
        Frame frame;
        ProfileResult profiles;
    };
    struct ExtrudeStep {
        std::string key;
        protocol::StepStatus status;
        std::optional<BodyShape> body;
        std::optional<MeshedBody> mesh;
    };

    // The step whose result a body is, for the bodies the last sync built (body id -> step id); and that sync's revision.
    const ExtrudeStep* builtBody(const std::string& bodyId) const;

    std::map<std::string, SketchStep> sketches_;
    std::map<std::string, ExtrudeStep> extrudes_;
    std::map<std::string, std::string> bodyStep_;
    std::int64_t revision_ = 0;
};

} // namespace hc::model
