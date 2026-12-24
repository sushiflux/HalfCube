// The commands that look at the bodies of the last model.sync, and the one that hands over a mesh file. Each is one function in one
// source file of its own (the name stands next to it); the engine core only reads the command and sends the answer. What a command
// promises is written at its protocol entry (protocol/parts/inspect).
//
// The same for all of them: the body ids are looked up in the context, which throws for a body that is not there; the answer carries
// the revision and the mesh keys of the bodies it is about; long work asks the context whether the command was cancelled; payload
// buffers are written with model::PayloadWriter.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "inspect/inspect_context.hpp"
#include "mesh/mesh_data.hpp"
#include "model/answer.hpp"

#include <cstdint>
#include <span>
#include <string>

namespace hc::inspect {

model::Answer<protocol::MeasureResult> measure(const protocol::InspectMeasureCommand& command, const InspectContext& context);                              // measure.cpp
model::Answer<protocol::SectionPropertiesResult> sectionProperties(const protocol::InspectSectionPropertiesCommand& command, const InspectContext& context);  // section.cpp
model::Answer<protocol::InterferenceResult> interference(const protocol::InspectInterferenceCommand& command, const InspectContext& context);               // interference.cpp
model::Answer<protocol::MinRadiusResult> minRadius(const protocol::InspectMinRadiusCommand& command, const InspectContext& context);                        // min_radius.cpp
model::Answer<protocol::IsocurvesResult> isocurves(const protocol::AnalysisIsocurvesCommand& command, const InspectContext& context);                       // isocurves.cpp
model::Answer<protocol::AccessibilityResult> accessibility(const protocol::AnalysisAccessibilityCommand& command, const InspectContext& context);           // accessibility.cpp
model::Answer<protocol::RenderMeshResult> renderMesh(const protocol::RenderMeshCommand& command, const InspectContext& context);                                  // render_mesh.cpp
model::Answer<protocol::MeshFaceGroupsResult> meshFaceGroups(const protocol::AnalysisMeshFaceGroupsCommand& command, const InspectContext& context);         // mesh_groups.cpp

// file: the bytes of the mesh file, at most maxMeshBytes (checked before). The mesh that was read goes into the store. mesh_store.cpp
protocol::MeshLoadResult loadMesh(const protocol::MeshLoadCommand& command, std::span<const std::uint8_t> file, mesh::MeshStore& store, const CancelCheck& cancelled);

} // namespace hc::inspect
