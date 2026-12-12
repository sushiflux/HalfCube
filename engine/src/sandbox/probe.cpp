#include "sandbox/probe.hpp"

#ifdef _WIN32

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>

#include <cstdlib>
#include <vector>

namespace hc::sandbox {

namespace {

std::wstring toWide(const std::string& text) {
    if (text.empty()) return {};
    const int n = MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), nullptr, 0);
    std::wstring out(static_cast<std::size_t>(n), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, text.data(), static_cast<int>(text.size()), out.data(), n);
    return out;
}

std::string verdict(bool allowed, unsigned long error) { return allowed ? "allowed" : "denied(" + std::to_string(error) + ")"; }

std::string yesNo(bool value) { return value ? "yes" : "no"; }

std::string integrityName(HANDLE token) {
    DWORD size = 0;
    GetTokenInformation(token, TokenIntegrityLevel, nullptr, 0, &size);
    std::vector<unsigned char> buffer(size);
    if (size == 0 || !GetTokenInformation(token, TokenIntegrityLevel, buffer.data(), size, &size)) return "unknown";
    const auto* label = reinterpret_cast<const TOKEN_MANDATORY_LABEL*>(buffer.data());
    const DWORD rid = *GetSidSubAuthority(label->Label.Sid, static_cast<DWORD>(*GetSidSubAuthorityCount(label->Label.Sid) - 1));
    if (rid < SECURITY_MANDATORY_LOW_RID) return "untrusted";
    if (rid < SECURITY_MANDATORY_MEDIUM_RID) return "low";
    if (rid < SECURITY_MANDATORY_HIGH_RID) return "medium";
    if (rid < SECURITY_MANDATORY_SYSTEM_RID) return "high";
    return "system";
}

bool tokenFlag(HANDLE token, TOKEN_INFORMATION_CLASS what) {
    DWORD value = 0;
    DWORD size = 0;
    return GetTokenInformation(token, what, &value, sizeof value, &size) && value != 0;
}

std::string probeRead(const std::wstring& dir, const wchar_t* name) {
    if (GetFileAttributesW((dir + L"\\" + name).c_str()) == INVALID_FILE_ATTRIBUTES && GetLastError() == ERROR_FILE_NOT_FOUND) return "skipped";
    HANDLE h = CreateFileW((dir + L"\\" + name).c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    if (h == INVALID_HANDLE_VALUE) return verdict(false, GetLastError());
    char byte = 0;
    DWORD got = 0;
    const BOOL ok = ReadFile(h, &byte, 1, &got, nullptr);
    const DWORD error = GetLastError();
    CloseHandle(h);
    return verdict(ok != FALSE, error);
}

std::string probeWrite(const std::wstring& dir) {
    const std::wstring path = dir + L"\\probe-written.txt";
    HANDLE h = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (h == INVALID_HANDLE_VALUE) return verdict(false, GetLastError());
    DWORD written = 0;
    WriteFile(h, "x", 1, &written, nullptr);
    CloseHandle(h);
    DeleteFileW(path.c_str());
    return verdict(true, 0);
}

std::string probeSpawn() {
    wchar_t systemRoot[MAX_PATH] = L"C:\\Windows";
    GetEnvironmentVariableW(L"SystemRoot", systemRoot, MAX_PATH);
    const std::wstring exe = std::wstring(systemRoot) + L"\\System32\\cmd.exe";
    std::wstring commandLine = L"\"" + exe + L"\" /c exit 0";
    STARTUPINFOW si{};
    si.cb = sizeof si;
    PROCESS_INFORMATION pi{};
    if (!CreateProcessW(exe.c_str(), commandLine.data(), nullptr, nullptr, FALSE, CREATE_NO_WINDOW, nullptr, nullptr, &si, &pi))
        return verdict(false, GetLastError());
    WaitForSingleObject(pi.hProcess, 5000);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return verdict(true, 0);
}

std::string probeConnect(int port) {
    if (port <= 0 || port > 65535) return "skipped";
    WSADATA data{};
    if (WSAStartup(MAKEWORD(2, 2), &data) != 0) return verdict(false, static_cast<unsigned long>(WSAGetLastError()));
    std::string result;
    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) {
        result = verdict(false, static_cast<unsigned long>(WSAGetLastError()));
    } else {
        sockaddr_in address{};
        address.sin_family = AF_INET;
        address.sin_port = htons(static_cast<u_short>(port));
        address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        const int rc = connect(s, reinterpret_cast<const sockaddr*>(&address), sizeof address);
        result = verdict(rc == 0, rc == 0 ? 0 : static_cast<unsigned long>(WSAGetLastError()));
        closesocket(s);
    }
    WSACleanup();
    return result;
}

} // namespace

std::string runProbe(const ProbeTargets& targets) {
    std::string line = kProbePrefix;
    HANDLE token = nullptr;
    if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) {
        line += "appcontainer=" + yesNo(tokenFlag(token, TokenIsAppContainer));
        line += " integrity=" + integrityName(token);
        CloseHandle(token);
    } else {
        line += "appcontainer=unknown integrity=unknown";
    }
    BOOL inJob = FALSE;
    IsProcessInJob(GetCurrentProcess(), nullptr, &inJob);
    line += " job=" + yesNo(inJob != FALSE);
    const std::wstring dir = toWide(targets.dir);
    line += " read=" + (dir.empty() ? std::string("skipped") : probeRead(dir, L"probe-secret.txt"));
    line += " packages=" + (dir.empty() ? std::string("skipped") : probeRead(dir, L"probe-packages.txt"));
    line += " write=" + (dir.empty() ? std::string("skipped") : probeWrite(dir));
    line += " spawn=" + probeSpawn();
    line += " connect=" + probeConnect(targets.port);
    return line;
}

std::optional<ProbeTargets> probeTargetsFromEnvironment() {
    wchar_t buffer[4096];
    const DWORD n = GetEnvironmentVariableW(L"HALFCUBE_TEST_SANDBOX_PROBE", buffer, 4096);
    if (n == 0 || n >= 4096) return std::nullopt;
    ProbeTargets targets;
    const std::wstring dir(buffer, n);
    const int bytes = WideCharToMultiByte(CP_UTF8, 0, dir.data(), static_cast<int>(dir.size()), nullptr, 0, nullptr, nullptr);
    targets.dir.assign(static_cast<std::size_t>(bytes), '\0');
    WideCharToMultiByte(CP_UTF8, 0, dir.data(), static_cast<int>(dir.size()), targets.dir.data(), bytes, nullptr, nullptr);
    const DWORD m = GetEnvironmentVariableW(L"HALFCUBE_TEST_SANDBOX_PROBE_PORT", buffer, 4096);
    if (m > 0 && m < 16) targets.port = _wtoi(buffer);
    return targets;
}

} // namespace hc::sandbox

#else

namespace hc::sandbox {

std::string runProbe(const ProbeTargets&) { return std::string(kProbePrefix) + "unsupported"; }

std::optional<ProbeTargets> probeTargetsFromEnvironment() { return std::nullopt; }

} // namespace hc::sandbox

#endif
