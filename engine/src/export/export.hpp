// The export of bodies and sketches into exchange formats (export.bodies, export.sketch; protocol/parts/model/export.json). The engine
// only builds the bytes of the file and answers them in the payload: the application asks the user for the target and the desktop program
// writes it, because the engine opens no path (developer manual chapter 43).
//
// Split by what each part needs:
//   export_bodies.cpp  the command export.bodies: the checks of the request, the bodies of the last model.sync, the meshes of the mesh formats
//   export_cad.cpp     STEP (AP242) and IGES through OCCT's XCAF writers, with names and colours
//   export_mesh.cpp    STL (binary), 3MF and OBJ, written here from triangles (no kernel involved, so they are tested on plain data)
//   export_dxf.cpp     the command export.sketch: DXF R12 of one solved sketch
#pragma once

#include "core/errors.hpp"
#include "features/sketch.hpp"
#include "generated/protocol.hpp"
#include "inspect/inspect_context.hpp"
#include "model/answer.hpp"
#include "model/geometry.hpp"

#include <array>
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace hc::exporting {

// A place as a matrix: a point p lies at turn * p + move, turn row by row.
struct ExportPlace {
    std::array<double, 9> turn{1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0};
    std::array<double, 3> move{0.0, 0.0, 0.0};

    std::array<double, 3> apply(const std::array<double, 3>& p) const;
    // This place inside the space that lies at `outer`.
    ExportPlace within(const ExportPlace& outer) const;
    bool operator==(const ExportPlace&) const = default;
};
// The matrix of a checked place (model::trsfOf refuses a turn that is none).
ExportPlace exportPlaceOf(const protocol::OccurrencePlace& place);

// The components around the bodies of one file (export.bodies, components): each after the one it lies in. Empty: the file has no nesting.
struct ExportTree {
    struct Node {
        std::string name;
        std::optional<std::size_t> parent;  // its place in nodes, smaller than this one's
        std::optional<ExportPlace> at;      // where it lies in the parent, or at the top; none: not moved
        std::string of;                     // what it is a place of (ExportComponent.of); empty: it is written for itself
        std::string placeName;              // the name of this place; empty: the name of the part
        const std::string& shownName() const { return placeName.empty() ? name : placeName; }
    };
    std::vector<Node> nodes;

    // By node: a body lies in it or below it. bodyNodes: the node of each body, none for a body at the top.
    std::vector<bool> used(const std::vector<std::optional<std::size_t>>& bodyNodes) const;

    // One body in the tree: its node, what it is (the same number: the same part with the same name and colour) and where it lies in the node.
    struct Leaf {
        std::optional<std::size_t> node;
        std::size_t part = 0;
        std::optional<ExportPlace> at;
    };
    // By node: the node that stands for its definition. Nodes of the same `of`, name and content have the same one, every other node itself. It is the last of
    // them in the list, so going through the list from the end meets a definition before everything that names it. Meant for nodes that are used.
    std::vector<std::size_t> definitions(const std::vector<Leaf>& bodies) const;
    // Where something at `at` in `node` lies in the file; none when nothing on the way is moved.
    std::optional<ExportPlace> inFile(std::optional<std::size_t> node, const std::optional<ExportPlace>& at) const;
};

// One body as triangles for the mesh formats: points in model coordinates (mm), each place once, triangles counter-clockwise seen from
// outside, none with a repeated corner.
struct ExportMesh {
    std::string name;
    std::optional<std::array<std::uint8_t, 3>> color;  // sRGB
    std::vector<std::array<double, 3>> points;
    std::vector<std::array<std::uint32_t, 3>> triangles;
    std::optional<std::size_t> node;  // the component it lies in, its place in ExportTree::nodes; none: at the top
    std::optional<ExportPlace> at;    // where it lies in that component, or at the top; none: where its points are
    // The same body was listed before, at this place of the list: its points and triangles are the ones of this mesh, whose own lists are empty.
    std::optional<std::size_t> twinOf;
};

// Chord deviation (mm) and angle (degrees) of a quality of export.bodies ("coarse", "normal", "fine").
struct ExportQuality {
    double deflection;
    double angleDeg;
};
ExportQuality exportQuality(const std::string& quality);

// The triangles of a solid body at a quality, cut on a copy of its topology so the body and its display mesh stay as they are. Points that
// lie at exactly the same place (a face boundary, a seam) are joined, so a closed solid gives a closed mesh; triangles that lose a corner by
// that (at a pole or an apex) are left out. Throws EngineError(cancelled) when `cancelled` answers true, also inside the mesher.
ExportMesh meshOfSolid(const model::BodyShape& body, const ExportQuality& quality, const CancelCheck& cancelled, const std::string& what);

// The bytes of the mesh formats. Throws EngineError(limit_exceeded, exportBytes) when the file would be larger than maxExportBytes.
// What lies at several places is in a 3MF file once, with a transform per place; STL and OBJ have no transforms and get moved copies.
std::vector<std::uint8_t> writeStl(const std::vector<ExportMesh>& meshes, const CancelCheck& cancelled, const ExportTree& tree = {});
// tree: 3MF puts an object together for every component (its bodies and the components in it) and builds what lies at the top; OBJ writes the names of the
// components around a body as the groups of its object. STL holds neither names nor a tree, only the places.
std::vector<std::uint8_t> write3mf(const std::vector<ExportMesh>& meshes, const std::optional<std::string>& title, const CancelCheck& cancelled,
                                   const ExportTree& tree = {});
std::vector<std::uint8_t> writeObj(const std::vector<ExportMesh>& meshes, const std::optional<std::string>& title, const CancelCheck& cancelled,
                                   const ExportTree& tree = {});

// One solid body for the CAD formats.
struct CadBody {
    std::string name;
    std::optional<std::array<std::uint8_t, 3>> color;  // sRGB
    std::optional<std::string> component;    // the name of its component (STEP: the name of the assembly)
    std::optional<std::string> componentId;  // the id of its component: tells components of one name apart
    std::optional<std::size_t> node;         // with an ExportTree: its place there; component and componentId are not read then
    const TopoDS_Shape* shape = nullptr;     // two bodies with the same one, the same name and colour are one part in STEP
    std::optional<ExportPlace> at;           // where it lies in its component, or at the top; none: where it was built
};

// STEP AP242 and IGES 5.3 through OCCT (XCAF document with one labelled shape per body). Throws EngineError(export_failed) when the writer
// refuses, limit_exceeded (exportBytes) for a file over maxExportBytes, cancelled when `cancelled` answers true. tree: STEP writes each component as an
// assembly inside the one it lies in, a component at several places once with a location for every place; IGES has no assemblies and gets a moved copy.
std::vector<std::uint8_t> writeStep(const std::vector<CadBody>& bodies, const std::optional<std::string>& title, const CancelCheck& cancelled,
                                    const ExportTree& tree = {});
std::vector<std::uint8_t> writeIges(const std::vector<CadBody>& bodies, const CancelCheck& cancelled, const ExportTree& tree = {});

// What a DXF file of a sketch holds besides its bytes.
struct DxfFile {
    std::vector<std::uint8_t> bytes;
    std::int64_t entities = 0;
};
// The curves of a solved sketch as DXF R12 in sketch coordinates (see export.sketch). `what` names the sketch in messages ("Sketch s3").
DxfFile writeDxf(const sketch::Sketch& solved, const std::string& what);

// "#rrggbb" as three bytes; nothing when the text is no such colour.
std::optional<std::array<std::uint8_t, 3>> parseColor(const std::string& text);

// Throws EngineError(limit_exceeded) naming exportBytes when `bytes` is over maxExportBytes.
void checkExportSize(std::uint64_t bytes, const std::string& format);

// The least bytes a mesh file of `format` (stl, 3mf, obj) with this many points and triangles can have: STL exactly (it follows from the
// count); OBJ and 3MF from the shortest line each point and triangle can be written in (3MF a quarter of its text, as write3mf checks it, since
// the package is deflated). A lower bound, so a file it refuses can never have fitted.
std::uint64_t leastMeshFileBytes(const std::string& format, std::uint64_t points, std::uint64_t triangles);
// Throws EngineError(limit_exceeded, exportBytes) when the mesh file of `format` would surely be over maxExportBytes. export.bodies asks it after every
// body it has cut into triangles, so the next bodies are not meshed (and held in memory) for a file that is refused anyway.
void checkMeshBudget(const std::string& format, std::uint64_t points, std::uint64_t triangles);

// The commands. export.bodies reads the bodies of the last model.sync; export.sketch the sketch `sketch` found there (null: unknown_sketch).
model::Answer<protocol::ExportResult> exportBodies(const protocol::ExportBodiesCommand& command, const inspect::InspectContext& context);
model::Answer<protocol::ExportResult> exportSketch(const protocol::ExportSketchCommand& command, const features::SketchStepData* sketch, std::int64_t revision,
                                                   const CancelCheck& cancelled);

} // namespace hc::exporting
