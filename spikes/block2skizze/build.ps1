# Builds and runs the Block 2 sketch spikes into ./_build (ignored). Reads engine/_deps and the engine's OCCT install;
# writes nothing outside this folder.
param([switch]$NoRun)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$engine = Resolve-Path (Join-Path $here '..\..\engine')
. (Join-Path $engine 'scripts\vsenv.ps1')

$occt = Join-Path $engine '_build\occt-windows-install'
if (-not (Test-Path (Join-Path $occt 'cmake\OpenCASCADEConfig.cmake'))) { throw "OCCT install not found: $occt" }
$build = Join-Path $here '_build'

cmake -S $here -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release "-DOpenCASCADE_DIR=$occt\cmake"
if ($LASTEXITCODE -ne 0) { throw "configure failed" }
cmake --build $build
if ($LASTEXITCODE -ne 0) { throw "build failed" }
if ($NoRun) { return }

# OCCT DLLs only through PATH of this process; results also go to _build/*.txt (UTF-8).
$env:PATH = (Join-Path $occt 'win64\vc14\bin') + ';' + $env:PATH
foreach ($exe in 'curve_ops_spike', 'offset_constraints_spike') {
    $out = & (Join-Path $build "$exe.exe") 2>&1 | Out-String
    Set-Content -Path (Join-Path $build "$exe.txt") -Value $out -Encoding utf8
    Write-Output $out
}
