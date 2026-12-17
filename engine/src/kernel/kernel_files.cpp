#include "kernel/kernel_files.hpp"

#include <Message_MsgFile.hxx>
#include <TCollection_AsciiString.hxx>
#include <TCollection_ExtendedString.hxx>

#include <string>
#include <string_view>
#include <vector>

#ifdef _WIN32
#include <cstdlib>
#include <cwctype>
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#else
#include <cstdlib>
extern char** environ;
#endif

namespace hc::kernel {

namespace {

// The variables of OCCT: CSF_... and the root of an installation, below which it looks for its resources.
template <class Char>
bool ofKernel(std::basic_string_view<Char> name) {
    const auto is = [&](std::string_view text) {
        if (name.size() < text.size()) return false;
        for (std::size_t i = 0; i < text.size(); ++i) {
#ifdef _WIN32
            // Windows does not tell names apart by their case.
            if (std::towupper(name[i]) != static_cast<wchar_t>(text[i])) return false;
#else
            if (name[i] != text[i]) return false;
#endif
        }
        return true;
    };
    return is("CSF_") || (name.size() == 7 && is("CASROOT"));
}

void removeVariables() {
#ifdef _WIN32
    std::vector<std::wstring> names;
    if (wchar_t* all = GetEnvironmentStringsW()) {
        for (const wchar_t* at = all; *at; at += std::wcslen(at) + 1) {
            const std::wstring_view entry(at);
            const std::size_t end = entry.find(L'=', 1);  // the entries of the drives' folders start with '='
            if (end != std::wstring_view::npos && ofKernel(entry.substr(0, end))) names.emplace_back(entry.substr(0, end));
        }
        FreeEnvironmentStringsW(all);
    }
    for (const std::wstring& name : names) {
        _wputenv_s(name.c_str(), L"");  // the copy of the C runtime
        SetEnvironmentVariableW(name.c_str(), nullptr);
    }
#else
    std::vector<std::string> names;
    for (char** at = environ; at && *at; ++at) {
        const std::string_view entry(*at);
        const std::size_t end = entry.find('=');
        if (end != std::string_view::npos && ofKernel(entry.substr(0, end))) names.emplace_back(entry.substr(0, end));
    }
    for (const std::string& name : names) unsetenv(name.c_str());
#endif
}

} // namespace

void keepKernelFromFiles() {
    removeVariables();
    // The kernel loads its texts when the first one of a set is missing (Interface_Static::Standards, ShapeExtend::Init). They are only its
    // own protocol lines, which this program shows nowhere.
    for (const TCollection_AsciiString first : {"XSTEP_1", "ShapeFix.FixSmallSolid.MSG0"})
        if (!Message_MsgFile::HasMsg(first)) Message_MsgFile::AddMsg(first, TCollection_ExtendedString(first));
}

} // namespace hc::kernel
