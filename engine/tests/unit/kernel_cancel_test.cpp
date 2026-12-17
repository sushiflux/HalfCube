// Cancelling inside long OCCT calls (kernel/interrupt.hpp): the mesher and the booleans poll the engine's cancel check
// through a Message_ProgressRange, a stopped call never becomes a result or a cache entry, and what a stopped mesher left on
// a cached shape is undone, so the same work afterwards gives exactly the result it gives without the cancel.
#include "core/engine.hpp"
#include "core/errors.hpp"
#include "features/combine_ops.hpp"
#include "generated/protocol.hpp"
#include "kernel/interrupt.hpp"
#include "model/geometry.hpp"
#include "model/model.hpp"
#include "model/shape_tools.hpp"
#include "timeline_support.hpp"

#include <BRepAlgoAPI_Cut.hxx>
#include <BRepAlgoAPI_Fuse.hxx>
#include <BRepBuilderAPI_MakeFace.hxx>
#include <BRepBuilderAPI_MakePolygon.hxx>
#include <BRepGProp.hxx>
#include <BRepPrimAPI_MakeBox.hxx>
#include <BRepPrimAPI_MakeCylinder.hxx>
#include <BRepTools.hxx>
#include <BRep_Builder.hxx>
#include <BRep_CurveRepresentation.hxx>
#include <BRep_TEdge.hxx>
#include <BRep_TFace.hxx>
#include <GProp_GProps.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_Polygon3D.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <gp_Ax2.hxx>
#include <gp_Pln.hxx>

#include <doctest/doctest.h>

#include <algorithm>
#include <chrono>
#include <condition_variable>
#include <mutex>
#include <optional>
#include <set>
#include <sstream>
#include <string>
#include <thread>
#include <tuple>
#include <vector>

using namespace hc;
using namespace hc::testing;

namespace {

using Clock = std::chrono::steady_clock;
using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;

double msBetween(Clock::time_point a, Clock::time_point b) { return std::chrono::duration<double, std::milli>(b - a).count(); }

// A cancel check that answers true from its call number stopAt on (0: never), counts its calls and remembers when it first
// answered true: the moment the cancel "arrives".
struct Trigger {
    int calls = 0;
    int stopAt = 0;
    std::optional<Clock::time_point> firedAt;
    CancelCheck check() {
        return [this] {
            ++calls;
            if (stopAt <= 0 || calls < stopAt) return false;
            if (!firedAt) firedAt = Clock::now();
            return true;
        };
    }
};

// Call numbers spread over 1..total, with both ends.
std::vector<int> samples(int total, int count) {
    std::set<int> s{1, 2, 3, total - 1, total};
    for (int k = 1; k < count; ++k) s.insert(1 + (total - 1) * k / count);
    std::vector<int> out;
    for (const int n : s)
        if (n >= 1 && n <= total) out.push_back(n);
    return out;
}

// A plate w x w x h from z0 up with n x n through holes of radius r on a grid moved by `shift`: many planar and
// cylindrical faces, so the mesher and the booleans have real work.
TopoDS_Shape holedPlate(double w, double z0, double h, int n, double r, double shift) {
    const TopoDS_Shape plate = BRepPrimAPI_MakeBox(gp_Pnt(0, 0, z0), gp_Pnt(w, w, z0 + h)).Shape();
    BRep_Builder builder;
    TopoDS_Compound holes;
    builder.MakeCompound(holes);
    for (int i = 0; i < n; ++i)
        for (int j = 0; j < n; ++j) {
            const double cx = (i + 0.5) * w / n + shift, cy = (j + 0.5) * w / n + shift;
            builder.Add(holes, BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(cx, cy, z0 - 1.0), gp::DZ()), r, h + 2.0).Shape());
        }
    BRepAlgoAPI_Cut cut(plate, holes);
    REQUIRE(cut.IsDone());
    TopExp_Explorer solid(cut.Shape(), TopAbs_SOLID);
    REQUIRE(solid.More());
    return solid.Current();
}

// Every face, edge and vertex named in TopExp order: <step>:face<i>, <step>:edge<i>, <step>:vertex<i>.
model::BodyShape namedAll(const TopoDS_Shape& shape, const std::string& step) {
    model::BodyShape out;
    out.shape = shape;
    out.history.step = step;
    for (const auto& [kind, list, word] : {std::tuple{TopAbs_FACE, &out.faces, "face"}, std::tuple{TopAbs_EDGE, &out.edges, "edge"},
                                           std::tuple{TopAbs_VERTEX, &out.vertices, "vertex"}}) {
        ShapeMap all;
        TopExp::MapShapes(shape, kind, all);
        for (int i = 1; i <= all.Extent(); ++i) list->push_back({step + ":" + word + std::to_string(i), all(i)});
    }
    return out;
}

// What the mesher may write into a shape, by object identity: per face the active triangulation, the number of
// triangulations and the state flags; per edge every curve representation, the 3D polygon inside a polygon representation,
// and the flags. Equal text = the shape carries exactly the same mesh data objects.
std::string meshState(const TopoDS_Shape& shape) {
    std::ostringstream os;
    ShapeMap faces, edges;
    TopExp::MapShapes(shape, TopAbs_FACE, faces);
    TopExp::MapShapes(shape, TopAbs_EDGE, edges);
    for (int i = 1; i <= faces.Extent(); ++i) {
        const occ::handle<BRep_TFace> tf = occ::down_cast<BRep_TFace>(faces(i).TShape());
        os << "f" << i << ":" << static_cast<const void*>(tf->ActiveTriangulation().get()) << "/" << tf->NbTriangulations() << (tf->Modified() ? "m" : "")
           << (tf->Checked() ? "c" : "") << ";";
    }
    for (int i = 1; i <= edges.Extent(); ++i) {
        const occ::handle<BRep_TEdge> te = occ::down_cast<BRep_TEdge>(edges(i).TShape());
        os << "e" << i << ":";
        for (const occ::handle<BRep_CurveRepresentation>& cr : te->Curves()) {
            os << static_cast<const void*>(cr.get());
            if (cr->IsPolygon3D()) os << "(" << static_cast<const void*>(cr->Polygon3D().get()) << ")";
            os << ",";
        }
        os << (te->Modified() ? "m" : "") << (te->Checked() ? "c" : "") << ";";
    }
    return os.str();
}

int triangulatedFaces(const TopoDS_Shape& shape) {
    int n = 0;
    for (TopExp_Explorer e(shape, TopAbs_FACE); e.More(); e.Next())
        if (!occ::down_cast<BRep_TFace>(e.Current().TShape())->ActiveTriangulation().IsNull()) ++n;
    return n;
}

// The shape as OCCT writes it (geometry, topology, tolerances); no triangulation is on the shapes compared with it.
std::string dump(const TopoDS_Shape& shape) {
    std::ostringstream os;
    BRepTools::Write(shape, os, false, false, TopTools_FormatVersion_CURRENT);
    return os.str();
}

std::string infoText(const model::MeshedBody& m) {
    Json j = Json::object();
    protocol::writeFields(j, m.info);
    return j.dump();
}

std::vector<std::string> nameList(const std::vector<model::Named>& list) {
    std::vector<std::string> out;
    for (const auto& n : list) out.push_back(n.name);
    return out;
}

// Runs fn; returns the message of the EngineError(cancelled) it throws and the time it was caught, or nothing.
template <class F>
std::optional<std::pair<std::string, Clock::time_point>> cancelledBy(F&& fn) {
    try {
        fn();
    } catch (const EngineError& e) {
        const auto at = Clock::now();
        CHECK(e.code() == protocol::err::kCancelled);
        return std::pair{std::string(e.what()), at};
    }
    return std::nullopt;
}

// model.sync straight on a model with a cancel check; EngineError passes through. Header without the time fields
// (ms, timings) and without "cached": a step finished before a cancel comes from the cache afterwards, and that is the
// point of the cache.
struct SyncAnswer {
    std::string header;
    std::vector<std::uint8_t> payload;
};

Json withoutTimes(const Json& v) {
    if (v.is_array()) {
        Json out = Json::array();
        for (const Json& x : v) out.push_back(withoutTimes(x));
        return out;
    }
    if (v.is_object()) {
        Json out = Json::object();
        for (auto it = v.begin(); it != v.end(); ++it)
            if (it.key() != "ms" && it.key() != "timings" && it.key() != "cached") out[it.key()] = withoutTimes(it.value());
        return out;
    }
    return v;
}

SyncAnswer syncWith(model::Model& m, const Json& document, std::int64_t revision, const CancelCheck& cancelled, Json extra = Json::object()) {
    Json msg{{"revision", revision}, {"document", document}, {"purpose", "commit"}};
    for (auto it = extra.begin(); it != extra.end(); ++it) msg[it.key()] = it.value();
    protocol::ModelSyncCommand command;
    protocol::parse(msg, command);
    const auto answer = m.sync(command, cancelled);
    Json header = Json::object();
    protocol::writeFields(header, answer.message);
    return {withoutTimes(header).dump(), answer.payload};
}

// A rectangle w x w with n x n fixed circles of radius r inside: the region between them is one profile with holes.
Json holedSketch(double w, int n, double r) {
    Json s = rectangle(w, w);
    for (int i = 0; i < n; ++i)
        for (int j = 0; j < n; ++j) {
            const Json d = disc(std::to_string(i) + "_" + std::to_string(j), (i + 0.5) * w / n, (j + 0.5) * w / n, r);
            for (const char* field : {"points", "circles", "constraints"})
                for (const Json& e : d[field]) s[field].push_back(e);
        }
    return s;
}

// The key of the region with holes, as sketch.solve reports it.
std::string holedRegion(const Json& sketch) {
    Client client;
    const Reply r = client.call(Json{{"type", "sketch.solve"}, {"sketch", sketch}, {"plane", {{"kind", "originPlane"}, {"plane", "xy"}}}, {"profiles", true}});
    REQUIRE(r.header["type"] == "sketchSolveResult");
    for (const Json& p : r.header["profiles"])
        if (!p["holes"].empty()) return p["key"].get<std::string>();
    FAIL("the sketch has no region with holes");
    return {};
}

// A plate with holes (f1, f2 new body b1), a join on its top face (f3) and one on a side (f4).
Json plateDocument(const Json& sketch, const std::string& region, double top, double side) {
    return document(Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", region, 10, "newBody", "b1"), faceExtrude("f3", "b1", "f2:end", top),
                                 faceExtrude("f4", "b1", "f2:side:l2", side)}),
                    Json::array({body("b1", "f2")}));
}

// Engine output shared between the compute thread and the test thread.
class SharedOutput : public Output {
public:
    void send(const std::string& header, const std::vector<std::uint8_t>*) override {
        {
            std::lock_guard<std::mutex> lk(m_);
            messages_.push_back(Json::parse(header));
        }
        cv_.notify_all();
    }
    // The answer to request `id`; the progress messages before it are passed over.
    Json waitForReply(std::int64_t id, std::chrono::milliseconds timeout) {
        std::unique_lock<std::mutex> lk(m_);
        Json found;
        const bool ok = cv_.wait_for(lk, timeout, [&] {
            for (const Json& m : messages_)
                if (m.contains("replyTo") && m["replyTo"] == id && m["type"] != "progress") {
                    found = m;
                    return true;
                }
            return false;
        });
        REQUIRE_MESSAGE(ok, "no answer to request " << id << " within " << timeout.count() << " ms");
        return found;
    }

private:
    std::mutex m_;
    std::condition_variable cv_;
    std::vector<Json> messages_;
};

} // namespace

TEST_CASE("kernel cancel: Interrupt stops a boolean from inside, and a range without a cancel check changes nothing") {
    const TopoDS_Shape a = holedPlate(100, 0, 10, 4, 3, 0);
    const TopoDS_Shape b = holedPlate(100, 5, 10, 4, 3, 7);
    const auto fuse = [&](kernel::Interrupt& interrupt) {
        BRepAlgoAPI_Fuse f;
        NCollection_List<TopoDS_Shape> args, tools;
        args.Append(a);
        tools.Append(b);
        f.SetArguments(args);
        f.SetTools(tools);
        f.SetNonDestructive(true);
        f.Build(interrupt.range());
        return std::pair{f.IsDone() && !f.HasErrors(), f.IsDone() && !f.HasErrors() ? dump(f.Shape()) : std::string()};
    };
    kernel::Interrupt unstoppable(CancelCheck{});
    const auto whole = fuse(unstoppable);
    REQUIRE(whole.first);
    CHECK_FALSE(unstoppable.stopped());
    const std::uint64_t polls = unstoppable.polls();
    MESSAGE("the fuse of two plates with 16 holes each polled UserBreak " << polls << " times");
    CHECK(polls > 20);

    // The cancel arrives at the fifth poll: the boolean ends with errors after a few more polls instead of finishing.
    Trigger t;
    t.stopAt = 5;
    kernel::Interrupt stopping(t.check());
    const auto stopped = fuse(stopping);
    CHECK_FALSE(stopped.first);
    CHECK(stopping.stopped());
    CHECK(stopping.polls() < polls);
    CHECK_THROWS_WITH_AS(stopping.throwIfStopped("The test fuse"), "The test fuse was cancelled.", EngineError);

    // The same fuse again with a range that never stops gives exactly the shape of the first one.
    kernel::Interrupt again(t.check());
    t.stopAt = 0;
    t.calls = 0;
    const auto repeated = fuse(again);
    REQUIRE(repeated.first);
    CHECK(repeated.second == whole.second);
}

TEST_CASE("kernel cancel: the search for a face's plane point is asked per row of its grid and stops there") {
    // The cap of a plate whose centre lies in a hole (odd hole count) needs the grid search; with an even count it does not.
    const auto cap = [](int holes) {
        const TopoDS_Shape plate = holedPlate(100, 0, 10, holes, 3, 0);
        for (TopExp_Explorer e(plate, TopAbs_FACE); e.More(); e.Next()) {
            GProp_GProps g;
            BRepGProp::SurfaceProperties(e.Current(), g);
            if (std::abs(g.CentreOfMass().Z() - 10.0) < 1e-9 && g.Mass() > 5000.0) return TopoDS::Face(e.Current());
        }
        FAIL("no cap");
        return TopoDS_Face();
    };
    // The grid search tests the cells nearest to the centre first and ends at the first one inside, so a plate with holes asks
    // once (before its first row) and a cancel at that ask stops it.
    const TopoDS_Face searched = cap(5);
    int rows = 0;
    const auto withRows = model::detail::planeOfFace(searched, [&rows] { ++rows; });
    CHECK(rows >= 1);
    CHECK(rows <= 32);
    const auto plain = model::detail::planeOfFace(searched);
    REQUIRE(withRows);
    REQUIRE(plain);
    CHECK(withRows->point.x == plain->point.x);
    CHECK(withRows->point.y == plain->point.y);
    CHECK(withRows->point.z == plain->point.z);
    int asked = 0;
    CHECK_THROWS_WITH_AS(model::detail::planeOfFace(searched,
                                                    [&asked] {
                                                        ++asked;
                                                        throw EngineError(protocol::err::kCancelled, "The test search was cancelled.");
                                                    }),
                         "The test search was cancelled.", EngineError);
    CHECK(asked == 1);
    int none = 0;
    (void)model::detail::planeOfFace(cap(4), [&none] { ++none; });
    CHECK(none == 0);

    // A thin L (arms 0.02 wide, centre off the face) has no cell centre inside: the whole grid is asked row by row (32 asks), then
    // the search steps in from the edges of the outline, one ask per edge.
    BRepBuilderAPI_MakePolygon outline;
    for (const gp_Pnt& p : {gp_Pnt(0, 0, 0), gp_Pnt(100, 0, 0), gp_Pnt(100, 0.02, 0), gp_Pnt(0.02, 0.02, 0), gp_Pnt(0.02, 100, 0), gp_Pnt(0, 100, 0)}) outline.Add(p);
    outline.Close();
    const TopoDS_Face sliver = BRepBuilderAPI_MakeFace(gp_Pln(gp::XOY()), outline.Wire()).Face();
    int sliverRows = 0;
    const auto thin = model::detail::planeOfFace(sliver, [&sliverRows] { ++sliverRows; });
    REQUIRE(thin);
    CHECK(sliverRows > 32);
    CHECK(sliverRows <= 32 + 6);
    int stoppedAt = 0;
    CHECK_THROWS_WITH_AS(model::detail::planeOfFace(sliver,
                                                    [&stoppedAt] {
                                                        if (++stoppedAt == 3) throw EngineError(protocol::err::kCancelled, "The test search was cancelled.");
                                                    }),
                         "The test search was cancelled.", EngineError);
    CHECK(stoppedAt == 3);
}

TEST_CASE("kernel cancel: a mesh stopped at any poll leaves the shape as it was, and the next mesh gives the same bytes") {
    const auto make = [] { return namedAll(holedPlate(100, 0, 10, 7, 3, 0), "f1"); };
    Trigger count;
    const model::MeshedBody ref = model::meshBody(make(), "b1", "f1", "key", model::DisplayAccuracy::Fine, count.check());
    const int total = count.calls;
    MESSAGE("meshing a plate with 49 holes (Fine; the centre of its caps lies in a hole, so their plane point is searched on the grid) asked the cancel check " << total << " times");
    REQUIRE(total > 50);

    double worst = 0.0;
    int runs = 0;
    for (const int n : samples(total, 24)) {
        CAPTURE(n);
        model::BodyShape b = make();
        const std::string before = meshState(b.shape);
        REQUIRE(triangulatedFaces(b.shape) == 0);
        Trigger t;
        t.stopAt = n;
        const auto stop = cancelledBy([&] { (void)model::meshBody(b, "b1", "f1", "key", model::DisplayAccuracy::Fine, t.check()); });
        REQUIRE(stop);
        CHECK(stop->first == "Meshing body b1 was cancelled.");
        REQUIRE(t.firedAt);
        worst = std::max(worst, msBetween(*t.firedAt, stop->second));
        ++runs;
        // Nothing of the stopped mesh is left: no face triangulated, every edge with exactly its representations.
        CHECK(meshState(b.shape) == before);
        CHECK(triangulatedFaces(b.shape) == 0);
        // The same body meshed again gives exactly the mesh it gets without the cancel.
        const model::MeshedBody again = model::meshBody(b, "b1", "f1", "key", model::DisplayAccuracy::Fine);
        CHECK(again.block == ref.block);
        CHECK(infoText(again) == infoText(ref));
    }
    MESSAGE(runs << " stopped meshes, longest time from the cancel to the exception " << worst << " ms (with the undo)");
}

TEST_CASE("kernel cancel: a mesh stopped on a shape that already has a coarser mesh gives that mesh back unchanged") {
    // The cached body of a step keeps the triangulation of its last mesh; a finer level then meshes over it. A stopped
    // finer mesh must leave exactly the coarse one, and both levels afterwards give the bytes of a run without the cancel.
    const auto make = [] { return namedAll(holedPlate(100, 0, 10, 5, 3, 0), "f1"); };
    model::BodyShape plain = make();
    const model::MeshedBody normal = model::meshBody(plain, "b1", "f1", "key", model::DisplayAccuracy::Normal);
    Trigger count;
    const model::MeshedBody fine = model::meshBody(plain, "b1", "f1", "key", model::DisplayAccuracy::Fine, count.check());
    const model::MeshedBody normalAgain = model::meshBody(plain, "b1", "f1", "key", model::DisplayAccuracy::Normal);
    const int total = count.calls;
    REQUIRE(total > 50);

    for (const int n : samples(total, 16)) {
        CAPTURE(n);
        model::BodyShape b = make();
        CHECK(model::meshBody(b, "b1", "f1", "key", model::DisplayAccuracy::Normal).block == normal.block);
        const std::string coarse = meshState(b.shape);
        const int faces = triangulatedFaces(b.shape);
        CHECK(faces > 0);
        Trigger t;
        t.stopAt = n;
        const auto stop = cancelledBy([&] { (void)model::meshBody(b, "b1", "f1", "key", model::DisplayAccuracy::Fine, t.check()); });
        REQUIRE(stop);
        CHECK(meshState(b.shape) == coarse);
        CHECK(triangulatedFaces(b.shape) == faces);
        CHECK(model::meshBody(b, "b1", "f1", "key", model::DisplayAccuracy::Fine).block == fine.block);
        CHECK(model::meshBody(b, "b1", "f1", "key", model::DisplayAccuracy::Normal).block == normalAgain.block);
    }
}

TEST_CASE("kernel cancel: a combine stopped at any poll throws cancelled, leaves its inputs as they were, and gives the same body afterwards") {
    const auto target = [] { return namedAll(holedPlate(100, 0, 10, 4, 3, 0), "a"); };
    const auto tool = [] { return namedAll(holedPlate(100, 5, 10, 4, 3, 7), "t"); };
    features::CombineParams p;
    p.step = "t";
    p.targetId = "b1";
    p.label = "Test join";
    Trigger count;
    p.cancelled = count.check();
    const features::CombineOutcome ref = features::combine(target(), tool(), features::CombineOp::Join, p);
    REQUIRE_MESSAGE(ref.body, (ref.problem ? ref.problem->message : std::string("no problem")));
    const int total = count.calls;
    MESSAGE("join of two plates with 16 holes each (two booleans, merge, checks) asked the cancel check " << total << " times");
    REQUIRE(total > 30);
    const std::string refShape = dump(ref.body->shape);
    const model::MeshedBody refMesh = model::meshBody(*ref.body, "b1", "t", "key");

    double worst = 0.0;
    int runs = 0;
    for (const int n : samples(total, 24)) {
        CAPTURE(n);
        const model::BodyShape a = target();
        const model::BodyShape b = tool();
        const std::string da = dump(a.shape), db = dump(b.shape);
        Trigger t;
        t.stopAt = n;
        p.cancelled = t.check();
        const auto stop = cancelledBy([&] { (void)features::combine(a, b, features::CombineOp::Join, p); });
        REQUIRE(stop);
        CHECK(stop->first == "Test join was cancelled.");
        REQUIRE(t.firedAt);
        worst = std::max(worst, msBetween(*t.firedAt, stop->second));
        ++runs;
        // Non-destructive booleans: the cached inputs stay exactly as they were, also when stopped half-way.
        CHECK(dump(a.shape) == da);
        CHECK(dump(b.shape) == db);
        // The same combine afterwards: the same solid, the same names in the same order, the same mesh.
        p.cancelled = {};
        const features::CombineOutcome again = features::combine(a, b, features::CombineOp::Join, p);
        REQUIRE(again.body);
        CHECK(dump(again.body->shape) == refShape);
        CHECK(nameList(again.body->faces) == nameList(ref.body->faces));
        CHECK(nameList(again.body->edges) == nameList(ref.body->edges));
        CHECK(nameList(again.body->vertices) == nameList(ref.body->vertices));
        CHECK(again.check->volume == ref.check->volume);
        CHECK(model::meshBody(*again.body, "b1", "t", "key").block == refMesh.block);
    }
    MESSAGE(runs << " stopped combines, longest time from the cancel to the exception " << worst << " ms");
}

TEST_CASE("kernel cancel: model.sync stopped inside a boolean or a mesh leaves no cache entry; the next sync answers the same bytes") {
    const Json sketch = holedSketch(100, 5, 3);
    const std::string region = holedRegion(sketch);
    const Json first = plateDocument(sketch, region, 5, 7);
    const Json changed = plateDocument(sketch, region, 6, 7);  // f3 changes, so f3 and f4 (two joins) and the mesh are new
    const Json fine{{"displayAccuracy", "fine"}};
    const CancelCheck never = [] { return false; };

    // Without a cancel: the first document, then the changed one.
    model::Model reference;
    (void)syncWith(reference, first, 1, never, fine);
    Trigger count;
    const SyncAnswer expected = syncWith(reference, changed, 2, count.check(), fine);
    const int total = count.calls;
    MESSAGE("model.sync of the changed plate asked the cancel check " << total << " times");
    REQUIRE(total > 50);
    CHECK(expected.header.find("\"outcome\":\"ok\"") != std::string::npos);

    int inBoolean = 0, inExtrusion = 0, inMesh = 0, other = 0;
    double worst = 0.0;
    // Spread over the whole run, plus the start: the rebuild checks f1 and f2 from the cache, then f3 asks for the plane of its
    // input face (the cap's centre lies in a hole, so 32 grid rows) and builds its prism before the join begins.
    std::vector<int> points = samples(total, 40);
    for (int n = 4; n <= 56; n += 4) points.push_back(n);
    for (const int n : points) {
        CAPTURE(n);
        model::Model m;
        (void)syncWith(m, first, 1, never, fine);
        Trigger t;
        t.stopAt = n;
        const auto stop = cancelledBy([&] { (void)syncWith(m, changed, 2, t.check(), fine); });
        REQUIRE(stop);
        REQUIRE(t.firedAt);
        worst = std::max(worst, msBetween(*t.firedAt, stop->second));
        const std::string& message = stop->first;
        // In a join (the booleans and the merge), in the extrusion before it (the plane of the input face, the prism and its
        // checks), in the mesh, or at the rebuild's own checks between and after the steps.
        if (message == "Extrusion f3 (join to body b1) was cancelled." || message == "Extrusion f4 (join to body b1) was cancelled.") ++inBoolean;
        else if (message == "Extrusion f3 was cancelled." || message == "Extrusion f4 was cancelled.") ++inExtrusion;
        else if (message == "Meshing body b1 was cancelled.") ++inMesh;
        else {
            CHECK(message == "The rebuild of revision 2 was cancelled.");
            ++other;
        }
        // The same document again: the answer is the one without the cancel, byte for byte (header without times and
        // cache flags, payload), also once more from the cache.
        const SyncAnswer after = syncWith(m, changed, 2, never, fine);
        CHECK(after.header == expected.header);
        CHECK(after.payload == expected.payload);
        const SyncAnswer cached = syncWith(m, changed, 2, never, fine);
        CHECK(cached.header == expected.header);
        CHECK(cached.payload == expected.payload);
    }
    MESSAGE("stopped in a join: " << inBoolean << ", in an extrusion: " << inExtrusion << ", in the mesh: " << inMesh
                                  << ", at the rebuild's checks: " << other << "; longest time from the cancel to the exception " << worst << " ms");
    CHECK(inBoolean > 0);
    CHECK(inExtrusion > 0);
    CHECK(inMesh > 0);
}

TEST_CASE("kernel cancel: a cancel that reaches the engine during a long join or mesh of model.sync ends it with cancelled") {
    SharedOutput out;
    EngineOptions options;
    options.pingWhileBusy = true;
    options.cancelWhileBusy = true;
    Engine engine(out, options);
    engine.receive(Json{{"type", "hello"}, {"id", 1}, {"protocol", protocol::kVersion}, {"protocolId", protocol::kProtocolId}, {"client", "unit test"}}.dump(), {});
    REQUIRE(out.waitForReply(1, std::chrono::milliseconds(5000))["type"] == "helloResult");
    std::thread compute([&engine] {
        while (!engine.stopped()) engine.runNext(true);
    });
    std::int64_t nextId = 10;
    std::int64_t pingId = 100000;
    const auto sync = [&](const Json& document, std::int64_t revision) {
        const std::int64_t id = nextId++;
        engine.receive(Json{{"type", "model.sync"}, {"id", id}, {"revision", revision}, {"document", document}, {"purpose", "commit"}}.dump(), {});
        return id;
    };
    // Waits until the compute thread has taken request id; returns that moment.
    const auto started = [&](std::int64_t id) {
        for (;;) {
            const std::int64_t pid = pingId++;
            engine.receive(Json{{"type", "ping"}, {"id", pid}}.dump(), {});
            if (out.waitForReply(pid, std::chrono::milliseconds(5000))["busyWith"] == id) return Clock::now();
            REQUIRE_MESSAGE(pingId < 200000, "the command never started");
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
    };

    // A plate of 300 x 300 mm with 12 x 12 holes; the join on its top face fuses two such plates (many coplanar faces and
    // cylinders), then the merge and the mesh of the result.
    const Json sketch = holedSketch(300, 12, 4);
    const std::string region = holedRegion(sketch);
    const auto plate = [&](double top) {
        return document(Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", region, 10, "newBody", "b1"), faceExtrude("f3", "b1", "f2:end", top)}),
                        Json::array({body("b1", "f2")}));
    };
    const Json base = document(Json::array({sketchStep("f1", sketch), profileExtrude("f2", "f1", region, 10, "newBody", "b1")}), Json::array({body("b1", "f2")}));
    REQUIRE(out.waitForReply(sync(base, 1), std::chrono::milliseconds(120000))["outcome"] == "ok");

    // Without a cancel, to know how long the join (rebuild) and the mesh take.
    const auto t0 = Clock::now();
    const Json whole = out.waitForReply(sync(plate(5), 2), std::chrono::milliseconds(120000));
    const double wholeMs = msBetween(t0, Clock::now());
    REQUIRE(whole["outcome"] == "ok");
    const double rebuildMs = whole["timings"]["rebuildMs"].get<double>();
    const double meshMs = whole["timings"]["meshMs"].get<double>();
    MESSAGE("join without cancel: " << wholeMs << " ms in all, rebuild (join, merge, checks) " << rebuildMs << " ms, mesh " << meshMs << " ms");

    // Cancels at points spread over the rebuild and the mesh; each one is measured from the cancel to the answer.
    std::int64_t revision = 3;
    double distance = 5.0;
    for (const double at : {0.1, 0.3, 0.5, 0.7, 0.9}) {
        for (const bool inMesh : {false, true}) {
            const double delay = inMesh ? rebuildMs + at * meshMs : at * rebuildMs;
            distance += 0.25;  // a new distance, so f3 is built again instead of taken from the cache
            const std::int64_t id = sync(plate(distance), revision++);
            const auto begin = started(id);
            std::this_thread::sleep_until(begin + std::chrono::microseconds(static_cast<long long>(delay * 1000.0)));
            const auto cancelAt = Clock::now();
            engine.receive(Json{{"type", "cancel"}, {"id", nextId++}, {"target", id}}.dump(), {});
            const Json answer = out.waitForReply(id, std::chrono::milliseconds(120000));
            const double stopMs = msBetween(cancelAt, Clock::now());
            const std::string what = answer["type"] == "error" ? answer["message"].get<std::string>() : std::string("finished before the cancel");
            const std::string phase = inMesh ? "mesh" : "rebuild";
            MESSAGE("cancel " << msBetween(begin, cancelAt) << " ms after the start (" << phase << " at " << at
                              << "): answer after " << stopMs << " ms: " << what);
            if (answer["type"] == "error") CHECK(answer["code"] == "cancelled");
        }
    }

    // The engine is free and builds the last state normally.
    const Json last = out.waitForReply(sync(plate(distance), revision++), std::chrono::milliseconds(120000));
    CHECK(last["outcome"] == "ok");

    const std::int64_t bye = nextId++;
    engine.receive(Json{{"type", "shutdown"}, {"id", bye}}.dump(), {});
    CHECK(out.waitForReply(bye, std::chrono::milliseconds(5000))["type"] == "bye");
    compute.join();
}
