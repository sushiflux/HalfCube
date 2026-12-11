// The picture of an appearance, for every dialog and list that shows one (the dialog "Darstellung", the management dialog, the tree).
//
//   AppearanceSphere     a ball: <AppearanceSphere look={{ color, metalness, roughness } | null} size={30} ground="light" | "dark" />
//                        look null shows the empty ring; the ball is drawn once per set of values and kept (sphere-cache.ts).
//   AppearancePatches    the two patches (light and dark ground) with a ball each: <AppearancePatches look name ball={92} height={112} />
//   AppearanceValues     the three values with bars: <AppearanceValues look />
//   AppearancePreview    patches, name and (values) the values: <AppearancePreview look name values />
//   renderSphere         the pure drawing (RGBA pixels) for tests and for places without React.
// The texts come from steps.appearance.preview.* and steps.appearance.value.*.
export { AppearanceSphere, SPHERE_DENSITY, type AppearanceSphereProps } from "./AppearanceSphere.tsx";
export { AppearancePatches, AppearancePreview, AppearanceValues, PREVIEW_PATCH, percentOf, type AppearancePreviewProps } from "./AppearancePreview.tsx";
export { renderSphere, type SphereGround, type SphereLook, type SpherePixels } from "./render-sphere.ts";
export { clearSphereCache, SPHERE_CACHE_LIMIT, sphereCacheStats, sphereImage, sphereKey } from "./sphere-cache.ts";
