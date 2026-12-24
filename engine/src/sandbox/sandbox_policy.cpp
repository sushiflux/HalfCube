#include "sandbox/sandbox_policy.hpp"

#include "generated/branding.hpp"

#include <algorithm>
#include <charconv>

namespace hc::sandbox {

std::string_view levelName(Level level) {
    switch (level) {
    case Level::Lpac:
        return "lpac";
    case Level::AppContainer:
        return "appcontainer";
    case Level::LowIntegrity:
        return "low-integrity";
    case Level::JobOnly:
        return "job-only";
    }
    return "job-only";
}

ParseResult parseArguments(const std::vector<std::string>& args) {
    LaunchOptions options;
    constexpr std::string_view memoryFlag = "--memory-mb=";
    for (const std::string& arg : args) {
        if (arg == "--no-appcontainer") {
            options.appContainer = false;
            continue;
        }
        if (arg == "--program=engine" || arg == "--program=render") {
            options.program = arg == "--program=render" ? Program::Render : Program::Engine;
            continue;
        }
        if (arg == "--installed") {
            options.installed = true;
            continue;
        }
        if (arg == "--delete-profile") {
            options.deleteProfile = true;
            continue;
        }
        if (arg.rfind(memoryFlag, 0) == 0) {
            const std::string_view digits = std::string_view(arg).substr(memoryFlag.size());
            std::uint64_t mb = 0;
            const auto [end, ec] = std::from_chars(digits.data(), digits.data() + digits.size(), mb);
            if (digits.empty() || ec != std::errc() || end != digits.data() + digits.size() || mb < kMinMemoryMb || mb > kMaxMemoryMb)
                return {std::nullopt, "--memory-mb needs a whole number of MiB from " + std::to_string(kMinMemoryMb) + " to " +
                                          std::to_string(kMaxMemoryMb) + ", got \"" + std::string(digits) + "\""};
            options.memoryLimitBytes = mb * 1024u * 1024u;
            continue;
        }
        return {std::nullopt, "unknown argument \"" + arg + "\" (known: --memory-mb=<MiB>, --no-appcontainer, --program=engine|render, --installed, --delete-profile)"};
    }
    // The uninstall deletes a profile and starts nothing: anything that would start the engine does not belong with it.
    if (options.deleteProfile && (options.memoryLimitBytes != 0 || !options.appContainer || options.program != Program::Engine))
        return {std::nullopt, "--delete-profile goes alone or with --installed only"};
    return {options, {}};
}

std::uint64_t defaultMemoryLimit(std::uint64_t totalPhysicalBytes) {
    constexpr std::uint64_t floor = 2ull * 1024u * 1024u * 1024u;
    constexpr std::uint64_t minimum = kMinMemoryMb * 1024u * 1024u;
    if (totalPhysicalBytes == 0) return floor;  // unknown: the floor, which every supported computer has
    const std::uint64_t threeQuarters = totalPhysicalBytes / 4u * 3u;
    const std::uint64_t wanted = std::max(threeQuarters, std::min(floor, totalPhysicalBytes));
    return std::max(wanted, minimum);
}

bool validContainerName(std::string_view name) {
    if (name.empty() || name.size() > 64) return false;
    return std::all_of(name.begin(), name.end(), [](char c) {
        return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '.' || c == '_' || c == '-' || c == ' ';
    });
}

std::string containerName(bool installed, Program program) {
    return std::string(hc::branding::kName) + (program == Program::Render ? ".Render" : ".Engine") + (installed ? "" : ".Dev");
}

} // namespace hc::sandbox
