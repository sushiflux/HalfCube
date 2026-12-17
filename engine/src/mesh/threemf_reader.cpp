// 3MF (3D Manufacturing Format, core specification 1.x): a ZIP package whose relationship part names the model part. What is read: the mesh
// objects and the components they are made of, the build items with their transforms, the unit of the model, the base materials as
// colours, and the paths of the production extension (components and build items whose object lives in another model part of the package).
// Everything else (other material kinds, slices, beam lattices, metadata, thumbnails) is passed over; a package that requires an extension
// beyond production and materials is refused (reason unsupported), because without it the geometry would not be what the file means.
//
// The package is read by the engine's ZIP reader with the limits of project files (entry count, unpacked size, compression ratio, entry
// names), and every XML part by the strict scanner of xml_scan.hpp. Each build item becomes one part of the result, with its triangles in mm.
//
// Where a build item is put together from several objects, those objects are kept apart as well (TriangleMesh::pieces), each component object as a
// component with its nesting. Slicers wrap every single mesh into a component object of its own; such a wrapper around one mesh is no component,
// except in a file this program wrote, where it is one on purpose.
#include "exchange/component_tree.hpp"
#include "exchange/import_names.hpp"
#include "file/zip_reader.hpp"
#include "generated/branding.hpp"
#include "generated/protocol.hpp"
#include "mesh/mesh_builder.hpp"
#include "mesh/xml_scan.hpp"

#include <array>
#include <charconv>
#include <cmath>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <set>
#include <string>
#include <utility>
#include <vector>

namespace hc::mesh {

namespace {

constexpr std::string_view kCore = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02";
constexpr std::string_view kProduction = "http://schemas.microsoft.com/3dmanufacturing/production/2015/06";
constexpr std::string_view kMaterial = "http://schemas.microsoft.com/3dmanufacturing/material/2015/02";
constexpr std::string_view kRelationships = "http://schemas.openxmlformats.org/package/2006/relationships";
constexpr std::string_view kModelRelationship = "http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel";
constexpr const char* kDefaultModel = "3D/3dmodel.model";

// A 3MF transform: twelve numbers m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32; a point (x, y, z) goes to
// (x m00 + y m10 + z m20 + m30, x m01 + y m11 + z m21 + m31, x m02 + y m12 + z m22 + m32). The translation is in the unit of the part it is written in.
struct Transform {
    std::array<double, 12> m{1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0};

    Point apply(const Point& p) const {
        return {p[0] * m[0] + p[1] * m[3] + p[2] * m[6] + m[9], p[0] * m[1] + p[1] * m[4] + p[2] * m[7] + m[10], p[0] * m[2] + p[1] * m[5] + p[2] * m[8] + m[11]};
    }
    // a then b (a is applied first).
    static Transform chain(const Transform& a, const Transform& b) {
        Transform r;
        for (std::size_t row = 0; row < 4; ++row)
            for (std::size_t col = 0; col < 3; ++col) {
                double v = row == 3 ? b.m[9 + col] : 0.0;
                for (std::size_t k = 0; k < 3; ++k) v += a.m[row * 3 + k] * b.m[k * 3 + col];
                r.m[row * 3 + col] = v;
            }
        return r;
    }
    double determinant() const {
        return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
    }
};

struct Component {
    std::string path;  // the model part of the object (production extension); the part it is written in when empty
    std::uint32_t object = 0;
    Transform transform;
};

struct Object {
    std::string name;
    std::string type = "model";
    std::optional<std::uint32_t> pid;
    std::uint32_t pindex = 0;
    bool hasMesh = false;
    std::vector<Point> vertices;
    std::vector<Triangle> triangles;
    std::vector<Component> components;
};

struct BuildItem {
    std::string path;
    std::uint32_t object = 0;
    Transform transform;
};

// One parsed model part.
struct ModelPart {
    double mmPerUnit = 1.0;
    std::string unit = "millimeter";
    std::map<std::uint32_t, Object> objects;
    std::map<std::uint32_t, std::vector<std::optional<std::array<std::uint8_t, 3>>>> materials;
    std::vector<BuildItem> build;
    bool ownFile = false;  // this program wrote it (its metadata Application)
};

std::optional<double> mmOf(const std::string& unit) {
    if (unit == "micron") return 0.001;
    if (unit == "millimeter") return 1.0;
    if (unit == "centimeter") return 10.0;
    if (unit == "inch") return 25.4;
    if (unit == "foot") return 304.8;
    if (unit == "meter") return 1000.0;
    return std::nullopt;
}

std::uint32_t readIndex(const std::string& text, const std::string& where) {
    std::uint32_t v = 0;
    const char* end = text.data() + text.size();
    const auto [p, ec] = std::from_chars(text.data(), end, v);
    if (ec != std::errc() || p != end) unreadable("syntax", "The 3MF file has \"" + shown(text) + "\" in " + where + " where a whole number must stand.");
    return v;
}

const std::string& need(const xml::Element& e, std::string_view name, const std::string& where) {
    const std::string* v = e.attribute(name);
    if (!v) unreadable("syntax", "The 3MF file has a <" + e.local + "> without the attribute " + std::string(name) + " in " + where + ".");
    return *v;
}

Transform readTransform(const std::string& text, double mmPerUnit, const std::string& where) {
    Transform t;
    std::size_t at = 0;
    for (std::size_t i = 0; i < 12; ++i) {
        while (at < text.size() && text[at] == ' ') ++at;
        std::size_t end = text.find(' ', at);
        if (end == std::string::npos) end = text.size();
        if (at >= end) unreadable("syntax", "The transform \"" + shown(text) + "\" in " + where + " has fewer than 12 numbers.");
        t.m[i] = readNumber(std::string_view(text).substr(at, end - at), where);
        at = end;
    }
    while (at < text.size() && text[at] == ' ') ++at;
    if (at != text.size()) unreadable("syntax", "The transform \"" + shown(text) + "\" in " + where + " has more than 12 numbers.");
    for (std::size_t i = 9; i < 12; ++i) t.m[i] *= mmPerUnit;
    return t;
}

std::optional<std::array<std::uint8_t, 3>> readColor(const std::string& text) {
    // #RRGGBB or #RRGGBBAA; anything else gives no colour (a colour is not worth refusing a file for).
    if ((text.size() != 7 && text.size() != 9) || text[0] != '#') return std::nullopt;
    std::array<std::uint8_t, 3> rgb{};
    for (std::size_t i = 0; i < 3; ++i) {
        unsigned v = 0;
        const auto [p, ec] = std::from_chars(text.data() + 1 + i * 2, text.data() + 3 + i * 2, v, 16);
        if (ec != std::errc() || p != text.data() + 3 + i * 2) return std::nullopt;
        rgb[i] = static_cast<std::uint8_t>(v);
    }
    return rgb;
}

std::string partName(std::string path) {
    if (!path.empty() && path.front() == '/') path.erase(0, 1);
    return path;
}

class Reader {
public:
    Reader(std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled)
        : zip_(open(file)), limits_(limits), cancelled_(cancelled) {}

    TriangleMesh read() {
        root_ = modelPath();
        const ModelPart& root = part(root_);
        if (root.build.empty()) unreadable("empty", "The 3MF file has no build item: it places no object.");
        if (root.build.size() > protocol::kMaxImportBodies)
            throw EngineError(protocol::err::kLimitExceeded, "The 3MF file has " + std::to_string(root.build.size()) + " build items; at most " +
                                                                 std::to_string(protocol::kMaxImportBodies) + " parts are read.")
                .withLimit(LimitInfo("importBodies", static_cast<double>(root.build.size()), protocol::kMaxImportBodies));

        // The triangles all items give together, before any is made: components can repeat an object many times. The work of placing them is
        // counted too (every placed object, and the vertices of every placed object with triangles), so objects without triangles or with far
        // more vertices than triangles cannot be repeated without end either.
        Count total;
        for (const BuildItem& item : root.build) total = Count::sum(total, countOf(item.path.empty() ? root_ : partName(item.path), item.object, 0));
        if (total.triangles > limits_.maxTriangles) tooManyTriangles(total.triangles, limits_);
        if (total.work > saturatingMul(limits_.maxTriangles, kWorkPerTriangle)) tooMuchWork(total.work);

        TriangleMesh out;
        out.sourceUnit = root.unit;
        std::size_t index = 0;
        std::vector<const BuildItem*> kept;  // the build item of each part
        for (const BuildItem& item : root.build) {
            ++index;
            const std::string where = "build item " + std::to_string(index);
            const std::string& itemPart = item.path.empty() ? root_ : partName(item.path);
            const Object& object = objectOf(itemPart, item.object, where);
            if (object.type == "support") continue;
            MeshBuilder builder;
            add(builder, itemPart, item.object, item.transform, 0, where);
            if (builder.triangles() == 0) continue;
            MeshPart p;
            p.name = exchange::cleanName(object.name);
            p.color = colorOf(itemPart, item.object, 0);
            try {
                p.mesh = std::make_shared<const TriangleMesh>(builder.finish(cancelled_));
            } catch (const EngineError& e) {
                // A build item whose triangles all lie on a line or a point has nothing to show; the others are still read.
                if (e.reason() && *e.reason() == "empty") continue;
                throw;
            }
            out.parts.push_back(std::move(p));
            kept.push_back(&item);
        }
        if (out.parts.empty()) unreadable("empty", "The build items of the 3MF file place no triangle with an area.");
        split(out, kept, root.ownFile);
        return out;
    }

private:
    // The objects of the parts that are put together from several, each apart, and the components they lie in. A file with more of them than can become
    // bodies keeps its parts only, as it did before objects were told apart.
    void split(TriangleMesh& out, const std::vector<const BuildItem*>& items, bool ownFile) {
        const auto partOf = [&](const BuildItem& item) { return item.path.empty() ? root_ : partName(item.path); };
        std::uint64_t meshes = 0, placed = 0;
        bool any = false;
        for (const BuildItem* item : items) {
            const Count n = countOf(partOf(*item), item->object, 0);
            meshes = saturatingAdd(meshes, n.meshes);
            placed = saturatingAdd(placed, n.placed);
            any = any || isComponent(objectOf(partOf(*item), item->object, "the build"), n, ownFile);
        }
        if (!any || meshes > protocol::kMaxImportBodies || placed > protocol::kMaxImportComponents) return;

        exchange::ComponentTree tree;
        std::vector<std::optional<std::size_t>> inside;  // by piece: its component in the tree
        std::set<std::string> seen;                      // the component objects placed before
        const auto put = [&](const std::string& where, std::uint32_t id, const std::string& name, const Transform& at, bool withComponents, const std::optional<std::size_t>& component) {
            MeshBuilder builder;
            add(builder, where, id, at, 0, "a component", withComponents);
            if (builder.triangles() == 0) return;
            MeshPart p;
            p.name = exchange::cleanName(name);
            p.color = colorOf(where, id, 0);
            try {
                p.mesh = std::make_shared<const TriangleMesh>(builder.finish(cancelled_));
            } catch (const EngineError& e) {
                if (e.reason() && *e.reason() == "empty") return;  // nothing with an area, as for a build item
                throw;
            }
            out.pieces.push_back({out.parts.size() + out.split.size(), std::nullopt});
            out.split.push_back(std::move(p));
            inside.push_back(component);
        };
        // The depth was checked when the triangles were counted, and what is placed in all is bounded above.
        const std::function<void(const std::string&, std::uint32_t, const Transform&, const std::optional<std::size_t>&)> walk =
            [&](const std::string& where, std::uint32_t id, const Transform& at, const std::optional<std::size_t>& parent) {
                throwIfCancelled(cancelled_, kReading);
                const Object& o = objectOf(where, id, "a component");
                if (!isComponent(o, countOf(where, id, 0), ownFile)) {
                    put(where, id, o.name.empty() ? meshNameIn(where, id) : o.name, at, true, parent);
                    return;
                }
                const bool repeated = !seen.insert(where + "\n" + std::to_string(id)).second;
                const std::size_t component = tree.add(exchange::cleanName(o.name), parent, repeated);
                if (!o.triangles.empty()) put(where, id, o.name, at, false, component);
                for (const Component& c : o.components) walk(c.path.empty() ? where : c.path, c.object, Transform::chain(c.transform, at), component);
            };
        for (std::size_t i = 0; i < items.size(); ++i) {
            const BuildItem& item = *items[i];
            const std::string where = partOf(item);
            if (isComponent(objectOf(where, item.object, "the build"), countOf(where, item.object, 0), ownFile)) {
                walk(where, item.object, item.transform, std::nullopt);
            } else {
                out.pieces.push_back({i, std::nullopt});
                inside.push_back(std::nullopt);
            }
        }
        for (const std::optional<std::size_t>& component : inside)
            if (component) tree.use(*component);
        exchange::ComponentTree::Result told = tree.finish();
        for (std::size_t i = 0; i < out.pieces.size(); ++i)
            if (inside[i]) out.pieces[i].component = told.places[*inside[i]];
        out.components = std::move(told.components);
    }

    // The name of the one mesh a wrapper without a name holds.
    std::string meshNameIn(const std::string& where, std::uint32_t id) {
        const Object& o = objectOf(where, id, "a component");
        for (const Component& c : o.components) {
            const std::string& in = c.path.empty() ? where : c.path;
            if (countOf(in, c.object, 0).meshes == 0) continue;
            const Object& next = objectOf(in, c.object, "a component");
            return next.name.empty() ? meshNameIn(in, c.object) : next.name;
        }
        return {};
    }

    static file::ZipReader open(std::span<const std::uint8_t> file) {
        try {
            return file::ZipReader(file);
        } catch (const EngineError& e) {
            if (e.code() == protocol::err::kLimitExceeded) throw;
            unreadable("syntax", std::string("The file is no 3MF package: ") + e.what());
        }
    }

    std::vector<std::uint8_t> extract(const std::string& name, const char* what) {
        const file::ZipEntry* entry = zip_.find(name);
        if (!entry || entry->directory) unreadable("syntax", std::string("The 3MF package has no ") + what + " (" + shown(name) + ").");
        try {
            return zip_.extract(*entry);
        } catch (const EngineError& e) {
            if (e.code() == protocol::err::kLimitExceeded) throw;
            unreadable("syntax", "The part " + shown(name) + " of the 3MF package cannot be unpacked: " + e.what());
        }
    }

    // The model part the package relationship names; 3D/3dmodel.model when the package has no relationship part (written by careless programs).
    std::string modelPath() {
        if (!zip_.find("_rels/.rels")) return kDefaultModel;
        const std::vector<std::uint8_t> bytes = extract("_rels/.rels", "relationship part");
        std::string target;
        xml::Handler handler;
        handler.start = [&](const xml::Element& e, std::size_t) {
            if (e.ns != kRelationships || e.local != "Relationship" || !target.empty()) return;
            const std::string* type = e.attribute("Type");
            const std::string* to = e.attribute("Target");
            if (type && to && *type == kModelRelationship) target = partName(*to);
        };
        xml::scan(textOf(bytes), "_rels/.rels", protocol::kMaxXmlDepth, handler, cancelled_);
        if (target.empty()) unreadable("syntax", "The relationship part of the 3MF package names no 3D model.");
        return target;
    }

    const ModelPart& part(const std::string& name) {
        if (const auto it = parts_.find(name); it != parts_.end()) return it->second;
        if (++partsRead_ > protocol::kMaxProjectEntries) unreadable("syntax", "The 3MF file refers to more model parts than its package can hold.");
        const std::vector<std::uint8_t> bytes = extract(name, "model part");
        ModelPart model;
        const std::string_view text = textOf(bytes);
        parse(model, text, name);
        // The scanner passes over text, so the one line the export writes is looked for as it stands, before the first object.
        model.ownFile = text.substr(0, text.find("<resources")).find("<metadata name=\"Application\">" + std::string(branding::kName) + "</metadata>") != std::string_view::npos;
        return parts_.emplace(name, std::move(model)).first->second;
    }

    void parse(ModelPart& model, std::string_view text, const std::string& name) {
        Object* object = nullptr;
        std::uint32_t objectId = 0;
        std::vector<std::optional<std::array<std::uint8_t, 3>>>* materials = nullptr;
        bool inBuild = false;
        bool inVertices = false;
        bool inTriangles = false;
        bool sawModel = false;
        xml::Handler handler;
        handler.start = [&](const xml::Element& e, std::size_t depth) {
            if (depth == 1) {
                if (e.ns != kCore || e.local != "model") unreadable("syntax", "The part " + shown(name) + " of the 3MF package is no 3MF model (its root is <" + shown(e.local) + ">).");
                sawModel = true;
                if (const std::string* unit = e.attribute("unit")) {
                    const auto mm = mmOf(*unit);
                    if (!mm) unreadable("syntax", "The 3MF model names the unit \"" + shown(*unit) + "\", which the specification does not have.");
                    model.unit = *unit;
                    model.mmPerUnit = *mm;
                }
                if (const std::string* required = e.attribute("requiredextensions")) requireKnown(e, *required);
                return;
            }
            if (e.ns != kCore) return;
            const std::string where = "the part " + shown(name);
            if (e.local == "object") {
                objectId = readIndex(need(e, "id", where), where);
                if (model.objects.count(objectId)) unreadable("syntax", "The 3MF file has the object id " + std::to_string(objectId) + " twice in " + where + ".");
                object = &model.objects[objectId];
                if (const std::string* n = e.attribute("name")) object->name = *n;
                if (const std::string* t = e.attribute("type")) object->type = *t;
                if (const std::string* pid = e.attribute("pid")) object->pid = readIndex(*pid, where);
                if (const std::string* pindex = e.attribute("pindex")) object->pindex = readIndex(*pindex, where);
            } else if (e.local == "basematerials") {
                const std::uint32_t id = readIndex(need(e, "id", where), where);
                materials = &model.materials[id];
            } else if (e.local == "base" && materials) {
                const std::string* color = e.attribute("displaycolor");
                materials->push_back(color ? readColor(*color) : std::nullopt);
            } else if (e.local == "mesh" && object) {
                object->hasMesh = true;
            } else if (e.local == "vertices" && object) {
                inVertices = true;
            } else if (e.local == "vertex" && object && inVertices) {
                const std::string at = "a vertex of object " + std::to_string(objectId) + " in " + where;
                const Point p{readNumber(need(e, "x", at), at) * model.mmPerUnit, readNumber(need(e, "y", at), at) * model.mmPerUnit,
                              readNumber(need(e, "z", at), at) * model.mmPerUnit};
                for (const double v : p)
                    if (!std::isfinite(v)) unreadable("notFinite", "The 3MF file has a vertex beyond any finite number after the unit in " + at + ".");
                object->vertices.push_back(p);
            } else if (e.local == "triangles" && object) {
                inTriangles = true;
            } else if (e.local == "triangle" && object && inTriangles) {
                const std::string at = "a triangle of object " + std::to_string(objectId) + " in " + where;
                const Triangle t{readIndex(need(e, "v1", at), at), readIndex(need(e, "v2", at), at), readIndex(need(e, "v3", at), at)};
                if (++rawTriangles_ > limits_.maxTriangles) tooManyTriangles(rawTriangles_, limits_);
                object->triangles.push_back(t);
            } else if (e.local == "component" && object) {
                Component c;
                c.object = readIndex(need(e, "objectid", where), where);
                if (const std::string* t = e.attribute("transform")) c.transform = readTransform(*t, model.mmPerUnit, where);
                if (const std::string* path = e.attribute(kProduction, "path")) c.path = partName(*path);
                object->components.push_back(std::move(c));
            } else if (e.local == "build") {
                inBuild = true;
            } else if (e.local == "item" && inBuild) {
                BuildItem item;
                item.object = readIndex(need(e, "objectid", where), where);
                if (const std::string* t = e.attribute("transform")) item.transform = readTransform(*t, model.mmPerUnit, where);
                if (const std::string* path = e.attribute(kProduction, "path")) item.path = partName(*path);
                model.build.push_back(std::move(item));
            }
        };
        handler.end = [&](const xml::Element& e, std::size_t) {
            if (e.ns != kCore) return;
            if (e.local == "object") object = nullptr;
            else if (e.local == "basematerials") materials = nullptr;
            else if (e.local == "vertices") inVertices = false;
            else if (e.local == "triangles") inTriangles = false;
            else if (e.local == "build") inBuild = false;
        };
        xml::scan(text, name, protocol::kMaxXmlDepth, handler, cancelled_);
        if (!sawModel) unreadable("syntax", "The part " + shown(name) + " of the 3MF package has no model.");
        // Every index of a triangle names a vertex of its object.
        for (const auto& [id, o] : model.objects)
            for (const Triangle& t : o.triangles)
                for (const std::uint32_t v : t)
                    if (v >= o.vertices.size())
                        unreadable("badIndex", "A triangle of object " + std::to_string(id) + " in " + shown(name) + " names the vertex " + std::to_string(v) +
                                                   "; the object has " + std::to_string(o.vertices.size()) + ".");
    }

    // Every prefix of requiredextensions must stand for an extension this reader takes: production or materials, looked up among the
    // namespaces the root element declares.
    static void requireKnown(const xml::Element& root, const std::string& required) {
        std::size_t at = 0;
        while (at < required.size()) {
            while (at < required.size() && required[at] == ' ') ++at;
            std::size_t end = required.find(' ', at);
            if (end == std::string::npos) end = required.size();
            if (end > at) {
                const std::string prefix = required.substr(at, end - at);
                std::string uri;
                for (const auto& [p, u] : root.declarations)
                    if (p == prefix) uri = u;
                if (uri != kProduction && uri != kMaterial)
                    unreadable("unsupported", "The 3MF file requires the extension \"" + shown(uri.empty() ? prefix : uri) +
                                                  "\", which is not read here; only the production and the materials extension are.");
            }
            at = end;
        }
    }

    const Object& objectOf(const std::string& partName, std::uint32_t id, const std::string& where) {
        const ModelPart& model = part(partName);
        const auto it = model.objects.find(id);
        if (it == model.objects.end()) unreadable("badIndex", "The 3MF file names the object " + std::to_string(id) + " in " + where + ", which " + shown(partName) + " does not have.");
        return it->second;
    }

    static std::uint64_t saturatingAdd(std::uint64_t a, std::uint64_t b) { return a > UINT64_MAX - b ? UINT64_MAX : a + b; }
    static std::uint64_t saturatingMul(std::uint64_t a, std::uint64_t b) { return b != 0 && a > UINT64_MAX / b ? UINT64_MAX : a * b; }

    // What placing an object with its components gives: its triangles, and the work of add() (one per placed object plus the vertices of each
    // placed object that has triangles, for which add() keeps an index).
    struct Count {
        std::uint64_t triangles = 0;
        std::uint64_t work = 0;
        std::uint64_t meshes = 0;  // placed objects with triangles of their own
        std::uint64_t placed = 0;  // placed objects, itself included
        static Count sum(const Count& a, const Count& b) {
            return {saturatingAdd(a.triangles, b.triangles), saturatingAdd(a.work, b.work), saturatingAdd(a.meshes, b.meshes), saturatingAdd(a.placed, b.placed)};
        }
    };

    // An object put together from others is a component, but not the wrapper around one mesh that another program wrote.
    static bool isComponent(const Object& o, const Count& n, bool ownFile) { return !o.components.empty() && n.meshes > 0 && (ownFile || n.meshes > 1); }

    // The work add() may do per triangle the limit allows: the vertices of a mesh whose triangles share none are three per triangle.
    static constexpr std::uint64_t kWorkPerTriangle = 4;

    [[noreturn]] void tooMuchWork(std::uint64_t work) const {
        const std::uint64_t most = saturatingMul(limits_.maxTriangles, kWorkPerTriangle);
        throw EngineError(protocol::err::kLimitExceeded, "The components of the 3MF file place objects and vertices " + std::to_string(work) +
                                                             " times or more; at most " + std::to_string(most) + " are read.")
            .withLimit(LimitInfo("meshTriangles", static_cast<double>(work), static_cast<double>(most)));
    }

    // Counted without making anything; each object once per part (memoised), so the count itself stays small however often it is placed.
    Count countOf(const std::string& partName, std::uint32_t id, std::size_t depth) {
        if (depth > protocol::kMaxImportAssemblyDepth) tooDeep();
        const std::string key = partName + "\n" + std::to_string(id);
        if (const auto it = counted_.find(key); it != counted_.end()) return it->second;
        const Object& o = objectOf(partName, id, "a component");
        Count n{o.triangles.size(), 1 + (o.triangles.empty() ? 0 : o.vertices.size()), o.triangles.empty() ? 0u : 1u, 1};
        for (const Component& c : o.components) n = Count::sum(n, countOf(c.path.empty() ? partName : c.path, c.object, depth + 1));
        counted_[key] = n;
        return n;
    }

    [[noreturn]] static void tooDeep() {
        throw EngineError(protocol::err::kLimitExceeded, "The objects of the 3MF file are made of components nested deeper than " +
                                                             std::to_string(protocol::kMaxImportAssemblyDepth) + " levels (or one contains itself).")
            .withLimit(LimitInfo("assemblyDepth", protocol::kMaxImportAssemblyDepth + 1.0, protocol::kMaxImportAssemblyDepth));
    }

    void add(MeshBuilder& builder, const std::string& partName, std::uint32_t id, const Transform& placed, std::size_t depth, const std::string& where,
             bool withComponents = true) {
        if (depth > protocol::kMaxImportAssemblyDepth) tooDeep();
        throwIfCancelled(cancelled_, kReading);
        const Object& o = objectOf(partName, id, where);
        if (!o.triangles.empty()) {
            // A mirroring transform turns the triangles inside out; two corners are swapped so they face outward again.
            const bool mirrored = placed.determinant() < 0.0;
            std::vector<std::uint32_t> index(o.vertices.size(), UINT32_MAX);
            builder.reserveTriangles(builder.triangles() + o.triangles.size());
            for (const Triangle& t : o.triangles) {
                Triangle out{};
                for (std::size_t k = 0; k < 3; ++k) {
                    std::uint32_t& known = index[t[k]];
                    if (known == UINT32_MAX) {
                        const Point p = placed.apply(o.vertices[t[k]]);
                        for (const double v : p)
                            if (!std::isfinite(v)) unreadable("notFinite", "A transform of the 3MF file moves a vertex of object " + std::to_string(id) + " beyond any finite number.");
                        known = builder.point(p);
                    }
                    out[k] = known;
                }
                if (mirrored) std::swap(out[1], out[2]);
                builder.triangle(out);
            }
        }
        if (!withComponents) return;
        for (const Component& c : o.components)
            add(builder, c.path.empty() ? partName : c.path, c.object, Transform::chain(c.transform, placed), depth + 1, where);
    }

    // The colour of the base material an object names; for an object of components only, the first colour one of them has.
    std::optional<std::array<std::uint8_t, 3>> colorOf(const std::string& partName, std::uint32_t id, std::size_t depth) {
        if (depth > protocol::kMaxImportAssemblyDepth) return std::nullopt;
        const ModelPart& model = part(partName);
        const auto it = model.objects.find(id);
        if (it == model.objects.end()) return std::nullopt;
        const Object& o = it->second;
        if (o.pid) {
            const auto m = model.materials.find(*o.pid);
            if (m != model.materials.end() && o.pindex < m->second.size()) return m->second[o.pindex];
            return std::nullopt;
        }
        for (const Component& c : o.components)
            if (auto color = colorOf(c.path.empty() ? partName : c.path, c.object, depth + 1)) return color;
        return std::nullopt;
    }

    file::ZipReader zip_;
    const ReadLimits& limits_;
    const CancelCheck& cancelled_;
    std::string root_;
    std::map<std::string, ModelPart> parts_;
    std::map<std::string, Count> counted_;
    std::size_t partsRead_ = 0;
    std::uint64_t rawTriangles_ = 0;
};

} // namespace

TriangleMesh read3mf(std::span<const std::uint8_t> file, const ReadLimits& limits, const CancelCheck& cancelled) {
    return Reader(file, limits, cancelled).read();
}

} // namespace hc::mesh
