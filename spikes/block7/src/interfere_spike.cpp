// 7c Interference: the overlap of two bodies as BRepAlgoAPI_Common, its volume against the formula, how touching (a shared face, an
// edge on a face) shows up, and the cost over a whole model: bounding-box test first (Bnd_Box), the boolean only for pairs whose
// boxes overlap; BRepExtrema_ShapeProximity (mesh-based) as a cheaper first test for comparison.
#include "common.hpp"

#include <BRepAlgoAPI_Common.hxx>
#include <BRepBndLib.hxx>
#include <BRepExtrema_DistShapeShape.hxx>
#include <BRepExtrema_ShapeProximity.hxx>
#include <BRepGProp.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRepPrimAPI_MakeSphere.hxx>
#include <Bnd_Box.hxx>
#include <GProp_GProps.hxx>

#include <random>

using namespace b7;

namespace {

struct Overlap {
    bool ok = false;
    double volume = 0;
    int solids = 0, faces = 0;
};

Overlap common(const TopoDS_Shape& a, const TopoDS_Shape& b) {
    Overlap o;
    BRepAlgoAPI_Common c(a, b);
    c.SetRunParallel(false);
    o.ok = c.IsDone() && !c.HasErrors();
    if (!o.ok) return o;
    o.volume = hc::kernel::measureVolume(c.Shape());
    o.solids = countOf(c.Shape(), TopAbs_SOLID);
    o.faces = countOf(c.Shape(), TopAbs_FACE);
    return o;
}

void pairCase(const char* name, const TopoDS_Shape& a, const TopoDS_Shape& b, double want) {
    Overlap o;
    const double ms = msPerCall([&] { o = common(a, b); }, 50);
    double d = -1;
    const double msD = msPerCall([&] { BRepExtrema_DistShapeShape x(a, b); d = x.IsDone() ? x.Value() : -1; }, 50);
    std::printf("  %-44s ok %d solids %d faces %3d V %.10g rel %.1e  %.2f ms | distance %.3g %.2f ms\n", name, o.ok, o.solids, o.faces, o.volume,
                want > 0 ? rel(o.volume, want) : o.volume, ms, d, msD);
}

} // namespace

int main() {
    std::printf("== 7c overlap volume of two bodies against the formula\n");
    pairCase("box 10^3 - box shifted (5,5,5)", box(10, 10, 10), box(10, 10, 10, gp_Pnt(5, 5, 5)), 125.0);
    {
        // Two cylinders r10 crossing at right angles: Steinmetz solid 16 r^3 / 3.
        const TopoDS_Shape c1 = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(-50, 0, 0), gp::DX()), 10, 100).Shape();
        const TopoDS_Shape c2 = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, -50, 0), gp::DY()), 10, 100).Shape();
        pairCase("two cylinders r10 at right angles", c1, c2, 16.0 * 1000.0 / 3.0);
    }
    {
        // Two spheres R10 with centres 12 apart: lens pi (4R + d)(2R - d)^2 / 12.
        const double R = 10, d = 12;
        pairCase("two spheres R10, centres 12 apart", BRepPrimAPI_MakeSphere(gp_Pnt(0, 0, 0), R).Shape(), BRepPrimAPI_MakeSphere(gp_Pnt(d, 0, 0), R).Shape(),
                 kPi * (4 * R + d) * (2 * R - d) * (2 * R - d) / 12.0);
    }
    pairCase("box inside box", box(100, 100, 100), box(10, 20, 30, gp_Pnt(10, 10, 10)), 6000.0);
    pairCase("boxes touching on a face", box(10, 10, 10), box(10, 10, 10, gp_Pnt(10, 0, 0)), -1);
    pairCase("boxes touching on an edge", box(10, 10, 10), box(10, 10, 10, gp_Pnt(10, 10, 0)), -1);
    pairCase("boxes 1e-6 apart", box(10, 10, 10), box(10, 10, 10, gp_Pnt(10.000001, 0, 0)), -1);
    pairCase("boxes overlapping by 1e-6", box(10, 10, 10), box(10, 10, 10, gp_Pnt(9.999999, 0, 0)), 1e-4);
    {
        // A pin r4.05 pressed into a hole r4 of the plate: a ring 0.05 thick, 10 high.
        const TopoDS_Shape plate = holedPlate(20, 20, 20, 4, 10);
        const TopoDS_Shape pin = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(210, 210, -5), gp::DZ()), 4.05, 20).Shape();
        pairCase("plate 400 holes - press-fit pin r4.05", plate, pin, kPi * (4.05 * 4.05 - 16) * 10);
        // 400 such pins as one compound body (each hole gets one).
        std::vector<TopoDS_Shape> pins;
        for (int i = 0; i < 20; ++i)
            for (int j = 0; j < 20; ++j)
                pins.push_back(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt((i + 0.5) * 20, (j + 0.5) * 20, -5), gp::DZ()), 4.05, 20).Shape());
        const auto t0 = Clock::now();
        const Overlap o = common(plate, compoundOf(pins));
        std::printf("  plate 400 holes - 400 press-fit pins (one compound): ok %d solids %d V rel %.1e  %.1f ms\n", o.ok, o.solids,
                    rel(o.volume, 400 * kPi * (4.05 * 4.05 - 16) * 10), msSince(t0));
    }

    std::printf("\n== 7c a model of 120 bodies: bounding boxes first, then the boolean for the candidate pairs\n");
    {
        std::mt19937 rng(7);
        std::uniform_real_distribution<double> u(0.0, 300.0);
        std::vector<TopoDS_Shape> bodies;
        for (int k = 0; k < 120; ++k) {
            const double x = u(rng), y = u(rng), z = u(rng) / 10.0;
            if (k % 3 == 0)
                bodies.push_back(BRepPrimAPI_MakeSphere(gp_Pnt(x, y, z), 8).Shape());
            else if (k % 3 == 1)
                bodies.push_back(BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(x, y, z), gp::DZ()), 6, 25).Shape());
            else
                bodies.push_back(moved(roundedBox(20, 14, 10, 2), gp_Vec(x, y, z)));
        }
        auto t0 = Clock::now();
        std::vector<Bnd_Box> boxes(bodies.size());
        for (std::size_t i = 0; i < bodies.size(); ++i) BRepBndLib::AddOptimal(bodies[i], boxes[i], false, false);
        std::vector<std::pair<int, int>> candidates;
        for (std::size_t i = 0; i < bodies.size(); ++i)
            for (std::size_t j = i + 1; j < bodies.size(); ++j)
                if (!boxes[i].IsOut(boxes[j])) candidates.emplace_back(static_cast<int>(i), static_cast<int>(j));
        const double boxMs = msSince(t0);
        t0 = Clock::now();
        int hits = 0;
        double total = 0;
        for (const auto& [i, j] : candidates) {
            const Overlap o = common(bodies[static_cast<std::size_t>(i)], bodies[static_cast<std::size_t>(j)]);
            if (o.ok && o.volume > 1e-9) {
                ++hits;
                total += o.volume;
            }
        }
        const double boolMs = msSince(t0);
        std::printf("  pairs %zu, box candidates %zu (%.2f ms), overlapping %d, total overlap %.6g mm^3, booleans %.1f ms\n",
                    bodies.size() * (bodies.size() - 1) / 2, candidates.size(), boxMs, hits, total, boolMs);

        // The same candidates through the mesh-based proximity test (meshes at the display accuracy normal).
        t0 = Clock::now();
        for (auto& b : bodies) BRepMesh_IncrementalMesh(b, 0.05, false, 20.0 * kPi / 180.0, false);
        const double meshMs = msSince(t0);
        t0 = Clock::now();
        int touchingPairs = 0;
        for (const auto& [i, j] : candidates) {
            BRepExtrema_ShapeProximity p(bodies[static_cast<std::size_t>(i)], bodies[static_cast<std::size_t>(j)], 0.0);
            p.Perform();
            if (p.IsDone() && (p.OverlapSubShapes1().Size() > 0)) ++touchingPairs;
        }
        std::printf("  ShapeProximity tol 0 over the candidates: %d with touching triangles, %.1f ms (meshing %.1f ms)\n", touchingPairs, msSince(t0), meshMs);
    }
    return 0;
}
