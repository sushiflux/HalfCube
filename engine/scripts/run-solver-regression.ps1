# Builds the engine (as build-windows.ps1 does) and runs the solver regression suite: the solver catalogue and the timing tests.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File engine/scripts/run-solver-regression.ps1 [options]
#
#   -BuildName <n>   build folder engine/_build/<n> (default: windows-release)
#   -OcctDir <dir>   an existing OCCT installation, passed on to build-windows.ps1
#   -NoBuild         do not build, run the program of the existing build folder
#   -Large           also run the measurement of large connected groups (takes minutes; prints a table, and writes it to
#                    the file given with -LargeOut)
#   -LargeOut <f>    file for the table of the large-group measurement
#
# The timing tests (P01 to P04) only run in a Release build; they print their measured times and thresholds.
# The same tests run as CTest entries "solver-catalogue" and "solver-performance" (ctest -R solver in the build folder).
param([string]$BuildName = 'windows-release', [string]$OcctDir = $env:HALFCUBE_OCCT_DIR, [switch]$NoBuild, [switch]$Large, [string]$LargeOut = '')
$ErrorActionPreference = 'Stop'

$engine = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $NoBuild) {
    $buildArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'build-windows.ps1'), '-NoTests', '-BuildName', $BuildName)
    if ($OcctDir) { $buildArgs += @('-OcctDir', $OcctDir) }
    & powershell @buildArgs
    if ($LASTEXITCODE -ne 0) { throw "Engine build failed ($LASTEXITCODE)." }
}
$exe = Join-Path $engine "_build\$BuildName\bin\halfcube-solver-regression-tests.exe"
if (-not (Test-Path $exe)) { throw "$exe does not exist; build first (without -NoBuild)." }

& $exe '-tc=*catalogue*,*performance*'
$status = $LASTEXITCODE
if ($Large) {
    if ($LargeOut) { $env:HC_LARGE_OUT = $LargeOut }
    & $exe '-tc=*large group*' '--no-skip'
    if ($LASTEXITCODE -ne 0) { $status = $LASTEXITCODE }
}
exit $status
