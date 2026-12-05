// German titles of the commands of the primitive steps (box.create, box.edit, cylinder.create ... , defined from steps/primitive-common/commands.ts).
const texts = {
  box: { create: "Quader erstellen", edit: "Quader bearbeiten" },
  cylinder: { create: "Zylinder erstellen", edit: "Zylinder bearbeiten" },
  sphere: { create: "Kugel erstellen", edit: "Kugel bearbeiten" },
  torus: { create: "Torus erstellen", edit: "Torus bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    primitives: typeof texts;
  }
}
