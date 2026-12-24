// What the strict readers of the protocol cannot say because it needs several fields: do the buffers of a scene have the size their counts say, do the
// indexes name something, are the sums within the limits. The picture program checks the same again (engine/src/render/scene.cpp).
import { MAX_RENDER_PIXELS, MAX_RENDER_TRIANGLES, MAX_RENDER_VERTICES, RenderProtocolError, type RenderSize, type SceneMessage } from "./generated/protocol.ts";

export function checkSize(size: RenderSize, path = "render.size"): void {
  if (size.width * size.height > MAX_RENDER_PIXELS) throw new RenderProtocolError(path, `has ${size.width * size.height} pixels, allowed are ${MAX_RENDER_PIXELS}`);
}

export function checkScene(scene: Pick<SceneMessage, "meshes" | "instances" | "looks">): void {
  let vertices = 0, triangles = 0;
  scene.meshes.forEach((mesh, i) => {
    const path = `scene.meshes[${i}]`;
    vertices += mesh.vertexCount;
    triangles += mesh.triangleCount;
    const bytes: [string, { byteLength: number } | undefined, number][] = [
      ["positions", mesh.positions, mesh.vertexCount * 12],
      ["normals", mesh.normals, mesh.vertexCount * 12],
      ["indices", mesh.indices, mesh.triangleCount * 12],
      ["triangleLooks", mesh.triangleLooks, mesh.triangleCount * 4],
    ];
    for (const [name, buffer, wanted] of bytes) if (buffer && buffer.byteLength !== wanted) throw new RenderProtocolError(`${path}.${name}`, `has ${buffer.byteLength} bytes instead of ${wanted}`);
    if (mesh.look >= scene.looks.length) throw new RenderProtocolError(`${path}.look`, "names no look");
  });
  if (vertices > MAX_RENDER_VERTICES) throw new RenderProtocolError("scene.meshes", `have ${vertices} points together, allowed are ${MAX_RENDER_VERTICES}`);
  if (triangles > MAX_RENDER_TRIANGLES) throw new RenderProtocolError("scene.meshes", `have ${triangles} triangles together, allowed are ${MAX_RENDER_TRIANGLES}`);
  scene.instances.forEach((instance, i) => {
    if (instance.mesh >= scene.meshes.length) throw new RenderProtocolError(`scene.instances[${i}].mesh`, "names no mesh");
  });
}
