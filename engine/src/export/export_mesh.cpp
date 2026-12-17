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

// A length as text: at most 6 decimals (a nanometre), trailing zeros dropped, never "-0". Locale-independent.
void appendNumber(std::string& out, double value) {
    if (std::abs(value) < 5e-7) value = 0.0;
    char buf[64];
    const auto r = std::to_chars(buf, buf + sizeof buf, value, std::chars_format::fixed, 6);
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

std::uint64_t triangleCount(const std::vector<ExportMesh>& meshes) {
    std::uint64_t n = 0;
    for (const ExportMesh& m : meshes) n += m.triangles.size();
    return n;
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

std::uint64_t leastMeshFileBytes(const std::string& format, std::uint64_t points, std::uint64_t triangles) {
    if (format == "stl") return kStlHeaderBytes + 4 + kStlTriangleBytes * triangles;
    if (format == "3mf") return (k3mfPointBytes * points + k3mfTriangleBytes * triangles) / 4;
    return kObjPointBytes * points + kObjTriangleBytes * triangles;
}

void checkMeshBudget(const std::string& format, std::uint64_t points, std::uint64_t triangles) {
    checkExportSize(leastMeshFileBytes(format, points, triangles), format == "stl" ? "STL" : format == "3mf" ? "3MF" : "OBJ");
}

std::vector<std::uint8_t> writeStl(const std::vector<ExportMesh>& meshes, const CancelCheck& cancelled) {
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
    for (const ExportMesh& m : meshes) {
        throwIfCancelled(cancelled, "The STL export");
        for (const auto& t : m.triangles) {
            const auto& a = m.points[t[0]];
            const auto& b = m.points[t[1]];
            const auto& c = m.points[t[2]];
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
    // One base material per body with a colour, named like the body, so a slicer that lists materials shows the body's name.
    const bool anyColor = std::any_of(meshes.begin(), meshes.end(), [](const ExportMesh& m) { return m.color.has_value(); });
    std::vector<int> pindex(meshes.size(), -1);
    if (anyColor) {
        model += "  <basematerials id=\"1\">\n";
        int k = 0;
        for (std::size_t i = 0; i < meshes.size(); ++i) {
            if (!meshes[i].color) continue;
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
        const ExportMesh& m = meshes[i];
        model += "  <object id=\"" + std::to_string(firstObject + static_cast<int>(i)) + "\" type=\"model\" name=\"";
        appendXmlText(model, m.name);
        model += "\"";
        if (pindex[i] >= 0) model += " pid=\"1\" pindex=\"" + std::to_string(pindex[i]) + "\"";
        model += ">\n   <mesh>\n    <vertices>\n";
        for (const auto& p : m.points) {
            model += "     <vertex x=\"";
            appendNumber(model, p[0]);
            model += "\" y=\"";
            appendNumber(model, p[1]);
            model += "\" z=\"";
            appendNumber(model, p[2]);
            model += "\"/>\n";
        }
        model += "    </vertices>\n    <triangles>\n";
        for (const auto& t : m.triangles)
            model += "     <triangle v1=\"" + std::to_string(t[0]) + "\" v2=\"" + std::to_string(t[1]) + "\" v3=\"" + std::to_string(t[2]) + "\"/>\n";
        model += "    </triangles>\n   </mesh>\n  </object>\n";
        // The model is deflated below, but the text alone already shows a file that is far too large.
        checkExportSize(model.size() / 4, "3MF");
    }
    // An object for every component, put together from the bodies and the components in it. The specification wants an object before the ones that name
    // it, and the tree has a component before what lies in it, so it is gone through from the end.
    std::vector<std::optional<std::size_t>> nodes;
    for (const ExportMesh& m : meshes) nodes.push_back(m.node);
    const std::vector<bool> used = tree.used(nodes);
    std::vector<std::vector<int>> holds(tree.nodes.size());  // the numbers of the objects in each component
    for (std::size_t i = 0; i < meshes.size(); ++i)
        if (meshes[i].node) holds[*meshes[i].node].push_back(firstObject + static_cast<int>(i));
    const auto objectOfNode = [&](std::size_t node) { return firstObject + static_cast<int>(meshes.size() + node); };
    for (std::size_t i = 0; i < tree.nodes.size(); ++i)
        if (used[i] && tree.nodes[i].parent) holds[*tree.nodes[i].parent].push_back(objectOfNode(i));
    for (std::size_t i = tree.nodes.size(); i-- > 0;) {
        if (!used[i]) continue;
        model += "  <object id=\"" + std::to_string(objectOfNode(i)) + "\" type=\"model\" name=\"";
        appendXmlText(model, tree.nodes[i].name);
        model += "\">\n   <components>\n";
        for (const int object : holds[i]) model += "    <component objectid=\"" + std::to_string(object) + "\"/>\n";
        model += "   </components>\n  </object>\n";
    }
    model += " </resources>\n <build>\n";
    for (std::size_t i = 0; i < meshes.size(); ++i)
        if (!meshes[i].node) model += "  <item objectid=\"" + std::to_string(firstObject + static_cast<int>(i)) + "\"/>\n";
    for (std::size_t i = 0; i < tree.nodes.size(); ++i)
        if (used[i] && !tree.nodes[i].parent) model += "  <item objectid=\"" + std::to_string(objectOfNode(i)) + "\"/>\n";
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
    for (const ExportMesh& m : meshes) {
        throwIfCancelled(cancelled, "The OBJ export");
        text += "o " + m.name + "\n";
        if (m.node) {
            // The faces that follow belong to every group the line names, from the outermost component inwards. A space ends a group's name.
            std::vector<std::string> groups;
            for (std::optional<std::size_t> at = m.node; at; at = tree.nodes[*at].parent) {
                std::string name = tree.nodes[*at].name;
                std::replace(name.begin(), name.end(), ' ', '_');
                groups.push_back(std::move(name));
            }
            text += 'g';
            for (auto g = groups.rbegin(); g != groups.rend(); ++g) text += ' ' + *g;
            text += '\n';
        } else if (!tree.nodes.empty()) {
            text += "g default\n";  // ends the groups of the body before it
        }
        for (const auto& p : m.points) {
            text += "v ";
            appendNumber(text, p[0]);
            text += ' ';
            appendNumber(text, p[1]);
            text += ' ';
            appendNumber(text, p[2]);
            text += '\n';
        }
        for (const auto& t : m.triangles)
            text += "f " + std::to_string(base + t[0]) + ' ' + std::to_string(base + t[1]) + ' ' + std::to_string(base + t[2]) + '\n';
        base += m.points.size();
        checkExportSize(text.size(), "OBJ");
    }
    return std::vector<std::uint8_t>(text.begin(), text.end());
}

} // namespace hc::exporting
