# Builds and runs the Block 8 mass spike into ./_build (ignored). Reads only the engine's OCCT install; writes nothing outside
# this folder. Builds with two jobs so a parallel engine build keeps the machine.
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
cmake --build $build -j 2
if ($LASTEXITCODE -ne 0) { throw "build failed" }
if ($NoRun) { return }

$env:PATH = (Join-Path $occt 'win64\vc14\bin') + ';' + $env:PATH
$out = & (Join-Path $build 'mass_spike.exe') 2>&1 | Out-String
Set-Content -Path (Join-Path $build 'mass_spike.txt') -Value $out -Encoding utf8
Write-Output $out
