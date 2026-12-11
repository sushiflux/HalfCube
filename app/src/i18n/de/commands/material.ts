// The titles of the material commands (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  body: {
    setMaterial: "Material eines Körpers festlegen",
  },
  document: {
    setMassUnit: "Masseneinheit ändern",
  },
  material: {
    open: "Dialog Physisches Material öffnen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    material: typeof texts;
  }
}

export default texts;
