// The import of exchange files with exact solid bodies (STEP, IGES) into a cadImport step, and the shape files those steps keep.
//
//   format_detect.cpp  what kind of file some bytes are, from their content
//   cad_reader.cpp     STEP and IGES through OCCT's XCAF readers: placed shapes with names and colours, the tree of assemblies, nothing repaired
//   component_tree.hpp the components a reader finds, and the list its answer names
//   external_references.cpp  the references to other files: counted, never followed
//   reference_count.cpp  how often the parts of a file are placed in all, counted before the kernel places them
//   iges_check.cpp     the record structure of an IGES file, checked before the kernel's reader sees it
//   step_check.cpp     the numbers of the entities of a STEP file, checked before the kernel's reader sees it
//   fault_guard.cpp    memory faults inside the kernel's readers become a clean error (and a restart of the engine)
//   iges_source.cpp    hands the IGES reader the bytes through a pipe (OCCT reads IGES only from a named file; the engine opens no file)
//   shape_file.cpp     the shape file of a step (the kernel's binary format behind a header of our own), the store of loaded shape files,
//                      and the commands cad.read and shape.load
//
// Imported shapes are never repaired: the readers' shape fixing is switched off, so the bodies are exactly what the file holds, and each is
// checked as read (ImportedBody.valid). The one thing done beyond translation is joining loose faces (IGES writes solids as single faces)
// into a closed shell along the edges they share, reported per body (ImportedBody.sewn); the faces' surfaces stay as read.
#pragma once

#include "core/errors.hpp"
#include "generated/protocol.hpp"
#include "model/answer.hpp"

#include <TopoDS_Shape.hxx>

#include <cstddef>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <span>
#include <string>
#include <vector>

namespace hc::exchange {

// ------------------------------------------------------------------------------------------------ format detection

enum class FileKind { Unknown, Step, Iges, ThreeMf, Stl, Obj, Project, Zip };

// The kind of a file by its content: STEP by its first record ISO-10303-21;, IGES by its fixed 80-column records (the start or global
// section letter in column 73 and a sequence number after it), a ZIP container by its first bytes and then by its entries (a HalfCube
// project has manifest.json first, a 3MF package a 3D model part or the 3MF relationship), STL binary by its triangle count matching
// its length, STL text by "solid" with "facet" after it, OBJ by its vertex lines. Unknown when nothing fits. The name of a file is never
// looked at.
FileKind detectKind(std::span<const std::uint8_t> bytes);
// "step", "iges", "3mf", "stl", "obj", "hcube", "zip", "unknown".
const char* nameOf(FileKind kind);

// ------------------------------------------------------------------------------------------------ reading STEP and IGES

struct ImportedCad {
    // One per body, in the order of facts.bodies: a solid, placed where the file puts it, in mm.
    std::vector<TopoDS_Shape> bodies;
    // Everything of the answer but checksum, file, spaces and timeMs.
    protocol::CadReadResult facts;
    // With places and something at more than one of them: the bodies by space, one after the other (ImportedSpace without its file). Empty otherwise.
    struct Space {
        std::optional<std::int64_t> component;
        std::size_t bodies = 0;
    };
    std::vector<Space> spaces;
};

// Reads a STEP or IGES file (the kind found by detectKind; anything else is cad_unreadable). Throws EngineError: cad_unreadable,
// limit_exceeded (cadBytes, importBodies, importFaces, importComponents, assemblyDepth), cancelled.
// places: what the file places more than once is one component with its places (cad.read, places).
ImportedCad readCad(std::span<const std::uint8_t> bytes, const CancelCheck& cancelled, bool places = false);

// Throws cad_unreadable (syntax) when the bytes do not have the fixed-column record structure of an IGES file (iges_check.cpp); the kernel's
// reader trusts that structure.
void checkIgesStructure(std::span<const std::uint8_t> bytes);

// Throws cad_unreadable (syntax) when a STEP file has two entities of one number (step_check.cpp); the kernel's reader can then read outside its memory or
// never end.
void checkStepNumbers(std::span<const std::uint8_t> bytes);

// The IGES reader of OCCT reads only from a named file. This runs `read` with a name under which the bytes can be read once from the start
// to the end (a pipe fed by a thread of its own), and cleans up afterwards also when `read` throws. The name is valid only during `read`.
void withIgesSource(std::span<const std::uint8_t> bytes, const std::function<void(const std::string& name)>& read);

// ------------------------------------------------------------------------------------------------ shape files

// The shape file of a cadImport step: a header of our own (magic, version, the number of bodies) and the compound of the bodies in OCCT's
// binary BRep format without triangles. The same shapes always give the same bytes.
std::vector<std::uint8_t> writeShapeFile(const std::vector<TopoDS_Shape>& bodies);
// The bodies of a shape file, in their order. Throws EngineError(cad_unreadable, syntax) for bytes that are no shape file of this engine,
// limit_exceeded (shapeBytes, importBodies).
std::vector<TopoDS_Shape> readShapeFile(std::span<const std::uint8_t> bytes);

// The shape files the engine was given, by the SHA-256 of their bytes; the same rules as mesh::MeshStore (a file a built step holds stays,
// of the others the youngest up to keepUnusedBytes).
struct ShapeFile {
    std::vector<TopoDS_Shape> bodies;
    std::size_t bytes = 0;  // of the file, as a measure of its memory
};

class ShapeStore {
public:
    static constexpr std::size_t kKeepUnusedBytes = std::size_t{256} * 1024 * 1024;

    explicit ShapeStore(std::size_t keepUnusedBytes = kKeepUnusedBytes) : keepUnusedBytes_(keepUnusedBytes) {}

    std::shared_ptr<const ShapeFile> find(const std::string& checksum) const;
    void put(const std::string& checksum, std::shared_ptr<const ShapeFile> file);
    std::size_t size() const { return files_.size(); }

private:
    struct Entry {
        std::shared_ptr<const ShapeFile> file;
        std::uint64_t age = 0;
    };
    std::size_t keepUnusedBytes_;
    std::uint64_t lastAge_ = 0;
    std::map<std::string, Entry> files_;
};

// ------------------------------------------------------------------------------------------------ the commands

// cad.read: the answer and the shape file in the payload, or those of every space; the shapes are put into the store.
model::Answer<protocol::CadReadResult> readCadCommand(std::span<const std::uint8_t> file, ShapeStore& store, const CancelCheck& cancelled, bool places = false);
// shape.load.
protocol::ShapeLoadResult loadShapeCommand(const protocol::ShapeLoadCommand& command, std::span<const std::uint8_t> file, ShapeStore& store,
                                           const CancelCheck& cancelled);

// EngineError(cad_unreadable) with a reason of the protocol (syntax, empty, otherFiles, checksum).
[[noreturn]] void cadUnreadable(const char* reason, const std::string& message, const std::string& detail = {});

} // namespace hc::exchange
