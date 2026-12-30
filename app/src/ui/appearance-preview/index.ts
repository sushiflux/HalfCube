// The picture of an appearance, for every dialog and list that shows one (the dialog "Erscheinungsbild", the management dialog, the tree).
//
//   AppearanceSphere     a ball: <AppearanceSphere look={{ color, metalness, roughness } | null} size={30} ground="light" | "dark" />
//                        look null shows the empty ring; the ball is drawn once per set of values and kept (sphere-cache.ts).
//   renderSphere         the pure drawing (RGBA pixels) for tests and for places without React.
export { AppearanceSphere, SPHERE_DENSITY, type AppearanceSphereProps } from "./AppearanceSphere.tsx";
export { renderSphere, type SphereGround, type SphereLook, type SpherePixels } from "./render-sphere.ts";
export { clearSphereCache, SPHERE_CACHE_LIMIT, sphereCacheStats, sphereImage, sphereKey } from "./sphere-cache.ts";
