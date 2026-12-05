# Builds and runs the Block 5 body spikes into ./_build (ignored). Reads engine/src (the result check and the naming library only)
# and the engine's OCCT install; writes nothing outside this folder. -Only <name> runs one spike (fillet, shell, draft, presspull,
# replace, split, naming).
param([switch]$NoRun, [string]$Only = '')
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

$env:PATH = (Join-Path $occt 'win64\vc14\bin') + ';' + $env:PATH
$names = 'fillet', 'shell', 'draft', 'presspull', 'replace', 'split', 'naming'
if ($Only) { $names = @($Only) }
foreach ($n in $names) {
    $exe = Join-Path $build "${n}_spike.exe"
    $out = & $exe 2>&1 | Out-String
    Set-Content -Path (Join-Path $build "${n}_spike.txt") -Value $out -Encoding utf8
    Write-Output $out
}
