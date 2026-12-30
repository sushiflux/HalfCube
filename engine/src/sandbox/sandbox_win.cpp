// On other platforms this file only declares the rules (sandbox_policy.hpp); see the TODO(sandbox-linux) there.
#include "sandbox/sandbox_policy.hpp"
#include "sandbox/sandbox_win.hpp"

#include "generated/branding.hpp"

#ifdef _WIN32

#include <aclapi.h>
#include <sddl.h>
#include <userenv.h>

#include <algorithm>
#include <cstdio>
#include <memory>

namespace hc::sandbox {

namespace {

// What ALL RESTRICTED APPLICATION PACKAGES gets on the engine's folder: read and execute (load the exe and the DLLs).
constexpr DWORD kFolderRights = FILE_GENERIC_READ | FILE_GENERIC_EXECUTE;
constexpr BYTE kFolderInheritance = OBJECT_INHERIT_ACE | CONTAINER_INHERIT_ACE;

// The one capability of the LPAC level (see sandbox_win.hpp).
constexpr const wchar_t* kLpacCapability = L"registryRead";

// NTSTATUS exit codes of a process that died while the loader set it up.
constexpr DWORD kStatusAccessDenied = 0xC0000022;
constexpr DWORD kStatusDllNotFound = 0xC0000135;
constexpr DWORD kStatusDllInitFailed = 0xC0000142;

struct HandleCloser {
    void operator()(HANDLE h) const {
        if (h && h != INVALID_HANDLE_VALUE) CloseHandle(h);
    }
};
using UniqueHandle = std::unique_ptr<void, HandleCloser>;

struct LocalFreer {
    void operator()(void* p) const { LocalFree(p); }
};

struct SidFreer {
    void operator()(void* p) const {
        if (p) FreeSid(p);
    }
};
using UniqueSid = std::unique_ptr<void, SidFreer>;

std::wstring wide(const std::string& text) {
    if (text.empty()) return {};
    const int n = MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0);
    std::wstring out(static_cast<std::size_t>(n), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), out.data(), n);
    return out;
}

/**
 * One launcher at a time (of this Windows session) changes what all launchers share: the AppContainer profile and the folder rule.
 * Without it two first starts at once harm each other: when CreateAppContainerProfile fails because another process is creating the
 * same profile, the profile that the other one was told it has is gone again (observed, Windows 11 build 26300), and every start in
 * the AppContainer fails until somebody creates it anew. The wait is limited and a launcher that does not get the lock goes on
 * without it: the lock only spares launchers trouble, launch() below copes with a missing profile by itself.
 */
class SetupLock {
public:
    SetupLock() : mutex_(CreateMutexW(nullptr, FALSE, (L"Local\\" + wide(std::string(hc::branding::kName)) + L".Sandbox.Setup").c_str())) {
        if (!mutex_) return;
        const DWORD rc = WaitForSingleObject(mutex_.get(), 5000);
        held_ = rc == WAIT_OBJECT_0 || rc == WAIT_ABANDONED;
    }
    ~SetupLock() {
        if (held_) ReleaseMutex(mutex_.get());
    }
    SetupLock(const SetupLock&) = delete;
    SetupLock& operator=(const SetupLock&) = delete;

private:
    UniqueHandle mutex_;
    bool held_ = false;
};

/** "0xC0000135" for an exit code. */
std::string hexCode(DWORD code) {
    char text[16];
    std::snprintf(text, sizeof text, "0x%08lX", static_cast<unsigned long>(code));
    return text;
}

/** The last part of a path. The launcher's lines go into problem reports, so they never carry a whole path. */
std::string fileNameOf(const std::wstring& path) {
    const std::size_t slash = path.find_last_of(L"\\/");
    return narrow(slash == std::wstring::npos ? path : path.substr(slash + 1));
}

std::wstring folderOf(const std::wstring& path) {
    const std::size_t slash = path.find_last_of(L"\\/");
    return slash == std::wstring::npos ? std::wstring(L".") : path.substr(0, slash);
}

/** S-1-15-2-2, ALL RESTRICTED APPLICATION PACKAGES. */
UniqueSid restrictedPackagesSid() {
    SID_IDENTIFIER_AUTHORITY authority = SECURITY_APP_PACKAGE_AUTHORITY;
    PSID sid = nullptr;
    if (!AllocateAndInitializeSid(&authority, SECURITY_BUILTIN_APP_PACKAGE_RID_COUNT, SECURITY_APP_PACKAGE_BASE_RID,
                                  SECURITY_BUILTIN_PACKAGE_ANY_RESTRICTED_PACKAGE, 0, 0, 0, 0, 0, 0, &sid))
        return nullptr;
    return UniqueSid(sid);
}

/** True when the DACL of `path` holds an allow ACE for `sid` with the folder rights (inherited or not). */
bool hasReadAce(const std::wstring& path, PSID sid, bool needInheritable) {
    PACL dacl = nullptr;
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    if (GetNamedSecurityInfoW(path.c_str(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, &dacl, nullptr, &descriptor) != ERROR_SUCCESS)
        return false;
    std::unique_ptr<void, LocalFreer> hold(descriptor);
    if (!dacl) return false;
    for (DWORD i = 0; i < dacl->AceCount; ++i) {
        void* raw = nullptr;
        if (!GetAce(dacl, i, &raw)) continue;
        const auto* header = static_cast<const ACE_HEADER*>(raw);
        if (header->AceType != ACCESS_ALLOWED_ACE_TYPE) continue;
        if ((header->AceFlags & INHERIT_ONLY_ACE) != 0) continue;
        if (needInheritable && (header->AceFlags & kFolderInheritance) != kFolderInheritance) continue;
        const auto* ace = static_cast<const ACCESS_ALLOWED_ACE*>(raw);
        // GENERIC_* bits are mapped to FILE_* bits when an ACE is stored, so the specific rights are compared.
        if ((ace->Mask & kFolderRights) != kFolderRights) continue;
        if (EqualSid(const_cast<DWORD*>(&ace->SidStart), sid)) return true;
    }
    return false;
}

/** Creates the job with every limit; nullptr and the cause in `error` on failure. */
HANDLE createJob(std::uint64_t memoryLimitBytes, std::string& error) {
    UniqueHandle job(CreateJobObjectW(nullptr, nullptr));
    if (!job) {
        error = "CreateJobObject failed: " + describeError(GetLastError());
        return nullptr;
    }
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION |
                                              JOB_OBJECT_LIMIT_ACTIVE_PROCESS | JOB_OBJECT_LIMIT_PROCESS_MEMORY;
    limits.BasicLimitInformation.ActiveProcessLimit = 1;
    limits.ProcessMemoryLimit = static_cast<SIZE_T>(memoryLimitBytes);
    if (!SetInformationJobObject(job.get(), JobObjectExtendedLimitInformation, &limits, sizeof limits)) {
        error = "setting the job limits failed: " + describeError(GetLastError());
        return nullptr;
    }
    JOBOBJECT_BASIC_UI_RESTRICTIONS ui{};
    ui.UIRestrictionsClass = JOB_OBJECT_UILIMIT_DESKTOP | JOB_OBJECT_UILIMIT_DISPLAYSETTINGS | JOB_OBJECT_UILIMIT_EXITWINDOWS |
                             JOB_OBJECT_UILIMIT_GLOBALATOMS | JOB_OBJECT_UILIMIT_HANDLES | JOB_OBJECT_UILIMIT_READCLIPBOARD |
                             JOB_OBJECT_UILIMIT_SYSTEMPARAMETERS | JOB_OBJECT_UILIMIT_WRITECLIPBOARD;
    if (!SetInformationJobObject(job.get(), JobObjectBasicUIRestrictions, &ui, sizeof ui)) {
        error = "setting the job UI restrictions failed: " + describeError(GetLastError());
        return nullptr;
    }
    return job.release();
}

/** A restricted copy of the launcher's token: no privileges (but bypass traverse), low integrity. */
HANDLE lowIntegrityToken(std::string& error) {
    HANDLE ownRaw = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_DUPLICATE | TOKEN_QUERY | TOKEN_ASSIGN_PRIMARY | TOKEN_ADJUST_DEFAULT, &ownRaw)) {
        error = "OpenProcessToken failed: " + describeError(GetLastError());
        return nullptr;
    }
    UniqueHandle own(ownRaw);
    HANDLE restrictedRaw = nullptr;
    if (!CreateRestrictedToken(own.get(), DISABLE_MAX_PRIVILEGE, 0, nullptr, 0, nullptr, 0, nullptr, &restrictedRaw)) {
        error = "CreateRestrictedToken failed: " + describeError(GetLastError());
        return nullptr;
    }
    UniqueHandle restricted(restrictedRaw);
    BYTE sidBuffer[SECURITY_MAX_SID_SIZE];
    DWORD sidSize = sizeof sidBuffer;
    if (!CreateWellKnownSid(WinLowLabelSid, nullptr, sidBuffer, &sidSize)) {
        error = "CreateWellKnownSid(low label) failed: " + describeError(GetLastError());
        return nullptr;
    }
    TOKEN_MANDATORY_LABEL label{};
    label.Label.Attributes = SE_GROUP_INTEGRITY;
    label.Label.Sid = sidBuffer;
    if (!SetTokenInformation(restricted.get(), TokenIntegrityLevel, &label, sizeof label + GetLengthSid(sidBuffer))) {
        error = "setting low integrity failed: " + describeError(GetLastError());
        return nullptr;
    }
    return restricted.release();
}

/**
 * The capability SIDs of `name` (DeriveCapabilitySidsFromName, Windows 10 and later, looked up at run time because the
 * SDK's import libraries do not carry it). Empty when it fails; the caller then skips the LPAC level.
 */
class CapabilitySids {
public:
    explicit CapabilitySids(const wchar_t* name) {
        using Derive = BOOL(WINAPI*)(LPCWSTR, PSID**, DWORD*, PSID**, DWORD*);
        HMODULE kernelbase = GetModuleHandleW(L"kernelbase.dll");
        auto derive = kernelbase ? reinterpret_cast<Derive>(reinterpret_cast<void*>(GetProcAddress(kernelbase, "DeriveCapabilitySidsFromName"))) : nullptr;
        if (!derive || !derive(name, &groups_, &groupCount_, &sids_, &count_)) {
            groups_ = sids_ = nullptr;
            groupCount_ = count_ = 0;
            return;
        }
        for (DWORD i = 0; i < count_; ++i) attributes_.push_back({sids_[i], SE_GROUP_ENABLED});
    }
    ~CapabilitySids() {
        for (DWORD i = 0; i < groupCount_; ++i) LocalFree(groups_[i]);
        for (DWORD i = 0; i < count_; ++i) LocalFree(sids_[i]);
        if (groups_) LocalFree(groups_);
        if (sids_) LocalFree(sids_);
    }
    CapabilitySids(const CapabilitySids&) = delete;
    CapabilitySids& operator=(const CapabilitySids&) = delete;
    std::vector<SID_AND_ATTRIBUTES>& attributes() { return attributes_; }

private:
    PSID* groups_ = nullptr;
    DWORD groupCount_ = 0;
    PSID* sids_ = nullptr;
    DWORD count_ = 0;
    std::vector<SID_AND_ATTRIBUTES> attributes_;
};

struct Attempt {
    Level level;
    PSID containerSid = nullptr;                              // lpac and appcontainer
    std::vector<SID_AND_ATTRIBUTES>* capabilities = nullptr;  // lpac
    HANDLE token = nullptr;                                   // low-integrity
};

/** One CreateProcess with the attributes of the attempt. Returns 0 on success, else the Win32 error. */
DWORD createProcess(const Attempt& attempt, Program program, const std::wstring& exe, const StdHandles& handles, const std::vector<HANDLE>& inherit, HANDLE job,
                    PROCESS_INFORMATION& pi) {
    const bool lpac = attempt.level == Level::Lpac;
    // Handle list, job list, child process policy and mitigations on every level; the container and its opt-out on top.
    const DWORD count = 4 + (attempt.containerSid ? 1u : 0u) + (lpac ? 1u : 0u);
    SIZE_T size = 0;
    InitializeProcThreadAttributeList(nullptr, count, 0, &size);
    std::vector<unsigned char> buffer(size);
    auto* list = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(buffer.data());
    if (!InitializeProcThreadAttributeList(list, count, 0, &size)) return GetLastError();
    struct ListDeleter {
        LPPROC_THREAD_ATTRIBUTE_LIST list;
        ~ListDeleter() { DeleteProcThreadAttributeList(list); }
    } deleter{list};

    // The values must live until CreateProcess returns.
    std::vector<HANDLE> handleList = inherit;
    HANDLE jobList[1] = {job};
    DWORD childPolicy = PROCESS_CREATION_CHILD_PROCESS_RESTRICTED;
    DWORD64 mitigations = mitigationFlags(program);
    SECURITY_CAPABILITIES capabilities{};
    DWORD allPackages = PROCESS_CREATION_ALL_APPLICATION_PACKAGES_OPT_OUT;

    auto update = [&](DWORD_PTR attribute, void* value, SIZE_T bytes) {
        return UpdateProcThreadAttribute(list, 0, attribute, value, bytes, nullptr, nullptr) != FALSE;
    };
    if (!update(PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handleList.data(), handleList.size() * sizeof(HANDLE))) return GetLastError();
    if (!update(PROC_THREAD_ATTRIBUTE_JOB_LIST, jobList, sizeof jobList)) return GetLastError();
    if (!update(PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY, &childPolicy, sizeof childPolicy)) return GetLastError();
    if (!update(PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY, &mitigations, sizeof mitigations)) return GetLastError();
    if (attempt.containerSid) {
        capabilities.AppContainerSid = attempt.containerSid;
        if (attempt.capabilities && !attempt.capabilities->empty()) {
            capabilities.Capabilities = attempt.capabilities->data();
            capabilities.CapabilityCount = static_cast<DWORD>(attempt.capabilities->size());
        }
        if (!update(PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, &capabilities, sizeof capabilities)) return GetLastError();
    }
    if (lpac && !update(PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY, &allPackages, sizeof allPackages)) return GetLastError();

    STARTUPINFOEXW si{};
    si.StartupInfo.cb = sizeof si;
    si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    si.StartupInfo.hStdInput = handles.input;
    si.StartupInfo.hStdOutput = handles.output;
    si.StartupInfo.hStdError = handles.error;
    si.lpAttributeList = list;
    std::wstring commandLine = L"\"" + exe + L"\"";
    const std::wstring folder = folderOf(exe);
    // DETACHED_PROCESS: no console, so Windows starts no conhost.exe (it would count against the job's one process).
    const DWORD flags = EXTENDED_STARTUPINFO_PRESENT | DETACHED_PROCESS;
    const BOOL ok = attempt.token
                        ? CreateProcessAsUserW(attempt.token, exe.c_str(), commandLine.data(), nullptr, nullptr, TRUE, flags, nullptr,
                                               folder.c_str(), &si.StartupInfo, &pi)
                        : CreateProcessW(exe.c_str(), commandLine.data(), nullptr, nullptr, TRUE, flags, nullptr, folder.c_str(),
                                         &si.StartupInfo, &pi);
    return ok ? 0 : GetLastError();
}

/** What a failed CreateProcess says about the next step. */
enum class StartFailure {
    /** Windows refuses this level: the next weaker one may work. */
    Level,
    /**
     * The profile of the AppContainer is missing or just being created or deleted by another process. Windows answers with
     * ERROR_FILE_NOT_FOUND when it is missing, and now and then with ERROR_GEN_FAILURE while it changes (both observed).
     */
    Profile,
    /** Another process has the program file open without sharing it (while writing or checking it). No level helps, waiting does. */
    FileHeld,
    /**
     * ERROR_ACCESS_DENIED: mostly this level is refused for good, but it also comes once in a while in the moment another process takes or
     * gives back the program file (observed). So it is tried again, but only for a moment before the level counts as refused.
     */
    Denied,
    /** The program file is not there. Neither helps. */
    FileMissing
};

StartFailure whatFailed(DWORD error, bool inContainer, const std::wstring& exe) {
    if (error == ERROR_SHARING_VIOLATION) return StartFailure::FileHeld;
    if (error == ERROR_ACCESS_DENIED) return StartFailure::Denied;
    if (error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND) {
        const bool missing = GetFileAttributesW(exe.c_str()) == INVALID_FILE_ATTRIBUTES &&
                             (GetLastError() == ERROR_FILE_NOT_FOUND || GetLastError() == ERROR_PATH_NOT_FOUND);
        if (missing) return StartFailure::FileMissing;
        return inContainer && error == ERROR_FILE_NOT_FOUND ? StartFailure::Profile : StartFailure::Level;
    }
    return inContainer && error == ERROR_GEN_FAILURE ? StartFailure::Profile : StartFailure::Level;
}

/** Further tries of one start after a failure that passes, and the pause before the first of them; each pause is that much longer (1.1 s together). */
constexpr int kMoreTries = 10;
/** How many of them may follow ERROR_ACCESS_DENIED (0.1 s together). */
constexpr int kMoreTriesDenied = 3;
constexpr DWORD kPauseMs = 20;

/** Symbol of an error the launcher meets; the text of Windows is there in the language of the computer only. */
const char* errorName(DWORD code) {
    switch (code) {
    case ERROR_FILE_NOT_FOUND:
        return "ERROR_FILE_NOT_FOUND";
    case ERROR_PATH_NOT_FOUND:
        return "ERROR_PATH_NOT_FOUND";
    case ERROR_ACCESS_DENIED:
        return "ERROR_ACCESS_DENIED";
    case ERROR_INVALID_HANDLE:
        return "ERROR_INVALID_HANDLE";
    case ERROR_NOT_ENOUGH_MEMORY:
        return "ERROR_NOT_ENOUGH_MEMORY";
    case ERROR_GEN_FAILURE:
        return "ERROR_GEN_FAILURE";
    case ERROR_SHARING_VIOLATION:
        return "ERROR_SHARING_VIOLATION";
    case ERROR_NOT_SUPPORTED:
        return "ERROR_NOT_SUPPORTED";
    case ERROR_INVALID_PARAMETER:
        return "ERROR_INVALID_PARAMETER";
    case ERROR_BAD_EXE_FORMAT:
        return "ERROR_BAD_EXE_FORMAT";
    case ERROR_NOT_ENOUGH_QUOTA:
        return "ERROR_NOT_ENOUGH_QUOTA";
    case ERROR_NO_SYSTEM_RESOURCES:
        return "ERROR_NO_SYSTEM_RESOURCES";
    case ERROR_COMMITMENT_LIMIT:
        return "ERROR_COMMITMENT_LIMIT";
    case ERROR_ACCESS_DISABLED_BY_POLICY:
        return "ERROR_ACCESS_DISABLED_BY_POLICY";
    case ERROR_VIRUS_INFECTED:
        return "ERROR_VIRUS_INFECTED";
    default:
        return nullptr;
    }
}

} // namespace

std::string describeError(DWORD code) {
    wchar_t* text = nullptr;
    const DWORD n = FormatMessageW(FORMAT_MESSAGE_ALLOCATE_BUFFER | FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, code,
                                   MAKELANGID(LANG_ENGLISH, SUBLANG_DEFAULT), reinterpret_cast<wchar_t*>(&text), 0, nullptr);
    // An HRESULT is known by its hexadecimal form; one that wraps a Win32 error is named by that error.
    std::string out = (code & 0x80000000u) != 0 ? hexCode(code) : std::to_string(code);
    if (const char* name = errorName((code & 0xFFFF0000u) == 0x80070000u ? code & 0xFFFFu : code)) out += std::string(" ") + name;
    if (n > 0 && text) {
        std::wstring message(text, n);
        while (!message.empty() && (message.back() == L'\n' || message.back() == L'\r' || message.back() == L' ')) message.pop_back();
        out += " " + narrow(message);
    }
    if (text) LocalFree(text);
    return out;
}

std::string narrow(const std::wstring& text) {
    if (text.empty()) return {};
    const int n = WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0, nullptr, nullptr);
    std::string out(static_cast<std::size_t>(n), '\0');
    WideCharToMultiByte(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), out.data(), n, nullptr, nullptr);
    return out;
}

DWORD64 mitigationFlags(Program program) {
    // The picture program and its DLLs use no window functions. The engine cannot do without them: a DLL of the kernel imports USER32.
    const DWORD64 noWindows = program == Program::Render ? PROCESS_CREATION_MITIGATION_POLICY_WIN32K_SYSTEM_CALL_DISABLE_ALWAYS_ON : 0;
    return noWindows | PROCESS_CREATION_MITIGATION_POLICY_BOTTOM_UP_ASLR_ALWAYS_ON | PROCESS_CREATION_MITIGATION_POLICY_HIGH_ENTROPY_ASLR_ALWAYS_ON |
           PROCESS_CREATION_MITIGATION_POLICY_FORCE_RELOCATE_IMAGES_ALWAYS_ON | PROCESS_CREATION_MITIGATION_POLICY_STRICT_HANDLE_CHECKS_ALWAYS_ON |
           PROCESS_CREATION_MITIGATION_POLICY_EXTENSION_POINT_DISABLE_ALWAYS_ON | PROCESS_CREATION_MITIGATION_POLICY_PROHIBIT_DYNAMIC_CODE_ALWAYS_ON |
           PROCESS_CREATION_MITIGATION_POLICY_FONT_DISABLE_ALWAYS_ON | PROCESS_CREATION_MITIGATION_POLICY_IMAGE_LOAD_NO_REMOTE_ALWAYS_ON |
           PROCESS_CREATION_MITIGATION_POLICY_IMAGE_LOAD_NO_LOW_LABEL_ALWAYS_ON | PROCESS_CREATION_MITIGATION_POLICY_HEAP_TERMINATE_ALWAYS_ON;
}

std::optional<Level> weakerLevel(Level level) {
    switch (level) {
    case Level::Lpac:
        return Level::AppContainer;
    case Level::AppContainer:
        return Level::LowIntegrity;
    case Level::LowIntegrity:
        return Level::JobOnly;
    case Level::JobOnly:
        return std::nullopt;
    }
    return std::nullopt;
}

bool isLoaderFailure(DWORD exitCode) {
    return exitCode == kStatusAccessDenied || exitCode == kStatusDllNotFound || exitCode == kStatusDllInitFailed;
}

PSID containerSid(const std::string& name, std::string& error) {
    if (!validContainerName(name)) {
        error = "the AppContainer name \"" + name + "\" is not valid";
        return nullptr;
    }
    PSID sid = nullptr;
    const HRESULT hr = DeriveAppContainerSidFromAppContainerName(wide(name).c_str(), &sid);
    if (FAILED(hr) || !sid) {
        error = "DeriveAppContainerSidFromAppContainerName failed: " + describeError(static_cast<DWORD>(hr));
        return nullptr;
    }
    return sid;
}

std::string ensureProfile(const std::string& name) {
    if (!validContainerName(name)) return "the AppContainer name \"" + name + "\" is not valid";
    const SetupLock lock;
    if (profileExists(name)) return {};
    const std::wstring w = wide(name);
    // CreateAppContainerProfile fails now and then with unrelated codes (E_UNEXPECTED, ERROR_BAD_ENVIRONMENT,
    // ERROR_PATH_NOT_FOUND) while other processes create or open the same profile, also when it exists already (observed
    // with 16 launchers starting at once, Windows 11 build 26300). The lock keeps other launchers out, not other programs. What
    // counts is whether the profile is there afterwards, so a failure is checked against profileExists and tried again a few
    // times before the AppContainer levels are given up.
    HRESULT hr = S_OK;
    for (int attempt = 0; attempt < 5; ++attempt) {
        PSID sid = nullptr;
        // Display name and description show nowhere for a desktop program's container; the name is enough.
        hr = CreateAppContainerProfile(w.c_str(), w.c_str(), w.c_str(), nullptr, 0, &sid);
        if (sid) FreeSid(sid);
        if (SUCCEEDED(hr) || hr == HRESULT_FROM_WIN32(ERROR_ALREADY_EXISTS) || profileExists(name)) return {};
        Sleep(static_cast<DWORD>(10 * (attempt + 1)));
    }
    return "CreateAppContainerProfile failed: " + describeError(static_cast<DWORD>(hr));
}

std::string deleteProfile(const std::string& name) {
    if (!validContainerName(name)) return "the AppContainer name \"" + name + "\" is not valid";
    const SetupLock lock;
    const HRESULT hr = DeleteAppContainerProfile(wide(name).c_str());
    if (SUCCEEDED(hr) || hr == HRESULT_FROM_WIN32(ERROR_NOT_FOUND) || hr == HRESULT_FROM_WIN32(ERROR_FILE_NOT_FOUND)) return {};
    return "DeleteAppContainerProfile failed: " + describeError(static_cast<DWORD>(hr));
}

bool profileExists(const std::string& name) {
    std::string error;
    UniqueSid sid(containerSid(name, error));
    if (!sid) return false;
    LPWSTR sidText = nullptr;
    if (!ConvertSidToStringSidW(sid.get(), &sidText)) return false;
    wchar_t* path = nullptr;
    const HRESULT hr = GetAppContainerFolderPath(sidText, &path);
    LocalFree(sidText);
    if (path) CoTaskMemFree(path);
    return SUCCEEDED(hr);
}

bool folderAccessGranted(const std::wstring& folder) {
    UniqueSid packages = restrictedPackagesSid();
    if (!packages || !hasReadAce(folder, packages.get(), true)) return false;
    // Files copied in with their own (explicit) access rules do not inherit the folder's: every file is checked.
    WIN32_FIND_DATAW data{};
    HANDLE find = FindFirstFileW((folder + L"\\*").c_str(), &data);
    if (find == INVALID_HANDLE_VALUE) return true;
    bool all = true;
    do {
        if ((data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0) continue;
        if (!hasReadAce(folder + L"\\" + data.cFileName, packages.get(), false)) {
            all = false;
            break;
        }
    } while (FindNextFileW(find, &data));
    FindClose(find);
    return all;
}

std::string grantFolderAccess(const std::wstring& folder) {
    const SetupLock lock;
    if (folderAccessGranted(folder)) return {};
    UniqueSid packages = restrictedPackagesSid();
    if (!packages) return "building the SID of ALL RESTRICTED APPLICATION PACKAGES failed: " + describeError(GetLastError());
    PACL dacl = nullptr;
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    DWORD rc = GetNamedSecurityInfoW(folder.c_str(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, &dacl, nullptr, &descriptor);
    if (rc != ERROR_SUCCESS) return "reading the access rules of the program's folder failed: " + describeError(rc);
    std::unique_ptr<void, LocalFreer> hold(descriptor);
    PACL updated = dacl;  // the folder has the ACE already: writing the same DACL again pushes it down to files that lack it
    std::unique_ptr<void, LocalFreer> holdUpdated;
    if (!hasReadAce(folder, packages.get(), true)) {
        EXPLICIT_ACCESS_W access{};
        access.grfAccessPermissions = kFolderRights;
        access.grfAccessMode = GRANT_ACCESS;
        access.grfInheritance = SUB_CONTAINERS_AND_OBJECTS_INHERIT;
        access.Trustee.TrusteeForm = TRUSTEE_IS_SID;
        access.Trustee.TrusteeType = TRUSTEE_IS_WELL_KNOWN_GROUP;
        access.Trustee.ptstrName = static_cast<LPWSTR>(packages.get());
        rc = SetEntriesInAclW(1, &access, dacl, &updated);
        if (rc != ERROR_SUCCESS) return "building the access rule failed: " + describeError(rc);
        holdUpdated.reset(updated);
    }
    // Not PROTECTED_DACL: the folder keeps what it inherits, and the ACE flows down to the files in it.
    rc = SetNamedSecurityInfoW(const_cast<LPWSTR>(folder.c_str()), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, updated, nullptr);
    if (rc != ERROR_SUCCESS) return "granting read access to the program's folder failed: " + describeError(rc);
    // A file whose DACL was written as a whole (without the auto-inherit marks, as a tool that rewrites a file in place leaves
    // it) does not take the folder's ACEs by propagation; writing its own DACL back as unprotected makes it inherit again,
    // its explicit ACEs stay.
    WIN32_FIND_DATAW data{};
    HANDLE find = FindFirstFileW((folder + L"\\*").c_str(), &data);
    if (find != INVALID_HANDLE_VALUE) {
        do {
            if ((data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != 0) continue;
            const std::wstring file = folder + L"\\" + data.cFileName;
            if (hasReadAce(file, packages.get(), false)) continue;
            PACL fileDacl = nullptr;
            PSECURITY_DESCRIPTOR fileDescriptor = nullptr;
            if (GetNamedSecurityInfoW(file.c_str(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, nullptr, nullptr, &fileDacl, nullptr, &fileDescriptor) !=
                ERROR_SUCCESS)
                continue;
            SetNamedSecurityInfoW(const_cast<LPWSTR>(file.c_str()), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | UNPROTECTED_DACL_SECURITY_INFORMATION,
                                  nullptr, nullptr, fileDacl, nullptr);
            LocalFree(fileDescriptor);
        } while (FindNextFileW(find, &data));
        FindClose(find);
    }
    if (!folderAccessGranted(folder))
        return "the access rule on the program's folder did not reach every file (a file with protected access rules, or a file system without them)";
    return {};
}

Launched launch(const std::wstring& exe, const LaunchOptions& options, const StdHandles& handles, Level strongest, bool afterProbe) {
    Launched r;
    // Only these handles reach the engine. They are inheritable already when the launcher got them from its parent, but a
    // caller (the probe, the unit tests) may pass others.
    std::vector<HANDLE> inherit;
    for (HANDLE h : {handles.input, handles.output, handles.error}) {
        if (!h || h == INVALID_HANDLE_VALUE) {
            r.error = "a standard handle is missing";
            return r;
        }
        if (!SetHandleInformation(h, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT)) {
            r.error = "making a standard handle inheritable failed: " + describeError(GetLastError());
            return r;
        }
        if (std::find(inherit.begin(), inherit.end(), h) == inherit.end()) inherit.push_back(h);
    }

    MEMORYSTATUSEX memory{};
    memory.dwLength = sizeof memory;
    const std::uint64_t total = GlobalMemoryStatusEx(&memory) ? memory.ullTotalPhys : 0;
    r.memoryLimitBytes = options.memoryLimitBytes ? options.memoryLimitBytes : defaultMemoryLimit(total);

    std::string jobError;
    UniqueHandle job(createJob(r.memoryLimitBytes, jobError));
    if (!job) {
        r.error = jobError;
        return r;
    }

    PROCESS_INFORMATION pi{};
    auto started = [&](Level level) {
        CloseHandle(pi.hThread);
        r.ok = true;
        r.level = level;
        r.process = pi.hProcess;
        r.pid = pi.dwProcessId;
        r.job = job.release();
        return r;
    };
    auto wanted = [&](Level level) {
        return afterProbe ? level == strongest : static_cast<int>(level) >= static_cast<int>(strongest);
    };

    const std::string container = options.container.empty() ? containerName(options.installed, options.program) : options.container;
    // The start at one level: returns 0 or the error of the last try. A failure that passes is waited out at this very level, because a weaker one
    // would give away protection for something that is over in a moment. The program has not run when CreateProcess fails, so unlike a
    // start after its end this gives a taken-over engine nothing.
    std::string cause;
    StartFailure failure = StartFailure::Level;
    auto start = [&](const Attempt& attempt) {
        const std::string name(levelName(attempt.level));
        int denied = 0;
        for (int more = 0;; ++more) {
            const DWORD rc = createProcess(attempt, options.program, exe, handles, inherit, job.get(), pi);
            if (rc == 0) {
                if (more > 0) r.notes.push_back(name + " started after " + std::to_string(more) + (more == 1 ? " more try" : " more tries") + ", before that " + cause);
                return rc;
            }
            cause = std::string(attempt.token ? "CreateProcessAsUser" : "CreateProcess") + " failed: " + describeError(rc);
            failure = whatFailed(rc, attempt.containerSid != nullptr, exe);
            if (failure == StartFailure::Level || failure == StartFailure::FileMissing) return rc;
            if (more >= kMoreTries || (failure == StartFailure::Denied && ++denied > kMoreTriesDenied)) return rc;
            Sleep(kPauseMs * static_cast<DWORD>(more + 1));
            if (failure == StartFailure::Profile) {
                const std::string problem = ensureProfile(container);
                if (!problem.empty()) cause += "; " + problem;
            }
        }
    };
    // True when the last failure has nothing to do with the level: then no weaker one is tried.
    auto notTheLevel = [&] { return failure == StartFailure::FileHeld || failure == StartFailure::FileMissing; };
    auto giveUp = [&](Level level) {
        r.error = "the program could not be started (" + fileNameOf(exe) + ") at level " + std::string(levelName(level)) + ": " +
                  (failure == StartFailure::FileMissing ? "the program file is missing" : cause);
        return r;
    };

    // The two AppContainer levels share the profile, the SID and the folder rule. After the probe they are in place already:
    // the real start only derives the SID (a pure computation), so it does not meet the profile API's failures under load. A
    // profile that was deleted in between (an uninstall, a test run) is created again by start().
    if (options.appContainer && (wanted(Level::Lpac) || wanted(Level::AppContainer))) {
        std::string error = afterProbe ? std::string() : ensureProfile(container);
        UniqueSid sid;
        if (error.empty()) sid.reset(containerSid(container, error));
        if (sid && !afterProbe) error = grantFolderAccess(folderOf(exe));
        if (sid && error.empty()) {
            if (wanted(Level::Lpac)) {
                CapabilitySids capabilities(kLpacCapability);
                if (capabilities.attributes().empty()) {
                    cause = "the capability registryRead could not be derived";
                    r.notes.push_back("lpac not used: " + cause);
                } else {
                    if (start({Level::Lpac, sid.get(), &capabilities.attributes(), nullptr}) == 0) return started(Level::Lpac);
                    if (notTheLevel()) return giveUp(Level::Lpac);
                    r.notes.push_back("lpac not used: " + cause);
                }
            }
            if (wanted(Level::AppContainer)) {
                if (start({Level::AppContainer, sid.get(), nullptr, nullptr}) == 0) return started(Level::AppContainer);
                if (notTheLevel()) return giveUp(Level::AppContainer);
                r.notes.push_back("appcontainer not used: " + cause);
            }
        } else {
            cause = error;
            r.notes.push_back("lpac and appcontainer not used: " + cause);
        }
    } else if (!options.appContainer && !afterProbe) {
        r.notes.push_back("lpac and appcontainer not used: turned off by --no-appcontainer");
    }

    if (wanted(Level::LowIntegrity)) {
        std::string error;
        UniqueHandle token(lowIntegrityToken(error));
        if (token) {
            if (start({Level::LowIntegrity, nullptr, nullptr, token.get()}) == 0) return started(Level::LowIntegrity);
            if (notTheLevel()) return giveUp(Level::LowIntegrity);
        } else {
            cause = error;
        }
        r.notes.push_back("low-integrity not used: " + cause);
    }

    // Last resort: the job alone, still with the child process policy and the mitigations. There is deliberately no
    // attempt without them: a Windows that refuses the mitigation list is older than the supported Windows 10.
    if (wanted(Level::JobOnly)) {
        if (start({Level::JobOnly, nullptr, nullptr, nullptr}) == 0) return started(Level::JobOnly);
        if (notTheLevel()) return giveUp(Level::JobOnly);
        r.notes.push_back("job-only not used: " + cause);
    }
    r.error = "the program could not be started (" + fileNameOf(exe) + ") at level " + std::string(levelName(strongest)) +
              (afterProbe ? ": " : " or weaker: ") + cause;
    return r;
}

Probed probe(const std::wstring& exe, const LaunchOptions& options) {
    Probed r;
    LARGE_INTEGER frequency{}, begin{}, now{};
    QueryPerformanceFrequency(&frequency);
    QueryPerformanceCounter(&begin);
    auto elapsed = [&] {
        QueryPerformanceCounter(&now);
        return static_cast<double>(now.QuadPart - begin.QuadPart) * 1000.0 / static_cast<double>(frequency.QuadPart);
    };

    // NUL for all three: the probe reads the end of its input at once and its output goes nowhere. Opened inheritable here;
    // launch() lets exactly these handles through.
    SECURITY_ATTRIBUTES inheritable{sizeof inheritable, nullptr, TRUE};
    UniqueHandle nulIn(CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &inheritable, OPEN_EXISTING, 0, nullptr));
    UniqueHandle nulOut(CreateFileW(L"NUL", GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, &inheritable, OPEN_EXISTING, 0, nullptr));
    if (!nulIn || nulIn.get() == INVALID_HANDLE_VALUE || !nulOut || nulOut.get() == INVALID_HANDLE_VALUE) {
        r.error = "opening NUL for the probe start failed: " + describeError(GetLastError());
        return r;
    }
    const StdHandles nul{nulIn.get(), nulOut.get(), nulOut.get()};

    Level strongest = options.appContainer ? Level::Lpac : Level::LowIntegrity;
    for (;;) {
        Launched l = launch(exe, options, nul, strongest);
        for (std::string& note : l.notes) r.notes.push_back(std::move(note));
        if (!l.ok) {
            r.error = l.error;
            r.milliseconds = elapsed();
            return r;
        }
        UniqueHandle process(l.process);
        UniqueHandle job(l.job);  // closing it ends a probe that is still running
        const std::string name(levelName(l.level));
        // One limit for all levels, so the probe and the real start together stay within the time the desktop waits.
        const double left = std::max(0.0, kProbeTimeoutMs - elapsed());
        if (WaitForSingleObject(process.get(), static_cast<DWORD>(left)) == WAIT_TIMEOUT) {
            r.notes.push_back("the probe start at level " + name + " was still running when the " + std::to_string(kProbeTimeoutMs) +
                              " ms for probing were over; level " + name + " is used without knowing whether the engine loads there");
            r.ok = true;
            r.level = l.level;
            break;
        }
        DWORD code = 0;
        GetExitCodeProcess(process.get(), &code);
        if (isLoaderFailure(code)) {
            const std::optional<Level> weaker = weakerLevel(l.level);
            if (!weaker) {
                r.error = "the engine ended while Windows loaded it at every level (last at " + name + " with " + hexCode(code) + ")";
                r.milliseconds = elapsed();
                return r;
            }
            r.notes.push_back("the probe start ended while Windows loaded the engine at level " + name + " (" + hexCode(code) +
                              "); probing level " + std::string(levelName(*weaker)));
            strongest = *weaker;
            continue;
        }
        // Any other end means Windows loaded the engine at this level. A crash that has nothing to do with loading is no
        // reason to weaken the sandbox; the real start meets the same crash and the desktop reports it.
        if (code != 0)
            r.notes.push_back("the probe start at level " + name + " ended with " + hexCode(code) + " after loading; level " + name + " is used");
        r.ok = true;
        r.level = l.level;
        break;
    }
    r.milliseconds = elapsed();
    return r;
}

} // namespace hc::sandbox

#endif
