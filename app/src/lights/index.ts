// The lights of a document: what the interface and the views work with.
export { intoBody, lampOnBody, MAX_STRIP_PIECES, type FacePoint, type LampBody, type LampFault, type LampOnBody, type StripPiece } from "./lamp-geometry.ts";
export { DEFAULT_CONE, DEFAULT_LAMP_COLOR, defaultLampSizes, LAMP_RANGES, withLightChange, type AimInput, type LampValues, type LightChange, type LightCommand, type LightEdit, type LightParams, type LightPoint, type LightRefusal, type SeatInput } from "./light-edit.ts";
export { LightEditor, type LightEditorState } from "./light-editor.ts";
export { lampFault, lightList, type LightEntry, type LightGroupEntry, type LightList } from "./light-list.ts";
export { brightnessOf, gradientColours, lampSigns, worldLights, type AreaWorldLight, type GradientColours, type LampSign, type LightScene, type PointWorldLight, type WorldLight } from "./world-lights.ts";
export { LampsInView, type LampsInViewState } from "./lamps-in-view.ts";
