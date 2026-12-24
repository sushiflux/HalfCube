# Load measurements: large assemblies

Times and memory of HalfCube with large assemblies. Run by hand; neither `npm test` nor `npm run test:e2e` picks these up.

## Assemblies (`scenes.ts`)

| Case | What |
|---|---|
| `a` | 60 different parts, 10 steps each (dimensioned sketch, plate, four holes, boss with bore, fillet, chamfer) |
| `b` | 10 such parts at 60 places |
| `c` | a large project file of your own, named in `HALFCUBE_LOAD_FILE` |

## The whole program (`load.perf.ts`)

Needs the release engine (`engine/scripts/build-windows.ps1`). The windows open inactive on the second monitor, like in the
end-to-end suite. Run it while nothing else is busy.

```sh
npx playwright test -c tests/perf/playwright.config.ts
```

| Variable | Meaning |
|---|---|
| `HALFCUBE_LOAD_CASE` | `a`, `b`, `c` or a list like `a,b` (default: `a,b`, and `c` when a file is named) |
| `HALFCUBE_LOAD_FILE` | path of the project file of case `c` (also read by `engine-timing.ts`) |
| `HALFCUBE_LOAD_REPEAT` | how often each value is taken (default 3) |
| `HALFCUBE_LOAD_FULL_BODIES=1` | every answer brings the names and values of every body, as without `model.sync.omitHeldBodies` (also read by `engine-timing.ts`); to compare |
| `HALFCUBE_LOAD_PROFILE=1` | adds a CPU profile of one dimension change (readable names with `HALFCUBE_E2E_NO_MINIFY=1`) |
| `HALFCUBE_E2E_SKIP_BUILD=1` | reuses the bundles in `_build/e2e` |
| `HALFCUBE_LOAD_STEP` | id of the extrusion that is changed in case `c` |

A case takes about two minutes for `a` and `b` and several minutes for `c`. Results: `_build/perf/assemblies/`.

## The engine alone (`engine-timing.ts`)

```sh
node tests/perf/engine-timing.ts c
```

With the stations inside one `model.sync` (parsing, checking, step keys, writing the answer): build a marked copy of the
engine (the product sources stay as they are) and pass it as second argument.

```sh
powershell -NoProfile -ExecutionPolicy Bypass -File tests/perf/build-marked-engine.ps1
node tests/perf/engine-timing.ts c _build/perf/engine-marked/bin/halfcube-engine.exe
```
