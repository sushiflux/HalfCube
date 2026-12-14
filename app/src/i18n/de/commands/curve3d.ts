// The titles of the commands of the 3D curve (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  curve3d: {
    create: "3D-Kurve anlegen",
    edit: "3D-Kurve bearbeiten",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    curve3d: typeof texts;
  }
}

export default texts;
