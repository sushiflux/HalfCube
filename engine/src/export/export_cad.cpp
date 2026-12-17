// STEP (ISO 10303, AP242) and IGES (5.3) of export.bodies through OCCT's XCAF writers: one XCAF document per file, one labelled shape per
// body with its name and its surface colour, in STEP the bodies of a component under an assembly of that name, inside the assembly of the
// component it lies in. Both writers write into a
// stream; the engine opens no file.
//
// The file headers name no person: OCCT's IGES writer puts the login name of the operating system into the author field of its global
// section (IGESData.cxx: write.iges.header.author from OSD_Process::UserName), and its STEP header holds "Author" / "Open CASCADE". Both are
// replaced here before the file is written, so an exported file says which program made it and nothing about who or on which computer.
//
// The IGES global section is written in full here, before the transfer: OCCT fills it from a template model and its static parameters, and
// in one process only the first writer got a complete one; every later writer started from an empty section with the unit flag 0, so the
// unit value was 0 and every coordinate came out as INF. The engine writes many files in one run, so nothing is left to that template.
#include "export/export.hpp"

#include "generated/branding.hpp"
#include "kernel/interrupt.hpp"

#include <APIHeaderSection_MakeHeader.hxx>
#include <DESTEP_Parameters.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <IGESCAFControl_Writer.hxx>
#include <IGESData_GlobalSection.hxx>
#include <IGESData_IGESModel.hxx>
#include <NCollection_HArray1.hxx>
#include <Quantity_Color.hxx>
#include <STEPCAFControl_Writer.hxx>
#include <STEPControl_Writer.hxx>
#include <Standard_Failure.hxx>
#include <StepData_StepModel.hxx>
#include <TCollection_AsciiString.hxx>
#include <TCollection_ExtendedString.hxx>
#include <TCollection_HAsciiString.hxx>
#include <TDF_Label.hxx>
#include <TDataStd_Name.hxx>
#include <TDocStd_Document.hxx>
#include <TopLoc_Location.hxx>
#include <XCAFApp_Application.hxx>
#include <XCAFDoc_ColorTool.hxx>
#include <XCAFDoc_ColorType.hxx>
#include <XCAFDoc_DocumentTool.hxx>
#include <XCAFDoc_ShapeTool.hxx>
#include <XSControl_WorkSession.hxx>

#include <map>
#include <sstream>
#include <utility>

namespace hc::exporting {

namespace {

// The XCAF document of one export, closed again when it goes out of scope.
class CadDocument {
public:
    CadDocument() {
        app_ = XCAFApp_Application::GetApplication();
        app_->NewDocument(TCollection_ExtendedString("MDTV-XCAF"), doc_);
        // The model is in millimetres; both writers write this unit.
        XCAFDoc_DocumentTool::SetLengthUnit(doc_, 1.0, UnitsMethods_LengthUnit_Millimeter);
    }
    ~CadDocument() {
        try {
            if (!doc_.IsNull() && app_->CanClose(doc_) == CDM_CCS_OK) app_->Close(doc_);
        } catch (...) {
            // Closing frees memory only; the answer is already made.
        }
    }
    CadDocument(const CadDocument&) = delete;
    CadDocument& operator=(const CadDocument&) = delete;

    const occ::handle<TDocStd_Document>& doc() const { return doc_; }

    // Puts the bodies into the document. assemblies: the bodies of a component under an assembly of its name (STEP), with a tree one inside the other.
    void add(const std::vector<CadBody>& bodies, bool assemblies, const ExportTree& tree = {}) {
        const occ::handle<XCAFDoc_ShapeTool> shapes = XCAFDoc_DocumentTool::ShapeTool(doc_->Main());
        const occ::handle<XCAFDoc_ColorTool> colors = XCAFDoc_DocumentTool::ColorTool(doc_->Main());
        // One assembly per component: by its id when the body has one, otherwise by its name. A prefix keeps an id and a name that happen to
        // read the same apart.
        std::map<std::string, TDF_Label> components;
        const bool nested = assemblies && !tree.nodes.empty();
        std::vector<std::vector<std::pair<TDF_Label, std::string>>> inNode(nested ? tree.nodes.size() : 0);  // the bodies of each component
        for (const CadBody& b : bodies) {
            const TDF_Label part = shapes->AddShape(*b.shape, false);
            TDataStd_Name::Set(part, TCollection_ExtendedString(b.name.c_str(), true));
            if (b.color) {
                const Quantity_Color c((*b.color)[0] / 255.0, (*b.color)[1] / 255.0, (*b.color)[2] / 255.0, Quantity_TOC_sRGB);
                colors->SetColor(part, c, XCAFDoc_ColorSurf);
            }
            if (nested) {
                if (b.node) inNode[*b.node].emplace_back(part, b.name);
                continue;
            }
            if (!assemblies || !b.component) continue;
            const std::string key = b.componentId ? "id:" + *b.componentId : "name:" + *b.component;
            auto it = components.find(key);
            if (it == components.end()) {
                const TDF_Label assembly = shapes->NewShape();
                TDataStd_Name::Set(assembly, TCollection_ExtendedString(b.component->c_str(), true));
                it = components.emplace(key, assembly).first;
            }
            const TDF_Label instance = shapes->AddComponent(it->second, part, TopLoc_Location());
            TDataStd_Name::Set(instance, TCollection_ExtendedString(b.name.c_str(), true));
        }
        if (nested) addNested(*shapes, tree, bodies, inNode);
        shapes->UpdateAssemblies();
    }

private:
    // One assembly per component that holds anything. An assembly is complete before it is placed in the next one, so the shape XCAF keeps for that one is
    // complete as well; the list is in document order, its components after the ones they lie in, so it is gone through from the end.
    static void addNested(XCAFDoc_ShapeTool& shapes, const ExportTree& tree, const std::vector<CadBody>& bodies,
                          const std::vector<std::vector<std::pair<TDF_Label, std::string>>>& inNode) {
        const auto place = [&](const TDF_Label& into, const TDF_Label& what, const std::string& name) {
            const TDF_Label instance = shapes.AddComponent(into, what, TopLoc_Location());
            TDataStd_Name::Set(instance, TCollection_ExtendedString(name.c_str(), true));
        };
        std::vector<std::optional<std::size_t>> nodes;
        for (const CadBody& b : bodies) nodes.push_back(b.node);
        const std::vector<bool> used = tree.used(nodes);
        std::vector<std::vector<std::size_t>> children(tree.nodes.size());
        for (std::size_t i = 0; i < tree.nodes.size(); ++i)
            if (used[i] && tree.nodes[i].parent) children[*tree.nodes[i].parent].push_back(i);
        std::vector<TDF_Label> labels(tree.nodes.size());
        for (std::size_t i = tree.nodes.size(); i-- > 0;) {
            if (!used[i]) continue;
            labels[i] = shapes.NewShape();
            TDataStd_Name::Set(labels[i], TCollection_ExtendedString(tree.nodes[i].name.c_str(), true));
            for (const auto& [part, name] : inNode[i]) place(labels[i], part, name);
            for (const std::size_t child : children[i]) place(labels[i], labels[child], tree.nodes[child].name);
        }
    }

    occ::handle<XCAFApp_Application> app_;
    occ::handle<TDocStd_Document> doc_;
};

std::vector<std::uint8_t> bytesOf(const std::ostringstream& stream) {
    const std::string s = stream.str();
    return std::vector<std::uint8_t>(s.begin(), s.end());
}

occ::handle<NCollection_HArray1<occ::handle<TCollection_HAsciiString>>> oneText(const char* text) {
    occ::handle<NCollection_HArray1<occ::handle<TCollection_HAsciiString>>> a = new NCollection_HArray1<occ::handle<TCollection_HAsciiString>>(1, 1);
    a->SetValue(1, new TCollection_HAsciiString(text));
    return a;
}

[[noreturn]] void failed(const std::string& format, const std::string& what, const std::string& detail = {}) {
    throw EngineError(protocol::err::kExportFailed, "The " + format + " file could not be written: " + what, detail);
}

} // namespace

std::vector<std::uint8_t> writeStep(const std::vector<CadBody>& bodies, const std::optional<std::string>& title, const CancelCheck& cancelled,
                                    const ExportTree& tree) {
    const std::string what = "The STEP export";
    try {
        CadDocument cad;
        cad.add(bodies, true, tree);
        throwIfCancelled(cancelled, what);
        DESTEP_Parameters params;
        params.WriteSchema = DESTEP_Parameters::WriteMode_StepSchema_AP242DIS;
        params.WriteUnit = UnitsMethods_LengthUnit_Millimeter;
        params.WriteColor = true;
        params.WriteName = true;
        STEPCAFControl_Writer writer;
        kernel::Interrupt interrupt(cancelled);
        if (!writer.Transfer(cad.doc(), params, STEPControl_AsIs, nullptr, interrupt.range())) {
            interrupt.throwIfStopped(what);
            failed("STEP", "the writer refused the shapes.");
        }
        interrupt.throwIfStopped(what);
        // The header: the program, no person and no organisation (see the top of this file).
        APIHeaderSection_MakeHeader header(writer.ChangeWriter().Model());
        header.SetName(new TCollection_HAsciiString(title ? title->c_str() : ""));
        header.SetAuthor(oneText(""));
        header.SetOrganization(oneText(""));
        header.SetOriginatingSystem(new TCollection_HAsciiString(std::string(branding::kName).c_str()));
        header.SetAuthorisation(new TCollection_HAsciiString(""));
        std::ostringstream stream;
        const IFSelect_ReturnStatus status = writer.WriteStream(stream);
        if (status != IFSelect_RetDone) failed("STEP", "the writer ended with status " + std::to_string(static_cast<int>(status)) + ".");
        std::vector<std::uint8_t> bytes = bytesOf(stream);
        if (bytes.empty()) failed("STEP", "the writer wrote nothing.");
        checkExportSize(bytes.size(), "STEP");
        return bytes;
    } catch (const Standard_Failure& e) {
        failed("STEP", "the kernel failed while writing.", std::string(e.ExceptionType()) + ": " + (e.what() && *e.what() ? e.what() : "(no message)"));
    }
}

namespace {

/**
 * The global section of an exported IGES file, on top of what the model holds (the integer and real sizes of the platform, the extent the
 * transfer found): the program as sender and system, millimetres (unit flag 2), IGES 5.3, the date of the export, no author, no company and
 * no file name.
 */
IGESData_GlobalSection igesHeader(IGESData_GlobalSection gs) {
    const auto text = [](const char* value) { return occ::handle<TCollection_HAsciiString>(new TCollection_HAsciiString(value)); };
    const std::string program(branding::kName);
    const occ::handle<TCollection_HAsciiString> date = IGESData_GlobalSection::NewDateString(0, 0, 0, 0, 0, 0, -1);
    gs.SetSeparator(',');
    gs.SetEndMark(';');
    gs.SetSendName(text(program.c_str()));
    gs.SetFileName(text(""));
    gs.SetSystemId(text(program.c_str()));
    gs.SetInterfaceVersion(text(program.c_str()));
    gs.SetReceiveName(text(""));
    gs.SetScale(1.0);
    gs.SetUnitFlag(2);
    gs.SetUnitName(text("MM"));
    gs.SetLineWeightGrad(1);
    gs.SetMaxLineWeight(0.01);
    gs.SetDate(date);
    gs.SetLastChangeDate(date);
    // The smallest distance the file tells apart, in its unit: the confusion tolerance of the kernel would be 1e-7 mm; 1e-4 mm is what OCCT
    // writes by default and what readers expect.
    gs.SetResolution(0.0001);
    gs.SetAuthorName(text(""));
    gs.SetCompanyName(text(""));
    gs.SetIGESVersion(11);
    gs.SetDraftingStandard(0);
    gs.SetApplicationProtocol(text(""));
    return gs;
}

} // namespace

std::vector<std::uint8_t> writeIges(const std::vector<CadBody>& bodies, const CancelCheck& cancelled) {
    const std::string what = "The IGES export";
    try {
        CadDocument cad;
        cad.add(bodies, false);
        throwIfCancelled(cancelled, what);
        IGESCAFControl_Writer writer(new XSControl_WorkSession, "MM");
        writer.Model()->SetGlobalSection(igesHeader(writer.Model()->GlobalSection()));
        writer.SetColorMode(true);
        writer.SetNameMode(true);
        kernel::Interrupt interrupt(cancelled);
        if (!writer.Transfer(cad.doc(), interrupt.range())) {
            interrupt.throwIfStopped(what);
            failed("IGES", "the writer refused the shapes.");
        }
        interrupt.throwIfStopped(what);
        // The transfer adds the extent of the shapes (MaxCoord) to the section; the names are set again in case it took them from elsewhere.
        writer.Model()->SetGlobalSection(igesHeader(writer.Model()->GlobalSection()));
        std::ostringstream stream;
        if (!writer.Write(stream)) failed("IGES", "the writer reported a failure.");
        std::vector<std::uint8_t> bytes = bytesOf(stream);
        if (bytes.empty()) failed("IGES", "the writer wrote nothing.");
        checkExportSize(bytes.size(), "IGES");
        return bytes;
    } catch (const Standard_Failure& e) {
        failed("IGES", "the kernel failed while writing.", std::string(e.ExceptionType()) + ": " + (e.what() && *e.what() ? e.what() : "(no message)"));
    }
}

} // namespace hc::exporting
