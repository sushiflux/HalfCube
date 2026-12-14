// Naming spike: do the names and the history of a body-change step survive a change before it? The engine's own naming code
// (naming/carry.cpp, naming/resolve.cpp, compiled unchanged) carries the names; the step resolves its stored edge or face names with
// NameIndex (a set of edges, so pieces count) and names the parts it generates itself after their source:
//   <step>:fillet:<edge name>, <step>:corner:<vertex name>, <step>:cut (split), the pieces of a split face <name>#1, #2 by position.
// The generated parts reach carryBody through a key of their own in the history (a fresh vertex per source), so the shared rules hold.
// Timeline per run: f1 box L x 40 x 20 (names after the side each face looks at), optional f2 (a notch that cuts an edge in two, or a
// flush join that removes an edge, or a vertical fillet that makes a tangent chain), then f3 (fillet, draft or split).
// Checked: the same names after L 60 -> 80, the volume difference against the formula, reference_lost instead of a guess.
#include "common.hpp"

#include "naming/carry.hpp"
#include "naming/resolve.hpp"

#include <BRepAlgoAPI_Splitter.hxx>
#include <BRepBuilderAPI_MakeVertex.hxx>
#include <BRepFilletAPI_MakeFillet.hxx>
#include <BRepOffsetAPI_DraftAngle.hxx>
#include <NCollection_IndexedDataMap.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <gp_Pln.hxx>

#include <set>

using namespace b5;
using hc::model::BodyShape;
using hc::model::Named;
using hc::naming::NameIndex;
using hc::naming::RefUse;
using hc::naming::Resolution;

namespace {

// A box with every part named after the sides it touches: <step>:x0 ... z1, edges <step>:<side>|<side>, vertices with three sides.
BodyShape namedBox(const std::string& step, gp_Pnt p0, gp_Pnt p1) {
    using AncestorMap = NCollection_IndexedDataMap<TopoDS_Shape, NCollection_List<TopoDS_Shape>, TopTools_ShapeMapHasher>;
    BodyShape b;
    b.shape = BRepPrimAPI_MakeBox(p0, p1).Solid();
    b.history.step = step;
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faces;
    TopExp::MapShapes(b.shape, TopAbs_FACE, faces);
    std::vector<std::string> sides;
    for (int i = 1; i <= faces.Extent(); ++i) {
        const gp_Pnt c = centroid(faces(i));
        std::string side = "z1";
        if (std::abs(c.X() - p0.X()) < 1e-9) side = "x0";
        else if (std::abs(c.X() - p1.X()) < 1e-9) side = "x1";
        else if (std::abs(c.Y() - p0.Y()) < 1e-9) side = "y0";
        else if (std::abs(c.Y() - p1.Y()) < 1e-9) side = "y1";
        else if (std::abs(c.Z() - p0.Z()) < 1e-9) side = "z0";
        sides.push_back(side);
        b.faces.push_back({step + ":" + side, faces(i)});
    }
    const auto around = [&](TopAbs_ShapeEnum kind, std::vector<Named>& out) {
        AncestorMap anc;
        TopExp::MapShapesAndAncestors(b.shape, kind, TopAbs_FACE, anc);
        for (int i = 1; i <= anc.Extent(); ++i) {
            std::set<std::string> touching;
            for (const TopoDS_Shape& f : anc(i)) touching.insert(sides[static_cast<size_t>(faces.FindIndex(f) - 1)]);
            std::string name;
            for (const auto& s : touching) name += (name.empty() ? "" : "|") + s;
            out.push_back({step + ":" + name, anc.FindKey(i)});
        }
    };
    around(TopAbs_EDGE, b.edges);
    around(TopAbs_VERTEX, b.vertices);
    return b;
}

// Parts an operation generates, named after their source: key (a fresh vertex) -> the generated parts.
struct Generated {
    std::vector<std::pair<TopoDS_Shape, NCollection_List<TopoDS_Shape>>> keys;
    void add(BodyShape& in, std::vector<Named> BodyShape::*list, const std::string& name, const NCollection_List<TopoDS_Shape>& parts) {
        if (parts.IsEmpty()) return;
        const TopoDS_Shape key = BRepBuilderAPI_MakeVertex(gp_Pnt(0, 0, 0)).Vertex();
        keys.push_back({key, parts});
        (in.*list).push_back({name, key});
    }
    const NCollection_List<TopoDS_Shape>* find(const TopoDS_Shape& s) const {
        for (const auto& [k, l] : keys)
            if (k.IsSame(s)) return &l;
        return nullptr;
    }
};

BodyShape carry(const TopoDS_Shape& result, BodyShape in, BRepBuilderAPI_MakeShape& mk, const std::string& step,
                const std::function<void(BodyShape&, Generated&)>& own = {}) {
    Generated g;
    if (own) own(in, g);
    hc::naming::ShapeHistory h{
        [&](const TopoDS_Shape& s) { return !g.find(s) && mk.IsDeleted(s); },
        [&](const TopoDS_Shape& s) -> const NCollection_List<TopoDS_Shape>& {
            if (const auto* l = g.find(s)) return *l;
            return mk.Modified(s);
        }};
    hc::model::OpHistory hist;
    hist.step = step;
    BodyShape out = hc::naming::carryBody(result, in, h, step, true, hist);
    out.history = hist;
    return out;
}

std::set<std::string> names(const std::vector<Named>& l) {
    std::set<std::string> s;
    for (const auto& n : l) s.insert(n.name);
    return s;
}

std::string join(const std::set<std::string>& s, const std::string& prefix = "") {
    std::string out;
    for (const auto& x : s)
        if (prefix.empty() || x.rfind(prefix, 0) == 0) out += (out.empty() ? "" : ", ") + x;
    return out;
}

const char* statusWord(const Resolution& r) {
    return r.status == Resolution::Status::Found ? "found" : r.status == Resolution::Status::Ambiguous ? "ambiguous" : "LOST (reference_lost)";
}

// The fillet step f3: resolve the stored edge names as a set, fillet every resolved edge with r, name what it generates.
struct StepResult {
    bool ok = false;
    BodyShape body;
    std::string note;
};

StepResult fillet(const BodyShape& in, const std::vector<std::string>& refs, double r, const std::string& step) {
    StepResult res;
    NameIndex idx(in.edges);
    std::vector<TopoDS_Edge> edges;
    for (const auto& n : refs) {
        const Resolution rr = idx.resolve(n, RefUse::Set);
        res.note += "  ref " + n + ": " + statusWord(rr);
        if (rr.throughPieces) res.note += " through pieces [" + [&] { std::string s; for (const auto& p : rr.pieces) s += (s.empty() ? "" : " ") + p; return s; }() + "]";
        res.note += "\n";
        if (!rr.found()) return res;
        for (const Named* p : rr.parts) edges.push_back(TopoDS::Edge(p->shape));
    }
    BRepFilletAPI_MakeFillet mf(in.shape);
    for (const auto& e : edges) mf.Add(r, e);
    mf.Build();
    if (!mf.IsDone()) {
        res.note += "  fillet done=NO\n";
        return res;
    }
    // Every edge the fillet took, the ones of the tangent chain included (Contour/Edge), named after its own persistent name.
    int chain = 0;
    for (int c = 1; c <= mf.NbContours(); ++c) chain += mf.NbEdges(c);
    res.note += "  edges in the fillet's contours: " + std::to_string(chain) + " (given " + std::to_string(edges.size()) + ")\n";
    res.body = carry(mf.Shape(), in, mf, step, [&](BodyShape& b, Generated& g) {
        for (const auto& n : in.edges) g.add(b, &BodyShape::faces, step + ":fillet:" + n.name, mf.Generated(n.shape));
        for (const auto& n : in.vertices) g.add(b, &BodyShape::faces, step + ":corner:" + n.name, mf.Generated(n.shape));
    });
    res.ok = true;
    return res;
}

StepResult draft(const BodyShape& in, const std::vector<std::string>& refs, double deg, const std::string& step) {
    StepResult res;
    NameIndex idx(in.faces);
    BRepOffsetAPI_DraftAngle dr(in.shape);
    for (const auto& n : refs) {
        const Resolution rr = idx.resolve(n, RefUse::Set);
        res.note += "  ref " + n + ": " + statusWord(rr) + (rr.throughPieces ? " through pieces" : "") + "\n";
        if (!rr.found()) return res;
        for (const Named* p : rr.parts) dr.Add(TopoDS::Face(p->shape), gp_Dir(0, 0, 1), deg * kPi / 180, gp_Pln(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)));
    }
    dr.Build();
    if (!dr.IsDone()) {
        res.note += "  draft done=NO\n";
        return res;
    }
    // DraftAngle (a BRepBuilderAPI_ModifyShape) answers Modified() with nothing for a replaced face; its ModifiedShape() is the
    // history. Each part it replaced is handed to carryBody under a key of its own that leads to the replacement.
    res.body = carry(dr.Shape(), in, dr, step, [&](BodyShape& b, Generated& g) {
        for (auto list : {&BodyShape::faces, &BodyShape::edges, &BodyShape::vertices})
            for (Named& n : b.*list) {
                const TopoDS_Shape m = dr.ModifiedShape(n.shape);
                if (m.IsNull() || m.IsSame(n.shape)) continue;
                NCollection_List<TopoDS_Shape> l;
                l.Append(m);
                const TopoDS_Shape key = BRepBuilderAPI_MakeVertex(gp_Pnt(0, 0, 0)).Vertex();
                g.keys.push_back({key, l});
                n.shape = key;
            }
    });
    res.ok = true;
    return res;
}

// Split body f3 by the plane x = at: the pieces and the new faces (f3:cut), ordered along the normal.
StepResult splitBody(const BodyShape& in, double at, const std::string& step) {
    StepResult res;
    const TopoDS_Face tool = BRepBuilderAPI_MakeFace(gp_Pln(gp_Pnt(at, 0, 0), gp_Dir(1, 0, 0)), -500, 500, -500, 500).Face();
    BRepAlgoAPI_Splitter sp;
    NCollection_List<TopoDS_Shape> a, t;
    a.Append(in.shape);
    t.Append(tool);
    sp.SetArguments(a);
    sp.SetTools(t);
    sp.Build();
    if (sp.HasErrors()) {
        res.note += "  split failed\n";
        return res;
    }
    res.body = carry(sp.Shape(), in, sp, step, [&](BodyShape& b, Generated& g) { g.add(b, &BodyShape::faces, step + ":cut", sp.Modified(tool)); });
    res.ok = true;
    return res;
}

enum class Before { None, Notch, FlushJoin, VerticalFillet };

BodyShape timelineBefore(double L, Before before) {
    BodyShape b = namedBox("f1", gp_Pnt(0, 0, 0), gp_Pnt(L, 40, 20));
    if (before == Before::Notch) {
        // A notch 10 wide in the middle of the front top edge: the edge f1:y0|z1 is cut into two pieces.
        BodyShape tool = namedBox("f2", gp_Pnt(L / 2 - 5, -1, 15), gp_Pnt(L / 2 + 5, 10, 21));
        BRepAlgoAPI_Cut cut(b.shape, tool.shape);
        BodyShape in = b;
        for (auto l : {&BodyShape::faces, &BodyShape::edges, &BodyShape::vertices}) (in.*l).insert((in.*l).end(), (tool.*l).begin(), (tool.*l).end());
        b = carry(cut.Shape(), in, cut, "f2");
    } else if (before == Before::FlushJoin) {
        // A box joined flush at x = L: the faces f1:z1 and f2:z1 lie in one plane and are merged, the edge f1:x1|z1 disappears.
        BodyShape tool = namedBox("f2", gp_Pnt(L, 0, 0), gp_Pnt(L + 20, 40, 20));
        BRepAlgoAPI_Fuse fuse(b.shape, tool.shape);
        BodyShape in = b;
        for (auto l : {&BodyShape::faces, &BodyShape::edges, &BodyShape::vertices}) (in.*l).insert((in.*l).end(), (tool.*l).begin(), (tool.*l).end());
        b = carry(fuse.Shape(), in, fuse, "f2");
        hc::model::OpHistory h;
        b = hc::naming::mergeSameDomain(b, "f2", h);
    } else if (before == Before::VerticalFillet) {
        // The vertical edge f1:x1|y1 rounded with r=5: the top edges x1|z1 and y1|z1 are now joined tangentially through the fillet's edge.
        const StepResult r = fillet(b, {"f1:x1|y1"}, 5, "f2");
        b = r.body;
    }
    return b;
}

void run(const char* label, Before before, const std::function<StepResult(const BodyShape&)>& step, double expectDelta) {
    std::printf("%s\n", label);
    guarded(label, [&] {
        std::set<std::string> faceNames[2], edgeNames[2];
        double vol[2] = {0, 0};
        const double Ls[2] = {60, 80};
        for (int i = 0; i < 2; ++i) {
            const BodyShape b = timelineBefore(Ls[i], before);
            Timer t;
            const StepResult r = step(b);
            std::printf(" L=%.0f\n%s", Ls[i], r.note.c_str());
            if (!r.ok) continue;
            vol[i] = volume(r.body.shape);
            faceNames[i] = names(r.body.faces);
            edgeNames[i] = names(r.body.edges);
            int solids = count(r.body.shape, TopAbs_SOLID);
            std::printf("  %s; %zu face names, %zu edge names, %d solid(s); %.2f ms\n", facts(r.body.shape).c_str(), faceNames[i].size(), edgeNames[i].size(),
                        solids, t.ms());
            std::printf("  step's own faces: %s\n", join(faceNames[i], "f3:").c_str());
        }
        if (vol[0] > 0 && vol[1] > 0) {
            std::printf("  same face names after L 60 -> 80: %s; same edge names: %s\n", faceNames[0] == faceNames[1] ? "yes" : "NO",
                        edgeNames[0] == edgeNames[1] ? "yes" : "NO");
            if (faceNames[0] != faceNames[1]) {
                std::set<std::string> only0, only1;
                for (const auto& n : faceNames[0])
                    if (!faceNames[1].count(n)) only0.insert(n);
                for (const auto& n : faceNames[1])
                    if (!faceNames[0].count(n)) only1.insert(n);
                std::printf("    only at 60: %s\n    only at 80: %s\n", join(only0).c_str(), join(only1).c_str());
            }
            if (expectDelta != 0)
                std::printf("  volume difference %.6f, expected %.6f, rel %.2e\n", vol[1] - vol[0], expectDelta, rel(vol[1] - vol[0], expectDelta));
        }
    });
}

} // namespace

int main() {
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::printf("Naming spike: names and history of body-change steps under a change before them (engine naming code, unchanged)\n\n");
    const double r = 3;
    // f3 fillets the top edges along x (front) and along y (right) with r=3. Growing L by 20 lengthens only the front edge.
    const double dFillet = 20 * 40 * 20 - 20 * cornerArea(r);
    run("N1 fillet f3 on {f1:y0|z1, f1:x1|z1}, change before: L 60 -> 80", Before::None,
        [&](const BodyShape& b) { return fillet(b, {"f1:y0|z1", "f1:x1|z1"}, r, "f3"); }, dFillet);
    run("N2 a notch f2 cuts the front edge in two: the set takes both pieces", Before::Notch,
        [&](const BodyShape& b) { return fillet(b, {"f1:y0|z1", "f1:x1|z1"}, r, "f3"); }, 0);
    run("N3 a flush join f2 removes the edge f1:x1|z1 (merged top face)", Before::FlushJoin,
        [&](const BodyShape& b) { return fillet(b, {"f1:y0|z1", "f1:x1|z1"}, r, "f3"); }, 0);
    run("N4 tangent chain: f2 rounds the vertical edge x1|y1 (r=5), f3 fillets only f1:x1|z1 (r=2)", Before::VerticalFillet,
        [&](const BodyShape& b) { return fillet(b, {"f1:x1|z1"}, 2, "f3"); }, 0);
    // Draft of the four side faces, 3 deg, neutral plane z=0.
    run("N5 draft f3 on the four sides, change before: L 60 -> 80", Before::None,
        [&](const BodyShape& b) { return draft(b, {"f1:x0", "f1:x1", "f1:y0", "f1:y1"}, 3, "f3"); }, 0);
    run("N6 draft f3 on the four sides after the notch (the front face is cut, its pieces are a set)", Before::Notch,
        [&](const BodyShape& b) { return draft(b, {"f1:x0", "f1:x1", "f1:y0", "f1:y1"}, 3, "f3"); }, 0);
    run("N7 split body f3 at x=20, change before: L 60 -> 80", Before::None, [&](const BodyShape& b) { return splitBody(b, 20, "f3"); }, 20 * 40 * 20);
    return 0;
}
