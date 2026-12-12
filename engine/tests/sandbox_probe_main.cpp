// Probe program of the sandbox unit tests (halfcube-sandbox-probe-tests, never shipped: the installer leaves out every
// "-tests" file). The tests start it through hc::sandbox::launch (which passes no arguments, like the launcher) and read one
// line from its stdout. What it probes comes from the environment it inherits: HALFCUBE_TEST_SANDBOX_PROBE (a folder) and
// HALFCUBE_TEST_SANDBOX_PROBE_PORT; see sandbox/probe.hpp for what it tries. It reads its stdin to the end before it exits,
// so a test can also check that the pipes reach it and that it ends when the test closes them.
#include "sandbox/probe.hpp"

#include <cstdio>
#include <string>

int main() {
    const hc::sandbox::ProbeTargets targets = hc::sandbox::probeTargetsFromEnvironment().value_or(hc::sandbox::ProbeTargets{});
    const std::string line = hc::sandbox::runProbe(targets) + "\n";
    std::fwrite(line.data(), 1, line.size(), stdout);
    std::fflush(stdout);
    int c = 0;
    while ((c = std::fgetc(stdin)) != EOF) {
    }
    return 0;
}
