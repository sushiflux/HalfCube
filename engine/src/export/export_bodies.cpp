// export.bodies: the checks of the request, the bodies of the last model.sync and their triangles for the mesh formats. The formats
// themselves are written in export_cad.cpp (STEP, IGES) and export_mesh.cpp (STL, 3MF, OBJ).
#include "export/export.hpp"

#include "kernel/interrupt.hpp"
#include "kernel/surface_mesher.hpp"
#include "model/payload.hpp"
#include "model/placement.hpp"

#include <BRepBuilderAPI_Copy.hxx>
#include <BRep_Tool.hxx>
#include <Poly_Triangulation.hxx>
#include <TopAbs.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Face.hxx>
#include <gp_Pnt.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <chrono>
#include <map>
#include <numbers>
#include <set>

namespace hc::exporting {

namespace {

using Clock = std::chrono::steady_clock;
constexpr std::size_t kMaxNameChars = 200;

[[noreturn]] void bad(const std::string& message) { throw EngineError(protocol::err::kBadMessage, message); }

std::size_t codePoints(const std::string& text) {
    return static_cast<std::size_t>(std::count_if(text.begin(), text.end(), [](char ch) { return (static_cast<unsigned char>(ch) & 0xC0u) != 0x80u; }));
}

// A name that goes into a file: at most kMaxNameChars characters and no control character (C0, DEL, C1), so it can never break a line of
// a text format or the markup of 3MF. The JSON reader has checked that the text is UTF-8.
void checkName(const std::string& text, const std::string& field) {
    if (codePoints(text) > kMaxNameChars) bad("The field \"" + field + "\" has " + std::to_string(codePoints(text)) + " characters; it may have at most " + std::to_string(kMaxNameChars) + ".");
    for (std::size_t i = 0; i < text.size(); ++i) {
        const auto c = static_cast<unsigned char>(text[i]);
        const bool c1 = c == 0xC2 && i + 1 < text.size() && static_cast<unsigned char>(text[i + 1]) >= 0x80 && static_cast<unsigned char>(text[i + 1]) <= 0x9F;
        if (c < 0x20 || c == 0x7F || c1) bad("The field \"" + field + "\" contains a control character.");
    }
}

// The point of a node of a face's triangulation in model coordinates.
std::array<double, 3> modelPoint(const occ::handle<Poly_Triangulation>& tri, int node, const gp_Trsf& tr, bool moved) {
    gp_Pnt p = tri->Node(node);
    if (moved) p.Transform(tr);
    return {p.X(), p.Y(), p.Z()};
}

ExportMesh meshOfMeshBody(const mesh::TriangleMesh& m) {
    ExportMesh out;
    out.points.assign(m.points.begin(), m.points.end());
    out.triangles.reserve(m.triangles.size());
    for (const auto& t : m.triangles) out.triangles.push_back({t[0], t[1], t[2]});
    return out;
}

const char* formatName(const std::string& format) {
    if (format == "step") return "STEP";
    if (format == "iges") return "IGES";
    if (format == "stl") return "STL";
    if (format == "3mf") return "3MF";
    if (format == "obj") return "OBJ";
    return "DXF";
}

} // namespace

ExportQuality exportQuality(const std::string& quality) {
    // Absolute values, so a part comes out the same however large the rest of the model is. normal is the display level "fine", fine the
    // display level "veryFine" (model/mesh.cpp, meshQuality): what the user saw at those levels is what the printer gets.
    if (quality == "coarse") return {0.1, 20.0};
    if (quality == "normal") return {0.02, 10.0};
    if (quality == "fine") return {0.005, 5.0};
    bad("The field \"quality\" names \"" + quality + "\", which is no mesh quality this engine knows (coarse, normal, fine).");
}

std::optional<std::array<std::uint8_t, 3>> parseColor(const std::string& text) {
    if (text.size() != 7 || text[0] != '#') return std::nullopt;
    std::array<std::uint8_t, 3> c{};
    for (std::size_t i = 0; i < 3; ++i) {
        unsigned v = 0;
        for (std::size_t k = 0; k < 2; ++k) {
            const char ch = text[1 + 2 * i + k];
            unsigned d = 0;
            if (ch >= '0' && ch <= '9') d = static_cast<unsigned>(ch - '0');
            else if (ch >= 'a' && ch <= 'f') d = static_cast<unsigned>(ch - 'a' + 10);
            else if (ch >= 'A' && ch <= 'F') d = static_cast<unsigned>(ch - 'A' + 10);
            else return std::nullopt;
            v = v * 16 + d;
        }
        c[i] = static_cast<std::uint8_t>(v);
    }
    return c;
}

void checkExportSize(std::uint64_t bytes, const std::string& format) {
    if (bytes > protocol::kMaxExportBytes)
        throw EngineError(protocol::err::kLimitExceeded, "The " + format + " file would have " + std::to_string(bytes) + " bytes or more; an export may have at most " +
                                                             std::to_string(protocol::kMaxExportBytes) + " bytes. Choose fewer bodies or a coarser mesh quality.")
            .withLimit(LimitInfo{"exportBytes", static_cast<double>(bytes), static_cast<double>(protocol::kMaxExportBytes)});
}

ExportMesh meshOfSolid(const model::BodyShape& body, const ExportQuality& quality, const CancelCheck& cancelled, const std::string& what) {
    // The mesher stores its triangulation on the faces in place, and the body's faces carry the display triangulation: a finer
    // one left there would be reused by the next display mesh of a coarser level. So the copy gets its own faces and edges; the surfaces are
    // shared and not changed (as model/analysis.cpp does it).
    BRepBuilderAPI_Copy copier(body.shape, false, false);
    const TopoDS_Shape copy = copier.Shape();
    throwIfCancelled(cancelled, what);
    kernel::Interrupt interrupt(cancelled);
    kernel::meshSurfaces(copy, quality.deflection, quality.angleDeg * std::numbers::pi / 180.0, interrupt.range());
    interrupt.throwIfStopped(what);

    ExportMesh out;
    // Points at exactly the same place are one point: the nodes of a face boundary are the points of the shared edge's polygon in both faces.
    std::map<std::array<double, 3>, std::uint32_t> index;
    for (TopExp_Explorer ex(copy, TopAbs_FACE); ex.More(); ex.Next()) {
        throwIfCancelled(cancelled, what);
        const TopoDS_Face face = TopoDS::Face(ex.Current());
        TopLoc_Location loc;
        const occ::handle<Poly_Triangulation>& tri = BRep_Tool::Triangulation(face, loc);
        if (tri.IsNull()) continue;
        const gp_Trsf tr = loc.Transformation();
        const bool moved = !loc.IsIdentity();
        std::vector<std::uint32_t> local(static_cast<std::size_t>(tri->NbNodes()) + 1, 0);
        for (int k = 1; k <= tri->NbNodes(); ++k) {
            const std::array<double, 3> p = modelPoint(tri, k, tr, moved);
            const auto [it, added] = index.emplace(p, static_cast<std::uint32_t>(out.points.size()));
            if (added) out.points.push_back(p);
            local[static_cast<std::size_t>(k)] = it->second;
        }
        const bool reversed = face.Orientation() == TopAbs_REVERSED;
        for (int t = 1; t <= tri->NbTriangles(); ++t) {
            int a = 0, b = 0, c = 0;
            tri->Triangle(t).Get(a, b, c);
            if (reversed) std::swap(b, c);  // counter-clockwise seen from outside
            const std::array<std::uint32_t, 3> tt{local[static_cast<std::size_t>(a)], local[static_cast<std::size_t>(b)], local[static_cast<std::size_t>(c)]};
            if (tt[0] == tt[1] || tt[1] == tt[2] || tt[0] == tt[2]) continue;  // collapsed at a pole or an apex
            out.triangles.push_back(tt);
        }
    }
    return out;
}

namespace {

// The place a field names, checked; none without one.
std::optional<ExportPlace> placeOf(const std::optional<protocol::OccurrencePlace>& at, const std::string& field) {
    if (!at) return std::nullopt;
    model::trsfOf(*at, "The field \"" + field + "\"");
    return exportPlaceOf(*at);
}

// The tree of components of the request, checked, and the place of each component in it by its id.
struct Nesting {
    ExportTree tree;
    std::map<std::string, std::size_t> byId;
};

Nesting nestingOf(const protocol::ExportBodiesCommand& command) {
    Nesting out;
    if (!command.components) return out;
    if (command.components->size() > protocol::kMaxImportComponents)
        throw EngineError(protocol::err::kLimitExceeded, "The export names " + std::to_string(command.components->size()) + " components; at most " +
                                                             std::to_string(protocol::kMaxImportComponents) + " are written.")
            .withLimit(LimitInfo{"importComponents", static_cast<double>(command.components->size()), static_cast<double>(protocol::kMaxImportComponents)});
    std::vector<std::size_t> depth;
    for (std::size_t i = 0; i < command.components->size(); ++i) {
        const protocol::ExportComponent& c = (*command.components)[i];
        const std::string at = "components[" + std::to_string(i) + "]";
        checkName(c.id, at + ".id");
        checkName(c.name, at + ".name");
        ExportTree::Node node;
        node.name = c.name.empty() ? c.id : c.name;
        node.at = placeOf(c.at, at + ".at");
        if (c.of) {
            checkName(*c.of, at + ".of");
            node.of = *c.of;
        }
        if (c.placeName) {
            checkName(*c.placeName, at + ".placeName");
            node.placeName = *c.placeName;
        }
        depth.push_back(1);
        if (c.parent) {
            const auto found = out.byId.find(*c.parent);
            if (found == out.byId.end()) bad("The field \"" + at + ".parent\" names component " + *c.parent + ", which does not stand before it in the list.");
            node.parent = found->second;
            depth.back() = depth[found->second] + 1;
        }
        // One more than in a document: its top component is a component of the file like any other.
        if (depth.back() > protocol::kMaxComponentDepth + 1)
            bad("The field \"" + at + "\" lies " + std::to_string(depth.back()) + " levels deep; at most " + std::to_string(protocol::kMaxComponentDepth + 1) + " are written.");
        if (!out.byId.emplace(c.id, i).second) bad("The field \"" + at + ".id\" names component " + c.id + " a second time.");
        out.tree.nodes.push_back(std::move(node));
    }
    return out;
}

} // namespace

model::Answer<protocol::ExportResult> exportBodies(const protocol::ExportBodiesCommand& command, const inspect::InspectContext& context) {
    const auto t0 = Clock::now();
    const std::string& format = command.format;
    if (command.bodies.empty()) bad("The field \"bodies\" is empty; name at least one body to export.");
    if (command.title) checkName(*command.title, "title");
    // A file that names places says how often a body is there; without them one entry of a body is one body of the file.
    const bool placed = std::any_of(command.bodies.begin(), command.bodies.end(), [](const protocol::ExportBody& b) { return b.at.has_value(); }) ||
                        (command.components && std::any_of(command.components->begin(), command.components->end(), [](const protocol::ExportComponent& c) { return c.at.has_value(); }));
    if (placed && command.bodies.size() > protocol::kMaxOccurrencePlaces)
        throw EngineError(protocol::err::kLimitExceeded, "The export has bodies at " + std::to_string(command.bodies.size()) + " places; at most " +
                                                             std::to_string(protocol::kMaxOccurrencePlaces) + " are written.")
            .withLimit(LimitInfo{"occurrencePlaces", static_cast<double>(command.bodies.size()), static_cast<double>(protocol::kMaxOccurrencePlaces)});
    std::map<std::pair<std::string, std::string>, bool> seen;  // by body and component: whether every entry so far has a place
    for (std::size_t i = 0; i < command.bodies.size(); ++i) {
        const protocol::ExportBody& b = command.bodies[i];
        const std::string at = "bodies[" + std::to_string(i) + "]";
        const auto [earlier, first] = seen.try_emplace({b.body, b.componentId.value_or("")}, b.at.has_value());
        if (!first && !(earlier->second && b.at)) bad("The field \"" + at + ".body\" names body " + b.body + " a second time; each body goes into the file once, unless each entry of it has a place.");
        placeOf(b.at, at + ".at");
        checkName(b.name, at + ".name");
        if (b.component) checkName(*b.component, at + ".component");
        if (b.componentId) checkName(*b.componentId, at + ".componentId");
        if (b.color && !parseColor(*b.color)) bad("The field \"" + at + ".color\" is \"" + *b.color + "\"; a colour is written \"#rrggbb\".");
        context.body(b.body);  // unknown_body when the last model.sync did not build it
    }
    const ExportQuality quality = exportQuality(command.quality);
    const Nesting nesting = nestingOf(command);
    // The component of a body in the tree; without a tree none has one.
    const auto nodeOf = [&](const protocol::ExportBody& b, std::size_t i) -> std::optional<std::size_t> {
        if (!command.components || !b.componentId) return std::nullopt;
        const auto found = nesting.byId.find(*b.componentId);
        if (found == nesting.byId.end()) bad("The field \"bodies[" + std::to_string(i) + "].componentId\" names component " + *b.componentId + ", which is not in components.");
        return found->second;
    };
    for (std::size_t i = 0; i < command.bodies.size(); ++i) nodeOf(command.bodies[i], i);  // refused before anything is cut into triangles

    model::Answer<protocol::ExportResult> out;
    protocol::ExportResult& r = out.message;
    r.format = format;
    r.revision = context.revision();
    std::vector<std::uint8_t> bytes;
    // A body at several places is told once in the answer.
    std::set<std::string> told;
    const auto nameOf = [](const protocol::ExportBody& b) { return b.name.empty() ? b.body : b.name; };

    if (format == "step" || format == "iges") {
        std::vector<CadBody> bodies;
        for (const protocol::ExportBody& b : command.bodies) {
            const inspect::BuiltBody& built = context.body(b.body);
            // A mesh body has triangles, no exact faces: it is left out and named in the answer.
            if (built.isMesh()) {
                if (told.insert(b.body).second) r.skipped.push_back(b.body);
                continue;
            }
            CadBody cad;
            cad.name = nameOf(b);
            if (b.color) cad.color = parseColor(*b.color);
            cad.component = b.component;
            cad.componentId = b.componentId;
            cad.node = nodeOf(b, static_cast<std::size_t>(&b - command.bodies.data()));
            cad.shape = &built.shape->shape;
            cad.at = placeOf(b.at, "at");
            bodies.push_back(std::move(cad));
            if (told.insert(b.body).second) r.bodies.push_back({b.body, built.meshKey()});
        }
        if (bodies.empty())
            throw EngineError(protocol::err::kUnsuitableBody, "Every body of the request is a mesh body; " + std::string(formatName(format)) +
                                                                   " holds exact faces only, so there is nothing to write. Export mesh bodies as STL, 3MF or OBJ.");
        bytes = format == "step" ? writeStep(bodies, command.title, context.cancelled(), nesting.tree) : writeIges(bodies, context.cancelled(), nesting.tree);
    } else {
        std::vector<ExportMesh> meshes;
        std::uint64_t triangles = 0, points = 0;
        std::map<std::string, std::size_t> meshed;  // the first mesh of each body: it is cut into triangles once
        for (const protocol::ExportBody& b : command.bodies) {
            const inspect::BuiltBody& built = context.body(b.body);
            const std::string what = context.what() + " (body " + b.body + ")";
            reportProgress(context.progress(), "bodies", meshes.size(), command.bodies.size());
            const auto [own, first] = meshed.try_emplace(b.body, meshes.size());
            ExportMesh m;
            if (!first) m.twinOf = own->second;
            else m = built.isMesh() ? meshOfMeshBody(*built.shape->mesh) : meshOfSolid(*built.shape, quality, context.cancelled(), what);
            if (first && m.triangles.empty())
                throw EngineError(protocol::err::kExportFailed, "Body " + b.body + " has no triangles at the mesh quality \"" + command.quality + "\"; the " +
                                                                    formatName(format) + " file was not written.");
            m.name = nameOf(b);
            if (b.color) m.color = parseColor(*b.color);
            m.node = nodeOf(b, static_cast<std::size_t>(&b - command.bodies.data()));
            m.at = placeOf(b.at, "at");
            // A 3MF file holds a body once, the other formats once per place.
            if (first || format != "3mf") {
                const ExportMesh& geometry = first ? m : meshes[own->second];
                triangles += geometry.triangles.size();
                points += geometry.points.size();
            }
            // What the file has at least follows from the counts (exactly for STL): refused here, before more bodies are meshed and held for a
            // file that is refused in the end.
            checkMeshBudget(format, points, triangles);
            meshes.push_back(std::move(m));
            if (first) r.bodies.push_back({b.body, built.meshKey()});
        }
        r.triangleCount = static_cast<std::int64_t>(triangles);
        if (format == "stl") bytes = writeStl(meshes, context.cancelled(), nesting.tree);
        else if (format == "3mf") bytes = write3mf(meshes, command.title, context.cancelled(), nesting.tree);
        else bytes = writeObj(meshes, command.title, context.cancelled(), nesting.tree);
    }
    checkExportSize(bytes.size(), formatName(format));
    model::PayloadWriter payload;
    r.file = payload.add(bytes);
    out.payload = std::move(payload.bytes());
    r.timeMs = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
    return out;
}

} // namespace hc::exporting
