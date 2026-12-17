// References of a STEP or IGES file to other files. Nothing of them is ever followed: the engine reads the bytes it was given and no
// file beside them, so a reference is counted for the report and taken away from the kernel.
#pragma once

#include "core/errors.hpp"

#include <cstddef>

class IGESData_IGESModel;
class STEPControl_Reader;

namespace hc::exchange {

// How many other files the STEP file in `reader` refers to (each once, however often it is named); afterwards the kernel knows none of
// them. To be called after the file was parsed and before anything of it is transferred.
//
// STEPCAFControl_Reader::Transfer opens the files a STEP file refers to by itself, by the path the file names, network paths included, and
// has no switch for it. It finds them only through STEPConstruct_ExternRefs, which builds its list from two kinds of entities:
// PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS and APPLIED_DOCUMENT_REFERENCE. Every other way to name a file (DOCUMENT_FILE,
// APPLIED_EXTERNAL_IDENTIFICATION_ASSIGNMENT, EXTERNAL_SOURCE, the document of another product) is only followed from one of these two. So
// the documents are taken out of these two, and then the kernel's own list is asked: when it still leads to a document, the file is
// refused (cad_unreadable) instead of transferred.
std::size_t dropStepReferences(STEPControl_Reader& reader, const CancelCheck& cancelled);

// How many other files an IGES file refers to. Only counted: the kernel's IGES reader opens nothing but the file it is given.
std::size_t countIgesReferences(const IGESData_IGESModel& model);

} // namespace hc::exchange
