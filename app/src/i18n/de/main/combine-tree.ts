// German texts of the browser row of a body that a step took out of the result: "verbraucht von Kombinieren1" (a combine's tool) and
// "entfernt von Entfernen1" (a remove); put into main.tree of the catalogue (core.ts). English has to match this shape exactly (en/main/combine-tree.ts is typed against it).
const texts = {
  tree: {
    endedBy: "verbraucht von {step}",
    endedByRemoved: "entfernt von {step}",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "combine-tree": typeof texts;
  }
}

export default texts;
