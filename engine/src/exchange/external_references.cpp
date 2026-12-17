#include "exchange/external_references.hpp"

#include "exchange/cad_import.hpp"

#include <IGESBasic_ExternalRefFile.hxx>
#include <IGESBasic_ExternalRefFileName.hxx>
#include <IGESBasic_ExternalRefLibName.hxx>
#include <IGESBasic_ExternalReferenceFile.hxx>
#include <IGESData_IGESModel.hxx>
#include <STEPConstruct_ExternRefs.hxx>
#include <STEPControl_Reader.hxx>
#include <StepAP214_AppliedDocumentReference.hxx>
#include <StepBasic_Document.hxx>
#include <StepBasic_DocumentFile.hxx>
#include <StepBasic_DocumentProductAssociation.hxx>
#include <StepBasic_ProductDefinition.hxx>
#include <StepBasic_ProductDefinitionWithAssociatedDocuments.hxx>
#include <StepData_StepModel.hxx>
#include <TCollection_HAsciiString.hxx>
#include <XSControl_WorkSession.hxx>

#include <string>
#include <unordered_set>
#include <vector>

namespace hc::exchange {

namespace {

std::string textOf(const occ::handle<TCollection_HAsciiString>& s) {
    return s.IsNull() ? std::string() : std::string(s->ToCString(), static_cast<std::size_t>(s->Length()));
}

// The other files named, each once.
class OtherFiles {
public:
    // A name nobody filled in is no reference.
    void add(const std::string& name) {
        if (!name.empty()) names_.insert(name);
    }
    std::size_t count() const { return names_.size(); }

private:
    std::unordered_set<std::string> names_;
};

// True when the kernel would still find a document of another file. Never asks STEPConstruct_ExternRefs::FileName while there is one: that
// already looks for the file on the disk or in the network.
bool kernelFindsReferences(const occ::handle<XSControl_WorkSession>& session) {
    STEPConstruct_ExternRefs list(session);
    list.LoadExternRefs();
    for (int i = 1; i <= list.NbExternRefs(); ++i) {
        const auto product = occ::down_cast<StepBasic_ProductDefinitionWithAssociatedDocuments>(list.ProdDef(i));
        if (!list.DocFile(i).IsNull() || product.IsNull() || product->NbDocIds() > 0) return true;
    }
    return false;
}

} // namespace

std::size_t dropStepReferences(STEPControl_Reader& reader, const CancelCheck& cancelled) {
    const occ::handle<StepData_StepModel> model = reader.StepModel();
    if (model.IsNull()) return 0;
    std::vector<occ::handle<StepBasic_ProductDefinitionWithAssociatedDocuments>> products;
    std::vector<occ::handle<StepAP214_AppliedDocumentReference>> references;
    std::vector<occ::handle<StepBasic_Document>> assigned;
    std::unordered_set<const Standard_Transient*> ofProducts;  // documents that are a product of their own, described by its files
    OtherFiles files;
    bool hasFiles = false;
    for (int i = 1; i <= model->NbEntities(); ++i) {
        if (i % 4096 == 0) throwIfCancelled(cancelled, "Reading the STEP file");
        const occ::handle<Standard_Transient>& entity = model->Value(i);
        if (const auto product = occ::down_cast<StepBasic_ProductDefinitionWithAssociatedDocuments>(entity); !product.IsNull()) {
            products.push_back(product);
            for (int k = 1; k <= product->NbDocIds(); ++k) assigned.push_back(product->DocIdsValue(k));
        } else if (const auto reference = occ::down_cast<StepAP214_AppliedDocumentReference>(entity); !reference.IsNull()) {
            references.push_back(reference);
            assigned.push_back(reference->AssignedDocument());
        } else if (const auto file = occ::down_cast<StepBasic_DocumentFile>(entity); !file.IsNull()) {
            hasFiles = true;
            const std::string id = textOf(file->Id());
            files.add(id.empty() ? textOf(file->Name()) : id);
        } else if (const auto link = occ::down_cast<StepBasic_DocumentProductAssociation>(entity); !link.IsNull()) {
            ofProducts.insert(link->RelatingDocument().get());
        }
    }
    for (const occ::handle<StepBasic_Document>& document : assigned) {
        if (document.IsNull() || document->IsKind(STANDARD_TYPE(StepBasic_DocumentFile))) continue;
        // The files of such a document are counted above; the document itself would be the same reference a second time.
        if (hasFiles && ofProducts.contains(document.get())) continue;
        const std::string name = textOf(document->Name());
        files.add(name.empty() ? textOf(document->Id()) : name);
    }

    const occ::handle<XSControl_WorkSession> session = reader.WS();
    if (!products.empty() || !references.empty()) {
        for (const auto& product : products) product->SetDocIds(nullptr);
        for (const auto& reference : references) {
            reference->SetAssignedDocument(nullptr);
            reference->SetItems(nullptr);
        }
        // The session worked out which entity refers to which when the file was parsed; it has to do so again, or it still knows the documents.
        session->ComputeGraph(true);
        session->InitTransferReader(4);  // as the reader itself does after parsing
    }
    if (kernelFindsReferences(session))
        cadUnreadable("syntax", "The STEP file refers to other files in a way that cannot be left out. Other files are never read, so it is not imported.");
    return files.count();
}

std::size_t countIgesReferences(const IGESData_IGESModel& model) {
    OtherFiles files;
    for (int i = 1; i <= model.NbEntities(); ++i) {
        const occ::handle<Standard_Transient>& entity = model.Value(i);
        if (const auto whole = occ::down_cast<IGESBasic_ExternalRefFile>(entity); !whole.IsNull()) files.add(textOf(whole->FileId()));
        else if (const auto part = occ::down_cast<IGESBasic_ExternalRefFileName>(entity); !part.IsNull()) files.add(textOf(part->FileId()));
        else if (const auto library = occ::down_cast<IGESBasic_ExternalRefLibName>(entity); !library.IsNull()) files.add(textOf(library->LibraryName()));
        else if (const auto list = occ::down_cast<IGESBasic_ExternalReferenceFile>(entity); !list.IsNull())
            for (int k = 1; k <= list->NbListEntries(); ++k) files.add(textOf(list->Name(k)));
    }
    return files.count();
}

} // namespace hc::exchange
