// German titles of the commands of the corner modifications (sketch.<word>.modify, defined from the modules model/sketch-modify/{fillet,chamfer,blend}.ts).
const texts = {
  sketch: {
    fillet: { modify: "Skizze: Ecke abrunden" },
    chamfer: { modify: "Skizze: Ecke fasen" },
    blend: { modify: "Skizze: Verschmelzkurve zwischen zwei Enden" },
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "modify-corner": typeof texts;
  }
}
