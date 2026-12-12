// Test probe of the engine sandbox: from inside a process, try what the sandbox must forbid and report what happened, as
// one line. Used by the unit tests (the probe program halfcube-sandbox-probe-tests) and by engines built with test commands
// (main_native.cpp runs it at start when HALFCUBE_TEST_SANDBOX_PROBE is set, for the end-to-end test). Never part of the
// sandbox itself.
//
//   halfcube-engine-probe: appcontainer=yes integrity=low job=yes read=denied(5) packages=denied(5) write=denied(5) spawn=denied(367) connect=denied(10013)
//
// read:     open <dir>\probe-secret.txt for reading (the test creates it; a folder in the user's profile)
// packages: open <dir>\probe-packages.txt, which the test makes readable for ALL APPLICATION PACKAGES (and the user) only:
//           a normal AppContainer may read it, a less privileged one (LPAC) may not; "skipped" when the file is missing
// write:    create <dir>\probe-written.txt (removed again when it worked)
// spawn:    start %SystemRoot%\System32\cmd.exe /c exit 0
// connect:  TCP connect to 127.0.0.1:<port> (the test listens there); "skipped" without a port
#pragma once

#include <optional>
#include <string>

namespace hc::sandbox {

struct ProbeTargets {
    /** UTF-8 path of a folder of the user (see above). */
    std::string dir;
    /** Loopback port the test listens on; 0 = no connect check. */
    int port = 0;
};

/** The line above (without newline). On other platforms "halfcube-engine-probe: unsupported". */
std::string runProbe(const ProbeTargets& targets);

/** HALFCUBE_TEST_SANDBOX_PROBE (folder) and HALFCUBE_TEST_SANDBOX_PROBE_PORT, or nothing when the folder is not set. */
std::optional<ProbeTargets> probeTargetsFromEnvironment();

inline constexpr const char* kProbePrefix = "halfcube-engine-probe: ";

} // namespace hc::sandbox
