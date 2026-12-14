#!/usr/bin/env bash
# Builds the WebAssembly engine on a Linux CI runner: the same container image and the same in-container script
# (engine/docker/wasm-build.sh) as engine/scripts/build-wasm.ps1, but with bind mounts instead of docker cp.
#
#   EMSDK_IMAGE=<image@digest> bash scripts/ci/build-wasm-linux.sh
#
# Needs engine/_deps/{freecad,eigen,boost,nlohmann-json} (engine/scripts/fetch-deps.sh) and either a restored
# engine/_build/occt-wasm-install (CI cache) or engine/_deps/occt-src.
# Output: engine/_build/wasm/ (module and logs). When OCCT had to be built, it is copied to
# engine/_build/occt-wasm-install so the workflow can cache it.
set -euo pipefail

: "${EMSDK_IMAGE:?EMSDK_IMAGE must name the emscripten/emsdk image (with digest)}"
repo=$(cd "$(dirname "$0")/../.." && pwd)
engine="$repo/engine"
occt_install="$engine/_build/occt-wasm-install"
out="$engine/_build/wasm"
rm -rf "$out"
mkdir -p "$out"

mounts=(-v "$repo:/work/src:ro" -v "$out:/work/out")
if [ -f "$occt_install/.halfcube-occt" ]; then
  echo "using the cached WebAssembly OCCT in $occt_install"
  mounts+=(-v "$occt_install:/work/occt-install:ro")
else
  [ -f "$engine/_deps/occt-src/.halfcube-pin" ] || { echo "build-wasm-linux.sh: no cached OCCT and no engine/_deps/occt-src" >&2; exit 1; }
  echo "building OCCT for WebAssembly from source"
  mounts+=(-v "$engine/_deps/occt-src:/work/occt-src:ro")
fi

# After the build: hand a freshly built OCCT out (/work/occt-build exists only when OCCT was compiled here), then give the files to the runner user.
# The OCCT is handed out even when the engine build failed: it is the 20 minute part and its stamp file is written only after a complete
# install, so the workflow can cache it and the next run after a fix does not build it again.
code=0
docker run --rm "${mounts[@]}" -e "JOBS=$(nproc)" -e TEST_COMMANDS=0 -e "HOST_UID=$(id -u)" -e "HOST_GID=$(id -g)" \
  "$EMSDK_IMAGE" bash -c '
    set -euo pipefail
    code=0
    bash /work/src/engine/docker/wasm-build.sh || code=$?
    if [ -d /work/occt-build ] && [ -f /work/occt-install/.halfcube-occt ]; then
      cp -a /work/occt-install /work/out/occt-install
    fi
    chown -R "$HOST_UID:$HOST_GID" /work/out
    exit "$code"' || code=$?

# A freshly built OCCT comes out as out/occt-install; move it next to the other build trees for the cache step.
if [ -d "$out/occt-install" ]; then
  rm -rf "$occt_install"
  mv "$out/occt-install" "$occt_install"
fi
[ "$code" = 0 ] || { echo "build-wasm-linux.sh: the build in the container failed (exit $code)" >&2; exit "$code"; }

for f in halfcube-engine.mjs halfcube-engine.wasm; do
  [ -f "$out/$f" ] || { echo "build-wasm-linux.sh: $f was not produced" >&2; exit 1; }
done
ls -l "$out/halfcube-engine.mjs" "$out/halfcube-engine.wasm"
