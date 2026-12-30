// The rules of the engine sandbox that do not depend on the operating system: command-line arguments of the launcher, the
// memory limit, the names of the levels and the launcher's own exit codes. Pure functions, so the unit tests check them on
// every platform; the Windows mechanics are in sandbox_win.hpp.
//
// WHY A SANDBOX: the engine reads foreign files (project files, meshes and, later, STEP, IGES and 3MF through OCCT) and
// parsers of foreign files are where memory-safety bugs live. The engine needs nothing but its stdin, stdout and stderr
// pipes and the DLLs next to it: it never opens a path itself (the Electron main process reads and writes every file and
// passes the bytes in frames), and it keeps the kernel from doing so: the other files a STEP file names are never followed
// (exchange/external_references.hpp), the kernel's own message and resource files are not looked for (kernel/kernel_files.hpp).
// Only its IGES reader opens a name: a private pipe of the engine with the bytes it was given (exchange/iges_source.cpp).
// So the engine runs with as few rights as Windows can give, and a successful attack on a
// parser ends inside a process that can neither read nor write the user's files, reach the network, start programs nor
// touch other windows.
//
// LEVELS, strongest first. The launcher finds the level with a probe start before the real one: the engine runs once with
// stdin, stdout and stderr on NUL (it sees no foreign data and ends with 0 at the end of its input), and only when that probe
// dies while Windows loads it (a DLL refused inside the sandbox) is the next weaker level probed. The real engine then runs
// at the probed level and is never started again weaker, whatever its exit code says: an engine that a foreign file took
// over could otherwise fake a loader failure and get relaunched with the same pipes one level weaker.
//   lpac            a less privileged AppContainer with the single capability registryRead, plus the job object
//   appcontainer    a normal AppContainer without capabilities, plus the job object (can also read what Windows grants
//                   ALL APPLICATION PACKAGES: the Windows and program folders, parts of the machine's registry)
//   low-integrity   a restricted token without privileges at low integrity, plus the job object (no writing to the
//                   user's files; reading stays possible); used when no AppContainer can be set up
//   job-only        only the job object and the mitigations (memory limit, no child processes, no UI access, killed with
//                   the launcher); the engine has the user's rights. Never without the mitigations.
// In the two AppContainer levels the engine can neither read nor write the user's files, reach the network (loopback
// included), start programs, nor see other processes' windows.
//
// Linux: TODO(sandbox-linux) seccomp-bpf plus user, mount and network namespaces (or Landlock) when Linux is taken up; until
// then the launcher is built on Windows only and the desktop starts the engine directly on other platforms.
#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace hc::sandbox {

/**
 * The programs the launcher starts. A fixed list: which one is an argument, its file name is compiled in and its place is the launcher's own folder. Each has
 * an AppContainer of its own, so neither can reach what belongs to the other.
 */
enum class Program {
    /** The engine; without an argument. */
    Engine,
    /** The program that calculates photorealistic pictures (--program=render). */
    Render
};
inline constexpr Program kPrograms[] = {Program::Engine, Program::Render};

enum class Level { Lpac, AppContainer, LowIntegrity, JobOnly };

/** Stable name of a level, as the launcher writes it to stderr and the desktop logs it. */
std::string_view levelName(Level level);

/** What the launcher was asked for. The defaults are the strongest setting; the arguments only make it weaker for tests. */
struct LaunchOptions {
    Program program = Program::Engine;
    /** Upper limit of the memory the engine may commit, in bytes. 0 = defaultMemoryLimit(total physical memory). */
    std::uint64_t memoryLimitBytes = 0;
    /** false: skip both AppContainer levels and start at low-integrity (tests of the fallback). */
    bool appContainer = true;
    /** true: do not start anything, delete the AppContainer profile (uninstall). */
    bool deleteProfile = false;
    /**
     * true: the AppContainer profile of the installed program (containerName(true)); false: the one of development and test
     * runs. Only the installed program passes --installed, so its uninstall never deletes a profile a test run is using.
     */
    bool installed = false;
    /** The AppContainer profile to use in place of containerName(installed, program); for the unit tests only, never an argument. */
    std::string container;
};

struct ParseResult {
    std::optional<LaunchOptions> options;
    /** Set when options is empty: what is wrong, for stderr. */
    std::string problem;
};

/**
 * Parses the launcher's arguments (without argv[0]):
 *   --memory-mb=<n>       memory limit in MiB, 256 ... 1048576
 *   --no-appcontainer     start at low-integrity
 *   --program=<name>      "engine" (as without it) or "render"
 *   --installed           use the AppContainer profile of the installed program (the desktop passes it when packaged)
 *   --delete-profile      start nothing, delete the AppContainer profile of the current user (uninstall); only together
 *                         with --installed or alone (then the development profile); those of both programs go
 * Anything else is refused; the engine path is never an argument (the launcher starts the engine next to itself only).
 */
ParseResult parseArguments(const std::vector<std::string>& args);

/** Smallest memory limit the launcher accepts and uses (MiB). Below it the engine cannot even load a medium part. */
inline constexpr std::uint64_t kMinMemoryMb = 256;
/** Largest memory limit the launcher accepts (1 TiB, in MiB). */
inline constexpr std::uint64_t kMaxMemoryMb = 1048576;

/**
 * The memory limit when none is asked for: three quarters of the physical memory, so a file that makes the engine allocate
 * without end fails inside the engine (an error answer or a crash the desktop recovers from) before the whole computer
 * starts paging; but never less than 2 GiB (or all of a smaller computer's memory), because real parts need it.
 */
std::uint64_t defaultMemoryLimit(std::uint64_t totalPhysicalBytes);

/**
 * Name of the AppContainer the engine runs in (fits the pattern [-_. A-Za-z0-9]{1,64}): "<product>.Engine" for the installed
 * program, "<product>.Engine.Dev" for development and test runs. Two names, so that uninstalling the program (which deletes
 * its profile) never pulls the profile out from under a test run on the same account, and a test run never leaves its
 * folder rule or data in the installed program's profile. For the render program ".Render" stands in the place of ".Engine".
 */
std::string containerName(bool installed, Program program = Program::Engine);

/**
 * How long the launcher waits for the probe starts to end, all levels together (ms). The engine ends at once at the end of its
 * input, so what takes time is Windows loading it: normally well under a second, but the first start after Windows was started
 * can take most of a minute, because Windows checks every DLL then (43 s were measured). Ending a probe throws that work away
 * and the real start begins it again, so the wait is longer than that.
 * A probe that is still running after this says nothing: it may still be loading. Its level is used then, which is the
 * strongest one not known to fail, and never a weaker one. The desktop gives the engine 120 s from the start of the launcher
 * to the handshake (ENGINE_START_LIMIT_MS in app/src/engine/bridge.ts); half of it is left for the real start.
 */
inline constexpr unsigned kProbeTimeoutMs = 60000;

/** True when the name fits what CreateAppContainerProfile accepts: 1 to 64 of A-Z a-z 0-9 . _ - and space. */
bool validContainerName(std::string_view name);

// Exit codes of the launcher itself. Everything else is the engine's own exit code, passed on unchanged.
/** The arguments were wrong. Same as the engine's code for an unknown argument. */
inline constexpr int kExitBadArguments = 64;
/** The engine could not be started at any level (the cause is on stderr). */
inline constexpr int kExitStartFailed = 70;

/**
 * Prefix of every line the launcher writes to stderr. The line "level <name> pid <n> memory-mb <n> probe-ms <n>" names the
 * level of the real engine; the desktop reads it (the engine shares stderr, so the desktop keeps the weakest level named).
 */
inline constexpr std::string_view kLinePrefix = "halfcube-engine-sandbox: ";

} // namespace hc::sandbox
