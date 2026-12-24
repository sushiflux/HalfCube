// The mesh formats of export.bodies, written from triangles: binary STL, 3MF (core specification 1.3, one object per body, colours as base
// materials) and Wavefront OBJ. Nothing here needs the kernel, so the writers are tested on plain data. Lengths are millimetres everywhere;
// 3MF says so (unit="millimeter"), STL and OBJ have no unit field.
#include "export/export.hpp"

#include "file/zip_writer.hpp"
#include "generated/branding.hpp"

#include <algorithm>
#include <charconv>
#include <cmath>
#include <cstring>
#include <map>
#include <span>
#include <string_view>

namespace hc::exporting {

namespace {

constexpr std::uint64_t kStlHeaderBytes = 80;
constexpr std::uint64_t kStlTriangleBytes = 50;  // normal, three corners (12 floats) and a 16-bit attribute

void putFloat(std::vector<std::uint8_t>& out, double value) {
    const float f = static_cast<float>(value);
    std::uint8_t b[4];
    std::memcpy(b, &f, 4);
    out.insert(out.end(), b, b + 4);
}

void putU32(std::vector<std::uint8_t>& out, std::uint32_t value) {
    for (int i = 0; i < 4; ++i) out.push_back(static_cast<std::uint8_t>(value >> (8 * i)));
}

// A number as text: at most this many decimals (6 for a length, a nanometre), trailing zeros dropped, never "-0". Locale-independent.
void appendNumber(std::string& out, double value, int decimals = 6) {
    char buf[64];
    const auto r = std::to_chars(buf, buf + sizeof buf, value, std::chars_format::fixed, decimals);
    std::string_view s(buf, static_cast<std::size_t>(r.ptr - buf));
    if (s.find('.') != std::string_view::npos) {
        while (!s.empty() && s.back() == '0') s.remove_suffix(1);
        if (!s.empty() && s.back() == '.') s.remove_suffix(1);
    }
    if (s == "-0") s = "0";
    out.append(s);
}

void appendXmlText(std::string& out, std::string_view text) {
    for (const char c : text) {
        switch (c) {
        case '&': out += "&amp;"; break;
        case '<': out += "&lt;"; break;
        case '>': out += "&gt;"; break;
        case '"': out += "&quot;"; break;
        case '\'': out += "&apos;"; break;
        default: out += c;
        }
    }
}

std::string hexColor(const std::array<std::uint8_t, 3>& c) {
    static constexpr char kHex[] = "0123456789ABCDEF";
    std::string s = "#";
    for (const std::uint8_t v : c) {
        s += kHex[v >> 4];
        s += kHex[v & 15];
    }
    return s;
}

// The shortest line of each kind in the text formats: "v 0 0 0" and "f 1 1 1" with the newline (OBJ), the vertex and triangle elements of 3MF with
// one-digit numbers and the indent of write3mf.
constexpr std::uint64_t kObjPointBytes = 8;
constexpr std::uint64_t kObjTriangleBytes = 8;
constexpr std::uint64_t k3mfPointBytes = 33;
constexpr std::uint64_t k3mfTriangleBytes = 38;

// The mesh that holds the points and triangles of an entry.
const ExportMesh& geometryOf(const std::vector<ExportMesh>& meshes, std::size_t i) { return meshes[meshes[i].twinOf.value_or(i)]; }

std::uint64_t triangleCount(const std::vector<ExportMesh>& meshes) {
    std::uint64_t n = 0;
    for (std::size_t i = 0; i < meshes.size(); ++i) n += geometryOf(meshes, i).triangles.size();
    return n;
}

// The points of an entry where they lie in the file, for the formats that know no places.
std::vector<std::array<double, 3>> placedPoints(const std::vector<ExportMesh>& meshes, std::size_t i, const ExportTree& tree) {
    std::vector<std::array<double, 3>> points = geometryOf(meshes, i).points;
    if (const std::optional<ExportPlace> at = tree.inFile(meshes[i].node, meshes[i].at))
        for (auto& p : points) p = at->apply(p);
    return points;
}

// The transform attribute of a 3MF build item or component. Its matrix is multiplied from the right of a row vector, so the images of the axes come first,
// one after the other, then the movement. The turn has 12 decimals: at the largest coordinate a model can have that is less than a nanometre.
void appendTransform(std::string& out, const std::optional<ExportPlace>& at) {
    if (!at || *at == ExportPlace{}) return;
    out += " transform=\"";
    for (std::size_t axis = 0; axis < 3; ++axis)
        for (std::size_t row = 0; row < 3; ++row) {
            appendNumber(out, at->turn[3 * row + axis], 12);
            out += ' ';
        }
    for (std::size_t k = 0; k < 3; ++k) {
        appendNumber(out, at->move[k]);
        if (k < 2) out += ' ';
    }
    out += '"';
}

} // namespace

std::vector<bool> ExportTree::used(const std::vector<std::optional<std::size_t>>& bodyNodes) const {
    std::vector<bool> out(nodes.size(), false);
    for (const std::optional<std::size_t>& node : bodyNodes)
        if (node) out[*node] = true;
    for (std::size_t i = nodes.size(); i-- > 0;)
        if (out[i] && nodes[i].parent) out[*nodes[i].parent] = true;
    return out;
}

ExportPlace exportPlaceOf(const protocol::OccurrencePlace& place) {
    const protocol::Quaternion& q = place.turn;
    const double s = 2.0 / (q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    ExportPlace out;
    out.turn = {1.0 - s * (q.y * q.y + q.z * q.z), s * (q.x * q.y - q.z * q.w),       s * (q.x * q.z + q.y * q.w),
                s * (q.x * q.y + q.z * q.w),       1.0 - s * (q.x * q.x + q.z * q.z), s * (q.y * q.z - q.x * q.w),
                s * (q.x * q.z - q.y * q.w),       s * (q.y * q.z + q.x * q.w),       1.0 - s * (q.x * q.x + q.y * q.y)};
    out.move = {place.move.x, place.move.y, place.move.z};
    return out;
}

std::array<double, 3> ExportPlace::apply(const std::array<double, 3>& p) const {
    std::array<double, 3> out{};
    for (std::size_t r = 0; r < 3; ++r) out[r] = turn[3 * r] * p[0] + turn[3 * r + 1] * p[1] + turn[3 * r + 2] * p[2] + move[r];
    return out;
}

ExportPlace ExportPlace::within(const ExportPlace& outer) const {
    ExportPlace out;
    out.move = outer.apply(move);
    for (std::size_t r = 0; r < 3; ++r)
        for (std::size_t c = 0; c < 3; ++c) out.turn[3 * r + c] = outer.turn[3 * r] * turn[c] + outer.turn[3 * r + 1] * turn[3 + c] + outer.turn[3 * r + 2] * turn[6 + c];
    return out;
}

std::vector<std::size_t> ExportTree::definitions(const std::vector<Leaf>& bodies) const {
    std::vector<std::size_t> out(nodes.size());
    // What a node holds, as text: the bodies in their order, then the components in theirs.
    std::vector<std::string> holds(nodes.size());
    const auto note = [](std::string& into, char kind, std::size_t what, const std::optional<ExportPlace>& at) {
        into += kind + std::to_string(what);
        if (at) {
            const auto raw = [&into](const auto& numbers) { into.append(reinterpret_cast<const char*>(numbers.data()), sizeof numbers); };
            into += '@';
            raw(at->turn);
            raw(at->move);
        }
        into += ';';
    };
    for (const Leaf& b : bodies)
        if (b.node) note(holds[*b.node], 'b', b.part, b.at);
    std::vector<std::vector<std::size_t>> children(nodes.size());
    for (std::size_t i = 0; i < nodes.size(); ++i)
        if (nodes[i].parent) children[*nodes[i].parent].push_back(i);
    std::map<std::string, std::size_t> known;
    for (std::size_t i = nodes.size(); i-- > 0;) {
        out[i] = i;
        for (const std::size_t child : children[i]) {
            note(holds[i], 'c', out[child], nodes[child].at);
            holds[i] += nodes[child].placeName + '\n';
        }
        if (nodes[i].of.empty()) continue;
        // No control character is in a name or an `of` (the command is checked), so the parts of the key cannot run into each other.
        out[i] = known.try_emplace(nodes[i].of + '\n' + nodes[i].name + '\n' + holds[i], i).first->second;
    }
    return out;
}

std::optional<ExportPlace> ExportTree::inFile(std::optional<std::size_t> node, const std::optional<ExportPlace>& at) const {
    std::optional<ExportPlace> out = at;
    for (; node; node = nodes[*node].parent)
        if (nodes[*node].at) out = out ? out->within(*nodes[*node].at) : *nodes[*node].at;
    return out;
}

std::uint64_t leastMeshFileBytes(const std::string& format, std::uint64_t points, std::uint64_t triangles) {
    if (format == "stl") return kStlHeaderBytes + 4 + kStlTriangleBytes * triangles;
    if (format == "3mf") return (k3mfPointBytes * points + k3mfTriangleBytes * triangles) / 4;
    return kObjPointBytes * points + kObjTriangleBytes * triangles;
}

void checkMeshBudget(const std::string& format, std::uint64_t points, std::uint64_t triangles) {
    checkExportSize(leastMeshFileBytes(format, points, triangles), format == "stl" ? "STL" : format == "3mf" ? "3MF" : "OBJ");
}

std::vector<std::uint8_t> writeStl(const std::vector<ExportMesh>& meshes, const CancelCheck& cancelled, const ExportTree& tree) {
    const std::uint64_t triangles = triangleCount(meshes);
    // The size follows from the count, so a file that is too large is refused before any memory is taken for it.
    checkExportSize(kStlHeaderBytes + 4 + kStlTriangleBytes * triangles, "STL");
    std::vector<std::uint8_t> out;
    out.reserve(static_cast<std::size_t>(kStlHeaderBytes + 4 + kStlTriangleBytes * triangles));
    // The header must not start with "solid": readers would take the file for an STL text file.
    std::string header = std::string(branding::kName) + " binary STL, units: millimetres";
    header.resize(kStlHeaderBytes, ' ');
    out.insert(out.end(), header.begin(), header.end());
    putU32(out, static_cast<std::uint32_t>(triangles));
    for (std::size_t i = 0; i < meshes.size(); ++i) {
        throwIfCancelled(cancelled, "The STL export");
        const std::vector<std::array<double, 3>> points = placedPoints(meshes, i, tree);
        for (const auto& t : geometryOf(meshes, i).triangles) {
            const auto& a = points[t[0]];
            const auto& b = points[t[1]];
            const auto& c = points[t[2]];
            const double ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
            const double vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
            double nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
            const double len = std::sqrt(nx * nx + ny * ny + nz * nz);
            if (len > 0.0) {
                nx /= len;
                ny /= len;
                nz /= len;
            } else {
                nx = ny = nz = 0.0;
            }
            putFloat(out, nx);
            putFloat(out, ny);
            putFloat(out, nz);
            for (const auto* p : {&a, &b, &c})
                for (int k = 0; k < 3; ++k) putFloat(out, (*p)[static_cast<std::size_t>(k)]);
            out.push_back(0);
            out.push_back(0);
        }
    }
    return out;
}

std::vector<std::uint8_t> write3mf(const std::vector<ExportMesh>& meshes, const std::optional<std::string>& title, const CancelCheck& cancelled,
                                   const ExportTree& tree) {
    std::string model;
    model += "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
    model += "<model unit=\"millimeter\" xml:lang=\"en-US\" xmlns=\"http://schemas.microsoft.com/3dmanufacturing/core/2015/02\">\n";
    if (title) {
        model += " <metadata name=\"Title\">";
        appendXmlText(model, *title);
        model += "</metadata>\n";
    }
    model += " <metadata name=\"Application\">";
    appendXmlText(model, branding::kName);
    model += "</metadata>\n <resources>\n";
    // The mesh whose object an entry uses: the first one of the same body, name and colour.
    std::vector<std::size_t> objectMesh(meshes.size());
    for (std::size_t i = 0; i < meshes.size(); ++i) {
        objectMesh[i] = i;
        for (std::size_t k = meshes[i].twinOf.value_or(i); k < i; ++k)
            if (objectMesh[k] == k && meshes[k].twinOf.value_or(k) == *meshes[i].twinOf && meshes[k].name == meshes[i].name && meshes[k].color == meshes[i].color) {
                objectMesh[i] = k;
                break;
            }
    }
    // One base material per body with a colour, named like the body, so a slicer that lists materials shows the body's name.
    const bool anyColor = std::any_of(meshes.begin(), meshes.end(), [](const ExportMesh& m) { return m.color.has_value(); });
    std::vector<int> pindex(meshes.size(), -1);
    if (anyColor) {
        model += "  <basematerials id=\"1\">\n";
        int k = 0;
        for (std::size_t i = 0; i < meshes.size(); ++i) {
            if (!meshes[i].color || objectMesh[i] != i) continue;
            model += "   <base name=\"";
            appendXmlText(model, meshes[i].name);
            model += "\" displaycolor=\"" + hexColor(*meshes[i].color) + "\"/>\n";
            pindex[i] = k++;
        }
        model += "  </basematerials>\n";
    }
    const int firstObject = anyColor ? 2 : 1;
    for (std::size_t i = 0; i < meshes.size(); ++i) {
        throwIfCancelled(cancelled, "The 3MF export");
        if (objectMesh[i] != i) continue;
        const ExportMesh& m = meshes[i];
        const ExportMesh& geometry = geometryOf(meshes, i);
        model += "  <object id=\"" + std::to_string(firstObject + static_cast<int>(i)) + "\" type=\"model\" name=\"";
        appendXmlText(model, m.name);
        model += "\"";
        if (pindex[i] >= 0) model += " pid=\"1\" pindex=\"" + std::to_string(pindex[i]) + "\"";
        model += ">\n   <mesh>\n    <vertices>\n";
        for (const auto& p : geometry.points) {
            model += "     <vertex x=\"";
            appendNumber(model, p[0]);
            model += "\" y=\"";
            appendNumber(model, p[1]);
            model += "\" z=\"";
            appendNumber(model, p[2]);
            model += "\"/>\n";
        }
        model += "    </vertices>\n    <triangles>\n";
        for (const auto& t : geometry.triangles)
            model += "     <triangle v1=\"" + std::to_string(t[0]) + "\" v2=\"" + std::to_string(t[1]) + "\" v3=\"" + std::to_string(t[2]) + "\"/>\n";
        model += "    </triangles>\n   </mesh>\n  </object>\n";
        // The model is deflated below, but the text alone already shows a file that is far too large.
        checkExportSize(model.size() / 4, "3MF");
    }
    // An object for every component, put together from the bodies and the components in it. The specification wants an object before the ones that name
    // it, and the tree has a component before what lies in it, so it is gone through from the end. Components that are places of one part are one object.
    std::vector<std::optional<std::size_t>> nodes;
    std::vector<ExportTree::Leaf> leaves;
    for (std::size_t i = 0; i < meshes.size(); ++i) {
        nodes.push_back(meshes[i].node);
        leaves.push_back({meshes[i].node, objectMesh[i], meshes[i].at});
    }
    const std::vector<bool> used = tree.used(nodes);
    const std::vector<std::size_t> definition = tree.definitions(leaves);
    const auto objectOfMesh = [&](std::size_t i) { return firstObject + static_cast<int>(objectMesh[i]); };
    const auto objectOfNode = [&](std::size_t node) { return firstObject + static_cast<int>(meshes.size() + definition[node]); };
    struct Held {
        int object;
        std::optional<ExportPlace> at;
    };
    std::vector<std::vector<Held>> holds(tree.nodes.size());  // the objects in each component
    for (std::size_t i = 0; i < meshes.size(); ++i)
        if (meshes[i].node) holds[*meshes[i].node].push_back({objectOfMesh(i), meshes[i].at});
    for (std::size_t i = 0; i < tree.nodes.size(); ++i)
        if (used[i] && tree.nodes[i].parent) holds[*tree.nodes[i].parent].push_back({objectOfNode(i), tree.nodes[i].at});
    const auto reference = [&model](const char* element, int object, const std::optional<ExportPlace>& at) {
        model += std::string("<") + element + " objectid=\"" + std::to_string(object) + "\"";
        appendTransform(model, at);
        model += "/>\n";
    };
    for (std::size_t i = tree.nodes.size(); i-- > 0;) {
        if (!used[i] || definition[i] != i) continue;
        model += "  <object id=\"" + std::to_string(objectOfNode(i)) + "\" type=\"model\" name=\"";
        appendXmlText(model, tree.nodes[i].name);
        model += "\">\n   <components>\n";
        for (const Held& held : holds[i]) {
            model += "    ";
            reference("component", held.object, held.at);
        }
        model += "   </components>\n  </object>\n";
    }
    model += " </resources>\n <build>\n";
    const auto item = [&](int object, const std::optional<ExportPlace>& at) {
        model += "  ";
        reference("item", object, at);
    };
    for (std::size_t i = 0; i < meshes.size(); ++i)
        if (!meshes[i].node) item(objectOfMesh(i), meshes[i].at);
    for (std::size_t i = 0; i < tree.nodes.size(); ++i)
        if (used[i] && !tree.nodes[i].parent) item(objectOfNode(i), tree.nodes[i].at);
    model += " </build>\n</model>\n";

    static constexpr std::string_view kContentTypes =
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
        "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">"
        "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>"
        "<Default Extension=\"model\" ContentType=\"application/vnd.ms-package.3dmanufacturing-3dmodel+xml\"/>"
        "</Types>\n";
    static constexpr std::string_view kRels =
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
        "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">"
        "<Relationship Target=\"/3D/3dmodel.model\" Id=\"rel0\" Type=\"http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel\"/>"
        "</Relationships>\n";
    const auto bytesOf = [](std::string_view s) { return std::span<const std::uint8_t>(reinterpret_cast<const std::uint8_t*>(s.data()), s.size()); };
    std::vector<file::ZipInput> entries;
    entries.push_back({"[Content_Types].xml", bytesOf(kContentTypes)});
    entries.push_back({"_rels/.rels", bytesOf(kRels)});
    entries.push_back({"3D/3dmodel.model", bytesOf(model)});
    throwIfCancelled(cancelled, "The 3MF export");
    std::vector<std::uint8_t> zip = file::writeZip(entries);
    checkExportSize(zip.size(), "3MF");
    return zip;
}

std::vector<std::uint8_t> writeObj(const std::vector<ExportMesh>& meshes, const std::optional<std::string>& title, const CancelCheck& cancelled,
                                   const ExportTree& tree) {
    std::string text = "# " + std::string(branding::kName) + " OBJ export\n";
    if (title) text += "# " + *title + "\n";
    text += "# Units: millimetres\n";
    std::uint64_t base = 1;  // OBJ counts the points of the whole file from 1
    for (std::size_t i = 0; i < meshes.size(); ++i) {
        throwIfCancelled(cancelled, "The OBJ export");
        const ExportMesh& m = meshes[i];
        const std::vector<std::array<double, 3>> points = placedPoints(meshes, i, tree);
        text += "o " + m.name + "\n";
        if (m.node) {
            // The faces that follow belong to every group the line names, from the outermost component inwards. A space ends a group's name.
            std::vector<std::string> groups;
            for (std::optional<std::size_t> at = m.node; at; at = tree.nodes[*at].parent) {
                std::string name = tree.nodes[*at].shownName();
                std::replace(name.begin(), name.end(), ' ', '_');
                groups.push_back(std::move(name));
            }
            text += 'g';
            for (auto g = groups.rbegin(); g != groups.rend(); ++g) text += ' ' + *g;
            text += '\n';
        } else if (!tree.nodes.empty()) {
            text += "g default\n";  // ends the groups of the body before it
        }
        for (const auto& p : points) {
            text += "v ";
            appendNumber(text, p[0]);
            text += ' ';
            appendNumber(text, p[1]);
            text += ' ';
            appendNumber(text, p[2]);
            text += '\n';
        }
        for (const auto& t : geometryOf(meshes, i).triangles)
            text += "f " + std::to_string(base + t[0]) + ' ' + std::to_string(base + t[1]) + ' ' + std::to_string(base + t[2]) + '\n';
        base += points.size();
        checkExportSize(text.size(), "OBJ");
    }
    return std::vector<std::uint8_t>(text.begin(), text.end());
}

} // namespace hc::exporting
