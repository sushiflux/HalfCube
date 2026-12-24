# Builds the engine with time marks (tests/perf/engine-marks.ts) into _build/perf/engine-marked. Release, the OCCT of the normal
# engine build is reused (run engine/scripts/build-windows.ps1 once before). Nothing under engine/ is changed.
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
. (Join-Path $repo 'engine\scripts\vsenv.ps1')
node (Join-Path $PSScriptRoot 'engine-marks.ts') | Out-Null
if ($LASTEXITCODE -ne 0) { throw "engine-marks.ts failed ($LASTEXITCODE)." }
$occt = Get-ChildItem (Join-Path $repo 'engine\_build\occt-windows-install') -Recurse -Filter 'OpenCASCADEConfig.cmake' | Select-Object -First 1
if (-not $occt) { throw 'No OCCT installation in engine/_build/occt-windows-install; build the engine once first.' }
$build = Join-Path $repo '_build\perf\engine-marked'
cmake -S (Join-Path $repo '_build\perf\tree\engine') -B $build -G Ninja -DCMAKE_BUILD_TYPE=Release "-DOpenCASCADE_DIR=$($occt.DirectoryName)" `
    "-DHALFCUBE_DEPS_DIR=$($repo.Replace('\', '/'))/engine/_deps" -DHALFCUBE_BUILD_TESTS=OFF
if ($LASTEXITCODE -ne 0) { throw "Configure failed ($LASTEXITCODE)." }
cmake --build $build --parallel ([Environment]::ProcessorCount) --target halfcube-engine halfcube-engine-sandbox
if ($LASTEXITCODE -ne 0) { throw "Build failed ($LASTEXITCODE)." }
Write-Host (Join-Path $build 'bin\halfcube-engine.exe')
