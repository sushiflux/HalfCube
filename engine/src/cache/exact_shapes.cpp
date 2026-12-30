#include "cache/exact_shapes.hpp"

#include "exchange/shape_bytes.hpp"

#include <BRep_CurveRepresentation.hxx>
#include <BRep_GCurve.hxx>
#include <BRep_TEdge.hxx>
#include <BRep_TFace.hxx>
#include <BinTools_ShapeSet.hxx>
#include <Geom2d_Conic.hxx>
#include <Geom2d_Line.hxx>
#include <Geom2d_OffsetCurve.hxx>
#include <Geom2d_TrimmedCurve.hxx>
#include <Geom_Conic.hxx>
#include <Geom_ElementarySurface.hxx>
#include <Geom_Line.hxx>
#include <Geom_OffsetCurve.hxx>
#include <Geom_OffsetSurface.hxx>
#include <Geom_RectangularTrimmedSurface.hxx>
#include <Geom_SurfaceOfLinearExtrusion.hxx>
#include <Geom_SurfaceOfRevolution.hxx>
#include <Geom_TrimmedCurve.hxx>
#include <NCollection_IndexedMap.hxx>
#include <Poly_PolygonOnTriangulation.hxx>
#include <Poly_Triangulation.hxx>
#include <TopExp.hxx>
#include <TopLoc_Datum3D.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <gp_Ax22d.hxx>

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <istream>
#include <ostream>
#include <streambuf>
#include <type_traits>
#include <unordered_set>

namespace hc::cache {

namespace {

// How far a number that is put back may lie from the one the kernel read: the kernel only rounds. Directions have numbers up to 1; of a
// point every number is read as it was written.
constexpr double kRounding = 1e-12;

// ------------------------------------------------------------------------------------------------ numbers put back

// Collects the numbers of what it is shown.
struct Collect {
    static constexpr bool putsBack = false;
    std::vector<double> numbers;

    template <class T>
    void operator()(T& value) {
        static_assert(std::is_trivially_copyable_v<T> && sizeof(T) % sizeof(double) == 0);
        const std::size_t at = numbers.size();
        numbers.resize(at + sizeof(T) / sizeof(double));
        std::memcpy(numbers.data() + at, &value, sizeof(T));
    }
};

// Replaces the numbers of what it is shown by the collected ones, in the same order.
struct PutBack {
    static constexpr bool putsBack = true;
    Reader& in;
    std::size_t left;

    template <class T>
    void operator()(T& value) {
        static_assert(std::is_trivially_copyable_v<T> && sizeof(T) % sizeof(double) == 0);
        constexpr std::size_t n = sizeof(T) / sizeof(double);
        if (n > left) throw Damaged("the shapes have more numbers than were kept");
        left -= n;
        double read[n], kept[n];
        std::memcpy(read, &value, sizeof(T));
        std::memcpy(kept, in.take(sizeof(T)).data(), sizeof(T));
        for (std::size_t i = 0; i < n; ++i)
            if (!(std::abs(read[i] - kept[i]) <= kRounding * std::max(1.0, std::abs(read[i])))) throw Damaged("a kept number belongs to another shape");
        std::memcpy(&value, kept, sizeof(T));
    }
};

template <class Use>
void pass(const occ::handle<Geom_Curve>& curve, Use& use) {
    if (const auto line = occ::down_cast<Geom_Line>(curve); !line.IsNull()) {
        gp_Ax1 at = line->Position();
        use(at);
        if constexpr (Use::putsBack) line->SetPosition(at);
    } else if (const auto conic = occ::down_cast<Geom_Conic>(curve); !conic.IsNull()) {
        gp_Ax2 at = conic->Position();
        use(at);
        if constexpr (Use::putsBack) conic->SetPosition(at);
    } else if (const auto trimmed = occ::down_cast<Geom_TrimmedCurve>(curve); !trimmed.IsNull()) {
        pass(trimmed->BasisCurve(), use);
    } else if (const auto offset = occ::down_cast<Geom_OffsetCurve>(curve); !offset.IsNull()) {
        gp_Dir direction = offset->Direction();
        use(direction);
        if constexpr (Use::putsBack) offset->SetDirection(direction);
        pass(offset->BasisCurve(), use);
    }
}

template <class Use>
void pass(const occ::handle<Geom2d_Curve>& curve, Use& use) {
    if (const auto line = occ::down_cast<Geom2d_Line>(curve); !line.IsNull()) {
        gp_Ax2d at = line->Position();
        use(at);
        if constexpr (Use::putsBack) line->SetPosition(at);
    } else if (const auto conic = occ::down_cast<Geom2d_Conic>(curve); !conic.IsNull()) {
        gp_Ax22d at = conic->Position();
        use(at);
        if constexpr (Use::putsBack) conic->SetAxis(at);
    } else if (const auto trimmed = occ::down_cast<Geom2d_TrimmedCurve>(curve); !trimmed.IsNull()) {
        pass(trimmed->BasisCurve(), use);
    } else if (const auto offset = occ::down_cast<Geom2d_OffsetCurve>(curve); !offset.IsNull()) {
        pass(offset->BasisCurve(), use);
    }
}

template <class Use>
void pass(const occ::handle<Geom_Surface>& surface, Use& use) {
    if (const auto simple = occ::down_cast<Geom_ElementarySurface>(surface); !simple.IsNull()) {
        gp_Ax3 at = simple->Position();
        use(at);
        if constexpr (Use::putsBack) simple->SetPosition(at);
    } else if (const auto turned = occ::down_cast<Geom_SurfaceOfRevolution>(surface); !turned.IsNull()) {
        gp_Ax1 axis = turned->Axis();
        use(axis);
        // The axis first and the curve after it, in both directions: the surface keeps the very curve object.
        if constexpr (Use::putsBack) turned->SetAxis(axis);
        pass(turned->BasisCurve(), use);
    } else if (const auto drawn = occ::down_cast<Geom_SurfaceOfLinearExtrusion>(surface); !drawn.IsNull()) {
        gp_Dir direction = drawn->Direction();
        use(direction);
        if constexpr (Use::putsBack) drawn->SetDirection(direction);
        pass(drawn->BasisCurve(), use);
    } else if (const auto trimmed = occ::down_cast<Geom_RectangularTrimmedSurface>(surface); !trimmed.IsNull()) {
        pass(trimmed->BasisSurface(), use);
    } else if (const auto offset = occ::down_cast<Geom_OffsetSurface>(surface); !offset.IsNull()) {
        pass(offset->BasisSurface(), use);
    }
}

// Shows `use` every curve and surface of the shape that `seen` does not know yet, each once, in an order that follows from the structure of
// the shape alone. The kernel's format keeps which parts share one curve or surface, so the shape that was read gives the same order.
template <class Use>
void passAll(const TopoDS_Shape& shape, std::unordered_set<const void*>& seen, Use& use) {
    const auto once = [&](const auto& handle) {
        if (!handle.IsNull() && seen.insert(handle.get()).second) pass(handle, use);
    };
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> parts;
    TopExp::MapShapes(shape, TopAbs_FACE, parts);
    for (int i = 1; i <= parts.Extent(); ++i)
        if (const auto face = occ::down_cast<BRep_TFace>(parts(i).TShape()); !face.IsNull() && seen.insert(face.get()).second) once(face->Surface());
    parts.Clear();
    TopExp::MapShapes(shape, TopAbs_EDGE, parts);
    for (int i = 1; i <= parts.Extent(); ++i) {
        const auto edge = occ::down_cast<BRep_TEdge>(parts(i).TShape());
        if (edge.IsNull() || !seen.insert(edge.get()).second) continue;
        for (const occ::handle<BRep_CurveRepresentation>& r : edge->Curves()) {
            if (r->IsCurve3D()) once(r->Curve3D());
            if (r->IsCurveOnSurface()) {
                once(r->PCurve());
                once(r->Surface());
            }
            if (r->IsCurveOnClosedSurface()) once(r->PCurve2());
            if (r->IsRegularity()) {
                once(r->Surface());
                once(r->Surface2());
            }
        }
    }
}

// The kernel follows the numbers of its triangulations without a look whether the node is there (its reader takes them as they come): the
// triangles of every face and the polygons of every edge on them stay inside.
void checkTriangles(const TopoDS_Shape& shape, std::unordered_set<const void*>& seen) {
    const auto finite = [](const gp_Pnt& p) { return std::isfinite(p.X()) && std::isfinite(p.Y()) && std::isfinite(p.Z()); };
    const auto check = [&](const occ::handle<Poly_Triangulation>& mesh) {
        if (mesh.IsNull() || !seen.insert(mesh.get()).second) return;
        const int nodes = mesh->NbNodes();
        for (int i = 1; i <= nodes; ++i)
            if (!finite(mesh->Node(i))) throw Damaged("a node of a face is nowhere");
        for (int i = 1; i <= mesh->NbTriangles(); ++i) {
            int corner[3];
            mesh->Triangle(i).Get(corner[0], corner[1], corner[2]);
            for (const int c : corner)
                if (c < 1 || c > nodes) throw Damaged("a triangle of a face has a node that is not there");
        }
    };
    NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> parts;
    TopExp::MapShapes(shape, TopAbs_FACE, parts);
    for (int i = 1; i <= parts.Extent(); ++i) {
        const auto face = occ::down_cast<BRep_TFace>(parts(i).TShape());
        if (face.IsNull() || !seen.insert(face.get()).second) continue;
        for (const occ::handle<Poly_Triangulation>& mesh : face->Triangulations()) check(mesh);
    }
    parts.Clear();
    TopExp::MapShapes(shape, TopAbs_EDGE, parts);
    for (int i = 1; i <= parts.Extent(); ++i) {
        const auto edge = occ::down_cast<BRep_TEdge>(parts(i).TShape());
        if (edge.IsNull() || !seen.insert(edge.get()).second) continue;
        for (const occ::handle<BRep_CurveRepresentation>& r : edge->Curves()) {
            if (!r->IsPolygonOnTriangulation()) continue;
            const occ::handle<Poly_Triangulation>& mesh = r->Triangulation();
            if (mesh.IsNull()) throw Damaged("an edge lies on no triangles");
            check(mesh);
            const auto inside = [&](const occ::handle<Poly_PolygonOnTriangulation>& line) {
                if (line.IsNull()) throw Damaged("an edge has no line on its triangles");
                for (int k = 1; k <= line->NbNodes(); ++k)
                    if (line->Node(k) < 1 || line->Node(k) > mesh->NbNodes()) throw Damaged("an edge has a node that is not there");
            };
            inside(r->PolygonOnTriangulation());
            if (r->IsPolygonOnClosedTriangulation()) inside(r->PolygonOnTriangulation2());
        }
    }
}

// ------------------------------------------------------------------------------------------------ places

void writePlace(const gp_Trsf& t, Writer& out) {
    out.number(static_cast<std::int32_t>(t.Form()));
    static_assert(std::is_trivially_copyable_v<gp_Trsf>);
    out.number(t.ScaleFactor());
    const gp_Mat turn = t.HVectorialPart();
    const gp_XYZ move = t.TranslationPart();
    for (int r = 1; r <= 3; ++r)
        for (int c = 1; c <= 3; ++c) out.number(turn(r, c));
    for (int c = 1; c <= 3; ++c) out.number(move.Coord(c));
}

// The parts of a gp_Trsf as the kernel lays them out; it has no way to set them one by one.
struct PlaceParts {
    double scale;
    gp_TrsfForm form;
    gp_Mat turn;
    gp_XYZ move;
};
static_assert(sizeof(PlaceParts) == sizeof(gp_Trsf) && std::is_trivially_copyable_v<PlaceParts>);

gp_Trsf readPlace(Reader& in) {
    PlaceParts parts{};
    const auto form = in.number<std::int32_t>();
    if (form < gp_Identity || form > gp_Other) throw Damaged("a place is of no known kind");
    parts.form = static_cast<gp_TrsfForm>(form);
    parts.scale = in.number<double>();
    for (int r = 1; r <= 3; ++r)
        for (int c = 1; c <= 3; ++c) parts.turn(r, c) = in.number<double>();
    double move[3];
    for (double& v : move) {
        v = in.number<double>();
        if (!std::isfinite(v)) throw Damaged("a place is nowhere");
    }
    parts.move.SetCoord(move[0], move[1], move[2]);
    // Places only move, turn and mirror.
    if (!(std::abs(std::abs(parts.scale) - 1.0) <= kRounding)) throw Damaged("a place changes the size");
    for (int r = 1; r <= 3; ++r)
        for (int c = 1; c <= 3; ++c) {
            double product = 0.0;
            for (int k = 1; k <= 3; ++k) product += parts.turn(r, k) * parts.turn(c, k);
            if (!(std::abs(product - (r == c ? 1.0 : 0.0)) <= 1e-9)) throw Damaged("a place is bent");
        }
    gp_Trsf out;
    std::memcpy(static_cast<void*>(&out), &parts, sizeof out);
    return out;
}

// The places of a shape set, in its order; built from each other as the kernel writes them.
void writePlaces(const BinTools_LocationSet& places, Writer& out) {
    const int n = places.NbLocations();
    out.count(static_cast<std::size_t>(n));
    for (int i = 1; i <= n; ++i) {
        TopLoc_Location rest = places.Location(i);
        if (rest.FirstPower() == 1 && rest.NextLocation().IsIdentity()) {
            out.number(std::uint8_t{1});
            writePlace(rest.FirstDatum()->Transformation(), out);
            continue;
        }
        out.number(std::uint8_t{2});
        for (; !rest.IsIdentity(); rest = rest.NextLocation()) {
            out.number(static_cast<std::int32_t>(places.Index(rest.FirstDatum())));
            out.number(static_cast<std::int32_t>(rest.FirstPower()));
        }
        out.number(std::int32_t{0});
    }
}

std::vector<TopLoc_Location> readPlaces(Reader& in) {
    std::vector<TopLoc_Location> places;
    const std::size_t n = in.count(5);
    places.reserve(n);
    for (std::size_t i = 0; i < n; ++i) {
        const auto kind = in.number<std::uint8_t>();
        if (kind == 1) {
            places.emplace_back(readPlace(in));
        } else if (kind == 2) {
            TopLoc_Location place;
            int parts = 0;
            for (auto index = in.number<std::int32_t>(); index != 0; index = in.number<std::int32_t>()) {
                const auto power = in.number<std::int32_t>();
                if (index < 1 || static_cast<std::size_t>(index) > places.size() || std::abs(power) > 64) throw Damaged("a place is made of unknown ones");
                // Only of simple ones, as they are written: one that is made of others would grow with every power.
                const TopLoc_Location& simple = places[static_cast<std::size_t>(index) - 1];
                if (++parts > exchange::kMostInPlace || (!simple.IsIdentity() && !simple.NextLocation().IsIdentity())) throw Damaged("a place is made of too many");
                place = simple.Powered(power) * place;
            }
            places.push_back(place);
        } else {
            throw Damaged("a place is neither simple nor made of others");
        }
    }
    return places;
}

// ------------------------------------------------------------------------------------------------ the kernel's format

// Takes the places from outside instead of from the bytes: its reader gets to the geometry right after them, and nothing used them before.
class ShapeSet final : public BinTools_ShapeSet {
public:
    std::vector<TopLoc_Location> places;

    void ReadGeometry(Standard_IStream& in, const Message_ProgressRange& range) override {
        if (Locations().NbLocations() != static_cast<int>(places.size())) throw Damaged("the places do not belong to these shapes");
        ChangeLocations().Clear();
        for (std::size_t i = 0; i < places.size(); ++i)
            if (ChangeLocations().Add(places[i]) != static_cast<int>(i) + 1) throw Damaged("a place comes twice");
        BinTools_ShapeSet::ReadGeometry(in, range);
    }
};

class OutBuffer final : public std::streambuf {
public:
    explicit OutBuffer(std::vector<std::uint8_t>& to) : to_(to), start_(to.size()) {}

protected:
    std::streamsize xsputn(const char* s, std::streamsize n) override {
        const auto* b = reinterpret_cast<const std::uint8_t*>(s);
        to_.insert(to_.end(), b, b + n);
        return n;
    }
    int overflow(int c) override {
        if (c != traits_type::eof()) to_.push_back(static_cast<std::uint8_t>(c));
        return 0;
    }
    pos_type seekoff(off_type off, std::ios_base::seekdir dir, std::ios_base::openmode) override {
        return off == 0 && dir == std::ios_base::cur ? pos_type(static_cast<off_type>(to_.size() - start_)) : pos_type(off_type(-1));
    }

private:
    std::vector<std::uint8_t>& to_;
    const std::size_t start_;
};

class InBuffer final : public std::streambuf {
public:
    explicit InBuffer(std::span<const std::uint8_t> bytes) {
        char* begin = const_cast<char*>(reinterpret_cast<const char*>(bytes.data()));
        setg(begin, begin, begin + bytes.size());
    }

protected:
    pos_type seekoff(off_type off, std::ios_base::seekdir dir, std::ios_base::openmode) override {
        const std::ptrdiff_t from = dir == std::ios_base::beg ? 0 : dir == std::ios_base::cur ? gptr() - eback() : egptr() - eback();
        const std::ptrdiff_t at = from + static_cast<std::ptrdiff_t>(off);
        if (at < 0 || at > egptr() - eback()) return pos_type(off_type(-1));
        setg(eback(), eback() + at, egptr());
        return pos_type(static_cast<off_type>(at));
    }
    pos_type seekpos(pos_type pos, std::ios_base::openmode which) override { return seekoff(off_type(pos), std::ios_base::beg, which); }
};

} // namespace

void writeShapes(const std::vector<TopoDS_Shape>& shapes, Writer& out) {
    ShapeSet set;
    set.SetWithTriangles(true);
    set.SetWithNormals(true);
    set.SetFormatNb(BinTools_FormatVersion_CURRENT);
    out.count(shapes.size());
    Collect collect;
    std::unordered_set<const void*> seen;
    for (const TopoDS_Shape& shape : shapes) {
        set.Add(shape);
        passAll(shape, seen, collect);
    }
    writePlaces(set.Locations(), out);
    out.number(static_cast<std::uint64_t>(collect.numbers.size()));
    out.block({reinterpret_cast<const std::uint8_t*>(collect.numbers.data()), collect.numbers.size() * sizeof(double)});

    // The length comes before the block and is known after it.
    const std::size_t lengthAt = out.bytes().size();
    out.number(std::uint64_t{0});
    {
        OutBuffer buffer(out.bytes());
        std::ostream stream(&buffer);
        set.Write(stream);
        for (const TopoDS_Shape& shape : shapes) set.Write(shape, stream);
    }
    const auto length = static_cast<std::uint64_t>(out.bytes().size() - lengthAt - sizeof(std::uint64_t));
    std::memcpy(out.bytes().data() + lengthAt, &length, sizeof length);
}

std::vector<TopoDS_Shape> readShapes(Reader& in) {
    // Each takes nine bytes behind the kernel's block: how it is turned, which one it is and where.
    const std::size_t count = in.count(9);
    ShapeSet set;
    set.places = readPlaces(in);
    const auto numbers = in.number<std::uint64_t>();
    if (numbers > in.left() / sizeof(double)) throw Damaged("there are fewer numbers than it says");
    Reader kept(in.take(static_cast<std::size_t>(numbers) * sizeof(double)));

    const std::span<const std::uint8_t> block = in.sized();
    if (!exchange::shapeListsFit(block)) throw Damaged("a list of the shapes is longer than what is left");
    InBuffer buffer(block);
    std::istream stream(&buffer);
    // The kernel's reader believes every count and goes on after the end of the bytes; this ends it there.
    stream.exceptions(std::ios_base::failbit | std::ios_base::badbit);
    set.SetWithTriangles(true);
    set.SetWithNormals(true);
    set.Read(stream);
    if (count > 0 && (stream.fail() || set.NbShapes() < 1)) throw Damaged("the kernel found no shapes");
    std::vector<TopoDS_Shape> shapes(count);
    for (TopoDS_Shape& shape : shapes) {
        set.ReadSubs(shape, stream, set.NbShapes());
        if (stream.fail() || shape.IsNull()) throw Damaged("the kernel found no shape");
    }

    PutBack putBack{kept, static_cast<std::size_t>(numbers)};
    std::unordered_set<const void*> seen;
    for (const TopoDS_Shape& shape : shapes) passAll(shape, seen, putBack);
    seen.clear();
    for (const TopoDS_Shape& shape : shapes) checkTriangles(shape, seen);
    if (putBack.left != 0) throw Damaged("more numbers were kept than the shapes have");
    return shapes;
}

} // namespace hc::cache
