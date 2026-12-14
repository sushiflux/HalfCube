// OCCT reads IGES only through a file name (igesread opens it with OSD_OpenFile and reads it line by line once, from the start to the end,
// without seeking). The engine opens no file of the user and writes none, so the bytes it was sent are offered under a pipe name instead:
// a thread of its own writes them into the pipe while the reader reads.
//
// Windows: a named pipe in the namespace \\.\pipe\LOCAL\ (inside an AppContainer that is the container's own namespace, outside it an
// ordinary pipe name), one instance, outbound only, refusing remote clients, with an access rule of its own (pipeSecurity): only the
// engine's user and, inside an AppContainer, its container may open it. The default rule of a named pipe also lets Everyone and Anonymous
// read, so another local user could connect before the reader and read the file. When the reader returns without having taken everything (it
// stopped at a syntax error, or never opened the name), the engine connects and disconnects a client of its own, so the writer never waits
// for ever. The writer closes its end when everything is written and taken, which the reader sees as the end of the file. Elsewhere: a
// FIFO in a fresh private folder.
#include "exchange/cad_import.hpp"
#include "generated/branding.hpp"

#include <atomic>
#include <string>
#include <thread>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>

#include <sddl.h>

#include <memory>
#include <vector>
#else
#include <cerrno>
#include <csignal>
#include <cstdlib>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

namespace hc::exchange {

namespace {

[[maybe_unused]] std::atomic<unsigned> pipeNumber{0};

[[noreturn]] void noSource(const std::string& what) {
    throw EngineError(protocol::err::kInternal, "The IGES file could not be handed to the reader: " + what + ".");
}

} // namespace

#ifdef _WIN32

namespace {

[[noreturn]] void noRule(const char* step) {
    const DWORD code = GetLastError();
    noSource(std::string("no access rule for the pipe (") + step + ", system error " + std::to_string(code) + ")");
}

struct LocalFreer {
    void operator()(void* p) const { LocalFree(p); }
};

struct HandleCloser {
    void operator()(HANDLE h) const { CloseHandle(h); }
};

// One piece of information of a token, in a buffer aligned for the structure Windows writes into it.
std::vector<std::uint64_t> tokenInformation(HANDLE token, TOKEN_INFORMATION_CLASS what) {
    DWORD size = 0;
    GetTokenInformation(token, what, nullptr, 0, &size);
    if (size == 0) noRule("token size");
    std::vector<std::uint64_t> buffer((size + sizeof(std::uint64_t) - 1) / sizeof(std::uint64_t));
    if (!GetTokenInformation(token, what, buffer.data(), static_cast<DWORD>(buffer.size() * sizeof(std::uint64_t)), &size)) noRule("token");
    return buffer;
}

std::wstring sidText(PSID sid) {
    LPWSTR text = nullptr;
    if (!ConvertSidToStringSidW(sid, &text)) noRule("SID text");
    const std::unique_ptr<void, LocalFreer> hold(text);
    return text;
}

// The security descriptor of the pipe: a protected DACL (nothing inherited, no default entries) that grants all access to the user of the
// engine's token and, when the engine runs in an AppContainer (also a less privileged one), to the container's SID. Inside a container both
// are needed: Windows checks the user and the container (or a capability) separately. The low-integrity and job-only levels have no
// container SID, so the user alone is named; the low-integrity token has no restricting SIDs, so the user's entry is enough there too.
std::unique_ptr<void, LocalFreer> pipeSecurity() {
    HANDLE rawToken = nullptr;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &rawToken)) noRule("token");
    const std::unique_ptr<void, HandleCloser> token(rawToken);
    const std::vector<std::uint64_t> user = tokenInformation(rawToken, TokenUser);
    std::wstring sddl = L"D:P(A;;GA;;;" + sidText(reinterpret_cast<const TOKEN_USER*>(user.data())->User.Sid) + L")";
    const std::vector<std::uint64_t> container = tokenInformation(rawToken, TokenAppContainerSid);
    if (PSID sid = reinterpret_cast<const TOKEN_APPCONTAINER_INFORMATION*>(container.data())->TokenAppContainer) sddl += L"(A;;GA;;;" + sidText(sid) + L")";
    PSECURITY_DESCRIPTOR descriptor = nullptr;
    if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1, &descriptor, nullptr)) noRule("descriptor");
    return std::unique_ptr<void, LocalFreer>(descriptor);
}

} // namespace

void withIgesSource(std::span<const std::uint8_t> bytes, const std::function<void(const std::string& name)>& read) {
    const std::string name = "\\\\.\\pipe\\LOCAL\\" + std::string(branding::kSlug) + "-iges-" + std::to_string(GetCurrentProcessId()) + "-" + std::to_string(++pipeNumber) + "-" +
                             std::to_string(GetTickCount64());
    const std::wstring wide(name.begin(), name.end());  // ASCII only
    const std::unique_ptr<void, LocalFreer> descriptor = pipeSecurity();
    SECURITY_ATTRIBUTES security{sizeof(SECURITY_ATTRIBUTES), descriptor.get(), FALSE};
    HANDLE pipe = CreateNamedPipeW(wide.c_str(), PIPE_ACCESS_OUTBOUND | FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_TYPE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, 1,
                                   64 * 1024, 0, 0, &security);
    if (pipe == INVALID_HANDLE_VALUE) noSource("no pipe (system error " + std::to_string(GetLastError()) + ")");
    std::atomic<bool> finished{false};
    std::thread writer([&] {
        if (ConnectNamedPipe(pipe, nullptr) || GetLastError() == ERROR_PIPE_CONNECTED) {
            std::size_t at = 0;
            while (at < bytes.size()) {
                const DWORD chunk = static_cast<DWORD>(std::min<std::size_t>(bytes.size() - at, 64 * 1024));
                DWORD written = 0;
                // Fails as soon as the reader closed its end: it has read what it wanted.
                if (!WriteFile(pipe, bytes.data() + at, chunk, &written, nullptr) || written == 0) break;
                at += written;
            }
            // Waits until the reader has taken what is in the pipe, so closing does not throw it away.
            FlushFileBuffers(pipe);
        }
        // Closing the server end is the end of the file for the reader (a broken pipe reads as the end of the file).
        CloseHandle(pipe);
        finished = true;
    });
    const auto cleanUp = [&] {
        if (!finished) {
            // The reader is done but the writer still waits for a client or for room: a client of our own lets it go on and end.
            HANDLE client = CreateFileW(wide.c_str(), GENERIC_READ, 0, nullptr, OPEN_EXISTING, 0, nullptr);
            if (client != INVALID_HANDLE_VALUE) CloseHandle(client);
        }
        writer.join();
    };
    try {
        read(name);
    } catch (...) {
        cleanUp();
        throw;
    }
    cleanUp();
}

#else

// TODO(linux): checked when Linux is taken up (the CI only compiles this).
void withIgesSource(std::span<const std::uint8_t> bytes, const std::function<void(const std::string& name)>& read) {
    std::string folder = "/tmp/" + std::string(branding::kSlug) + "-iges-XXXXXX";
    if (!mkdtemp(folder.data())) noSource("no private folder");
    const std::string name = folder + "/source.igs";
    if (mkfifo(name.c_str(), 0600) != 0) {
        rmdir(folder.c_str());
        noSource("no FIFO");
    }
    std::signal(SIGPIPE, SIG_IGN);
    std::atomic<bool> finished{false};
    std::thread writer([&] {
        const int fd = open(name.c_str(), O_WRONLY);
        if (fd >= 0) {
            std::size_t at = 0;
            while (at < bytes.size()) {
                const ssize_t n = write(fd, bytes.data() + at, bytes.size() - at);
                if (n <= 0) break;
                at += static_cast<std::size_t>(n);
            }
            close(fd);
        }
        finished = true;
    });
    const auto cleanUp = [&] {
        if (!finished) {
            const int fd = open(name.c_str(), O_RDONLY | O_NONBLOCK);
            if (fd >= 0) close(fd);
        }
        writer.join();
        unlink(name.c_str());
        rmdir(folder.c_str());
    };
    try {
        read(name);
    } catch (...) {
        cleanUp();
        throw;
    }
    cleanUp();
}

#endif

} // namespace hc::exchange
