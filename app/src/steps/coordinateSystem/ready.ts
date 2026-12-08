// Whether a new coordinate system is offered to the user yet. Off, the tool is not in the toolbar (screens/main/toolbar/coordinate-system.ts), the
// dialog does not start (ui.tsx) and the command coordinateSystem.create is unavailable (commands.ts); a document that already has a coordinate
// system still loads, shows it and lets it be edited. It is switched on together with an engine that builds the step: an older one answers
// unsupported_feature.
export const COORDINATE_SYSTEM_READY: boolean = true;
