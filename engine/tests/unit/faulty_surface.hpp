// A plane whose points come from a function of the test, so a face can have places the kernel cannot evaluate: the function may throw
// what the kernel throws there, or answer with numbers that are none.
#pragma once

#include <BRepBuilderAPI_MakeEdge.hxx>
#include <BRep_Builder.hxx>
#include <Geom2d_Line.hxx>
#include <Geom_Line.hxx>
#include <Geom_Surface.hxx>
#include <TopoDS_Edge.hxx>
#include <TopoDS_Face.hxx>
#include <TopoDS_Vertex.hxx>
#include <TopoDS_Wire.hxx>
#include <gp_Dir.hxx>
#include <gp_Dir2d.hxx>
#include <gp_Pnt.hxx>
#include <gp_Pnt2d.hxx>
#include <gp_Vec.hxx>

#include <functional>
#include <utility>

namespace hc::testing {

class FaultySurface : public Geom_Surface {
public:
    using At = std::function<gp_Pnt(double, double)>;
    FaultySurface(double size, At at) : size_(size), at_(std::move(at)) {}

    void UReverse() override {}
    double UReversedParameter(const double u) const override { return size_ - u; }
    void VReverse() override {}
    double VReversedParameter(const double v) const override { return size_ - v; }
    void Bounds(double& u1, double& u2, double& v1, double& v2) const override {
        u1 = v1 = 0.0;
        u2 = v2 = size_;
    }
    bool IsUClosed() const override { return false; }
    bool IsVClosed() const override { return false; }
    bool IsUPeriodic() const override { return false; }
    bool IsVPeriodic() const override { return false; }
    occ::handle<Geom_Curve> UIso(const double u) const override { return new Geom_Line(gp_Pnt(u, 0, 0), gp_Dir(0, 1, 0)); }
    occ::handle<Geom_Curve> VIso(const double v) const override { return new Geom_Line(gp_Pnt(0, v, 0), gp_Dir(1, 0, 0)); }
    GeomAbs_Shape Continuity() const override { return GeomAbs_CN; }
    bool IsCNu(const int) const override { return true; }
    bool IsCNv(const int) const override { return true; }
    gp_Pnt EvalD0(const double u, const double v) const override { return at_(u, v); }
    ResD1 EvalD1(const double u, const double v) const override {
        ResD1 r;
        r.Point = at_(u, v);
        r.D1U = gp_Vec(1, 0, 0);
        r.D1V = gp_Vec(0, 1, 0);
        return r;
    }
    ResD2 EvalD2(const double u, const double v) const override {
        ResD2 r;
        r.Point = at_(u, v);
        r.D1U = gp_Vec(1, 0, 0);
        r.D1V = gp_Vec(0, 1, 0);
        return r;
    }
    ResD3 EvalD3(const double u, const double v) const override {
        ResD3 r;
        r.Point = at_(u, v);
        r.D1U = gp_Vec(1, 0, 0);
        r.D1V = gp_Vec(0, 1, 0);
        return r;
    }
    gp_Vec EvalDN(const double, const double, const int nu, const int nv) const override { return nu + nv == 1 ? gp_Vec(nu, nv, 0) : gp_Vec(0, 0, 0); }
    void Transform(const gp_Trsf&) override {}
    occ::handle<Geom_Geometry> Copy() const override { return new FaultySurface(size_, at_); }

private:
    double size_;
    At at_;
};

// The square from 0 to `size` in both parameters as a face, its boundary as good as that of any face.
inline TopoDS_Face faultyFace(double size, FaultySurface::At at) {
    // Put together part by part: the builders that check what they make would already ask the surface for its points.
    const gp_Pnt c[4] = {gp_Pnt(0, 0, 0), gp_Pnt(size, 0, 0), gp_Pnt(size, size, 0), gp_Pnt(0, size, 0)};
    BRep_Builder builder;
    TopoDS_Face face;
    builder.MakeFace(face, occ::handle<Geom_Surface>(new FaultySurface(size, std::move(at))), 1e-7);
    TopoDS_Vertex v[4];
    for (int i = 0; i < 4; ++i) builder.MakeVertex(v[i], c[i], 1e-7);
    TopoDS_Wire wire;
    builder.MakeWire(wire);
    for (int i = 0; i < 4; ++i) {
        const gp_Pnt &a = c[i], &b = c[(i + 1) % 4];
        TopoDS_Edge edge = BRepBuilderAPI_MakeEdge(v[i], v[(i + 1) % 4]).Edge();
        builder.UpdateEdge(edge, occ::handle<Geom2d_Curve>(new Geom2d_Line(gp_Pnt2d(a.X(), a.Y()), gp_Dir2d(b.X() - a.X(), b.Y() - a.Y()))), face, 1e-7);
        builder.Add(wire, edge);
    }
    wire.Closed(true);
    builder.Add(face, wire);
    return face;
}

} // namespace hc::testing
