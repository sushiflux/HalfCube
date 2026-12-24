# Builds the render core (Blender Cycles, processor only) and its test program on Windows (MSVC, Ninja, Release).
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File engine/scripts/fetch-deps.ps1 -Group render
#   powershell -NoProfile -ExecutionPolicy Bypass -File render/scripts/build-windows.ps1 [options]
#
#   -Jobs <n>     parallel compile jobs (default: number of logical processors)
#   -Clean        delete render/_build first and build everything again
#   -DepsOnly     build only the libraries, not Cycles
#   -Install      copy the picture program and its DLLs next to the engine and the sandbox launcher (engine/_build/windows-release/bin),
#                 where the desktop program finds it in development
#
# The libraries are built once, as static libraries, into render/_build/prefix and reused until a pinned source or an
# option changes. Nothing is loaded from the network: every option that would fetch sources is off, and the proxy and git
# settings below make a hidden download fail instead of succeed.
#
# At the end render/scripts/check-licences.mjs checks that only known components with allowed licences were linked.
#
# Output: render/_build/windows-release/bin/halfcube-render.exe (the picture program) and halfcube-render-test.exe (the same core on the
#         command line, for measuring) with the DLLs they need next to them, and render/_build/times.json with the build time of every part.
param([int]$Jobs = 0, [switch]$Clean, [switch]$DepsOnly, [switch]$Install)
$ErrorActionPreference = 'Stop'

$render = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$repo = (Resolve-Path (Join-Path $render '..')).Path
$deps = Join-Path $repo 'engine\_deps\render'
$buildRoot = Join-Path $render '_build'
$prefix = Join-Path $buildRoot 'prefix'
$stamps = Join-Path $buildRoot 'stamps'
$logs = Join-Path $buildRoot 'logs'
$timesFile = Join-Path $buildRoot 'times.json'
if ($Jobs -le 0) { $Jobs = [Environment]::ProcessorCount }
. (Join-Path $repo 'engine\scripts\vsenv.ps1')

# A download during the build must fail.
foreach ($name in 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY') { Set-Item "Env:$name" 'http://127.0.0.1:9' }
$env:GIT_ALLOW_PROTOCOL = 'file'

if ($Clean -and (Test-Path $buildRoot)) { Remove-Item -Recurse -Force $buildRoot }
foreach ($dir in $prefix, $stamps, $logs) { New-Item -ItemType Directory -Force $dir | Out-Null }

$times = @{}
if (Test-Path $timesFile) {
    (Get-Content -Raw $timesFile | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $times[$_.Name] = $_.Value }
}
function Save-Time([string]$Name, [double]$Seconds) {
    $times[$Name] = [Math]::Round($Seconds, 1)
    [IO.File]::WriteAllText($timesFile, (($times | ConvertTo-Json) + "`n"))
}

# Runs a program with its output in a log file; on failure the end of the log is shown.
function Invoke-Logged([string]$Log, [string]$Exe, [string[]]$Arguments) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & $Exe @Arguments 2>&1 | ForEach-Object { if ($_ -is [Management.Automation.ErrorRecord]) { $_.Exception.Message -replace '^System\.Management\..*RemoteException$', '' } else { $_ } } | Out-File -Append -Encoding utf8 $Log
    $code = $LASTEXITCODE
    $ErrorActionPreference = $previous
    if ($code -ne 0) {
        Get-Content $Log -Tail 60 | Write-Host
        throw "$Exe failed with exit code $code; full log: $Log"
    }
}

function Get-Pin([string]$Id) {
    $pin = Join-Path $deps "$Id\.halfcube-pin"
    if (-not (Test-Path $pin)) { throw "Component '$Id' is missing. Run engine/scripts/fetch-deps.ps1 -Group render first." }
    return (Get-Content -Raw $pin).Trim()
}

# Records which files a build compiled and read, for the licence check.
function Save-Inputs([string]$Name, [string]$Build) {
    $inputs = Join-Path $buildRoot 'inputs'
    New-Item -ItemType Directory -Force $inputs | Out-Null
    $utf8 = New-Object Text.UTF8Encoding($false)
    [IO.File]::WriteAllLines((Join-Path $inputs "$Name.deps.txt"), [string[]]@(& ninja -C $Build -t deps), $utf8)
    [IO.File]::WriteAllLines((Join-Path $inputs "$Name.compile.json"), [string[]]@(& ninja -C $Build --quiet -t compdb), $utf8)
}

function To-CMakePath([string]$Path) { return $Path.Replace('\', '/') }
$p = To-CMakePath $prefix

$common = @('-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release', "-DCMAKE_INSTALL_PREFIX=$p", "-DCMAKE_PREFIX_PATH=$p",
    '-DCMAKE_INSTALL_LIBDIR=lib', '-DBUILD_SHARED_LIBS=OFF', '-DBUILD_TESTING=OFF', '-DCMAKE_POLICY_DEFAULT_CMP0091=NEW',
    '-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL', '-DFETCHCONTENT_FULLY_DISCONNECTED=ON',
    '-DCMAKE_FIND_USE_PACKAGE_REGISTRY=OFF',
    # Control Flow Guard, as in render/CMakeLists.txt.
    '-DCMAKE_C_FLAGS_INIT=/guard:cf', '-DCMAKE_CXX_FLAGS_INIT=/guard:cf')
$zlib = @("-DZLIB_INCLUDE_DIR=$p/include", "-DZLIB_LIBRARY=$p/lib/libzs.lib")

# OpenImageIO reads and writes only these formats: PNG, JPEG, Radiance HDR and OpenEXR.
$formatsOff = 'bmp', 'cineon', 'dds', 'dicom', 'dpx', 'ffmpeg', 'fits', 'gif', 'heif', 'ico', 'iff', 'jpeg2000', 'jpegxl',
    'null', 'openvdb', 'pnm', 'psd', 'ptex', 'r3d', 'raw', 'rla', 'sgi', 'softimage', 'targa', 'term', 'tiff', 'webp', 'zfile'
$packagesOff = 'JXL', 'libuhdr', 'Freetype', 'OpenCV', 'TBB', 'DCMTK', 'FFmpeg', 'GIF', 'Libheif', 'LibRaw', 'OpenJPEG',
    'openjph', 'OpenVDB', 'Ptex', 'WebP', 'R3DSDK', 'Nuke', 'BZip2', 'QT', 'PYTHON', 'CCACHE'

# In build order: every part comes after the parts it needs.
$parts = @(
    @{ id = 'zlib'; options = @('-DZLIB_BUILD_TESTING=OFF', '-DZLIB_BUILD_SHARED=OFF') }
    @{ id = 'libdeflate'; options = @('-DLIBDEFLATE_BUILD_SHARED_LIB=OFF', '-DLIBDEFLATE_BUILD_GZIP=OFF') }
    @{ id = 'zstd'; source = 'build\cmake'; options = @('-DZSTD_BUILD_PROGRAMS=OFF', '-DZSTD_BUILD_SHARED=OFF', '-DZSTD_BUILD_TESTS=OFF',
            '-DZSTD_LEGACY_SUPPORT=OFF') }
    @{ id = 'pugixml'; options = @() }
    @{ id = 'fmt'; options = @('-DFMT_DOC=OFF', '-DFMT_TEST=OFF', '-DFMT_INSTALL=ON') }
    @{ id = 'robin-map'; options = @('-DTSL_ROBIN_MAP_ENABLE_INSTALL=ON') }
    @{ id = 'expat'; source = 'expat'; options = @('-DEXPAT_BUILD_TOOLS=OFF', '-DEXPAT_BUILD_EXAMPLES=OFF', '-DEXPAT_BUILD_TESTS=OFF',
            '-DEXPAT_SHARED_LIBS=OFF', '-DEXPAT_BUILD_DOCS=OFF', '-DEXPAT_BUILD_PKGCONFIG=OFF') }
    @{ id = 'yaml-cpp'; options = @('-DYAML_CPP_BUILD_TOOLS=OFF', '-DYAML_CPP_BUILD_TESTS=OFF', '-DYAML_CPP_BUILD_CONTRIB=OFF',
            '-DYAML_CPP_FORMAT_SOURCE=OFF') }
    @{ id = 'pystring'; options = @() }
    # The assembler part would need NASM, which is no part of Visual Studio.
    @{ id = 'libjpeg-turbo'; options = @('-DENABLE_SHARED=OFF', '-DWITH_SIMD=OFF', '-DWITH_TOOLS=OFF', '-DWITH_TESTS=OFF',
            '-DWITH_TURBOJPEG=OFF', '-DWITH_CRT_DLL=ON') }
    @{ id = 'libpng'; needs = @('zlib'); options = @('-DPNG_SHARED=OFF', '-DPNG_TESTS=OFF', '-DPNG_TOOLS=OFF') + $zlib }
    # OpenImageIO asks for the library, but its TIFF format is off: no codecs, so nothing further is needed.
    @{ id = 'libtiff'; options = @('-Dtiff-tools=OFF', '-Dtiff-tests=OFF', '-Dtiff-contrib=OFF', '-Dtiff-docs=OFF', '-Dtiff-cxx=OFF',
            '-Dtiff-opengl=OFF', '-Dsphinx=OFF', '-Dzlib=OFF', '-Dlibdeflate=OFF', '-Dpixarlog=OFF', '-Djpeg=OFF', '-Dold-jpeg=OFF',
            '-Djpeg12=OFF', '-Djbig=OFF', '-Dlerc=OFF', '-Dlzma=OFF', '-Dzstd=OFF', '-Dwebp=OFF') }
    @{ id = 'minizip-ng'; needs = @('zlib'); options = @('-DMZ_FETCH_LIBS=OFF', '-DMZ_FORCE_FETCH_LIBS=OFF', '-DMZ_BZIP2=OFF', '-DMZ_LZMA=OFF',
            '-DMZ_PPMD=OFF', '-DMZ_ZSTD=OFF', '-DMZ_OPENSSL=OFF', '-DMZ_ICONV=OFF', '-DMZ_PKCRYPT=OFF', '-DMZ_WZAES=OFF', '-DMZ_COMPAT=OFF') + $zlib }
    @{ id = 'imath'; options = @('-DPYTHON=OFF', '-DPYBIND11=OFF') }
    @{ id = 'openexr'; needs = @('imath', 'libdeflate'); options = @('-DOPENEXR_BUILD_TOOLS=OFF', '-DOPENEXR_INSTALL_TOOLS=OFF',
            '-DOPENEXR_BUILD_EXAMPLES=OFF', '-DOPENEXR_INSTALL_DOCS=OFF', '-DOPENEXR_TEST_LIBRARIES=OFF', '-DOPENEXR_TEST_TOOLS=OFF',
            '-DOPENEXR_TEST_PYTHON=OFF', '-DOPENEXR_FORCE_INTERNAL_DEFLATE=OFF', '-DOPENEXR_FORCE_INTERNAL_IMATH=OFF') }
    @{ id = 'opencolorio'; needs = @('zlib', 'minizip-ng', 'expat', 'yaml-cpp', 'pystring', 'imath'); options = @('-DOCIO_INSTALL_EXT_PACKAGES=NONE',
            '-DOCIO_BUILD_APPS=OFF', '-DOCIO_BUILD_PYTHON=OFF', '-DOCIO_BUILD_TESTS=OFF', '-DOCIO_BUILD_GPU_TESTS=OFF', '-DOCIO_BUILD_DOCS=OFF',
            '-DOCIO_BUILD_OPENFX=OFF', '-DOCIO_BUILD_NUKE=OFF', '-DOCIO_BUILD_JAVA=OFF') + $zlib }
    @{ id = 'openimageio'; needs = @('zlib', 'imath', 'openexr', 'libjpeg-turbo', 'libpng', 'libtiff', 'libdeflate', 'opencolorio', 'pugixml', 'robin-map', 'fmt')
        options = @('-DOpenImageIO_BUILD_MISSING_DEPS=', '-DOpenImageIO_BUILD_TOOLS=OFF', '-DOpenImageIO_BUILD_TESTS=OFF',
            '-DBUILD_DOCS=OFF', '-DINSTALL_DOCS=OFF', '-DINSTALL_FONTS=OFF', '-DEMBEDPLUGINS=ON', '-DSTOP_ON_WARNING=OFF',
            '-DUSE_EXTERNAL_PUGIXML=ON', '-DUSE_SIMD=sse4.2') + $zlib +
            ($formatsOff | ForEach-Object { "-DENABLE_$_=OFF" }) + ($packagesOff | ForEach-Object { "-DUSE_$_=OFF" }) }
)

$keys = @{}
$total = [Diagnostics.Stopwatch]::StartNew()
foreach ($part in $parts) {
    $id = $part.id
    # A part is built again when its source, its options, the compiler or a part it needs changed.
    $key = "$(Get-Pin $id) | msvc $env:VCToolsVersion | " + (($common + $part.options) -join ' ').Replace($p, '<prefix>')
    foreach ($need in @($part.needs | Where-Object { $_ })) { $key += " | $need=" + $keys[$need] }
    $sha = [Security.Cryptography.SHA256]::Create()
    $keys[$id] = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($key)) | Select-Object -First 12 | ForEach-Object { $_.ToString('x2') })
    $stamp = Join-Path $stamps $id
    if ((Test-Path $stamp) -and ((Get-Content -Raw $stamp).Trim() -eq $keys[$id])) {
        Write-Host "present    $id"
        if (-not (Test-Path (Join-Path $buildRoot "inputs\$id.deps.txt"))) { Save-Inputs $id (Join-Path $buildRoot "libs\$id") }
        continue
    }

    Write-Host "building   $id ..."
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $build = Join-Path $buildRoot "libs\$id"
    $log = Join-Path $logs "$id.log"
    if (Test-Path $build) { Remove-Item -Recurse -Force $build }
    if (Test-Path $log) { Remove-Item -Force $log }
    if (Test-Path $stamp) { Remove-Item -Force $stamp }
    $source = Join-Path $deps $id
    if ($part.source) { $source = Join-Path $source $part.source }
    Invoke-Logged $log 'cmake' (@('-S', $source, '-B', $build) + $common + $part.options)
    Invoke-Logged $log 'cmake' @('--build', $build, '--parallel', "$Jobs")
    Invoke-Logged $log 'cmake' @('--install', $build)
    Save-Inputs $id $build
    [IO.File]::WriteAllText($stamp, $keys[$id] + "`n")
    Save-Time $id $clock.Elapsed.TotalSeconds
    Write-Host ("built      {0} ({1:N1} s)" -f $id, $clock.Elapsed.TotalSeconds)
}
if ($DepsOnly) { return }

$build = Join-Path $buildRoot 'windows-release'
$log = Join-Path $logs 'cycles.log'
if (Test-Path $log) { Remove-Item -Force $log }
Write-Host 'building   cycles ...'
$clock = [Diagnostics.Stopwatch]::StartNew()
Invoke-Logged $log 'cmake' @('-S', $render, '-B', $build, '-G', 'Ninja', '-DCMAKE_BUILD_TYPE=Release', "-DHALFCUBE_RENDER_PREFIX=$p",
    "-DHALFCUBE_RENDER_DEPS=$(To-CMakePath $deps)")
$cyclesTargets = 'cycles_session', 'cycles_scene', 'cycles_device', 'cycles_bvh', 'cycles_subd', 'cycles_graph', 'cycles_util', 'extern_sky'
Invoke-Logged $log 'cmake' (@('--build', $build, '--parallel', "$Jobs", '--target') + $cyclesTargets)
$seconds = $clock.Elapsed.TotalSeconds
# A run that only checks that everything is current must not replace the time of the real build.
if ($seconds -gt 30 -or -not $times.ContainsKey('cycles')) { Save-Time 'cycles' $seconds }
$clock.Restart()
Invoke-Logged $log 'cmake' @('--build', $build, '--parallel', "$Jobs")
if ($clock.Elapsed.TotalSeconds -gt 5 -or -not $times.ContainsKey('test-program')) { Save-Time 'test-program' $clock.Elapsed.TotalSeconds }

Save-Inputs 'cycles' $build

if (Get-Command node -ErrorAction SilentlyContinue) {
    & node (Join-Path $PSScriptRoot 'check-licences.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'The licence check failed.' }
} else { Write-Host 'node not found, the licence check was skipped' }

$files = Get-ChildItem (Join-Path $build 'bin') -File | Where-Object { $_.Extension -in '.exe', '.dll' }
foreach ($file in $files) { '{0,12:N0}  {1}' -f $file.Length, $file.Name }
'built in {0:N1} s, {1:N0} bytes in {2} files: {3}' -f $total.Elapsed.TotalSeconds, ($files | Measure-Object Length -Sum).Sum, $files.Count, (Join-Path $build 'bin')

if ($Install) {
    $target = Join-Path $repo 'engine\_build\windows-release\bin'
    if (-not (Test-Path $target)) { throw "The engine is not built yet: $target is missing. Run engine/scripts/build-windows.ps1 first." }
    $needed = @($files | Where-Object { $_.Name -ne 'halfcube-render-test.exe' })
    foreach ($file in $needed) { Copy-Item $file.FullName $target -Force }
    'copied {0} files to {1}' -f $needed.Count, $target
}
