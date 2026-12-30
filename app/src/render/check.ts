// What the strict readers of the protocol cannot say because it needs several fields: do the buffers of a scene have the size their counts say, do the
// indexes name something, are the sums within the limits. The picture program checks the same again (engine/src/render/scene.cpp).
import { MAX_RENDER_PIXELS, MAX_RENDER_TEXTURE_PIXELS, MAX_RENDER_TRIANGLES, MAX_RENDER_VERTICES, RenderProtocolError, type RenderCamera, type RenderInstance, type RenderOwnLamp, type RenderSize, type RenderVec3, type SceneMessage } from "./generated/protocol.ts";

export function checkSize(size: RenderSize, path = "render.size"): void {
  if (size.width * size.height > MAX_RENDER_PIXELS) throw new RenderProtocolError(path, `has ${size.width * size.height} pixels, allowed are ${MAX_RENDER_PIXELS}`);
}

function checkUnit({ x, y, z }: RenderVec3, path: string): void {
  if (!(Math.abs(x * x + y * y + z * z - 1) <= 1e-3)) throw new RenderProtocolError(path, "is no unit vector");
}

function checkSquare(a: RenderVec3, b: RenderVec3, path: string): void {
  if (!(Math.abs(a.x * b.x + a.y * b.y + a.z * b.z) <= 1e-3)) throw new RenderProtocolError(path, "is not square to the other direction");
}

/** The places and the camera of a picture: turns that neither scale nor mirror, a camera that looks somewhere. */
export function checkView(instances: readonly RenderInstance[], camera: RenderCamera, path = "render"): void {
  instances.forEach(({ matrix: m }, i) => {
    const here = `${path}.instances[${i}].matrix`;
    const x = { x: m[0]!, y: m[4]!, z: m[8]! }, y = { x: m[1]!, y: m[5]!, z: m[9]! }, z = { x: m[2]!, y: m[6]!, z: m[10]! };
    for (const column of [x, y, z]) checkUnit(column, here);
    checkSquare(x, y, here);
    const turned = (x.y * y.z - x.z * y.y) * z.x + (x.z * y.x - x.x * y.z) * z.y + (x.x * y.y - x.y * y.x) * z.z;
    if (!(Math.abs(turned - 1) <= 1e-2)) throw new RenderProtocolError(here, "is no turn");
  });
  checkUnit(camera.forward, `${path}.camera.forward`);
  checkUnit(camera.up, `${path}.camera.up`);
  checkSquare(camera.forward, camera.up, `${path}.camera.up`);
  if (camera.far <= camera.near) throw new RenderProtocolError(`${path}.camera.far`, "is not beyond near");
}

/** The lamps of the user: directions that are square to each other, a spot with its cone. */
export function checkOwnLamps(lamps: readonly RenderOwnLamp[] | undefined, path = "render"): void {
  lamps?.forEach((lamp, i) => {
    const here = `${path}.lamps[${i}]`;
    checkUnit(lamp.right, `${here}.right`);
    checkUnit(lamp.up, `${here}.up`);
    checkSquare(lamp.right, lamp.up, `${here}.up`);
    if ((lamp.kind === "spot") !== (lamp.angle !== undefined)) throw new RenderProtocolError(`${here}.angle`, "belongs to a spot and to nothing else");
  });
}

export function checkScene(scene: Pick<SceneMessage, "lamps" | "meshes" | "instances" | "looks" | "textures"> & { light?: Pick<SceneMessage["light"], "surroundings"> }): void {
  let vertices = 0, triangles = 0;
  checkOwnLamps(scene.lamps, "scene");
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
  let pixels = 0;
  scene.textures.forEach((t, i) => {
    const count = t.width * t.height, wanted = t.kind === "color" ? count * 4 : count;
    pixels += count;
    if (t.pixels.byteLength !== wanted) throw new RenderProtocolError(`scene.textures[${i}].pixels`, `has ${t.pixels.byteLength} bytes instead of ${wanted}`);
  });
  if (pixels > MAX_RENDER_TEXTURE_PIXELS) throw new RenderProtocolError("scene.textures", `have ${pixels} pixels together, allowed are ${MAX_RENDER_TEXTURE_PIXELS}`);
  const around = scene.light?.surroundings;
  if (around && around.pixels.byteLength !== around.width * around.height * 4) throw new RenderProtocolError("scene.light.surroundings.pixels", `has ${around.pixels.byteLength} bytes instead of ${around.width * around.height * 4}`);
  scene.looks.forEach(({ surface }, i) => {
    for (const [name, kind] of [["color", "color"], ["roughness", "value"], ["height", "value"]] as const) {
      const at = surface?.[name];
      if (at !== undefined && scene.textures[at]?.kind !== kind) throw new RenderProtocolError(`scene.looks[${i}].surface.${name}`, `names no texture of the kind ${kind}`);
    }
  });
}
