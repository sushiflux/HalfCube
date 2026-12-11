// The two colours of the rim around a hovered or selected line in the 3D view: a near-black that is not the pure black of the dark themes' view, and
// white. They are the same in every theme and mode (the rim exists to hold a line apart from whatever colour the body has, so it must not follow the
// theme); the view picks one of them per body (viewport/selection-rim.ts).
export const RIM_DARK = "#101418";
export const RIM_LIGHT = "#ffffff";
