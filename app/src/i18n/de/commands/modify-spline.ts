// German titles of the command that closes or opens a spline (sketch.splineClose.modify, model/sketch-modify/spline-close.ts), put into commands.*
// of the catalogue (i18n/core.ts). English has to match this shape exactly (en/commands/modify-spline.ts is typed against it).
const texts = {
  sketch: {
    splineClose: {
      modify: "Spline schließen oder öffnen",
    },
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "modify-spline": typeof texts;
  }
}
