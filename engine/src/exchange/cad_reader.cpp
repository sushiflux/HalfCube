// STEP and IGES through OCCT's XCAF readers (STEPCAFControl_Reader, IGESCAFControl_Reader) into an XCAF document in mm, then a walk of that
// document: assemblies are followed with their placements, every solid of a placed part becomes one body with the part's name and colour,
// already where the assemblies put it, and face colours that differ from the body's are kept by the face's number in the body.
//
// The nesting is told beside the bodies (CadReadResult::components). An assembly is a component, and so is a part inside one, as CAD programs
// understand a part; only in a file this program wrote (the header names the originating system) a part with one solid is a body of the
// assembly, because the export writes the bodies of a component that way. A part at the top of the file is no component: its solids are bodies at
// the top. Every place of a part or an assembly the file repeats is a component of its own.
//
// The file is all that is read: what it says about other files is counted and taken away from the readers (external_references.hpp).
//
// What is switched off: the readers' shape processing (ShapeProcess flags empty instead of FixShape), layers, validation properties, GD&T,
// views, materials and metadata. Nothing found in the file is changed, so a body may be invalid; it is checked and reported, never repaired.
#include "exchange/cad_import.hpp"

#include "exchange/component_tree.hpp"
#include "exchange/external_references.hpp"
#include "exchange/fault_guard.hpp"
#include "exchange/import_names.hpp"
#include "exchange/reference_count.hpp"
#include "generated/branding.hpp"
#include "kernel/interrupt.hpp"
#include "kernel/shape_check.hpp"

#include <APIHeaderSection_MakeHeader.hxx>
#include <BRepBndLib.hxx>
#include <BRepBuilderAPI_MakeSolid.hxx>
#include <BRepBuilderAPI_Sewing.hxx>
#include <BRepCheck_Analyzer.hxx>
#include <BRep_Builder.hxx>
#include <BRep_Tool.hxx>
#include <Bnd_Box.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <IGESBasic_Group.hxx>
#include <IGESBasic_SingularSubfigure.hxx>
#include <IGESBasic_SubfigureDef.hxx>
#include <IGESCAFControl_Reader.hxx>
#include <IGESData_GlobalSection.hxx>
#include <IGESData_IGESEntity.hxx>
#include <IGESData_IGESModel.hxx>
#include <Interface_Static.hxx>
#include <NCollection_IndexedMap.hxx>
#include <NCollection_Map.hxx>
#include <NCollection_Sequence.hxx>
#include <Quantity_Color.hxx>
#include <STEPCAFControl_Reader.hxx>
#include <STEPControl_Reader.hxx>
#include <ShapeProcess.hxx>
#include <Standard_Failure.hxx>
#include <StepBasic_ProductDefinition.hxx>
#include <StepBasic_ProductDefinitionOrReference.hxx>
#include <StepData_StepModel.hxx>
#include <StepRepr_MappedItem.hxx>
#include <StepRepr_NextAssemblyUsageOccurrence.hxx>
#include <StepRepr_Representation.hxx>
#include <StepRepr_RepresentationMap.hxx>
#include <TCollection_AsciiString.hxx>
#include <TCollection_ExtendedString.hxx>
#include <TCollection_HAsciiString.hxx>
#include <TDF_Label.hxx>
#include <TDF_Tool.hxx>
#include <TDataStd_Name.hxx>
#include <TDocStd_Document.hxx>
#include <TopAbs_ShapeEnum.hxx>
#include <TopExp.hxx>
#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopTools_ShapeMapHasher.hxx>
#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>
#include <TopoDS_Iterator.hxx>
#include <TopoDS_Shell.hxx>
#include <TopoDS_Solid.hxx>
#include <XCAFApp_Application.hxx>
#include <XCAFDoc_ColorTool.hxx>
#include <XCAFDoc_ColorType.hxx>
#include <XCAFDoc_DocumentTool.hxx>
#include <XCAFDoc_ShapeTool.hxx>
#include <XSControl_WorkSession.hxx>
#include <gp_Quaternion.hxx>
#include <gp_Trsf.hxx>

#include <algorithm>
#include <cmath>
#include <map>
#include <optional>
#include <sstream>
#include <streambuf>
#include <string_view>
#include <unordered_map>

namespace hc::exchange {

namespace {

using Rgb = std::array<std::uint8_t, 3>;

// A read-only stream over the bytes without copying them.
class SpanBuf : public std::streambuf {
public:
    explicit SpanBuf(std::span<const std::uint8_t> bytes) {
        char* begin = const_cast<char*>(reinterpret_cast<const char*>(bytes.data()));
        setg(begin, begin, begin + bytes.size());
    }

protected:
    pos_type seekoff(off_type off, std::ios_base::seekdir dir, std::ios_base::openmode which) override {
        if (!(which & std::ios_base::in)) return pos_type(off_type(-1));
        char* base = eback();
        char* at = dir == std::ios_base::beg ? base + off : dir == std::ios_base::cur ? gptr() + off : egptr() + off;
        if (at < base || at > egptr()) return pos_type(off_type(-1));
        setg(base, at, egptr());
        return pos_type(at - base);
    }
    pos_type seekpos(pos_type pos, std::ios_base::openmode which) override { return seekoff(off_type(pos), std::ios_base::beg, which); }
};

// The XCAF document of one import, closed again when it goes out of scope.
class CadDocument {
public:
    CadDocument() {
        app_ = XCAFApp_Application::GetApplication();
        app_->NewDocument(TCollection_ExtendedString("MDTV-XCAF"), doc_);
        // The model is in millimetres: both readers scale the file's unit to this one.
        XCAFDoc_DocumentTool::SetLengthUnit(doc_, 1.0, UnitsMethods_LengthUnit_Millimeter);
    }
    ~CadDocument() {
        try {
            if (!doc_.IsNull() && app_->CanClose(doc_) == CDM_CCS_OK) app_->Close(doc_);
        } catch (...) {
            // Closing frees memory only.
        }
    }
    CadDocument(const CadDocument&) = delete;
    CadDocument& operator=(const CadDocument&) = delete;
    const occ::handle<TDocStd_Document>& doc() const { return doc_; }

private:
    occ::handle<XCAFApp_Application> app_;
    occ::handle<TDocStd_Document> doc_;
};

std::string utf8(const TCollection_ExtendedString& s) {
    const TCollection_AsciiString a(s);  // without a replacement character: UTF-8
    return std::string(a.ToCString(), static_cast<std::size_t>(a.Length()));
}

std::optional<std::string> nameOf(const TDF_Label& label) {
    occ::handle<TDataStd_Name> name;
    if (label.IsNull() || !label.FindAttribute(TDataStd_Name::GetID(), name)) return std::nullopt;
    std::string text = cleanName(utf8(name->Get()));
    if (text.empty()) return std::nullopt;
    return text;
}

Rgb rgbOf(const Quantity_Color& c) {
    double r = 0, g = 0, b = 0;
    c.Values(r, g, b, Quantity_TOC_sRGB);
    const auto byte = [](double v) { return static_cast<std::uint8_t>(std::clamp(std::lround(v * 255.0), 0L, 255L)); };
    return {byte(r), byte(g), byte(b)};
}

// The surface colour of a label, else its generic colour.
std::optional<Rgb> colorOf(const TDF_Label& label) {
    Quantity_Color c;
    if (XCAFDoc_ColorTool::GetColor(label, XCAFDoc_ColorSurf, c)) return rgbOf(c);
    if (XCAFDoc_ColorTool::GetColor(label, XCAFDoc_ColorGen, c)) return rgbOf(c);
    return std::nullopt;
}

struct TShapeHash {
    std::size_t operator()(const TopoDS_TShape* p) const { return std::hash<const void*>()(p); }
};

// One body found in the document.
struct Found {
    TopoDS_Shape shape;
    std::string name;
    std::optional<Rgb> color;
    std::unordered_map<const TopoDS_TShape*, Rgb, TShapeHash> faceColors;  // by the face's TShape (locations differ between placements)
    bool fromShell = false;
    bool sewn = false;
    std::optional<std::size_t> component;  // its number in the walker's tree; its place in the answer's list once the walk is over
    std::size_t space = 0;                 // with places: 0 the space of the file, otherwise that of a component with places (Walker::spaces_)
};

// A place of a component without a mirror and a scale: only these are places, everything else is in the shapes.
bool isRigid(const TopLoc_Location& location) {
    const gp_Trsf t = location.Transformation();
    return !t.IsNegative() && std::abs(t.ScaleFactor() - 1.0) <= 1e-9;
}

std::optional<protocol::OccurrencePlace> placeOf(const TopLoc_Location& location) {
    if (location.IsIdentity()) return std::nullopt;
    const gp_Trsf t = location.Transformation();
    const gp_Quaternion q = t.GetRotation().Normalized();
    const gp_XYZ& m = t.TranslationPart();
    // A file says "not moved" with axes as well: a place that moves nothing further than the rounding of its numbers is none.
    if (m.Modulus() <= 1e-9 && gp_XYZ(q.X(), q.Y(), q.Z()).Modulus() <= 1e-12) return std::nullopt;
    protocol::OccurrencePlace out;
    out.move = {m.X(), m.Y(), m.Z()};
    out.turn = {q.X(), q.Y(), q.Z(), q.W()};
    return out;
}

class Walker {
public:
    // ownFile: this program wrote the file, so a part with one solid inside an assembly is a body of it and no component.
    // places: a part or assembly the file places more than once is walked once, in its own coordinates, and its places are told beside it.
    Walker(const occ::handle<TDocStd_Document>& doc, double sewingTolerance, bool ownFile, bool places, const CancelCheck& cancelled)
        : shapes_(XCAFDoc_DocumentTool::ShapeTool(doc->Main())), sewingTolerance_(sewingTolerance), ownFile_(ownFile), places_(places), cancelled_(cancelled) {}

    void run(protocol::CadReadResult& facts) {
        NCollection_Sequence<TDF_Label> free;
        shapes_->GetFreeShapes(free);
        if (places_)
            for (int i = 1; i <= free.Length(); ++i) countPlaces(free.Value(i), std::nullopt, 0);
        for (int i = 1; i <= free.Length(); ++i) visit(free.Value(i), TopLoc_Location(), std::nullopt, std::nullopt, std::nullopt, 0);
        // The spaces of the components with places, each walked where it lies in itself. A walk can find more of them.
        for (std::size_t i = 0; i < spaces_.size(); ++i) {
            const Space space = spaces_[i];
            space_ = i + 1;
            visitOwn(space);
        }
        for (const Found& f : found_)
            if (f.component) tree_.use(*f.component);
        // A component nothing lies in but places of others is used through them, and so is what it lies in itself.
        for (bool more = !occurrences_.empty(); more;) {
            more = false;
            tree_.useParents();
            for (const Occurrence& o : occurrences_)
                if (tree_.used(spaces_[o.space].component) && !tree_.used(o.in)) {
                    tree_.use(o.in);
                    more = true;
                }
        }
        ComponentTree::Result tree = tree_.finish();
        tellPlaces(tree, facts);
        for (Found& f : found_)
            if (f.component) f.component = static_cast<std::size_t>(*tree.places[*f.component]);
        if (!tree.components.empty()) facts.components = std::move(tree.components);
        facts.assemblies = assemblies_;
        facts.skipped = skipped_;
    }

    std::vector<Found>& found() { return found_; }
    // The component of each space with places, as its place in the answer's list: Found::space - 1.
    const std::vector<std::int64_t>& spaceComponents() const { return spaceComponents_; }

private:
    // A part or assembly with the colour it takes from what it lies in: placed with two colours it is two parts.
    using Key = std::pair<std::string, std::string>;
    static Key keyOf(const TDF_Label& part, const std::optional<Rgb>& inherited) {
        TCollection_AsciiString entry;
        TDF_Tool::Entry(part, entry);
        return {entry.ToCString(), inherited && !colorOf(part) ? colorText(*inherited) : std::string()};
    }
    struct Space {
        TDF_Label part;
        std::optional<std::string> instanceName;
        std::optional<Rgb> inherited;
        std::size_t depth = 0;
        std::size_t component = 0;  // its number in tree_
    };
    struct Occurrence {
        std::size_t space;  // in spaces_
        std::size_t in;     // the component it lies in, its number in tree_
        TopLoc_Location at;
        std::optional<std::string> name;
    };

    // How often each part and assembly is placed, every assembly looked into once. What mirrors or scales is no place.
    void countPlaces(const TDF_Label& label, const std::optional<Rgb>& inherited, std::size_t depth) {
        throwIfCancelled(cancelled_, "Reading the file");
        TDF_Label part = label;
        if (XCAFDoc_ShapeTool::IsReference(label)) XCAFDoc_ShapeTool::GetReferredShape(label, part);
        if (!XCAFDoc_ShapeTool::IsAssembly(part)) return;
        if (depth > protocol::kMaxImportAssemblyDepth) return;  // visit() refuses it
        const std::optional<Rgb> own = colorOf(part);
        const std::optional<Rgb> color = own ? own : inherited;
        NCollection_Sequence<TDF_Label> components;
        XCAFDoc_ShapeTool::GetComponents(part, components);
        for (int i = 1; i <= components.Length(); ++i) {
            const TDF_Label& instance = components.Value(i);
            TDF_Label referred;
            if (!XCAFDoc_ShapeTool::GetReferredShape(instance, referred)) continue;
            const std::optional<Rgb> instanceColor = colorOf(instance);
            const std::optional<Rgb> given = instanceColor ? instanceColor : color;
            const auto [count, first] = timesPlaced_.try_emplace(keyOf(referred, given), 0);
            if (isRigid(XCAFDoc_ShapeTool::GetLocation(instance))) ++count->second;
            if (first) countPlaces(referred, given, depth + 1);
        }
    }

    // Notes a place of a part that has several, instead of walking it there. False: it has none, or this is no place.
    bool notePlace(const TDF_Label& part, const TopLoc_Location& at, const std::optional<std::string>& instanceName, const std::optional<Rgb>& inherited, std::size_t in,
                   std::size_t depth) {
        if (!places_ || !isRigid(at)) return false;
        const Key key = keyOf(part, inherited);
        const auto times = timesPlaced_.find(key);
        if (times == timesPlaced_.end() || times->second < 2) return false;
        const auto [space, first] = spaceOf_.try_emplace(key, spaces_.size());
        // Its component, named as visit() names it; visitOwn() fills it.
        if (first) spaces_.push_back({part, instanceName, inherited, depth, tree_.add(nameOf(part).value_or(instanceName.value_or("")), std::nullopt, false)});
        Occurrence o{space->second, in, at, instanceName};
        if (o.name == nameOf(part)) o.name.reset();
        occurrences_.push_back(std::move(o));
        return true;
    }

    void visitOwn(const Space& space) {
        own_ = space.component;
        visit(space.part, TopLoc_Location(), space.instanceName, space.inherited, std::nullopt, space.depth);
        own_.reset();
    }
    // The component of a part that is walked: the one made for its space, or a new one.
    std::size_t componentFor(const TDF_Label& part, const std::string& name, const std::optional<std::size_t>& inside) {
        if (!own_) return tree_.add(name, inside, !placedBefore_.Add(part));
        const std::size_t component = *own_;
        own_.reset();
        return component;
    }

    void tellPlaces(const ComponentTree::Result& tree, protocol::CadReadResult& facts) {
        for (const Space& s : spaces_) spaceComponents_.push_back(tree.places[s.component].value_or(-1));
        std::vector<protocol::ImportedOccurrence> out;
        for (const Occurrence& o : occurrences_) {
            if (!tree.places[spaces_[o.space].component] || !tree.places[o.in]) continue;  // no body in it
            protocol::ImportedOccurrence told;
            told.component = *tree.places[spaces_[o.space].component];
            told.in = tree.places[o.in];
            told.at = placeOf(o.at);
            told.name = o.name;
            out.push_back(std::move(told));
        }
        if (!out.empty()) facts.occurrences = std::move(out);
    }

    void tooMany() const {
        throw EngineError(protocol::err::kLimitExceeded, "The file has more than " + std::to_string(protocol::kMaxImportBodies) + " bodies; at most " +
                                                             std::to_string(protocol::kMaxImportBodies) + " are read.")
            .withLimit(LimitInfo("importBodies", protocol::kMaxImportBodies + 1.0, protocol::kMaxImportBodies));
    }

    // label: a shape label (free shape or the part an instance refers to). instanceName/instanceColor: those of the instance that placed it.
    // inside: the component of the assembly it lies in, none at the top.
    void visit(const TDF_Label& label, const TopLoc_Location& placed, const std::optional<std::string>& instanceName, const std::optional<Rgb>& inherited,
               const std::optional<std::size_t>& inside, std::size_t depth) {
        throwIfCancelled(cancelled_, "Reading the file");
        // What the file places was counted before the kernel translated it; this holds for whatever the kernel made of it.
        if (++visits_ > protocol::kMaxImportComponents)
            throw EngineError(protocol::err::kLimitExceeded, "The file places assemblies and parts more than " + std::to_string(protocol::kMaxImportComponents) + " times.")
                .withLimit(LimitInfo("importComponents", protocol::kMaxImportComponents + 1.0, protocol::kMaxImportComponents));
        TDF_Label part = label;
        if (XCAFDoc_ShapeTool::IsReference(label)) XCAFDoc_ShapeTool::GetReferredShape(label, part);
        const std::optional<Rgb> own = colorOf(part);
        const std::optional<Rgb> color = own ? own : inherited;
        // The product's name first; an instance name only when it has none.
        const std::string name = nameOf(part).value_or(instanceName.value_or(""));
        if (XCAFDoc_ShapeTool::IsAssembly(part)) {
            if (depth > protocol::kMaxImportAssemblyDepth)
                throw EngineError(protocol::err::kLimitExceeded, "The assemblies of the file are nested deeper than " + std::to_string(protocol::kMaxImportAssemblyDepth) +
                                                                     " levels (or one contains itself).")
                    .withLimit(LimitInfo("assemblyDepth", protocol::kMaxImportAssemblyDepth + 1.0, protocol::kMaxImportAssemblyDepth));
            ++assemblies_;
            const std::size_t component = componentFor(part, name, inside);
            NCollection_Sequence<TDF_Label> components;
            XCAFDoc_ShapeTool::GetComponents(part, components);
            for (int i = 1; i <= components.Length(); ++i) {
                const TDF_Label& instance = components.Value(i);
                TDF_Label referred;
                if (!XCAFDoc_ShapeTool::GetReferredShape(instance, referred)) continue;
                const TopLoc_Location location = placed * XCAFDoc_ShapeTool::GetLocation(instance);
                // An instance's own colour wins over its part's; a colour of the assembly is the default of everything in it.
                const std::optional<Rgb> instanceColor = colorOf(instance);
                const std::optional<Rgb> given = instanceColor ? instanceColor : color;
                if (notePlace(referred, location, nameOf(instance), given, component, depth + 1)) continue;
                visit(referred, location, nameOf(instance), given, component, depth + 1);
            }
            return;
        }
        const TopoDS_Shape shape = XCAFDoc_ShapeTool::GetShape(part);
        if (shape.IsNull()) return;
        std::unordered_map<const TopoDS_TShape*, Rgb, TShapeHash> faceColors;
        NCollection_Sequence<TDF_Label> subs;
        if (XCAFDoc_ShapeTool::GetSubShapes(part, subs))
            for (int i = 1; i <= subs.Length(); ++i) {
                const std::optional<Rgb> c = colorOf(subs.Value(i));
                if (!c) continue;
                for (TopExp_Explorer f(XCAFDoc_ShapeTool::GetShape(subs.Value(i)), TopAbs_FACE); f.More(); f.Next()) faceColors[f.Current().TShape().get()] = *c;
            }
        const std::size_t before = found_.size();
        collect(shape.Moved(placed), name, color, faceColors);
        const std::size_t made = found_.size() - before;
        if ((!inside && !own_) || made == 0) return;
        const bool bodyOfAssembly = ownFile_ && made == 1 && !own_;
        const std::size_t component = bodyOfAssembly ? *inside : componentFor(part, name, inside);
        for (std::size_t i = before; i < found_.size(); ++i) found_[i].component = component;
    }

    void add(Found body) {
        if (found_.size() >= protocol::kMaxImportBodies) tooMany();
        body.space = space_;
        found_.push_back(std::move(body));
    }

    // The solids of a shape, closed shells as solids, loose faces joined where they close; everything else is counted as skipped.
    void collect(const TopoDS_Shape& shape, const std::string& name, const std::optional<Rgb>& color,
                 const std::unordered_map<const TopoDS_TShape*, Rgb, TShapeHash>& faceColors) {
        std::vector<Found> bodies;
        const auto body = [&](const TopoDS_Shape& s) {
            Found f;
            f.shape = s;
            f.color = color;
            f.faceColors = faceColors;
            return f;
        };
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> inSolids;
        for (TopExp_Explorer s(shape, TopAbs_SOLID); s.More(); s.Next()) {
            bodies.push_back(body(s.Current()));
            TopExp::MapShapes(s.Current(), TopAbs_FACE, inSolids);
        }
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> inShells;
        for (TopExp_Explorer s(shape, TopAbs_SHELL, TopAbs_SOLID); s.More(); s.Next()) {
            const TopoDS_Shell shell = TopoDS::Shell(s.Current());
            TopExp::MapShapes(shell, TopAbs_FACE, inShells);
            if (BRep_Tool::IsClosed(shell)) {
                BRepBuilderAPI_MakeSolid make(shell);
                if (make.IsDone()) {
                    Found f = body(make.Solid());
                    f.fromShell = true;
                    bodies.push_back(std::move(f));
                    continue;
                }
            }
            ++skipped_;
        }
        // Faces of neither a solid nor a shell: joined along their shared edges; each closed shell that gives is a solid.
        std::vector<TopoDS_Shape> loose;
        for (TopExp_Explorer f(shape, TopAbs_FACE, TopAbs_SHELL); f.More(); f.Next())
            if (!inSolids.Contains(f.Current()) && !inShells.Contains(f.Current())) loose.push_back(f.Current());
        if (!loose.empty()) sew(loose, body, bodies);
        // Curves and points on their own.
        for (TopExp_Explorer e(shape, TopAbs_EDGE, TopAbs_FACE); e.More(); e.Next()) {
            ++skipped_;
            break;
        }
        for (std::size_t i = 0; i < bodies.size(); ++i) {
            bodies[i].name = bodies.size() > 1 && !name.empty() ? name + " (" + std::to_string(i + 1) + ")" : name;
            add(std::move(bodies[i]));
        }
    }

    template <class MakeBody>
    void sew(const std::vector<TopoDS_Shape>& faces, const MakeBody& body, std::vector<Found>& bodies) {
        BRepBuilderAPI_Sewing sewing(sewingTolerance_, true, true, true, false);
        for (const TopoDS_Shape& f : faces) sewing.Add(f);
        kernel::Interrupt interrupt(cancelled_);
        sewing.Perform(interrupt.range());
        interrupt.throwIfStopped("Reading the file");
        const TopoDS_Shape sewn = sewing.SewedShape();
        std::size_t used = 0;
        for (TopExp_Explorer s(sewn, TopAbs_SHELL); s.More(); s.Next()) {
            const TopoDS_Shell shell = TopoDS::Shell(s.Current());
            if (!BRep_Tool::IsClosed(shell)) continue;
            BRepBuilderAPI_MakeSolid make(shell);
            if (!make.IsDone()) continue;
            Found f = body(make.Solid());
            f.sewn = true;
            // The sewn faces are new shapes; their colours follow them through the sewing's own record.
            std::unordered_map<const TopoDS_TShape*, Rgb, TShapeHash> moved;
            for (const TopoDS_Shape& face : faces) {
                const auto c = f.faceColors.find(face.TShape().get());
                if (c == f.faceColors.end()) continue;
                const TopoDS_Shape now = sewing.Modified(face);
                for (TopExp_Explorer x(now, TopAbs_FACE); x.More(); x.Next()) moved[x.Current().TShape().get()] = c->second;
            }
            f.faceColors = std::move(moved);
            for (TopExp_Explorer x(shell, TopAbs_FACE); x.More(); x.Next()) ++used;
            bodies.push_back(std::move(f));
        }
        if (used < faces.size()) ++skipped_;
    }

    occ::handle<XCAFDoc_ShapeTool> shapes_;
    double sewingTolerance_;
    bool ownFile_;
    bool places_;
    const CancelCheck& cancelled_;
    std::map<Key, std::size_t> timesPlaced_;
    std::map<Key, std::size_t> spaceOf_;  // its place in spaces_
    std::vector<Space> spaces_;
    std::vector<Occurrence> occurrences_;
    std::vector<std::int64_t> spaceComponents_;
    std::size_t space_ = 0;           // the space that is walked, as in Found::space
    std::optional<std::size_t> own_;  // the component of the space whose part is walked next
    std::vector<Found> found_;
    ComponentTree tree_;
    NCollection_Map<TDF_Label> placedBefore_;  // the products that are a component somewhere already
    std::uint64_t visits_ = 0;
    std::int64_t assemblies_ = 0;
    std::int64_t skipped_ = 0;
};

// The shape processing of the readers (default: FixShape) off, so nothing in the file is changed.
template <class Reader>
void noProcessing(Reader& reader) {
    reader.SetShapeProcessFlags(ShapeProcess::OperationsFlags());
}

std::string statusText(IFSelect_ReturnStatus status) {
    switch (status) {
    case IFSelect_RetVoid: return "nothing to read";
    case IFSelect_RetError: return "error";
    case IFSelect_RetFail: return "failure";
    case IFSelect_RetStop: return "stopped";
    default: return "status " + std::to_string(static_cast<int>(status));
    }
}

[[noreturn]] void memoryFault(const std::string& format) {
    cadUnreadable("syntax", "The " + format + " file could not be read: the kernel's reader failed on its content. The engine starts anew after this answer.",
                  "memory fault in the kernel while reading the file");
}

[[noreturn]] void failedKernel(const std::string& format) {
    cadUnreadable("syntax", "The " + format + " file could not be read: the kernel failed while reading it.", describeCurrentException());
}

// Counts what the assemblies of a STEP file place (product by product), and what its shapes place through mapped items (representation by representation),
// before the kernel places any of it.
void checkStepReferences(const StepData_StepModel& model, const CancelCheck& cancelled) {
    ReferenceCount products, shapes;
    for (int i = 1; i <= model.NbEntities(); ++i) {
        const occ::handle<Standard_Transient>& entity = model.Value(i);
        if (const auto usage = occ::down_cast<StepRepr_NextAssemblyUsageOccurrence>(entity); !usage.IsNull()) {
            const occ::handle<Standard_Transient> holder = usage->RelatingProductDefinitionAP242().Value(), held = usage->RelatedProductDefinitionAP242().Value();
            if (!holder.IsNull() && !held.IsNull()) products.add(holder.get(), held.get());
        } else if (const auto shape = occ::down_cast<StepRepr_Representation>(entity); !shape.IsNull()) {
            for (int k = 1; k <= shape->NbItems(); ++k) {
                const auto item = occ::down_cast<StepRepr_MappedItem>(shape->ItemsValue(k));
                if (item.IsNull() || item->MappingSource().IsNull()) continue;
                const occ::handle<StepRepr_Representation> held = item->MappingSource()->MappedRepresentation();
                if (!held.IsNull()) shapes.add(shape.get(), held.get());
            }
        }
    }
    checkReferences(products, false, cancelled);
    checkReferences(shapes, true, cancelled);
}

// The same for an IGES file: subfigures that place others, and groups that hold others.
void checkIgesReferences(const IGESData_IGESModel& model, const CancelCheck& cancelled) {
    ReferenceCount shapes;
    const auto add = [&](const Standard_Transient* holder, const occ::handle<IGESData_IGESEntity>& held) {
        if (const auto placed = occ::down_cast<IGESBasic_SingularSubfigure>(held); !placed.IsNull()) {
            if (!placed->Subfigure().IsNull()) shapes.add(holder, placed->Subfigure().get());
        } else if (held->IsKind(STANDARD_TYPE(IGESBasic_Group))) {
            shapes.add(holder, held.get());
        }
    };
    for (int i = 1; i <= model.NbEntities(); ++i) {
        const occ::handle<Standard_Transient>& entity = model.Value(i);
        if (const auto figure = occ::down_cast<IGESBasic_SubfigureDef>(entity); !figure.IsNull()) {
            for (int k = 1; k <= figure->NbEntities(); ++k)
                if (const occ::handle<IGESData_IGESEntity> held = figure->AssociatedEntity(k); !held.IsNull()) add(figure.get(), held);
        } else if (const auto group = occ::down_cast<IGESBasic_Group>(entity); !group.IsNull()) {
            for (int k = 1; k <= group->NbEntities(); ++k)
                if (const occ::handle<IGESData_IGESEntity> held = group->Entity(k); !held.IsNull()) add(group.get(), held);
        }
    }
    checkReferences(shapes, true, cancelled);
}

// ownFile: set when the header names this program as the one that wrote the file.
void readStep(std::span<const std::uint8_t> bytes, const CadDocument& cad, protocol::CadReadResult& facts, double& resolution, bool& ownFile, const CancelCheck& cancelled) {
    // Loose faces of a STEP file are joined with the tolerance OCCT reads such files with by default (0.0001 mm).
    resolution = 1e-4;
    STEPCAFControl_Reader reader;
    reader.SetColorMode(true);
    reader.SetNameMode(true);
    reader.SetLayerMode(false);
    reader.SetPropsMode(false);
    reader.SetMetaMode(false);
    reader.SetProductMetaMode(false);
    reader.SetSHUOMode(false);
    reader.SetGDTMode(false);
    reader.SetMatMode(false);
    reader.SetViewMode(false);
    noProcessing(reader.ChangeReader());
    SpanBuf buffer(bytes);
    std::istream stream(&buffer);
    const IFSelect_ReturnStatus status = reader.ReadStream("import.step", stream);
    if (status != IFSelect_RetDone) cadUnreadable("syntax", "The STEP file could not be read: the reader ended with " + statusText(status) + ".");
    throwIfCancelled(cancelled, "Reading the STEP file");
    const occ::handle<StepData_StepModel> model = occ::down_cast<StepData_StepModel>(reader.Reader().Model());
    if (!model.IsNull()) {
        try {
            // The schema as the header names it, e.g. "AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }"; for display only.
            const APIHeaderSection_MakeHeader header(model);
            if (header.IsDone() && header.NbSchemaIdentifiers() > 0) {
                const occ::handle<TCollection_HAsciiString> schema = header.SchemaIdentifiersValue(1);
                if (!schema.IsNull()) {
                    std::string text = cleanName(schema->ToCString());
                    if (!text.empty()) facts.schema = text;
                }
            }
            if (header.IsDone()) {
                const occ::handle<TCollection_HAsciiString> system = header.OriginatingSystem();
                ownFile = !system.IsNull() && std::string_view(system->ToCString()) == branding::kName;
            }
        } catch (const Standard_Failure&) {
            // The schema is for display only, and a file without a readable header is read like any other program's.
        }
    }
    if (!model.IsNull()) checkStepReferences(*model, cancelled);
    // Has to stay before anything that transfers: the kernel opens the files the references name.
    if (const std::size_t others = dropStepReferences(reader.ChangeReader(), cancelled)) facts.otherFiles = static_cast<std::int64_t>(others);
    NCollection_Sequence<TCollection_AsciiString> units, angles, solids;
    try {
        reader.ChangeReader().FileUnits(units, angles, solids);
        if (units.Length() > 0 && !units.First().IsEmpty()) facts.unitFromFile = cleanName(units.First().ToCString());
    } catch (const Standard_Failure&) {
        // The unit is for display; the shapes are converted all the same.
    }
    kernel::Interrupt interrupt(cancelled);
    const bool done = reader.Transfer(cad.doc(), interrupt.range());
    interrupt.throwIfStopped("Reading the STEP file");
    // The kernel also calls a file without any shape a failure; a file whose parts are all in other files is told as such by the caller.
    if (!done && !facts.otherFiles) cadUnreadable("syntax", "The STEP file could not be translated into shapes.");
}

void readIges(std::span<const std::uint8_t> bytes, const CadDocument& cad, protocol::CadReadResult& facts, double& resolution, const CancelCheck& cancelled) {
    IGESCAFControl_Reader reader;
    reader.SetColorMode(true);
    reader.SetNameMode(true);
    reader.SetLayerMode(false);
    noProcessing(reader);
    IFSelect_ReturnStatus status = IFSelect_RetVoid;
    withIgesSource(bytes, [&](const std::string& name) { status = reader.ReadFile(name.c_str()); });
    if (status != IFSelect_RetDone) cadUnreadable("syntax", "The IGES file could not be read: the reader ended with " + statusText(status) + ".");
    throwIfCancelled(cancelled, "Reading the IGES file");
    const occ::handle<IGESData_IGESModel> model = occ::down_cast<IGESData_IGESModel>(reader.Model());
    if (!model.IsNull()) {
        checkIgesReferences(*model, cancelled);
        if (const std::size_t others = countIgesReferences(*model)) facts.otherFiles = static_cast<std::int64_t>(others);
        const IGESData_GlobalSection& gs = model->GlobalSection();
        if (!gs.UnitName().IsNull()) facts.unitFromFile = cleanName(gs.UnitName()->ToCString());
        // The file's resolution in mm: the distance below which it tells points apart, the tolerance for joining its faces.
        const double mm = gs.UnitValue() * 1000.0;  // UnitValue is in metres per file unit
        if (gs.Resolution() > 0.0 && std::isfinite(gs.Resolution()) && mm > 0.0 && std::isfinite(mm))
            resolution = std::clamp(gs.Resolution() * mm, 1e-6, 0.1);
    }
    kernel::Interrupt interrupt(cancelled);
    const bool done = reader.Transfer(cad.doc(), interrupt.range());
    interrupt.throwIfStopped("Reading the IGES file");
    if (!done) cadUnreadable("syntax", "The IGES file could not be translated into shapes.");
}

} // namespace

void cadUnreadable(const char* reason, const std::string& message, const std::string& detail) {
    throw EngineError(protocol::err::kCadUnreadable, message, detail).withReason(reason);
}

// The answer's facts of every body found: faces, colours, volume, validity; and the box of all of them.
static void describe(std::vector<Found>& found, ImportedCad& out, std::int64_t& faces, Bnd_Box& all, const CancelCheck& cancelled) {
    for (Found& f : found) {
        throwIfCancelled(cancelled, "Checking the bodies of the file");
        protocol::ImportedBody body;
        body.name = f.name;
        if (f.color) body.color = colorText(*f.color);
        NCollection_IndexedMap<TopoDS_Shape, TopTools_ShapeMapHasher> faceMap;
        TopExp::MapShapes(f.shape, TopAbs_FACE, faceMap);
        body.faces = faceMap.Extent();
        faces += body.faces;
        if (faces > static_cast<std::int64_t>(protocol::kMaxImportFaces))
            throw EngineError(protocol::err::kLimitExceeded, "The bodies of the file have more than " + std::to_string(protocol::kMaxImportFaces) + " faces together.")
                .withLimit(LimitInfo("importFaces", static_cast<double>(faces), protocol::kMaxImportFaces));
        // A body without a colour of its own whose faces all have the same one (IGES colours faces, not bodies) takes that colour.
        if (!f.color && faceMap.Extent() > 0) {
            std::optional<Rgb> common;
            bool same = true;
            for (int i = 1; i <= faceMap.Extent() && same; ++i) {
                const auto c = f.faceColors.find(faceMap(i).TShape().get());
                if (c == f.faceColors.end()) same = false;
                else if (!common) common = c->second;
                else same = *common == c->second;
            }
            if (same && common) {
                f.color = common;
                body.color = colorText(*common);
            }
        }
        std::vector<protocol::ImportedFaceColor> faceColors;
        for (int i = 1; i <= faceMap.Extent(); ++i) {
            const auto c = f.faceColors.find(faceMap(i).TShape().get());
            if (c == f.faceColors.end() || (f.color && *f.color == c->second)) continue;
            protocol::ImportedFaceColor fc;
            fc.face = i;
            fc.color = colorText(c->second);
            faceColors.push_back(std::move(fc));
        }
        if (!faceColors.empty()) body.faceColors = std::move(faceColors);
        try {
            const kernel::ShapeFacts facts = kernel::inspectShape(f.shape);
            body.valid = facts.valid;
            body.volume = std::isfinite(facts.volume) ? facts.volume : 0.0;
            BRepBndLib::Add(f.shape, all);
        } catch (const Standard_Failure&) {
            body.valid = false;
            body.volume = 0.0;
        }
        if (f.fromShell) body.fromShell = true;
        if (f.sewn) body.sewn = true;
        if (f.component) body.component = static_cast<std::int64_t>(*f.component);
        out.facts.bodies.push_back(std::move(body));
        out.bodies.push_back(f.shape);
    }
}

ImportedCad readCad(std::span<const std::uint8_t> bytes, const CancelCheck& cancelled, bool places) {
    if (bytes.size() > protocol::kMaxCadFileBytes)
        throw EngineError(protocol::err::kLimitExceeded, "The file is " + std::to_string(bytes.size()) + " bytes long; STEP and IGES files may have at most " +
                                                             std::to_string(protocol::kMaxCadFileBytes) + " bytes.")
            .withLimit(LimitInfo("cadBytes", static_cast<double>(bytes.size()), protocol::kMaxCadFileBytes));
    const FileKind kind = detectKind(bytes);
    if (kind != FileKind::Step && kind != FileKind::Iges)
        cadUnreadable("syntax", std::string("The file is no STEP or IGES file by its content") +
                                    (kind == FileKind::Unknown ? "." : std::string(" (it reads as ") + nameOf(kind) + ")."));
    const std::string format = kind == FileKind::Step ? "STEP" : "IGES";
    if (kind == FileKind::Iges) checkIgesStructure(bytes);
    else checkStepNumbers(bytes);

    ImportedCad out;
    out.facts.format = kind == FileKind::Step ? "step" : "iges";
    std::vector<Found> found;
    std::vector<std::int64_t> spaceComponents;
    try {
        const bool read = runGuarded([&] {
            CadDocument cad;
            double resolution = 1e-4;
            bool ownFile = false;
            if (kind == FileKind::Step) readStep(bytes, cad, out.facts, resolution, ownFile, cancelled);
            else readIges(bytes, cad, out.facts, resolution, cancelled);
            Walker walker(cad.doc(), resolution, ownFile, places, cancelled);
            walker.run(out.facts);
            found = std::move(walker.found());
            spaceComponents = walker.spaceComponents();
        });
        if (!read) memoryFault(format);
    } catch (const EngineError&) {
        throw;
    } catch (const Standard_Failure&) {
        failedKernel(format);
    } catch (const std::bad_alloc&) {
        cadUnreadable("syntax", "The " + format + " file could not be read: it needs more memory than the engine may take.");
    }
    if (found.empty() && out.facts.otherFiles)
        cadUnreadable("otherFiles", "The " + format + " file has no solid and no closed shell of its own; it refers to " + std::to_string(*out.facts.otherFiles) +
                                        (*out.facts.otherFiles == 1 ? " other file, which is not read." : " other files, which are not read."));
    if (found.empty())
        cadUnreadable("empty", "The " + format + " file has no solid and no closed shell" + (out.facts.skipped > 0 ? " (" + std::to_string(out.facts.skipped) + " other shapes were left out)." : "."));

    std::int64_t faces = 0;
    Bnd_Box all;
    const bool checked = runGuarded([&] { describe(found, out, faces, all, cancelled); });
    if (!checked) memoryFault(format);
    if (out.facts.occurrences)
        for (std::size_t i = 0; i < found.size(); ++i) {
            if (i == 0 || found[i].space != found[i - 1].space) out.spaces.push_back({found[i].space == 0 ? std::nullopt : std::optional(spaceComponents[found[i].space - 1]), 0});
            ++out.spaces.back().bodies;
        }
    if (!all.IsVoid()) {
        double x0, y0, z0, x1, y1, z1;
        all.Get(x0, y0, z0, x1, y1, z1);
        out.facts.bbox.min.x = x0;
        out.facts.bbox.min.y = y0;
        out.facts.bbox.min.z = z0;
        out.facts.bbox.max.x = x1;
        out.facts.bbox.max.y = y1;
        out.facts.bbox.max.z = z1;
    }
    return out;
}

} // namespace hc::exchange
