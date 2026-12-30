// Windows mechanics of the engine sandbox (see sandbox_policy.hpp for why and the levels). Used by the launcher
// (platform/sandbox_main.cpp, which compiles it in itself with the static runtime, see engine/CMakeLists.txt) and the unit
// tests; it needs no OCCT, so the launcher stays a small program.
//
// What launch() sets up, in this order:
//   1. A job object: kill-on-close (the engine dies with the launcher, also when the launcher is killed), one active
//      process (no child processes), a commit limit for the process, no error dialog on a crash, and every UI restriction
//      (desktop switching, display settings, logoff, global atoms, foreign USER handles, clipboard, system parameters).
//   2. The token, strongest level first:
//      lpac: the AppContainer of containerName(options.installed, options.program) (its profile is created once per user:
//        CreateAppContainerProfile; the installed program's uninstall hook removes its own with --delete-profile --installed),
//        opted out of ALL APPLICATION PACKAGES (a "less privileged AppContainer") with the one capability registryRead. Without that capability Windows refuses to load a
//        DLL that carries an embedded manifest (every OCCT DLL does) inside an LPAC; registryRead only opens registry keys
//        that name this capability, no user data.
//      appcontainer: the same AppContainer without the opt-out and without capabilities.
//      low-integrity: CreateRestrictedToken(DISABLE_MAX_PRIVILEGE) at low integrity (S-1-16-4096).
//      job-only: the launcher's own token (still with the job and the mitigations; there is no attempt without them).
//      For the AppContainer levels the engine's folder gets one inheritable ACE: ALL RESTRICTED APPLICATION PACKAGES
//      (S-1-15-2-2) may read and execute, the rule Windows itself puts on System32 and Program Files. Nothing else of the user
//      is readable to the engine. (A specific ACE for the container alone is not enough: on Windows 11 build 26300 a folder
//      whose DACL names a package SID but not one of the two package groups is unreadable for a low-integrity process, which
//      would break the low-integrity fallback; observed, the reason is not documented.)
//      The folder rule does not name the container, so it serves both profiles (installed and development) alike.
//   3. Process attributes for every level: only the three std handles are inherited (handle list), the process is created
//      inside the job (job list), may not create child processes (child process policy), and gets the mitigations of
//      mitigationFlags() (no extension points, no remote or low-label images, no non-system fonts, no dynamic code, strict
//      handle checks, heap termination, forced ASLR; the picture program also no system calls of the window system). DETACHED_PROCESS: no console (and so no conhost.exe in the job).
#pragma once

#ifdef _WIN32

#include "sandbox/sandbox_policy.hpp"

#include <string>
#include <vector>

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

namespace hc::sandbox {

struct StdHandles {
    HANDLE input = nullptr;
    HANDLE output = nullptr;
    HANDLE error = nullptr;
};

struct Launched {
    bool ok = false;
    Level level = Level::JobOnly;
    /** Process and job handles; the caller closes them (closing the job kills the process). */
    HANDLE process = nullptr;
    HANDLE job = nullptr;
    DWORD pid = 0;
    std::uint64_t memoryLimitBytes = 0;
    /** One line per level that was tried and failed (why), for stderr. */
    std::vector<std::string> notes;
    /** Set when ok is false: the cause. */
    std::string error;
};

/**
 * Starts `exe` (an absolute path; its folder becomes the working folder) sandboxed with the given std handles, trying the
 * levels from `strongest` down when CreateProcess refuses one (the engine has not run then). `afterProbe`: the real start
 * after probe() runs at exactly `strongest` or not at all, and does not set up the AppContainer profile and the folder rule
 * again (the probe just did). The handles must be valid; they are made inheritable. Never throws.
 *
 * Failures of CreateProcess that pass by themselves are waited out at the same level for about a second: the AppContainer
 * profile is missing (another process deleted it; it is created again), and another process has the program file open without
 * sharing it. A program file that is held for longer or is missing ends the launch: no weaker level is tried for it.
 */
Launched launch(const std::wstring& exe, const LaunchOptions& options, const StdHandles& handles, Level strongest = Level::Lpac,
                bool afterProbe = false);

/** What the probe start found. */
struct Probed {
    bool ok = false;
    /** The strongest level at which the engine loaded. */
    Level level = Level::JobOnly;
    /** One line per level that was tried and could not be used (why), for stderr. */
    std::vector<std::string> notes;
    /** Set when ok is false: the cause. */
    std::string error;
    /** Wall time of all probe starts together (ms). */
    double milliseconds = 0;
};

/**
 * Finds the level for the real start: starts `exe` with stdin, stdout and stderr on NUL, strongest level first, and waits
 * for it to end (it ends with 0 at the end of its input). A probe that dies while Windows loads it (isLoaderFailure) moves
 * on to the next weaker level; any other end means the engine loaded at that level. When kProbeTimeoutMs is over (for all
 * levels together) the probe is ended and its level is used, although nobody knows then whether the engine loads there.
 * The probe never sees the launcher's real handles, so nothing a foreign file can make the engine do reaches this decision.
 */
Probed probe(const std::wstring& exe, const LaunchOptions& options);

/** The next weaker level, or nothing after job-only. */
std::optional<Level> weakerLevel(Level level);

/**
 * True for exit codes of a process that died while Windows loaded it (a DLL not found, refused or failing to initialise).
 * Only the probe start acts on it; for the real start it is a crash like any other.
 */
bool isLoaderFailure(DWORD exitCode);

/**
 * Creates the AppContainer profile `name` when it does not exist (one launcher at a time, and tried a few times: the profile API
 * fails now and then while other processes use the same profile). Returns an empty string on success, else the cause.
 */
std::string ensureProfile(const std::string& name);

/** Deletes the AppContainer profile `name` (no error when there is none). Returns an empty string on success, else the cause. */
std::string deleteProfile(const std::string& name);

/** True when the AppContainer profile `name` exists for the current user. */
bool profileExists(const std::string& name);

/**
 * Makes sure ALL RESTRICTED APPLICATION PACKAGES may read and execute `folder` and every file directly in it (one inheritable
 * ACE on the folder, added only when the folder or a file lacks it). Returns an empty string on success, else the cause.
 */
std::string grantFolderAccess(const std::wstring& folder);

/** True when `folder` and every file directly in it carry the ACE grantFolderAccess adds. */
bool folderAccessGranted(const std::wstring& folder);

/** The AppContainer SID of `name` (FreeSid it), or nullptr with the cause in `error`. */
PSID containerSid(const std::string& name, std::string& error);

/**
 * Mitigation flags of a sandboxed program (PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY, first DWORD64). The picture program gets one more than the engine: no
 * system calls of the window system, so it can neither copy the screen nor listen to the keyboard. No DLL it loads may import USER32 or GDI32.
 */
DWORD64 mitigationFlags(Program program);

/** A Win32 error code or HRESULT in words: "<number> <symbol>", with the English text of Windows behind it where the computer has it. */
std::string describeError(DWORD code);

/** UTF-8 of a wide string. */
std::string narrow(const std::wstring& text);

} // namespace hc::sandbox

#endif
