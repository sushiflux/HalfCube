#!/bin/bash
# Runs inside the emscripten/emsdk container started by engine/scripts/build-wasm.ps1 (or by CI through scripts/ci/build-wasm-linux.sh).
# Without DEMO=1 a probe build: it shows that the engine still compiles and links for WebAssembly, and nothing from it is shipped or
# published. DEMO=1 builds the engine of the browser demo: without the import and export of other file formats, and with the texts the
# Emscripten runtime parts in the module ask for (the demo carries them in its notices).
# Expects:  /work/src        repository subset: engine/ (sources, cmake, _deps without occt-src), version.txt,
#                            third_party/manifest.json
#           /work/occt-src   OCCT sources, unless /work/occt-install/.halfcube-occt exists (prebuilt static OCCT)
# Produces: /work/out/halfcube-engine.mjs, halfcube-engine.wasm, build logs and times; with DEMO=1 also /work/out/licenses/.
# Environment: JOBS (default 8), DEMO=1 (see above), TEST_COMMANDS=1 builds the test commands diagnostics.crash and diagnostics.hang.
set -euo pipefail
JOBS="${JOBS:-8}"
mkdir -p /work/out
exec > >(tee /work/out/wasm-build.log) 2>&1

emcc --version | head -1
cmake --version | head -1
GEN="Unix Makefiles"; BUILD_TOOL=(make -k -j "$JOBS") # -k: one run names every error
if command -v ninja >/dev/null; then GEN=Ninja; BUILD_TOOL=(ninja -j "$JOBS"); fi
echo "generator: $GEN"

# OCCT as static WebAssembly libraries. Same modules as the Windows build (engine/scripts/build-windows.ps1).
#   -include mutex          NCollection_IncAllocator.cxx uses std::lock_guard but includes only <shared_mutex>;
#                           libc++ does not pull in <mutex> from there.
#   -fwasm-exceptions       native WebAssembly exception handling, must match the engine.
#   -UOCC_CONVERT_SIGNALS   OCCT defines it for every non-MSVC target; signal conversion has no meaning in
#                           WebAssembly and does not link with -fwasm-exceptions.
OCCT_CXX_FLAGS="-include mutex -fwasm-exceptions -UOCC_CONVERT_SIGNALS"
OCCT_STAMP="OCCT 8.0.2 static wasm; flags: $OCCT_CXX_FLAGS"
if [ -f /work/occt-install/.halfcube-occt ] && [ "$(cat /work/occt-install/.halfcube-occt)" = "$OCCT_STAMP" ]; then
  echo "using the prebuilt OCCT in /work/occt-install"
  echo "occt_build_s=0.0" > /work/out/occt-times.txt
else
  [ -d /work/occt-src ] || { echo "error: neither a matching prebuilt OCCT in /work/occt-install nor sources in /work/occt-src" >&2; exit 2; }
  rm -rf /work/occt-install /work/occt-build
  t0=$(date +%s.%N)
  emcmake cmake -S /work/occt-src -B /work/occt-build -G "$GEN" \
    -DCMAKE_CXX_FLAGS="$OCCT_CXX_FLAGS" \
    -DCMAKE_BUILD_TYPE=Release -DBUILD_LIBRARY_TYPE=Static -DBUILD_CPP_STANDARD=C++20 \
    -DINSTALL_DIR=/work/occt-install \
    -DBUILD_MODULE_FoundationClasses=ON -DBUILD_MODULE_ModelingData=ON -DBUILD_MODULE_ModelingAlgorithms=ON \
    -DBUILD_MODULE_DataExchange=ON -DBUILD_MODULE_Visualization=OFF -DBUILD_MODULE_ApplicationFramework=OFF \
    -DBUILD_MODULE_Draw=OFF -DBUILD_DOC_Overview=OFF -DBUILD_GTEST=OFF \
    -DUSE_FREETYPE=OFF -DUSE_TK=OFF -DUSE_XLIB=OFF -DUSE_OPENGL=OFF -DUSE_GLES2=OFF \
    -DUSE_FREEIMAGE=OFF -DUSE_FFMPEG=OFF -DUSE_OPENVR=OFF -DUSE_RAPIDJSON=OFF -DUSE_DRACO=OFF \
    -DUSE_TBB=OFF -DUSE_VTK=OFF -DUSE_EIGEN=OFF > /work/out/occt-configure.log
  ( cd /work/occt-build && "${BUILD_TOOL[@]}" ) > /work/out/occt-build.log 2>&1 || { tail -60 /work/out/occt-build.log; exit 1; }
  ( cd /work/occt-build && cmake --install . ) > /work/out/occt-install.log
  t1=$(date +%s.%N)
  echo "$OCCT_STAMP" > /work/occt-install/.halfcube-occt
  awk "BEGIN{printf \"occt_build_s=%.1f\n\", $t1-$t0}" | tee /work/out/occt-times.txt
  # Proof that the signal macro really ends up undefined: -U must come after OCCT's own -D on the command line.
  flags=$(find /work/occt-build -path '*TKernel*' -name flags.make | head -1)
  if [ -n "$flags" ]; then grep -E "^CXX_(DEFINES|FLAGS)" "$flags" > /work/out/occt-tkernel-flags.txt; fi
fi

CFG=$(dirname "$(find /work/occt-install -name OpenCASCADEConfig.cmake | head -1)")
TEST=OFF; [ "${TEST_COMMANDS:-0}" = 1 ] && TEST=ON
# The demo stays below half of what a browser tab can address, so a model that is too large ends in an error instead of a slow computer.
EXCHANGE=ON; MAX_MEMORY=4GB; [ "${DEMO:-0}" = 1 ] && EXCHANGE=OFF && MAX_MEMORY=2GB
t2=$(date +%s.%N)
emcmake cmake -S /work/src/engine -B /work/engine-build -G "$GEN" -DCMAKE_BUILD_TYPE=Release \
  -DOpenCASCADE_DIR="$CFG" -DCMAKE_FIND_ROOT_PATH_MODE_PACKAGE=BOTH \
  -DHALFCUBE_BUILD_TESTS=OFF -DHALFCUBE_TEST_COMMANDS=$TEST -DHALFCUBE_FILE_EXCHANGE=$EXCHANGE -DHALFCUBE_WASM_MAX_MEMORY=$MAX_MEMORY > /work/out/engine-configure.log \
  || { cat /work/out/engine-configure.log; exit 1; }
( cd /work/engine-build && "${BUILD_TOOL[@]}" ) > /work/out/engine-build.log 2>&1 || { cat /work/out/engine-build.log; exit 1; }
t3=$(date +%s.%N)
awk "BEGIN{printf \"engine_build_s=%.1f\n\", $t3-$t2}" | tee /work/out/engine-times.txt

cp /work/engine-build/bin/halfcube-engine.mjs /work/engine-build/bin/halfcube-engine.wasm /work/out/

if [ "${DEMO:-0}" = 1 ]; then
  # The texts of the runtime parts that are linked into the module or generated around it, under the names the notices use.
  EM=$(dirname "$(readlink -f "$(command -v emcc)")")
  mkdir -p /work/out/licenses
  cp "$EM/LICENSE" /work/out/licenses/emscripten.txt
  cp "$EM/system/lib/libc/musl/COPYRIGHT" /work/out/licenses/musl.txt
  cp "$EM/system/lib/libcxx/LICENSE.TXT" /work/out/licenses/llvm-libcxx.txt
  cp "$EM/system/lib/libcxxabi/LICENSE.TXT" /work/out/licenses/llvm-libcxxabi.txt
  cp "$EM/system/lib/libunwind/LICENSE.TXT" /work/out/licenses/llvm-libunwind.txt
  cp "$EM/system/lib/compiler-rt/LICENSE.TXT" /work/out/licenses/llvm-compiler-rt.txt
fi

stat -c "%s %n" /work/out/halfcube-engine.mjs /work/out/halfcube-engine.wasm
gzip -9 -c /work/out/halfcube-engine.wasm | wc -c | awk '{print "wasm_gzip_bytes=" $1}'
echo done
