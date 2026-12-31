# Local installer build: builds the Windows installer of HalfCube on this PC, in the dev channel, into _build\installer\.
# No push, no tag, no CI run. Official Nightly, Beta and Release packages are built by CI.
#
# Usage: powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1 [-Channel dev] [-Neubau] [-OhneEngine]
#          [-AlleSprachen] [-LayoutPruefung] [-PackId <name>] [-Title <name>] [-OutDir <folder>]
#          [-VersionId v2026.11.20.1.1] [-FeedDir <folder>]
#          CI (release job of .github/workflows/ci.yml): -Ci -Channel nightly -ReleaseNotes <file>
#   -Neubau         rebuild every step even if its inputs did not change
#   -OhneEngine     build without the engine (only for tests of the installer itself; the program then has no geometry)
#   -AlleSprachen   keep all Chromium locale files (by default only en-US and de stay: the program speaks German and English)
#   -LayoutPruefung renders every page of the setup (light/dark, DE/EN, 100/150/200 %) offscreen into <OutDir>/layout-check and fails on a layout problem
#   -PackId/-Title  Velopack app id and display name (default: the product name of branding\branding.json); tests use another id so a real installation is never touched
#   -OutDir         where the result goes (default _build\installer)
#   -VersionId      TEST ONLY: bakes this five-part id into the bundles, the package and the setup instead of version.txt line 2 (through
#                   HALFCUBE_VERSION_ID, read by config/build-info.ts). Rejected together with -Ci and in a CI tag build. A build with it
#                   overwrites the bundles in _build that the local dev environment uses (run scripts\dev.ps1 -Neubau afterwards).
#   -FeedDir        TEST ONLY: one local folder that collects the successive packages of one channel (not wiped between builds), so
#                   the folder works as a local update feed (releases.<channel>.json). Older setups in
#                   -OutDir are kept. Test across skipped versions: build with -FeedDir and three different -VersionId values in a row,
#                   install the first setup, point the program's update source to the folder.
#   -Ci             release job: non-interactive, no layout check, no local-only steps; needs -ReleaseNotes; builds nightly, beta or
#                   release only; writes the files for the GitHub release (setup, packages, releases.<channel>.json) to <OutDir>\release
#                   and build-result.json next to them
#   -ReleaseNotes   markdown file for vpk pack --releaseNotes (the channel changelog excerpt, scripts/ci/release.ts excerpt)
#
# What it does, in this order (each step is skipped when nothing it depends on changed):
#   1. bundles      npm run build:web and build:desktop (HALFCUBE_CHANNEL is baked into both). _build\web and _build\desktop are shared with
#                   scripts\dev.ps1, so the build id and channel baked into the bundles are read back before and after the build: a foreign
#                   bundle is rebuilt, a wrong one after the build stops the script. -Ci always rebuilds.
#   2. engine      halfcube-engine.exe with the OCCT libraries and halfcube-render.exe with its libraries from engine\_build\windows-release\bin
#                   (an explicit list; a missing or unknown file stops the script) plus the app-local VC++ runtime
#   3. app folder   installer\app\entry.cjs (Velopack hooks first, then the built main process) + velopack from npm, packaged with
#                   @electron/packager (pinned devDependency, run from node_modules) into an Electron application folder with the engine in
#                   resources\engine and the offline HTML manual (German and English, scripts\docs-html\build.mjs) in resources\handbuch\de
#                   and resources\handbuch\en (contract in desktop\src\manual-path.ts)
#      fuses        right after packaging (before vpk pack) the Electron fuses of the packaged exe are set and read back
#                   (scripts\ci\electron-fuses.ts: RunAsNode, NODE_OPTIONS and --inspect off, only app.asar, asar integrity on); the
#                   Electron of node_modules (dev start, end-to-end tests) is never touched
#   4. vpk pack     Velopack 1.2.161 from the local tool manifest (.config\dotnet-tools.json, never a global install) creates the
#                   Velopack Setup.exe and the package; the channel and the fuses of the exe inside the package are read back once more
#   5. setup        installer\setup (.NET 11 WinForms, the designed window) is published as one self-contained exe
#   6. payload      Velopack's Setup.exe + payload.json + LICENSE + NOTICE become a ZIP appended to that exe: one file, HalfCube-Setup-<id>-<channel>.exe
#                   (LGPL-2.1 section 6 wants the notice and the licence text with every copy; the setup shows both on its licence page)
# The path of the result is printed at the end.
#
# Version mapping (Velopack accepts only three-part SemVer2, "vpk pack" rejects the five-part id; the program itself always shows the
# five-part id). version.txt line 2 is vYear.Month.CommitOfYear.Prompts.ChangedLines:
#   release  <Year>.<Month>.<Commit>                                   2026.11.5
#   beta     <Year>.<Month>.<Commit>-beta.<Prompts>.<Lines>            2026.11.5-beta.13.12369
#   nightly  <Year>.<Month>.<Commit>-alpha.<Prompts>.<Lines>           2026.11.5-alpha.13.12369  (never "nightly": it sorts above beta)
#   dev      <Year>.<Month>.<Commit>-dev.<Prompts>.<Lines>             2026.11.5-dev.13.12369    (local only, never offered as an update)
# The dev channel is the only one tested here. A local build of another channel overwrites the bundles in _build\ that the local
# dev environment uses; run scripts\dev.ps1 -Neubau afterwards.
param(
    [ValidateSet('dev', 'nightly', 'beta', 'release')][string]$Channel = 'dev',
    [string]$PackId,
    [string]$Title,
    [string]$OutDir,
    [string]$VersionId,
    [string]$FeedDir,
    [string]$ReleaseNotes,
    [switch]$Ci,
    [switch]$Neubau, [switch]$OhneEngine, [switch]$AlleSprachen, [switch]$LayoutPruefung
)
$ErrorActionPreference = 'Stop'

# ---------------------------------------------------------------- parameter checks (before anything is created or built)
if ($Ci) {
    if ($Channel -eq 'dev') { throw '-Ci baut nur die Kanaele nightly, beta und release.' }
    if (-not $ReleaseNotes) { throw '-Ci braucht -ReleaseNotes (die Release-Notes-Datei fuer vpk pack).' }
    foreach ($bad in @('OhneEngine', 'LayoutPruefung', 'FeedDir')) {
        if ($PSBoundParameters.ContainsKey($bad)) { throw "-$bad ist nur fuer lokale Tests und mit -Ci nicht erlaubt." }
    }
}
if ($VersionId) {
    if ($Ci -or "$env:GITHUB_REF" -like 'refs/tags/*') {
        throw '-VersionId ist nur fuer lokale Tests (Update ueber uebersprungene Versionen) und wird bei einem CI-Tag-Bau abgelehnt: ein Tag traegt immer die Version seines Commits.'
    }
    if ($VersionId -notmatch '^v(0|[1-9]\d*)(\.(0|[1-9]\d*)){4}$') { throw "-VersionId '$VersionId' ist keine fuenfteilige Kennung wie v2026.11.4.58.26093." }
}
if ($ReleaseNotes -and -not (Test-Path -LiteralPath $ReleaseNotes -PathType Leaf)) { throw "-ReleaseNotes: Datei nicht gefunden: $ReleaseNotes" }
if ($ReleaseNotes) { $ReleaseNotes = (Resolve-Path -LiteralPath $ReleaseNotes).Path }

# Nothing here needs a GitHub token. One that is in the environment anyway leaves it before any program starts, so the npm builds and the
# packager (and whatever their dependencies run) never see it.
Remove-Item Env:\GITHUB_TOKEN -ErrorAction SilentlyContinue

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
# The product name comes from branding\branding.json, the one place that holds it (same file as the app, the engine and the setup read).
$brand = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'branding\branding.json') | ConvertFrom-Json
$productName = $brand.name
$productSlug = $brand.slug
if (-not $productName) { throw 'branding\branding.json hat keinen Namen ("name").' }
if (-not $PackId) { $PackId = $productName }
if (-not $Title) { $Title = $productName }
$mainExeName = "$productName.exe"
$out = if ($OutDir) { $OutDir } else { Join-Path $root '_build\installer' }
New-Item -ItemType Directory -Force -Path $out | Out-Null
$out = (Resolve-Path $out).Path
$work = Join-Path $out 'work'
$stageApp = Join-Path $work 'stage-app'
$extra = Join-Path $work 'extra'
$pkgOut = Join-Path $work 'pkg'
# vpk's output folder. With -FeedDir it is the caller's folder that keeps the packages of earlier builds; otherwise it is recreated.
$keepFeed = [bool]$FeedDir
if ($FeedDir) {
    New-Item -ItemType Directory -Force -Path $FeedDir | Out-Null
    $feed = (Resolve-Path $FeedDir).Path
} else { $feed = Join-Path $work 'velopack' }
$setupOut = Join-Path $work 'setup-publish'
$stampFile = Join-Path $work 'pack.stamp'
New-Item -ItemType Directory -Force -Path $work | Out-Null

function Say($t) { Write-Host "[installer] $t" }
function Step($name, [scriptblock]$block) {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    Say "$name ..."
    & $block
    Say ('{0} fertig in {1:N1} s' -f $name, $sw.Elapsed.TotalSeconds)
}
function Run {
    # Runs a program and fails on a non-zero exit code. Output goes to the console.
    param([string]$Exe, [Parameter(ValueFromRemainingArguments)]$Arguments)
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Exe $($Arguments -join ' ') fehlgeschlagen (Code $LASTEXITCODE)"
    }
}
function Npm { param([Parameter(ValueFromRemainingArguments)]$a) Run 'npm.cmd' @a }
# Newest write time below a path (a file or a folder); $null when nothing is there.
function Get-Newest($path) {
    if (-not (Test-Path $path)) { return $null }
    if (Test-Path $path -PathType Leaf) { return (Get-Item $path).LastWriteTimeUtc }
    $f = Get-ChildItem $path -Recurse -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
    if ($f) { $f.LastWriteTimeUtc } else { $null }
}
function Test-Stale($output, [string[]]$inputs) {
    if (-not (Test-Path $output)) { return $true }
    $t = (Get-Item $output).LastWriteTimeUtc
    foreach ($i in $inputs) {
        $n = Get-Newest (Join-Path $root $i)
        if ($n -and $n -gt $t) { return $true }
    }
    $false
}

# ---------------------------------------------------------------- version
if ($VersionId) { $id = $VersionId } else {
    $versionLines = Get-Content (Join-Path $root 'version.txt')
    if ($versionLines.Count -lt 2) { throw 'version.txt hat keine zweite Zeile mit der fuenfteiligen Kennung.' }
    $id = $versionLines[1].Trim()
}
if ($id -notmatch '^v(\d+)\.(\d+)\.(\d+)\.(\d+)\.(\d+)$') { throw "Ungueltige Versionskennung in version.txt: '$id'" }
$vYear = $Matches[1]; $vMonth = $Matches[2]; $vCommit = $Matches[3]; $vPrompts = $Matches[4]; $vLines = $Matches[5]
function Get-PackVersion([string]$channel) {
    $core = "$vYear.$vMonth.$vCommit"
    switch ($channel) {
        'release' { $core }
        'beta' { "$core-beta.$vPrompts.$vLines" }
        'nightly' { "$core-alpha.$vPrompts.$vLines" }
        default { "$core-dev.$vPrompts.$vLines" }
    }
}
$symbols = @{ dev = '</>'; nightly = [string][char]0x03B1; beta = [string][char]0x03B2; release = '' }
$display = if ($symbols[$Channel] -eq '') { $id } else { "$id ($($symbols[$Channel]))" }
$packVersion = Get-PackVersion $Channel
$fileSuffix = if ($Channel -eq 'release') { '' } else { "-$Channel" }
$fileId = if ($Channel -eq 'release') { "v$vYear.$vMonth.$vCommit" } else { $id }
$finalName = "$productName-Setup-$fileId$fileSuffix.exe"
# The names vpk gives its files: <packId>-<channel>-Setup.exe and <packId>-<packVersion>-<channel>-full.nupkg
$vpkSetupName = "$PackId-$Channel-Setup.exe"
$vpkFullName = "$PackId-$packVersion-$Channel-full.nupkg"
Say "Version $display, Velopack-Version $packVersion, Kanal $Channel"
if (-not $Ci) {
    if ($Channel -ne 'dev') { Say 'Hinweis: ein lokaler Bau eines anderen Kanals ueberschreibt die Bundles in _build, die die lokale Dev-Umgebung nutzt (danach dev.ps1 -Neubau).' }
    if ($VersionId) { Say "Hinweis: -VersionId $VersionId ist nur ein Test; die Bundles in _build tragen diese Kennung, bis scripts\dev.ps1 -Neubau sie ersetzt." }
}

# ---------------------------------------------------------------- tools
Push-Location $root
try {
    foreach ($tool in @('node', 'npm.cmd', 'dotnet')) {
        if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool nicht gefunden." }
    }
    $sdk = (& dotnet --version).Trim()
    if ($sdk -notmatch '^11\.') { throw ".NET SDK 11 wird gebraucht, gefunden: $sdk" }
    # vpk comes from the tool manifest of this repository: a local tool, nothing is installed globally
    Run 'dotnet' 'tool' 'restore' '--verbosity' 'quiet'
    # The .NET SDK remembers per user where a tool lies and keeps that note when the package folder moves; restore then reports success and
    # the tool still does not start. A .NET home of this build has no such old note. Checked here, before minutes of building.
    & cmd.exe /d /c "dotnet tool run vpk -- --help >nul 2>nul"
    if ($LASTEXITCODE -ne 0) {
        Say 'vpk startet nicht (veralteter Merkeintrag des .NET SDK), es wird ein eigener .NET-Ordner fuer diesen Bau benutzt.'
        $env:DOTNET_CLI_HOME = Join-Path $work 'dotnet-home'
        $env:DOTNET_NOLOGO = '1'
        $env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
        $env:DOTNET_ADD_GLOBAL_TOOLS_TO_PATH = 'false'
        New-Item -ItemType Directory -Force -Path $env:DOTNET_CLI_HOME | Out-Null
        Run 'dotnet' 'tool' 'restore' '--verbosity' 'quiet'
        & cmd.exe /d /c "dotnet tool run vpk -- --help >nul 2>nul"
        if ($LASTEXITCODE -ne 0) { throw 'vpk startet nicht, auch nicht mit einem frischen .NET-Ordner (dotnet tool restore).' }
    }
    $electronVersion = (& node -p "require('./node_modules/electron/package.json').version").Trim()
    if (-not $electronVersion) { throw 'Electron ist nicht installiert (npm install).' }
    # The packager is a pinned devDependency (package.json, package-lock.json) and runs from node_modules: no npx, nothing is resolved
    # or downloaded at build time.
    $packagerBin = Join-Path $root 'node_modules\@electron\packager\bin\electron-packager.mjs'
    if (-not (Test-Path -LiteralPath $packagerBin)) { throw '@electron/packager ist nicht installiert (npm ci).' }
    $packagerVersion = (& node -p "require('./node_modules/@electron/packager/package.json').version").Trim()

    # ---------------------------------------------------------------- 1. bundles
    $env:HALFCUBE_CHANNEL = $Channel
    # The id reaches the bundles through config/build-info.ts; without -VersionId a stray variable must not change the build
    if ($VersionId) { $env:HALFCUBE_VERSION_ID = $VersionId } else { Remove-Item Env:\HALFCUBE_VERSION_ID -ErrorAction SilentlyContinue }
    $webBundle = Join-Path $root '_build\web\index.html'
    $mainBundle = Join-Path $root '_build\desktop\main.cjs'
    $releaseCli = Join-Path $root 'scripts\ci\release.ts'
    $fusesCli = Join-Path $root 'scripts\ci\electron-fuses.ts'
    $appInputs = @('app', 'translations', 'docs\funktionen\funktionen.json', 'branding\branding.json', 'branding\icons', 'config', 'protocol', 'version.txt', 'vite.config.ts', 'package.json')
    $desktopInputs = @('desktop\src', 'app\src\version.ts', 'app\src\branding.ts', 'app\src\platform.ts', 'branding\branding.json',
        'branding\icons\icon-512.png', 'config', 'version.txt', 'vite.desktop.config.ts', 'package.json')
    # _build\web and _build\desktop are shared with scripts\dev.ps1 (dev channel, the id of version.txt). What matters is what the bundles
    # themselves carry, not what an earlier run of this script wrote down: the build id and channel baked into them (config/build-info.ts)
    # are read back every time. A bundle from another channel or id is rebuilt; if it is still wrong after the build, the script stops.
    function Get-BundleState([string]$webDir, [string]$mainFile) {
        $answer = & node $releaseCli 'verify-bundles' '--web' $webDir '--main' $mainFile '--id' $id '--channel' $Channel '--on-mismatch' 'report'
        if ($LASTEXITCODE -ne 0) { throw 'scripts\ci\release.ts verify-bundles ist fehlgeschlagen.' }
        ($answer -join ' ').Trim()
    }
    function Assert-BundleInfo([string]$webDir, [string]$mainFile) {
        Run 'node' $releaseCli 'verify-bundles' '--web' $webDir '--main' $mainFile '--id' $id '--channel' $Channel
    }
    function Assert-EngineFiles([string[]]$expected, [string[]]$actual, [string]$where) {
        $lost = @($expected | Where-Object { $_ -notin $actual })
        $surplus = @($actual | Where-Object { $_ -notin $expected })
        if ($lost.Count -gt 0) { throw "In resources\engine fehlt $($where): $($lost -join ', ')." }
        if ($surplus.Count -gt 0) { throw "In resources\engine liegt $where zu viel: $($surplus -join ', ')." }
    }
    $bundleState = if ($Neubau -or $Ci) { 'match' } else { Get-BundleState (Join-Path $root '_build\web') $mainBundle }
    $bundleForeign = $bundleState -ne 'match'
    if ($bundleForeign) { Say "Die Bundles in _build passen nicht zu diesem Bau, sie werden neu gebaut. $bundleState" }
    # A CI build starts from a clean checkout; it rebuilds anyway so no leftover can reach a package
    if ($Neubau -or $Ci -or $bundleForeign -or (Test-Stale $webBundle $appInputs)) { Step 'Oberflaeche bauen' { Npm 'run' 'build:web' } }
    if ($Neubau -or $Ci -or $bundleForeign -or (Test-Stale $mainBundle $desktopInputs)) { Step 'Desktop-Programm bauen' { Npm 'run' 'build:desktop' } }
    foreach ($f in @($webBundle, $mainBundle, (Join-Path $root '_build\desktop\preload.cjs'))) {
        if (-not (Test-Path $f)) { throw "Bundle fehlt nach dem Bau: $f" }
    }
    Assert-BundleInfo (Join-Path $root '_build\web') $mainBundle

    # ---------------------------------------------------------------- 2. engine
    $engineBin = Join-Path $root 'engine\_build\windows-release\bin'
    $engineExe = Join-Path $engineBin 'halfcube-engine.exe'
    $engineFiles = @()
    # What goes flat into resources\engine (contract in desktop\src\engine-path.ts and render-path.ts): exactly the files named here and the OCCT
    # libraries. The build folder also holds test programs and leftovers of a replaced running program (*.replaced*).
    $engineNames = @('halfcube-engine.exe', 'halfcube-engine-sandbox.exe')
    # The picture program with its libraries. OpenImageDenoise.dll loads the core and the device library itself at run time, so only this list can miss them.
    $renderNames = @('halfcube-render.exe', 'embree4.dll', 'tbb12.dll', 'OpenImageDenoise.dll', 'OpenImageDenoise_core.dll', 'OpenImageDenoise_device_cpu.dll')
    # OCCT libraries that only the C++ tests use (they read exported STL and OBJ files back).
    $testOnlyOcct = @('TKDESTL.dll', 'TKDEOBJ.dll', 'TKRWMesh.dll')
    if (Test-Path $engineExe) {
        $programFiles = @(Get-ChildItem $engineBin -File | Where-Object { $_.Extension -in @('.exe', '.dll') -and $_.Name -notlike '*-tests*' -and $_.Name -notlike '*.replaced*' -and $_.Name -notin $testOnlyOcct })
        $engineFiles = @($programFiles | Where-Object { $_.Name -in ($engineNames + $renderNames) -or $_.Name -match '^TK\w+\.dll$' })
        $present = @($engineFiles | ForEach-Object { $_.Name })
        $absentEngine = @($engineNames | Where-Object { $_ -notin $present })
        if ($absentEngine.Count -gt 0) { throw "Im Engine-Ordner $engineBin fehlt: $($absentEngine -join ', '). Engine neu bauen (engine\scripts\build-windows.ps1)." }
        $absentRender = @($renderNames | Where-Object { $_ -notin $present })
        if ($absentRender.Count -gt 0) { throw "Das Bildprogramm ist nicht vollstaendig, im Engine-Ordner $engineBin fehlt: $($absentRender -join ', '). Bildprogramm bauen (render\scripts\build-windows.ps1 -Install)." }
        $unknown = @($programFiles | Where-Object { $_.Name -notin $present } | ForEach-Object { $_.Name })
        if ($unknown.Count -gt 0) { throw "Im Engine-Ordner $engineBin liegen unbekannte Programme oder Bibliotheken: $($unknown -join ', '). Gehoeren sie ins Paket, dann in die Liste in scripts\build-installer.ps1 und in third_party\manifest.json eintragen, sonst aus dem Ordner entfernen." }
        # Nothing goes into a package without its notice.
        $components = @((Get-Content -Raw -Encoding UTF8 (Join-Path $root 'third_party\manifest.json') | ConvertFrom-Json).components)
        $unnamed = @(@('occt', 'cycles', 'embree', 'oidn', 'onetbb') | Where-Object { $want = $_; -not @($components | Where-Object { $_.id -eq $want -and $_.shipped }).Count })
        if ($unnamed.Count -gt 0) { throw "third_party\manifest.json nennt diese Bestandteile nicht als ausgeliefert: $($unnamed -join ', ')." }
        Say ('Engine und Bildprogramm: {0} Dateien, {1:N1} MB' -f $engineFiles.Count, (($engineFiles | Measure-Object Length -Sum).Sum / 1MB))
    } elseif (-not $OhneEngine) {
        throw "Engine nicht gefunden: $engineExe. Erst engine\scripts\build-windows.ps1 ausfuehren (oder -OhneEngine fuer einen Installer-Test ohne Geometrie)."
    } else { Say 'WARNUNG: -OhneEngine, der Installer enthaelt keine Engine.' }
    # The engine, the picture program and their libraries link the VC++ runtime dynamically: the runtime DLLs go next to them (app-local), so no
    # separate Visual C++ redistributable (which needs administrator rights) is required on the target PC.
    # Exactly these five are imported by the shipped programs (checked with dumpbin /dependents on every program and
    # library): vcruntime140, vcruntime140_1, msvcp140, msvcp140_2 (TKG3d.dll) and msvcp140_atomic_wait (std::atomic wait in the engine). The Universal CRT (api-ms-win-crt-*) is part of Windows 10+.
    # They are Distributable Code of Visual Studio and come unmodified from the Microsoft.VC143.CRT folder of a stable (never a preview)
    # installation, never from debug_nonredist. When the imports change, the check below stops the build until this list is updated.
    $crtNames = @('vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'msvcp140_2.dll', 'msvcp140_atomic_wait.dll')
    $crtFiles = @()
    if ($engineFiles.Count -gt 0) {
        # The same installation and toolset release the programs are built with (engine\scripts\vsenv.ps1 decides); previews are left out there.
        . (Join-Path $root 'engine\scripts\vsenv.ps1') -LocateOnly
        $crtDir = $HcVs.RuntimeDir
        if ($crtDir -match 'debug_nonredist') { throw "Laufzeitordner $crtDir ist ein debug_nonredist-Ordner und darf nicht ausgeliefert werden." }
        foreach ($n in $crtNames) {
            $p = Join-Path $crtDir $n
            if (-not (Test-Path $p)) { throw "$n fehlt in $crtDir" }
            $crtFiles += Get-Item $p
        }
        # The runtime must not be older than the toolset of any shipped program (read from the files), and the licence notice must name its version.
        Run 'node' (Join-Path $root 'scripts\ci\vc-runtime-check.ts') '--runtime' @($crtFiles | ForEach-Object { $_.FullName }) '--programs' @($engineFiles | ForEach-Object { $_.FullName })
        # Proof against the import tables of what is shipped: every Visual C++ runtime DLL a program imports must be in the list above.
        $dumpbin = $HcVs.Dumpbin
        if (-not (Test-Path $dumpbin)) {
            Say 'WARNUNG: dumpbin.exe nicht gefunden, die Importe der Engine-DLLs werden nicht gegen die Laufzeitliste geprueft.'
        } else {
            $imported = @{}
            $importedOther = @{}
            # Libraries of Windows itself that the shipped programs use. A new name here is looked at first: a library of a graphics card driver
            # or of a build tool can lie on this PC and be missing on another one.
            $windowsNames = '^(api-ms-win-crt-[\w-]+|advapi32|kernel32|ole32|user32|userenv|winmm|wintrust|wsock32|gdi32|shell32|shlwapi|psapi|version|dbghelp|ws2_32|bcrypt)\.dll$'
            foreach ($f in ($engineFiles | Where-Object { $_.Extension -in @('.exe', '.dll') })) {
                foreach ($line in (& $dumpbin /dependents $f.FullName)) {
                    if ($line -match '^\s+((?:vcruntime|msvcp|concrt|vccorlib|vcomp|vcamp)\w*\.dll)\s*$') { $imported[$Matches[1].ToLowerInvariant()] = $true }
                    elseif ($line -match '^\s+(\S+\.dll)\s*$' -and $Matches[1] -notmatch $windowsNames) { $importedOther[$Matches[1].ToLowerInvariant()] = $f.Name }
                }
            }
            # Every other library a shipped program imports must be in the folder too (a stale build folder from before a new toolkit such as TKHLR or
            # TKHelix would otherwise ship an engine that does not start).
            $shipped = @($engineFiles | ForEach-Object { $_.Name.ToLowerInvariant() })
            $absent = @($importedOther.Keys | Where-Object { $_ -notin $shipped } | ForEach-Object { "$_ (gebraucht von $($importedOther[$_]))" })
            if ($absent.Count -gt 0) { throw "Die ausgelieferten Programme importieren Bibliotheken, die im Engine-Ordner fehlen: $($absent -join ', '). Neu bauen (engine\scripts\build-windows.ps1, render\scripts\build-windows.ps1 -Install)." }
            $missing = @($imported.Keys | Where-Object { $_ -notin $crtNames })
            if ($missing.Count -gt 0) { throw "Die ausgelieferten Programme importieren Laufzeitdateien, die nicht in der Liste stehen: $($missing -join ', '). Liste in scripts\build-installer.ps1, NOTICE und third_party\licenses\vcrt-notice.txt anpassen." }
            $unused = @($crtNames | Where-Object { -not $imported.ContainsKey($_) })
            # An unused file does no harm (another compiler version can import fewer), so this only warns; a missing one stops the build above.
            if ($unused.Count -gt 0) { Say "WARNUNG: In der Laufzeitliste stehen Dateien, die kein ausgeliefertes Programm importiert: $($unused -join ', '). Liste, NOTICE und third_party\licenses\vcrt-notice.txt pruefen." }
            Say "VC++-Laufzeit: $($crtNames -join ', ') aus $crtDir (Importe der Engine-Dateien geprueft)"
        }
    }

    # ---------------------------------------------------------------- 3. app folder + 4. vpk pack (one stamp for both)
    $stampParts = @($id, $Channel, $packVersion, $PackId, $Title, "electron=$electronVersion", "packager=$packagerVersion", "all-locales=$($AlleSprachen.IsPresent)",
        (Get-Newest (Join-Path $root '_build\desktop')), (Get-Newest (Join-Path $root '_build\web')),
        (Get-Newest (Join-Path $root 'installer\app')), (Get-Newest (Join-Path $root 'branding\icons')),
        # What the HTML manual is made of (scripts\docs-html\build.mjs): the Markdown and images, the page code, the renderer it shares with the PDF, fonts, wordmark
        (Get-Newest (Join-Path $root 'docs\handbuch')), (Get-Newest (Join-Path $root 'scripts\docs-html')), (Get-Newest (Join-Path $root 'scripts\docs-pdf\fonts')),
        (Get-Newest (Join-Path $root 'scripts\docs-pdf\render.mjs')), (Get-Newest (Join-Path $root 'scripts\docs-pdf\compact.mjs')), (Get-Newest (Join-Path $root 'scripts\docs-pdf\theme.json')),
        (Get-Newest (Join-Path $root 'branding\wordmark')),
        (Get-FileHash $PSCommandPath -Algorithm SHA256).Hash)
    if ($ReleaseNotes) { $stampParts += (Get-FileHash -LiteralPath $ReleaseNotes -Algorithm SHA256).Hash }
    foreach ($f in ($engineFiles + $crtFiles)) { $stampParts += "$($f.Name)|$($f.Length)|$($f.LastWriteTimeUtc.Ticks)" }
    $stamp = ($stampParts | ForEach-Object { "$_" }) -join "`n"
    $packCurrent = (-not $Neubau) -and (-not $Ci) -and (Test-Path $stampFile) -and ((Get-Content $stampFile -Raw) -eq $stamp) -and (Test-Path $feed)
    if ($packCurrent) {
        if (-not ((Test-Path (Join-Path $feed $vpkSetupName)) -and (Test-Path (Join-Path $feed $vpkFullName)))) { $packCurrent = $false } else { Say 'Programmordner und Velopack-Paket sind aktuell, uebersprungen.' }
    }
    if (-not $packCurrent) {
        Remove-Item $stampFile -ErrorAction SilentlyContinue
        Step 'Programmordner vorbereiten' {
            Remove-Item $stageApp, $extra -Recurse -Force -ErrorAction SilentlyContinue
            New-Item -ItemType Directory -Force -Path $stageApp, (Join-Path $extra 'engine') | Out-Null
            Copy-Item (Join-Path $root 'installer\app\entry.cjs') $stageApp
            Copy-Item (Join-Path $root 'installer\app\remove-saved-steps.cjs') $stageApp
            Copy-Item (Join-Path $root 'installer\app\package-lock.json') $stageApp
            $pkgJson = Get-Content -Raw (Join-Path $root 'installer\app\package.json') | ConvertFrom-Json
            $pkgJson.version = $packVersion
            # Name and product name of the packaged app come from branding.json, not from the copy in installer\app\package.json
            $pkgJson.name = $productSlug
            $pkgJson.productName = $productName
            # UTF-8 without BOM: Electron's JSON reader does not accept a byte order mark
            [IO.File]::WriteAllText((Join-Path $stageApp 'package.json'), ($pkgJson | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
            Copy-Item (Join-Path $root '_build\desktop') (Join-Path $stageApp '_build\desktop') -Recurse
            Copy-Item (Join-Path $root '_build\web') (Join-Path $stageApp '_build\web') -Recurse
            # What goes into the package is checked again at the place it is copied to (the bundles could change while the script runs)
            Assert-BundleInfo (Join-Path $stageApp '_build\web') (Join-Path $stageApp '_build\desktop\main.cjs')
            foreach ($f in $engineFiles) {
                Copy-Item $f.FullName (Join-Path $extra 'engine')
            }
            foreach ($f in $crtFiles) { Copy-Item $f.FullName (Join-Path $extra 'engine') }
            # The offline HTML manual, one folder per language, next to the engine in resources (it is opened from disk, never from the asar).
            # The channel symbol and the id come into the version line of the pages like into the program's own display.
            $manualArgs = @((Join-Path $root 'scripts\docs-html\build.mjs'), '--out-dir', (Join-Path $extra 'handbuch'), '--channel', $Channel)
            if ($VersionId) { $manualArgs += @('--version-id', $VersionId) }
            Run 'node' @manualArgs
            foreach ($lang in @('de', 'en')) {
                foreach ($name in @('index.html', 'anchors.json')) {
                    if (-not (Test-Path (Join-Path $extra "handbuch\$lang\$name"))) { throw "Das HTML-Handbuch ($lang) hat keine Datei $name." }
                }
            }
            Push-Location $stageApp
            try { Npm 'ci' '--omit=dev' '--no-audit' '--no-fund' } finally { Pop-Location }
            # The npm package carries the native module of every platform (20 MB); only the Windows x64 one is loaded
            Get-ChildItem (Join-Path $stageApp 'node_modules\velopack\lib\native') -Filter '*.node' | Where-Object { $_.Name -notlike '*win_x64*' } | Remove-Item -Force
        }
        Step 'Electron verpacken' {
            Remove-Item $pkgOut -Recurse -Force -ErrorAction SilentlyContinue
            $packagerArgs = @($packagerBin, $stageApp, $productName,
                '--platform=win32', '--arch=x64', "--out=$pkgOut", '--overwrite', "--electron-version=$electronVersion",
                "--icon=$(Join-Path $root 'branding\icons\icon.ico')",
                # The Windows file version has four numeric parts (year, month, commit of the year, prompts)
                '--asar.unpack=**/*.node',
                "--app-version=$vYear.$vMonth.$vCommit.$vPrompts", "--app-copyright=(c) $((Get-Date).Year) SushiFlux",
                '--win32metadata.CompanyName=SushiFlux', "--win32metadata.ProductName=$productName",
                "--win32metadata.FileDescription=$productName", "--win32metadata.OriginalFilename=$mainExeName")
            if ($engineFiles.Count -gt 0) { $packagerArgs += "--extra-resource=$(Join-Path $extra 'engine')" }
            $packagerArgs += "--extra-resource=$(Join-Path $extra 'handbuch')"
            Run 'node' @packagerArgs
        }
        $pkgDir = (Get-ChildItem $pkgOut -Directory | Select-Object -First 1).FullName
        if (-not (Test-Path (Join-Path $pkgDir $mainExeName))) { throw "$mainExeName fehlt im verpackten Ordner $pkgDir" }
        # Folder and package hold exactly the chosen engine files, none missing and none extra.
        $engineShipped = @(($engineFiles + $crtFiles) | ForEach-Object { $_.Name })
        if ($engineShipped.Count -gt 0) { Assert-EngineFiles $engineShipped @(Get-ChildItem (Join-Path $pkgDir 'resources\engine') -Recurse -File | ForEach-Object { $_.Name }) 'im verpackten Ordner' }
        foreach ($lang in @('de', 'en')) {
            if (-not (Test-Path (Join-Path $pkgDir "resources\handbuch\$lang\index.html"))) { throw "resources\handbuch\$lang\index.html fehlt im verpackten Ordner." }
        }
        # Hardening of the packaged Electron: set the fuses, then read them back together with app.asar and the integrity hash
        # embedded in the exe. This runs before vpk pack (and before any signing); a deviation stops the build.
        Step 'Electron-Fuses setzen und pruefen' { Run 'node' $fusesCli 'apply' $pkgDir }
        if (-not $AlleSprachen) {
            # The program speaks German and English; Chromium falls back to en-US for everything else (about 35 MB less)
            Get-ChildItem (Join-Path $pkgDir 'locales') -Filter '*.pak' | Where-Object { $_.Name -notin @('en-US.pak', 'de.pak') } | Remove-Item -Force
        }
        Step 'Velopack-Paket erzeugen (vpk pack)' {
            if (-not $keepFeed) { Remove-Item $feed -Recurse -Force -ErrorAction SilentlyContinue }
            New-Item -ItemType Directory -Force -Path $feed | Out-Null
            if ($FeedDir -and (Test-Path (Join-Path $feed $vpkFullName))) {
                throw "Im Feed-Ordner liegt schon ein Paket dieser Version ($vpkFullName). Eine neue, hoehere -VersionId waehlen oder das Paket loeschen."
            }
            # Every update is the full package, so no deltas are made and no earlier package is needed. The portable zip is never made.
            # The Velopack installer (Setup.exe) is carried inside our own setup, which runs it silently. Shortcuts (desktop and start
            # menu) are fixed in the package; the setup removes the ones the user switches off.
            $packArgs = @('pack', '--packId', $PackId, '--packVersion', $packVersion, '--packDir', $pkgDir,
                '--mainExe', $mainExeName, '--packTitle', $Title, '--packAuthors', 'SushiFlux',
                '--icon', (Join-Path $root 'branding\icons\icon.ico'), '--channel', $Channel, '--runtime', 'win-x64',
                '--outputDir', $feed, '--delta', 'None', '--noPortable', '--shortcuts', 'Desktop,StartMenuRoot')
            if ($ReleaseNotes) { $packArgs += @('--releaseNotes', (Resolve-Path -LiteralPath $ReleaseNotes).Path) }
            Run 'dotnet' 'tool' 'run' 'vpk' '--' @packArgs
        }
        Step 'Velopack-Paket pruefen (Kanal, Engine-Dateien, Electron-Fuses)' {
            # What ships is the exe inside the package, not the folder it was made from: take it and the asar out of the full package.
            $fullPkg = Join-Path $feed $vpkFullName
            $probe = Join-Path $work 'fuse-probe'
            Remove-Item $probe -Recurse -Force -ErrorAction SilentlyContinue
            New-Item -ItemType Directory -Force -Path (Join-Path $probe 'resources') | Out-Null
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            $zipProbe = [IO.Compression.ZipFile]::OpenRead($fullPkg)
            try {
                # The channel of the package is what the installed program checks for updates on (Velopack's default; the program never
                # passes an explicit channel), so the installer carries the channel by this one entry.
                $nuspecEntry = @($zipProbe.Entries | Where-Object { $_.FullName -like '*.nuspec' })[0]
                if (-not $nuspecEntry) { throw "$vpkFullName enthaelt keine .nuspec-Datei." }
                $nuspecReader = New-Object IO.StreamReader($nuspecEntry.Open())
                try { $nuspec = $nuspecReader.ReadToEnd() } finally { $nuspecReader.Dispose() }
                $packChannel = [regex]::Match($nuspec, '<channel>([^<]*)</channel>').Groups[1].Value
                if ($packChannel -ne $Channel) { throw "Das Paket $vpkFullName hat den Kanal '$packChannel', erwartet war '$Channel'." }
                Say "Kanal im Paket: $packChannel (die installierte App sucht Updates in diesem Kanal)"
                if ($engineShipped.Count -gt 0) { Assert-EngineFiles $engineShipped @($zipProbe.Entries | Where-Object { $_.FullName -like 'lib/app/resources/engine/*' -and $_.Name } | ForEach-Object { $_.Name }) "im Paket $vpkFullName" }
                foreach ($pair in @(@("lib/app/$mainExeName", $mainExeName), @('lib/app/resources/app.asar', 'resources\app.asar'))) {
                    $entry = $zipProbe.GetEntry($pair[0])
                    if (-not $entry) { throw "$($pair[0]) fehlt im Paket $vpkFullName." }
                    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $probe $pair[1]), $true)
                }
            } finally { $zipProbe.Dispose() }
            try { Run 'node' $fusesCli 'check' $probe } finally { Remove-Item $probe -Recurse -Force -ErrorAction SilentlyContinue }
        }
        Set-Content -Path $stampFile -Value $stamp -Encoding utf8 -NoNewline
    }

    $vpkSetup = @(Get-Item (Join-Path $feed $vpkSetupName) -ErrorAction SilentlyContinue)
    $nupkg = @(Get-Item (Join-Path $feed $vpkFullName) -ErrorAction SilentlyContinue)
    if ($vpkSetup.Count -ne 1 -or $nupkg.Count -ne 1) { throw "vpk hat $vpkSetupName und $vpkFullName nicht erzeugt (in $feed)." }

    # ---------------------------------------------------------------- installed size (for the setup's progress bar)
    # The setup measures the fill level of the target folder against this number: the files of the app (uncompressed) plus the copy of the
    # package Velopack keeps in packages\ plus its updater and start stubs.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zipFile = [IO.Compression.ZipFile]::OpenRead($nupkg[0].FullName)
    try { $appBytes = ($zipFile.Entries | Where-Object { $_.FullName -like 'lib/*' } | Measure-Object -Property Length -Sum).Sum } finally { $zipFile.Dispose() }
    $installedBytes = [int64]$appBytes + $nupkg[0].Length + 4MB

    # ---------------------------------------------------------------- 5. the designed setup
    $setupSources = @('installer\setup', 'translations', 'installer\Directory.Build.props', 'branding\icons\icon-512.png', 'branding\icons\icon.ico')
    $setupPublished = Join-Path $setupOut "$productName-Setup.exe"
    $setupStale = $Neubau -or (Test-Stale $setupPublished $setupSources)
    # NuGet's restore files hold absolute paths; after a move or rename of the project folder they are recreated from scratch.
    $setupObj = Join-Path $out 'obj\HalfCube.Setup'
    $setupAssets = Join-Path $setupObj 'project.assets.json'
    if ((Test-Path $setupAssets) -and -not ((Get-Content -Raw $setupAssets).Replace('\\', '/').ToLowerInvariant().Contains($root.Replace('\', '/').ToLowerInvariant()))) {
        Say 'Die .NET-Wiederherstellungsdateien stammen aus einem anderen Projektordner, obj wird neu angelegt.'
        Remove-Item $setupObj -Recurse -Force
    }
    if ($setupStale) {
        Step 'Setup-Programm bauen (.NET)' {
            Remove-Item $setupOut -Recurse -Force -ErrorAction SilentlyContinue
            Run 'dotnet' 'publish' (Join-Path $root 'installer\setup\HalfCube.Setup.csproj') '-c' 'Release' '-r' 'win-x64' '--self-contained' 'true' '-o' $setupOut '--nologo' '-v' 'quiet'
        }
    } else { Say 'Setup-Programm ist aktuell, uebersprungen.' }
    if (-not (Test-Path $setupPublished)) { throw "Setup-Programm fehlt nach dem Bau: $setupPublished" }

    # ---------------------------------------------------------------- 6. payload
    Step 'Installer zusammensetzen' {
        $payloadZip = Join-Path $work 'payload.zip'
        Remove-Item $payloadZip -ErrorAction SilentlyContinue
        $info = [ordered]@{
            formatVersion  = 1
            packId         = $PackId
            title          = $Title
            version        = $id
            displayVersion = $display
            channel        = $Channel
            mainExe        = $mainExeName
            installedBytes = $installedBytes
            setupBytes     = [int64]$vpkSetup[0].Length
        }
        $zip = [IO.Compression.ZipFile]::Open($payloadZip, [IO.Compression.ZipArchiveMode]::Create)
        try {
            # Velopack's Setup.exe is compressed already: stored, so the setup can copy it out without a decompression pass
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $vpkSetup[0].FullName, 'Setup.exe', [IO.Compression.CompressionLevel]::NoCompression)
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $root 'LICENSE'), 'LICENSE', [IO.Compression.CompressionLevel]::Optimal)
            # The NOTICE file (Required Notice, LGPL-2.1 section 6 permission, OCCT notice) travels next to the licence text; a missing file stops the build
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $root 'NOTICE'), 'NOTICE', [IO.Compression.CompressionLevel]::Optimal)
            $entry = $zip.CreateEntry('payload.json')
            $writer = New-Object IO.StreamWriter($entry.Open(), (New-Object Text.UTF8Encoding $false))
            try { $writer.Write(($info | ConvertTo-Json)) } finally { $writer.Dispose() }
        } finally { $zip.Dispose() }
        $final = Join-Path $out $finalName
        # Test builds with -FeedDir or -VersionId keep the older setups (the first one is installed, the later ones are updates)
        if (-not $FeedDir -and -not $VersionId) {
            Get-ChildItem $out -Filter "$productName-Setup-*.exe" -File | Where-Object { $_.Name -ne $finalName } | Remove-Item -Force -ErrorAction SilentlyContinue
        }
        Copy-Item $setupPublished $final -Force
        # The published exe appends the payload to the copy (a running exe cannot be written, and it is a window program: wait for it)
        $append = Start-Process -FilePath $setupPublished -ArgumentList @('--append-payload', "`"$final`"", "`"$payloadZip`"") -Wait -PassThru -WindowStyle Hidden
        if ($append.ExitCode -ne 0) { throw "Anhaengen des Pakets an das Setup fehlgeschlagen (Code $($append.ExitCode))." }
    }
} finally { Pop-Location }

$result = Join-Path $out $finalName
$size = (Get-Item $result).Length
Say ('Fertig: {0} ({1:N0} MB)' -f $result, ($size / 1MB))
Say "Version $display (Velopack $packVersion), Kanal $Channel"
if ($Ci) {
    # What the GitHub release carries: our setup (the download), the packages of this build and the slim feed the updater reads.
    # Velopack's own Setup.exe stays inside our setup and is not published separately.
    $rel = Join-Path $out 'release'
    Remove-Item $rel -Recurse -Force -ErrorAction SilentlyContinue
    Push-Location $root
    try { Run 'node' (Join-Path $root 'scripts\ci\release.ts') 'stage' '--dir' $feed '--channel' $Channel '--out' $rel } finally { Pop-Location }
    Copy-Item $result $rel
    $buildResult = [ordered]@{ id = $id; channel = $Channel; displayVersion = $display; packVersion = $packVersion; setup = $finalName; files = @(Get-ChildItem $rel -File | ForEach-Object { $_.Name }) }
    [IO.File]::WriteAllText((Join-Path $rel 'build-result.json'), ($buildResult | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
    Say "Dateien fuer das GitHub-Release: $rel ($($buildResult.files -join ', '))"
}
if ($LayoutPruefung) {
    # The headless layout check of the setup: nothing is shown, nothing is installed
    $shots = Join-Path $out 'layout-check'
    Remove-Item $shots -Recurse -Force -ErrorAction SilentlyContinue
    Say "Layout-Pruefung nach $shots ..."
    $check = Start-Process -FilePath $result -ArgumentList @('--test-layout', "`"$shots`"") -Wait -PassThru -WindowStyle Hidden
    if ($check.ExitCode -ne 0) { throw "Layout-Pruefung fehlgeschlagen, Bericht: $(Join-Path $shots 'layout-report.txt')" }
    Say "Layout-Pruefung bestanden: $(Join-Path $shots 'layout-report.txt')"
}
Write-Output $result
