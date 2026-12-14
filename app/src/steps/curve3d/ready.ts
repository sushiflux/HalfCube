// Whether a new 3D curve is offered to the user yet. Off, the tool is not in the toolbar, the dialog does not start and the command curve3d.create is
// unavailable; a document that already has a 3D curve still loads, shows it and lets it be edited. It is switched on together with an engine that
// builds the step: an older one answers unsupported_feature.
export const CURVE3D_READY: boolean = true;
