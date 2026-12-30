# The one place that decides which MSVC toolset builds the native programs and which Visual C++ runtime ships with them.
#
#   . engine/scripts/vsenv.ps1                loads the 64-bit developer environment of that toolset into this PowerShell session
#   . engine/scripts/vsenv.ps1 -LocateOnly    only sets $HcVs, for scripts that need the folders and no compiler:
#        Root            the Visual Studio installation
#        Toolset         full version of the toolset (VC\Tools\MSVC\<version>)
#        RuntimeDir      folder with the redistributable runtime files (VC\Redist\MSVC\<version>\x64\Microsoft.VC143.CRT)
#        RuntimeVersion  file version of the runtime
#        Dumpbin         dumpbin.exe of the toolset
#
# Microsoft supports a runtime that is as new as the toolset or newer, never an older one
# (https://learn.microsoft.com/en-us/cpp/windows/determining-which-dlls-to-redistribute). So both come from the same installation and the same
# release (14.44, toolset v143), also when a newer Visual Studio with a newer default toolset is installed. Another toolset is a change of the two
# values below, of third_party/licenses/vcrt-notice.txt and of the version of "vcrt" in third_party/notices.sources.json.
#
# vswhere finds the installation; no path is hard-coded. The CMake and Ninja that ship with Visual Studio are put on PATH when none is found there.
param([switch]$LocateOnly)
$ErrorActionPreference = 'Stop'

$HcToolsetSeries = '14.44'
$HcRuntimeFolder = 'Microsoft.VC143.CRT'

function Find-HcVisualStudio([string]$Series, [string]$RuntimeFolder) {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path $vswhere)) {
        throw "vswhere.exe not found at $vswhere. Install Visual Studio 2022 or its Build Tools with the workload 'Desktop development with C++'."
    }
    # Newest first. Without -prerelease vswhere leaves preview installations out: their runtime files may not be passed on.
    $roots = @(& $vswhere -products * -sort -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath)
    if ($roots.Count -eq 0) { throw "No Visual Studio installation with the C++ x64 build tools found (vswhere). Install the workload 'Desktop development with C++'." }
    $newestOf = {
        param([string]$Folder, [string]$Needs)
        Get-ChildItem $Folder -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match '^\d+(\.\d+)+$' -and $_.Name.StartsWith("$Series.") -and (Test-Path (Join-Path $_.FullName $Needs)) } |
            Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
    }
    foreach ($root in $roots) {
        $tools = & $newestOf (Join-Path $root 'VC\Tools\MSVC') 'bin\Hostx64\x64\cl.exe'
        $redist = & $newestOf (Join-Path $root 'VC\Redist\MSVC') "x64\$RuntimeFolder\vcruntime140.dll"
        if (-not $tools -or -not $redist) { continue }
        $runtimeDir = Join-Path $redist.FullName "x64\$RuntimeFolder"
        return [pscustomobject]@{
            Root = $root
            Toolset = $tools.Name
            RuntimeDir = $runtimeDir
            RuntimeVersion = (Get-Item (Join-Path $runtimeDir 'vcruntime140.dll')).VersionInfo.FileVersion.Trim()
            Dumpbin = Join-Path $tools.FullName 'bin\Hostx64\x64\dumpbin.exe'
        }
    }
    throw "No Visual Studio installation has both the MSVC toolset $Series and its runtime (x64\$RuntimeFolder). Looked in: $($roots -join '; '). Install the component 'MSVC v143 - VS 2022 C++ x64/x86 build tools' ($Series)."
}

$HcVs = Find-HcVisualStudio $HcToolsetSeries $HcRuntimeFolder
if ($LocateOnly) { return }

if ($env:VSCMD_VER -and (Get-Command cl.exe -ErrorAction SilentlyContinue)) {
    # Started from a developer prompt: it has to be one of the same toolset.
    if ("$env:VCToolsVersion" -ne $HcVs.Toolset) {
        throw "This shell already carries the MSVC toolset $env:VCToolsVersion, the build uses $($HcVs.Toolset). Start it from a shell without a Visual Studio environment."
    }
} else {
    $vcvars = Join-Path $HcVs.Root 'VC\Auxiliary\Build\vcvars64.bat'
    if (-not (Test-Path $vcvars)) { throw "vcvars64.bat not found: $vcvars" }
    $lines = & cmd.exe /c "`"$vcvars`" -vcvars_ver=$($HcVs.Toolset) >nul 2>&1 && set"
    if ($LASTEXITCODE -ne 0) { throw "vcvars64.bat failed with exit code $LASTEXITCODE" }
    foreach ($line in $lines) {
        $i = $line.IndexOf('=')
        if ($i -gt 0) { Set-Item -Path ("Env:" + $line.Substring(0, $i)) -Value $line.Substring($i + 1) }
    }
    if ("$env:VCToolsVersion" -ne $HcVs.Toolset) { throw "vcvars64.bat loaded the MSVC toolset '$env:VCToolsVersion' instead of $($HcVs.Toolset)." }
}
if (-not (Get-Command cmake -ErrorAction SilentlyContinue) -or -not (Get-Command ninja -ErrorAction SilentlyContinue)) {
    $ext = Join-Path $HcVs.Root 'Common7\IDE\CommonExtensions\Microsoft\CMake'
    foreach ($p in @((Join-Path $ext 'CMake\bin'), (Join-Path $ext 'Ninja'))) {
        if ((Test-Path $p) -and -not ($env:PATH.Split(';') -contains $p)) { $env:PATH = "$p;$env:PATH" }
    }
}
foreach ($tool in 'cl', 'cmake', 'ninja') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool not found after loading the MSVC environment." }
}
