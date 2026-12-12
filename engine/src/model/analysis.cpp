#include "model/analysis.hpp"

#include "kernel/curve_length.hpp"
#include "kernel/interrupt.hpp"
#include "model/local_points.hpp"
#include "model/payload.hpp"
#include "naming/resolve.hpp"

#include <BRepAdaptor_Curve.hxx>
#include <BRepAdaptor_Surface.hxx>
#include <BRepBuilderAPI_Copy.hxx>
#include <BRepLProp_CLProps.hxx>
#include <BRepLProp_SLProps.hxx>
#include <BRepLib_ToolTriangulatedShape.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <GCPnts_UniformAbscissa.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_Triangulation.hxx>
#include <Precision.hxx>
#include <Standard_Failure.hxx>
#include <TopExp.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <numbers>

namespace hc::model {

namespace {

using Clock = std::chrono::steady_clock;
double msSince(Clock::time_point t0) { return std::chrono::duration<double, std::milli>(Clock::now() - t0).count(); }

using ShapeMap = NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher>;

// Principal curvatures at (u, v) in the sign convention of the protocol (positive = convex seen from outside).
// OCCT measures curvature against the parametric normal N = D1u x D1v: k = (D2 . N) / |D1|^2. On a ball with outward N
// the second derivative points inwards, so OCCT gives -1/R. The outward normal of the face is N for a FORWARD face
// and -N for a REVERSED one, so our value is -k for FORWARD and +k for REVERSED; negating swaps maximum and minimum.
struct Principal {
    bool defined = false;
    double k1 = 0.0;  // larger
    double k2 = 0.0;  // smaller
};

Principal principalAt(const BRepAdaptor_Surface& surface, double u, double v, bool reversed) {
    Principal out;
    try {
        BRepLProp_SLProps props(surface, u, v, 2, Precision::Confusion());
        if (!props.IsCurvatureDefined()) return out;
        const double sign = reversed ? 1.0 : -1.0;
        const double a = sign * props.MaxCurvature();
        const double b = sign * props.MinCurvature();
        if (!std::isfinite(a) || !std::isfinite(b)) return out;
        out.defined = true;
        out.k1 = std::max(a, b);
        out.k2 = std::min(a, b);
    } catch (const Standard_Failure&) {
        // LProp_NotDefined and friends: the point is singular; the caller estimates it from its neighbours.
    }
    return out;
}

void push3(std::vector<float>& v, double x, double y, double z) {
    v.push_back(static_cast<float>(x));
    v.push_back(static_cast<float>(y));
    v.push_back(static_cast<float>(z));
}

} // namespace

SurfaceAnalysis analyseSurface(const BodyShape& body, const std::vector<std::string>* names, DisplayAccuracy accuracy, const CancelCheck& cancelled,
                               const std::string& what) {
    SurfaceAnalysis out;
    std::vector<const Named*> picked;
    if (names) {
        // A name is a single reference to a face, resolved like the face of a step: the face of exactly that name, else the one piece
        // of it that is left. A face that is gone, or was cut into several pieces, is missing; no other face is taken instead.
        const naming::NameIndex index(body.faces);
        for (const std::string& name : *names) {
            const Named* n = index.resolve(name, naming::RefUse::Single).part();
            if (!n)
                out.missingFaces.push_back(name);
            else if (std::find(picked.begin(), picked.end(), n) == picked.end())
                picked.push_back(n);
        }
    } else {
        for (const Named& n : body.faces) picked.push_back(&n);
    }

    // BRepMesh_IncrementalMesh stores its triangulation on the faces it meshes, in place. The body's faces carry the
    // display triangulation (meshBody), and a finer one left there would be reused by the next mesher call of any
    // coarser level. So the faces are meshed on a copy of the topology without its triangulation: the surfaces are
    // shared (they are not changed), faces, edges and their mesh data are new.
    const auto t0 = Clock::now();
    BRepBuilderAPI_Copy copier(body.shape, false, false);
    const TopoDS_Shape copy = copier.Shape();
    ShapeMap copiedFaces;
    TopExp::MapShapes(copy, TopAbs_FACE, copiedFaces);
    std::vector<TopoDS_Face> faces;
    BRep_Builder builder;
    TopoDS_Compound compound;
    builder.MakeCompound(compound);
    for (const Named* n : picked) {
        // The copy of the named face, with the orientation it has inside the copied solid (which side is outside).
        const TopoDS_Shape modified = copier.ModifiedShape(n->shape);
        const int index = copiedFaces.FindIndex(modified);
        if (index <= 0) throw EngineError(protocol::err::kInternal, "Analysis: the copy of the body has no face for " + n->name + ".");
        faces.push_back(TopoDS::Face(copiedFaces.FindKey(index)));
        builder.Add(compound, faces.back());
    }
    throwIfCancelled(cancelled, what);
    // Only the chord deviation and the angle go to the mesher, as for the display mesh.
    const MeshQuality quality = meshQuality(accuracy);
    // Stoppable inside the mesher. The copy is this call's own, so a mesh stopped half-way leaves nothing on the body.
    kernel::Interrupt interrupt(cancelled);
    BRepMesh_IncrementalMesh mesher;
    mesher.SetShape(compound);
    mesher.ChangeParameters().Deflection = quality.deflection;
    mesher.ChangeParameters().Angle = quality.angleDeg * std::numbers::pi / 180.0;
    mesher.ChangeParameters().Relative = false;
    mesher.ChangeParameters().InParallel = false;
    mesher.Perform(interrupt.range());
    interrupt.throwIfStopped(what);
    out.meshMs = msSince(t0);

    LocalPoints pos;  // relative to CurvatureMesh.origin at the end
    std::vector<float> nrm, k1, k2;
    std::vector<std::uint32_t> idx, triFace;
    for (std::size_t i = 0; i < faces.size(); ++i) {
        throwIfCancelled(cancelled, what);
        const TopoDS_Face& face = faces[i];
        protocol::CurvatureFace cf;
        cf.name = picked[i]->name;
        cf.surface = surfaceKindOf(face);
        cf.triangleStart = static_cast<std::int64_t>(triFace.size());
        cf.vertexStart = static_cast<std::int64_t>(pos.size());
        TopLoc_Location loc;
        const occ::handle<Poly_Triangulation>& tri = BRep_Tool::Triangulation(face, loc);
        if (!tri.IsNull() && tri->NbNodes() > 0) {
            // Normals exactly as meshBody makes them: from the surface at every node, reversed for a REVERSED face.
            BRepLib_ToolTriangulatedShape::ComputeNormals(face, tri);
            const gp_Trsf tr = loc.Transformation();
            const bool rev = face.Orientation() == TopAbs_REVERSED;
            const auto base = static_cast<std::uint32_t>(pos.size());
            const auto nodes = static_cast<std::size_t>(tri->NbNodes());
            // The adaptor carries the face location; curvatures do not change under a rigid motion.
            const BRepAdaptor_Surface surface(face, false);
            std::vector<Principal> curv(nodes);
            for (int k = 1; k <= tri->NbNodes(); ++k) {
                gp_Pnt pt = tri->Node(k);
                gp_Dir nd = tri->Normal(k);
                if (!loc.IsIdentity()) {
                    pt.Transform(tr);
                    nd.Transform(tr);
                }
                if (rev) nd.Reverse();
                pos.add(pt);
                push3(nrm, nd.X(), nd.Y(), nd.Z());
                if (tri->HasUVNodes()) {
                    const gp_Pnt2d uv = tri->UVNode(k);
                    curv[static_cast<std::size_t>(k - 1)] = principalAt(surface, uv.X(), uv.Y(), rev);
                }
            }
            // Singular nodes (cone apex, sphere pole, a degenerate parametrisation) have no curvature of their own: they
            // take the mean of the defined values at the nodes they share a triangle with, or 0 when none has one.
            std::vector<double> sum1(nodes, 0.0), sum2(nodes, 0.0);
            std::vector<int> count(nodes, 0);
            for (int t = 1; t <= tri->NbTriangles(); ++t) {
                int a = 0, b = 0, c = 0;
                tri->Triangle(t).Get(a, b, c);
                const std::size_t corner[3] = {static_cast<std::size_t>(a - 1), static_cast<std::size_t>(b - 1), static_cast<std::size_t>(c - 1)};
                for (std::size_t p : corner) {
                    if (curv[p].defined) continue;
                    for (std::size_t q : corner) {
                        if (!curv[q].defined) continue;
                        sum1[p] += curv[q].k1;
                        sum2[p] += curv[q].k2;
                        ++count[p];
                    }
                }
            }
            std::int64_t estimated = 0;
            for (std::size_t p = 0; p < nodes; ++p) {
                if (!curv[p].defined) {
                    ++estimated;
                    curv[p].k1 = count[p] ? sum1[p] / count[p] : 0.0;
                    curv[p].k2 = count[p] ? sum2[p] / count[p] : 0.0;
                }
                k1.push_back(static_cast<float>(curv[p].k1));
                k2.push_back(static_cast<float>(curv[p].k2));
            }
            cf.estimatedVertices = estimated;
            const auto faceIndex = static_cast<std::uint32_t>(out.faces.size());
            for (int t = 1; t <= tri->NbTriangles(); ++t) {
                int a = 0, b = 0, c = 0;
                tri->Triangle(t).Get(a, b, c);
                if (rev) std::swap(b, c);  // counter-clockwise seen from outside
                idx.push_back(base + static_cast<std::uint32_t>(a - 1));
                idx.push_back(base + static_cast<std::uint32_t>(b - 1));
                idx.push_back(base + static_cast<std::uint32_t>(c - 1));
                triFace.push_back(faceIndex);
            }
        }
        cf.triangleCount = static_cast<std::int64_t>(triFace.size()) - cf.triangleStart;
        cf.vertexCount = static_cast<std::int64_t>(pos.size()) - cf.vertexStart;
        out.faces.push_back(cf);
    }

    PayloadWriter w;
    out.mesh.vertexCount = static_cast<std::int64_t>(pos.size());
    out.mesh.triangleCount = static_cast<std::int64_t>(triFace.size());
    out.mesh.origin = pos.origin();
    out.mesh.positions = w.add(pos.relativeTo(out.mesh.origin));
    out.mesh.normals = w.add(nrm);
    out.mesh.indices = w.add(idx);
    out.mesh.triangleFace = w.add(triFace);
    out.mesh.k1 = w.add(k1);
    out.mesh.k2 = w.add(k2);
    out.block = std::move(w.bytes());
    return out;
}

EdgeCombAnalysis sampleEdgeComb(const std::vector<CombEdge>& edges, std::int64_t teeth, const CancelCheck& cancelled) {
    EdgeCombAnalysis out;
    std::vector<double> lengths;
    for (const CombEdge& e : edges) {
        const BRepAdaptor_Curve curve(e.edge);
        lengths.push_back(kernel::curveLength(curve));
        out.totalLength += lengths.back();
    }
    out.spacing = edges.empty() || teeth <= 0 ? 0.0 : out.totalLength / static_cast<double>(teeth);

    LocalPoints points;  // relative to CombSamples.origin at the end
    std::vector<float> directions, curvature;
    for (std::size_t i = 0; i < edges.size(); ++i) {
        throwIfCancelled(cancelled, "Command \"analysis.edgeComb\"");
        const CombEdge& e = edges[i];
        const BRepAdaptor_Curve curve(e.edge);
        TopoDS_Vertex v1, v2;
        TopExp::Vertices(e.edge, v1, v2);
        const bool closed = !v1.IsNull() && v1.IsSame(v2);
        const double length = lengths[i];
        const int minimum = closed ? kMinClosedIntervals : kMinOpenIntervals;
        const double wanted = out.spacing > 0.0 ? std::round(length / out.spacing) : 0.0;
        // A NaN length (a degenerate edge) must not reach the cast: converting NaN to int is undefined behaviour.
        const int intervals = std::isfinite(wanted) ? std::max(minimum, static_cast<int>(std::clamp(wanted, 0.0, 1.0e6))) : (std::isinf(wanted) ? 1000000 : minimum);

        // Parameters evenly spaced by arc length; the first and last are the ends of the edge.
        std::vector<double> params;
        const double u0 = curve.FirstParameter(), u1 = curve.LastParameter();
        GCPnts_UniformAbscissa uniform(curve, intervals + 1, Precision::Confusion());
        if (uniform.IsDone() && uniform.NbPoints() == intervals + 1) {
            for (int k = 1; k <= uniform.NbPoints(); ++k) params.push_back(uniform.Parameter(k));
        } else {
            params.push_back(u0);
            for (int k = 1; k < intervals; ++k) {
                const std::optional<double> at = kernel::parameterAtLength(curve, length * k / intervals, u0);
                if (!at)
                    throw EngineError(protocol::err::kInternal, "Curvature comb: the kernel could not find the point " + std::to_string(k) + " of " +
                                                                    std::to_string(intervals) + " along edge " + e.name + " of body " + e.body + ".");
                params.push_back(*at);
            }
            params.push_back(u1);
        }

        protocol::CombCurve cc;
        cc.body = e.body;
        cc.edge = e.name;
        cc.meshKey = e.meshKey;
        cc.length = length;
        cc.closed = closed;
        const gp_Pnt ps = curve.Value(u0), pe = curve.Value(u1);
        cc.start.x = ps.X();
        cc.start.y = ps.Y();
        cc.start.z = ps.Z();
        cc.end.x = pe.X();
        cc.end.y = pe.Y();
        cc.end.z = pe.Z();
        cc.sampleStart = static_cast<std::int64_t>(curvature.size());

        struct Sample {
            gp_Pnt point;
            bool defined = false;
            double k = 0.0;
            gp_XYZ toCentre{0.0, 0.0, 0.0};
        };
        std::vector<Sample> samples;
        for (double u : params) {
            Sample s;
            s.point = curve.Value(u);
            try {
                BRepLProp_CLProps props(curve, u, 2, Precision::Confusion());
                if (props.IsTangentDefined()) {
                    const double k = props.Curvature();
                    if (std::isfinite(k) && k != RealLast()) {
                        s.defined = true;
                        if (k > Precision::Confusion()) {
                            gp_Pnt centre;
                            props.CentreOfCurvature(centre);
                            const gp_XYZ d = centre.XYZ() - s.point.XYZ();
                            if (d.Modulus() > 0.0) {
                                s.k = k;
                                s.toCentre = d / d.Modulus();
                            }
                        }
                    }
                }
            } catch (const Standard_Failure&) {
                // Singular point: estimated from the nearest defined sample below.
            }
            samples.push_back(s);
        }
        std::int64_t estimated = 0;
        for (std::size_t k = 0; k < samples.size(); ++k) {
            if (samples[k].defined) continue;
            ++estimated;
            for (std::size_t d = 1; d < samples.size(); ++d) {
                const Sample* near = nullptr;
                if (k >= d && samples[k - d].defined) near = &samples[k - d];
                else if (k + d < samples.size() && samples[k + d].defined) near = &samples[k + d];
                if (near) {
                    samples[k].k = near->k;
                    samples[k].toCentre = near->toCentre;
                    break;
                }
            }
        }
        for (const Sample& s : samples) {
            points.add(s.point);
            push3(directions, s.toCentre.X(), s.toCentre.Y(), s.toCentre.Z());
            curvature.push_back(static_cast<float>(s.k));
        }
        cc.sampleCount = static_cast<std::int64_t>(samples.size());
        cc.estimatedSamples = estimated;
        out.curves.push_back(std::move(cc));
    }

    PayloadWriter w;
    out.samples.sampleCount = static_cast<std::int64_t>(curvature.size());
    out.samples.origin = points.origin();
    out.samples.points = w.add(points.relativeTo(out.samples.origin));
    out.samples.directions = w.add(directions);
    out.samples.curvature = w.add(curvature);
    out.block = std::move(w.bytes());
    return out;
}

} // namespace hc::model
