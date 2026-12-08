// The titles of the commands of the coordinate system (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  coordinateSystem: {
    create: "Koordinatensystem anlegen",
    edit: "Koordinatensystem bearbeiten",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    coordinateSystem: typeof texts;
  }
}

export default texts;
