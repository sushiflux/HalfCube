// Stands in for the readers and writers of other file formats in a build without them (CMake option HALFCUBE_FILE_EXCHANGE=OFF): the
// sources of src/export, the mesh readers and the STEP and IGES readers are not compiled, and neither the kernel's STEP and IGES libraries
// nor their code are linked. The commands are still part of the protocol; they answer unknown_command with the reason.
#include "core/errors.hpp"
#include "exchange/cad_import.hpp"
#include "export/export.hpp"
#include "generated/protocol.hpp"
#include "mesh/mesh_builder.hpp"

#include <string>

namespace hc {

namespace {

[[noreturn]] void leftOut(const std::string& what) {
    throw EngineError(protocol::err::kUnknownCommand, what + " is not part of this build of the engine (it was built without the import and export of other file formats).");
}

} // namespace

namespace exchange {

model::Answer<protocol::CadReadResult> readCadCommand(std::span<const std::uint8_t>, ShapeStore&, const CancelCheck&, bool) { leftOut("Reading STEP and IGES files"); }

protocol::ShapeLoadResult loadShapeCommand(const protocol::ShapeLoadCommand&, std::span<const std::uint8_t>, ShapeStore&, const CancelCheck&) {
    leftOut("Reading the shapes of an imported file");
}

} // namespace exchange

namespace exporting {

model::Answer<protocol::ExportResult> exportBodies(const protocol::ExportBodiesCommand&, const inspect::InspectContext&) { leftOut("Exporting bodies"); }

model::Answer<protocol::ExportResult> exportSketch(const protocol::ExportSketchCommand&, const features::SketchStepData*, std::int64_t, const CancelCheck&) {
    leftOut("Exporting a sketch");
}

} // namespace exporting

namespace mesh {

TriangleMesh readStl(std::span<const std::uint8_t>, const ReadLimits&, const CancelCheck&) { leftOut("Reading STL files"); }
TriangleMesh readObj(std::span<const std::uint8_t>, const ReadLimits&, const CancelCheck&) { leftOut("Reading OBJ files"); }
TriangleMesh read3mf(std::span<const std::uint8_t>, const ReadLimits&, const CancelCheck&) { leftOut("Reading 3MF files"); }

} // namespace mesh

} // namespace hc
