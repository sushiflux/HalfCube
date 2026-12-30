#include "cache/step_memory.hpp"

#include "cache/bytes.hpp"
#include "cache/exact_shapes.hpp"
#include "core/workers.hpp"
#include "exchange/fault_guard.hpp"
#include "features/body_operation.hpp"
#include "features/feature.hpp"
#include "features/thread_model.hpp"
#include "features/thread_ops.hpp"
#include "kernel/surface_mesher.hpp"
#include "model/shape_tools.hpp"

#include "halfcube/build_info.hpp"

#include <BRepCheck_Analyzer.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Standard_Failure.hxx>
#include <Standard_Version.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>

#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstring>
#include <memory>
#include <typeinfo>
#include <unordered_map>
#include <unordered_set>
#include <utility>

namespace hc::cache {

using model::BodyShape;
using model::CachedBody;
using model::CachedStep;
using model::Named;
using model::detail::ShapeMap;
using protocol::Json;

namespace {

constexpr std::string_view kMagic = "HCSTEPS1";
// Raised with every change of the layout, of the keys (features::hashOfKey) and of what steps make or report under the same key: the bytes hold
// mesh keys, hashes of keys and results, and bytes of another number are refused, so the steps are built again.
constexpr std::uint32_t kLayout = 4;

// What the step publishes for later ones.
enum class Data : std::uint8_t { None = 0, Tool = 1, Thread = 2, ThreadTool = 3 };

const std::array<TopAbs_ShapeEnum, 3> kPartKinds{TopAbs_FACE, TopAbs_EDGE, TopAbs_VERTEX};

// With the way faces are cut into triangles: the bytes hold meshes.
std::string buildText() {
    return std::string(build::kVersionFull) + " " + OCC_VERSION_COMPLETE + " " + HC_BUILD_TYPE + " mesh " + std::to_string(kernel::kMeshRevision);
}

void writeJson(const Json& j, Writer& out) {
    const std::vector<std::uint8_t> bytes = Json::to_cbor(j);
    out.sized(bytes);
}

template <class T>
T readJson(Reader& in, const char* what) {
    T out;
    const auto bytes = in.sized();
    protocol::read(Json::from_cbor(bytes.begin(), bytes.end()), out, "model.loadSteps", what);
    return out;
}

void writeTexts(const std::vector<std::string>& texts, Writer& out) {
    out.count(texts.size());
    for (const std::string& t : texts) out.text(t);
}

std::vector<std::string> readTexts(Reader& in) {
    std::vector<std::string> out(in.count(4));
    for (std::string& t : out) t = in.text();
    return out;
}

// ------------------------------------------------------------------------------------------------ bodies

// Whether every named part is one of the shape: only then can it be found again by its number.
bool namesItsOwnParts(const BodyShape& body) {
    if (body.mesh || body.shape.IsNull()) return false;
    const std::array<const std::vector<Named>*, 3> lists{&body.faces, &body.edges, &body.vertices};
    for (std::size_t k = 0; k < lists.size(); ++k) {
        ShapeMap parts;
        TopExp::MapShapes(body.shape, kPartKinds[k], parts);
        for (const Named& n : *lists[k])
            if (parts.FindIndex(n.shape) <= 0) return false;
    }
    return true;
}

void writeBody(const BodyShape& body, std::vector<TopoDS_Shape>& shapes, Writer& out) {
    out.count(shapes.size());
    shapes.push_back(body.shape);
    const std::array<const std::vector<Named>*, 3> lists{&body.faces, &body.edges, &body.vertices};
    for (std::size_t k = 0; k < lists.size(); ++k) {
        ShapeMap parts;
        TopExp::MapShapes(body.shape, kPartKinds[k], parts);
        out.count(lists[k]->size());
        for (const Named& n : *lists[k]) {
            out.text(n.name);
            out.number(static_cast<std::uint32_t>(parts.FindIndex(n.shape)));
            out.number(static_cast<std::uint8_t>(n.shape.Orientation()));
            out.number(static_cast<std::uint8_t>(n.against ? 1 : 0));
            out.number(static_cast<std::int32_t>(n.rank));
            writeTexts(n.absorbed, out);
        }
    }
    out.text(body.history.step);
    out.count(body.history.entries.size());
    for (const model::OpHistory::Entry& e : body.history.entries) {
        out.text(e.input);
        out.text(e.relation);
        writeTexts(e.outputs, out);
    }
}

BodyShape readBody(const std::vector<TopoDS_Shape>& shapes, Reader& in) {
    BodyShape body;
    const auto at = in.number<std::uint32_t>();
    if (at >= shapes.size()) throw Damaged("a body has no shape");
    body.shape = shapes[at];
    const std::array<std::vector<Named>*, 3> lists{&body.faces, &body.edges, &body.vertices};
    for (std::size_t k = 0; k < lists.size(); ++k) {
        ShapeMap parts;
        TopExp::MapShapes(body.shape, kPartKinds[k], parts);
        const std::size_t count = in.count(18);
        lists[k]->reserve(count);
        for (std::size_t i = 0; i < count; ++i) {
            Named n;
            n.name = in.text();
            const auto part = in.number<std::uint32_t>();
            const auto orientation = in.number<std::uint8_t>();
            if (part < 1 || part > static_cast<std::uint32_t>(parts.Extent()) || orientation > TopAbs_EXTERNAL) throw Damaged("a name has no part");
            n.shape = parts(static_cast<int>(part)).Oriented(static_cast<TopAbs_Orientation>(orientation));
            n.against = in.flag();
            n.rank = in.number<std::int32_t>();
            n.absorbed = readTexts(in);
            lists[k]->push_back(std::move(n));
        }
    }
    body.history.step = in.text();
    body.history.entries.resize(in.count(12));
    for (model::OpHistory::Entry& e : body.history.entries) {
        e.input = in.text();
        e.relation = in.text();
        e.outputs = readTexts(in);
    }
    return body;
}

// ------------------------------------------------------------------------------------------------ display meshes

// The part of the block a buffer names, as numbers of T; the buffer must hold exactly `count` of them.
template <class T>
std::vector<T> numbersAt(const std::vector<std::uint8_t>& block, const protocol::BufferRef& ref, std::int64_t count) {
    const auto size = static_cast<std::int64_t>(block.size());
    if (count < 0 || count > size || ref.offset < 0 || ref.offset > size || ref.byteLength != count * static_cast<std::int64_t>(sizeof(T)) ||
        ref.byteLength > size - ref.offset)
        throw Damaged("a buffer of a mesh lies outside its block");
    std::vector<T> out(static_cast<std::size_t>(count));
    if (count > 0) std::memcpy(out.data(), block.data() + ref.offset, static_cast<std::size_t>(ref.byteLength));
    return out;
}

// Everything the display follows from one buffer into another stays inside it.
void checkMesh(const model::MeshedBody& m) {
    const protocol::BodyMesh& mesh = m.info.mesh;
    const auto most = static_cast<std::int64_t>(m.block.size());
    if (mesh.vertexCount < 0 || mesh.triangleCount < 0 || mesh.edgePointCount < 0 || mesh.vertexCount > most || mesh.triangleCount > most || mesh.edgePointCount > most)
        throw Damaged("a mesh has more parts than bytes");
    const auto finite = [](const std::vector<float>& values) {
        if (!std::all_of(values.begin(), values.end(), [](float v) { return std::isfinite(v); })) throw Damaged("a point of a mesh is nowhere");
    };
    finite(numbersAt<float>(m.block, mesh.positions, 3 * mesh.vertexCount));
    finite(numbersAt<float>(m.block, mesh.normals, 3 * mesh.vertexCount));
    finite(numbersAt<float>(m.block, mesh.edgePoints, 3 * mesh.edgePointCount));
    for (const std::uint32_t i : numbersAt<std::uint32_t>(m.block, mesh.indices, 3 * mesh.triangleCount))
        if (i >= mesh.vertexCount) throw Damaged("a triangle has a corner that is not there");
    for (const std::uint32_t i : numbersAt<std::uint32_t>(m.block, mesh.triangleFace, mesh.triangleCount))
        if (i >= m.info.faces.size()) throw Damaged("a triangle belongs to no face");
    for (const protocol::BodyFace& f : m.info.faces)
        if (f.triangleStart < 0 || f.triangleCount < 0 || f.triangleStart > mesh.triangleCount || f.triangleCount > mesh.triangleCount - f.triangleStart)
            throw Damaged("a face has triangles that are not there");
    for (const protocol::BodyEdge& e : m.info.edges)
        if (e.pointStart < 0 || e.pointCount < 0 || e.pointStart > mesh.edgePointCount || e.pointCount > mesh.edgePointCount - e.pointStart)
            throw Damaged("an edge has points that are not there");
}

// ------------------------------------------------------------------------------------------------ steps

void writeThreads(const std::vector<features::FaceThread>& threads, Writer& out) {
    out.count(threads.size());
    for (const features::FaceThread& t : threads) {
        out.text(t.face);
        for (const double v : {t.radius, t.majorDiameter, t.minorDiameter, t.pitch, t.from, t.length.value_or(0.0)}) out.number(v);
        for (const bool b : {t.internal, t.back, t.modelled, t.length.has_value()}) out.number(static_cast<std::uint8_t>(b ? 1 : 0));
    }
}

std::vector<features::FaceThread> readThreads(Reader& in) {
    std::vector<features::FaceThread> threads(in.count(56));
    for (features::FaceThread& t : threads) {
        t.face = in.text();
        double length = 0.0;
        for (double* v : {&t.radius, &t.majorDiameter, &t.minorDiameter, &t.pitch, &t.from, &length}) {
            *v = in.number<double>();
            if (!std::isfinite(*v)) throw Damaged("a thread lies nowhere");
        }
        t.internal = in.flag();
        t.back = in.flag();
        t.modelled = in.flag();
        if (in.flag()) t.length = length;
    }
    return threads;
}

// Whether the entry itself can be written; sharesParts: whether later results can share parts with it.
struct Form {
    bool writable = false;
    bool sharesParts = false;
};

Form formOf(const CachedStep& step) {
    Form form;
    form.sharesParts = !step.bodies.empty();
    const features::StepData* data = step.data.get();
    if (const auto* tool = dynamic_cast<const features::ToolBodyData*>(data)) {
        form.sharesParts = true;
        // A kind of data this file does not know must not come back as a plain tool.
        const bool known = typeid(*data) == typeid(features::ToolBodyData) || typeid(*data) == typeid(features::thread::ThreadToolData);
        form.writable = known && namesItsOwnParts(tool->tool) && std::all_of(tool->moreTools.begin(), tool->moreTools.end(), namesItsOwnParts);
    } else {
        form.writable = !data || dynamic_cast<const features::thread::ThreadStepData*>(data) || typeid(*data) == typeid(features::StepData);
    }
    form.writable = form.writable && std::all_of(step.bodies.begin(), step.bodies.end(), [](const CachedBody& b) { return namesItsOwnParts(b.shape); });
    return form;
}

void writeStep(const CachedStep& step, const std::unordered_map<std::uint64_t, std::size_t>& placeOf, std::vector<TopoDS_Shape>& shapes, Writer& out) {
    out.text(step.status.featureId);
    out.text(step.keyHash);
    out.text(features::hashOfKey(step.reportKey));
    writeJson(protocol::toJsonValue(step.status), out);
    std::vector<std::size_t> builtFrom;
    for (const std::uint64_t serial : step.inputs)
        if (const auto it = placeOf.find(serial); it != placeOf.end()) builtFrom.push_back(it->second);
    out.count(builtFrom.size());
    for (const std::size_t i : builtFrom) out.count(i);
    writeTexts(step.ended, out);
    writeTexts({step.together.begin(), step.together.end()}, out);

    if (const auto* tool = dynamic_cast<const features::ToolBodyData*>(step.data.get())) {
        const auto* groove = dynamic_cast<const features::thread::ThreadToolData*>(tool);
        out.number(static_cast<std::uint8_t>(groove ? Data::ThreadTool : Data::Tool));
        if (groove) writeJson(protocol::toJsonValue(groove->geometry), out);
        out.text(tool->operation);
        writeBody(tool->tool, shapes, out);
        out.count(tool->moreTools.size());
        for (const BodyShape& more : tool->moreTools) writeBody(more, shapes, out);
    } else if (const auto* thread = dynamic_cast<const features::thread::ThreadStepData*>(step.data.get())) {
        out.number(static_cast<std::uint8_t>(Data::Thread));
        writeJson(protocol::toJsonValue(thread->geometry), out);
    } else {
        out.number(static_cast<std::uint8_t>(Data::None));
    }
    writeThreads(step.data ? step.data->threads : std::vector<features::FaceThread>{}, out);

    out.count(step.bodies.size());
    for (const CachedBody& body : step.bodies) {
        out.text(body.id);
        writeBody(body.shape, shapes, out);
        out.number(static_cast<std::uint8_t>(body.mesh ? 1 : 0));
        if (!body.mesh) continue;
        writeJson(protocol::toJsonValue(body.mesh->info), out);
        out.sized(body.mesh->block);
    }
}

SavedStep readStep(const std::vector<TopoDS_Shape>& shapes, std::size_t steps, Reader& in) {
    SavedStep saved;
    saved.id = in.text();
    saved.keyHash = in.text();
    saved.reportKeyHash = in.text();
    CachedStep& step = saved.step;
    step.status = readJson<protocol::StepStatus>(in, "status");
    if (step.status.featureId != saved.id) throw Damaged("a status belongs to another step");
    saved.builtFrom.resize(in.count(4));
    for (std::size_t& i : saved.builtFrom) {
        i = in.number<std::uint32_t>();
        if (i >= steps) throw Damaged("a step was built from one that is not there");
    }
    step.ended = readTexts(in);
    for (std::string& id : readTexts(in)) step.together.insert(std::move(id));

    std::shared_ptr<features::StepData> data;
    const Data kind = static_cast<Data>(in.number<std::uint8_t>());
    switch (kind) {
    case Data::None: break;
    case Data::Tool:
    case Data::ThreadTool: {
        std::shared_ptr<features::ToolBodyData> tool;
        if (kind == Data::ThreadTool) {
            auto groove = std::make_shared<features::thread::ThreadToolData>();
            groove->geometry = readJson<protocol::ThreadGeometry>(in, "thread");
            tool = std::move(groove);
        } else {
            tool = std::make_shared<features::ToolBodyData>();
        }
        tool->operation = in.text();
        tool->tool = readBody(shapes, in);
        const std::size_t more = in.count(4);
        for (std::size_t i = 0; i < more; ++i) tool->moreTools.push_back(readBody(shapes, in));
        data = std::move(tool);
        break;
    }
    case Data::Thread: {
        auto thread = std::make_shared<features::thread::ThreadStepData>();
        thread->geometry = readJson<protocol::ThreadGeometry>(in, "thread");
        data = std::move(thread);
        break;
    }
    default: throw Damaged("a step publishes something unknown");
    }
    if (std::vector<features::FaceThread> threads = readThreads(in); !threads.empty()) {
        if (!data) data = std::make_shared<features::StepData>();
        data->threads = std::move(threads);
    }
    step.data = std::move(data);

    const std::size_t bodies = in.count(8);
    if (step.status.state == "error" && (bodies > 0 || !step.ended.empty())) throw Damaged("a failed step has bodies");
    for (std::size_t i = 0; i < bodies; ++i) {
        CachedBody body;
        body.id = in.text();
        body.shape = readBody(shapes, in);
        if (in.flag()) {
            model::MeshedBody mesh;
            mesh.info = readJson<protocol::BodyResult>(in, "body");
            const auto block = in.sized();
            mesh.block.assign(block.begin(), block.end());
            if (mesh.info.bodyId != body.id) throw Damaged("a mesh belongs to another body");
            checkMesh(mesh);
            body.mesh = std::move(mesh);
        }
        step.bodies.push_back(std::move(body));
    }
    return saved;
}

// Takes out every step with a shape the kernel finds wrong: it has no key any more, so it is never found, and nothing built from it is taken.
// False when a memory fault ended a check.
bool checkShapes(std::vector<SavedStep>& steps, const CancelCheck& cancelled) {
    std::vector<std::pair<std::size_t, const TopoDS_Shape*>> shapes;
    for (std::size_t i = 0; i < steps.size(); ++i)
        for (const CachedBody& b : steps[i].step.bodies) shapes.emplace_back(i, &b.shape.shape);
    std::vector<char> bad(shapes.size(), 0);
    std::atomic<bool> stop{false}, faulted{false};
    const auto check = [&](std::size_t i) {
        if (stop.load(std::memory_order_relaxed)) return;
        bool valid = false;
        try {
            if (!exchange::runGuarded([&] { valid = BRepCheck_Analyzer(*shapes[i].second).IsValid(); })) {
                faulted.store(true);
                stop.store(true);
            }
        } catch (...) {
            valid = false;
        }
        bad[i] = valid ? 0 : 1;
    };
    if (const std::size_t threads = workersFor(shapes.size()); threads < 2) {
        for (std::size_t i = 0; i < shapes.size(); ++i) {
            throwIfCancelled(cancelled, "Reading the saved steps");
            check(i);
        }
    } else {
        runOnWorkers(shapes.size(), threads, check, [&] {
            if (!stop.load(std::memory_order_relaxed) && cancelled && cancelled()) stop.store(true, std::memory_order_relaxed);
        });
    }
    throwIfCancelled(cancelled, "Reading the saved steps");
    for (std::size_t i = 0; i < shapes.size(); ++i)
        if (bad[i]) steps[shapes[i].first].keyHash.clear();
    return !faulted.load();
}

} // namespace

std::vector<const CachedStep*> savable(const std::vector<const CachedStep*>& entries) {
    std::unordered_map<std::uint64_t, std::size_t> at;
    for (std::size_t i = 0; i < entries.size(); ++i) at.emplace(entries[i]->serial, i);
    std::vector<Form> forms;
    for (const CachedStep* e : entries) forms.push_back(formOf(*e));
    // A result that shares parts with one that cannot be saved would meet, after loading, the one built again in its place, with other parts.
    for (bool changed = true; changed;) {
        changed = false;
        for (std::size_t i = 0; i < entries.size(); ++i) {
            if (!forms[i].writable) continue;
            for (const std::uint64_t serial : entries[i]->inputs) {
                const auto it = at.find(serial);
                if (it != at.end() && (forms[it->second].writable || !forms[it->second].sharesParts)) continue;
                forms[i].writable = false;
                changed = true;
                break;
            }
        }
    }
    std::vector<const CachedStep*> out;
    for (std::size_t i = 0; i < entries.size(); ++i)
        if (forms[i].writable) out.push_back(entries[i]);
    return out;
}

std::vector<std::uint8_t> saveSteps(const std::vector<const CachedStep*>& entries, const CancelCheck& cancelled, std::size_t& saved) {
    const std::vector<const CachedStep*> steps = savable(entries);
    saved = steps.size();
    std::unordered_map<std::uint64_t, std::size_t> placeOf;
    for (std::size_t i = 0; i < steps.size(); ++i) placeOf.emplace(steps[i]->serial, i);
    std::vector<TopoDS_Shape> shapes;
    Writer body;
    body.count(steps.size());
    for (const CachedStep* step : steps) {
        throwIfCancelled(cancelled, "Saving the steps");
        writeStep(*step, placeOf, shapes, body);
    }
    Writer out;
    out.block({reinterpret_cast<const std::uint8_t*>(kMagic.data()), kMagic.size()});
    out.number(kLayout);
    out.text(buildText());
    writeShapes(shapes, out);
    throwIfCancelled(cancelled, "Saving the steps");
    out.block(body.bytes());
    return std::move(out.bytes());
}

std::vector<SavedStep> loadSteps(std::span<const std::uint8_t> bytes, const CancelCheck& cancelled) {
    const auto refuse = [](const std::string& why, const std::string& detail = {}) {
        return EngineError(protocol::err::kBadMessage, "The bytes are no saved steps of this engine: " + why + ".", detail);
    };
    std::vector<SavedStep> steps;
    try {
        Reader in(bytes);
        if (bytes.size() < kMagic.size() || std::memcmp(in.take(kMagic.size()).data(), kMagic.data(), kMagic.size()) != 0) throw refuse("the header is missing");
        if (in.number<std::uint32_t>() != kLayout) throw refuse("they have another layout");
        if (in.text() != buildText()) throw refuse("another build wrote them");
        const bool read = exchange::runGuarded([&] {
            const std::vector<TopoDS_Shape> shapes = readShapes(in);
            const std::size_t count = in.count(8);
            for (std::size_t i = 0; i < count; ++i) {
                throwIfCancelled(cancelled, "Reading the saved steps");
                steps.push_back(readStep(shapes, count, in));
            }
            if (in.left() != 0) throw Damaged("something follows after the last step");
        });
        if (!read || !checkShapes(steps, cancelled))
            throw refuse("the kernel's reader failed on them; the engine starts anew after this answer", "memory fault in the kernel while reading the saved steps");
    } catch (const EngineError&) {
        throw;
    } catch (const Damaged& e) {
        throw refuse(e.what());
    } catch (const Standard_Failure&) {
        throw refuse("the kernel could not read the shapes");
    } catch (const std::exception&) {
        throw refuse("they could not be read");
    }
    return steps;
}

} // namespace hc::cache
