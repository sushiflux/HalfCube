import { describe, expect, it } from "vitest";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { nameableBodies, previewRefusal, refusalOfName } from "../../../app/src/steps/common/preview-pick.ts";

const timeline = [{ id: "f1" }, { id: "f2" }, { id: "f3" }];

describe("what a click on the preview of a step can name", () => {
  it("takes the names the step leaves alone and refuses what the step or a later one made", () => {
    const ctx = { featureId: "f2", timeline };
    expect(refusalOfName("f1:side:l1", ctx)).toBeNull();
    expect(refusalOfName("f1:side:l1|f1:end", ctx)).toBeNull();
    expect(refusalOfName("f2:inner:f1:end", ctx)).toBe("madeByStep");
    expect(refusalOfName("f1:side:l1|f2:round:x", ctx)).toBe("madeByStep");
    expect(refusalOfName("f3:end", ctx)).toBe("madeLater");
  });

  it("knows a step that is being made and is not in the timeline yet, and refuses nothing while there is none", () => {
    expect(refusalOfName("f4:end", { featureId: "f4", timeline })).toBe("madeByStep");
    expect(refusalOfName("f3:end", { featureId: "f4", timeline })).toBeNull();
    expect(refusalOfName("f3:end", { featureId: null, timeline })).toBeNull();
  });

  it("does not mix up steps whose ids start alike", () => {
    expect(refusalOfName("f21:end", { featureId: "f2", timeline: [{ id: "f21" }, { id: "f2" }] })).toBeNull();
  });

  it("reads faces and edges of the shown bodies, and lets everything else through", () => {
    const body = { id: "b1", preview: true, faces: [{ name: "f1:end" }, { name: "f2:inner:f1:end" }], edges: [{ name: "f1:end|f2:rim:a" }] } as unknown as BodyView;
    const ctx = { featureId: "f2", timeline };
    expect(previewRefusal({ kind: "face", bodyId: "b1", faceId: 0 }, [body], ctx)).toBeNull();
    expect(previewRefusal({ kind: "face", bodyId: "b1", faceId: 1 }, [body], ctx)).toBe("madeByStep");
    expect(previewRefusal({ kind: "edge", bodyId: "b1", edgeId: 0 }, [body], ctx)).toBe("madeByStep");
    expect(previewRefusal({ kind: "face", bodyId: "gone", faceId: 0 }, [body], ctx)).toBeNull();
    expect(previewRefusal({ kind: "plane", plane: "xy" }, [body], ctx)).toBeNull();
    expect(nameableBodies([body])[0]).toMatchObject({ id: "b1", preview: false });
    const finished = [{ ...body, preview: false }];
    expect(nameableBodies(finished)).toBe(finished);
  });
});
