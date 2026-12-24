// The way of one part, drawn thin over the 3D view while "Bewegungsspur" is on. It only shows: no points, no handles, and the pointer goes through it. The way
// is worked out again when the animation or the model changed (at most once per screen frame: a drag changes it with every pointer move), and put on the screen
// again for every camera.
import { useEffect, useRef, useState } from "react";
import type { Stage } from "../../../animation/index.ts";
import type { Vec3 } from "../../../assembly/placement.ts";
import type { BoundingBox } from "../../../engine/generated/protocol.ts";
import type { inDocument } from "../../../viewport/document-view.ts";
import type { AnimationController } from "./controller.ts";
import { oncePerFrame, trailPoints } from "./trail-model.ts";

export interface AnimationTrailProps {
  viewport: ReturnType<typeof inDocument>;
  controller: AnimationController;
  /** The part (or body) whose way is drawn. */
  part: string;
  boxOf: (body: string) => BoundingBox | undefined;
}

export function AnimationTrail({ viewport, controller, part, boxOf }: AnimationTrailProps) {
  const host = useRef<SVGSVGElement>(null);
  const halo = useRef<SVGPathElement>(null);
  const line = useRef<SVGPathElement>(null);
  const points = useRef<readonly Vec3[]>([]);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let sampled: { motion: unknown; computing: number | null; stage: Stage | null } | null = null;
    const draw = () => {
      const box = host.current?.getBoundingClientRect();
      let path = "";
      if (box) {
        let open = false;
        for (const p of points.current) {
          const c = viewport.worldToClient(p);
          if (!c) {
            open = false;
            continue;
          }
          path += `${open ? "L" : "M"}${(c.x - box.left).toFixed(1)} ${(c.y - box.top).toFixed(1)}`;
          open = true;
        }
      }
      halo.current?.setAttribute("d", path);
      line.current?.setAttribute("d", path);
    };
    const update = () => {
      const motion = controller.player.current();
      const computing = controller.player.get().computing;
      if (!sampled || sampled.motion !== motion || sampled.computing !== computing) {
        const stage = motion?.stage ?? null;
        sampled = { motion, computing, stage };
        points.current = motion && stage ? trailPoints(stage, (time) => controller.player.pictureAt(time), motion.end, part, boxOf) : [];
        setShown(points.current.length > 0);
      }
      draw();
    };
    update();
    const next = oncePerFrame(update, (cb) => requestAnimationFrame(cb), (frame) => cancelAnimationFrame(frame));
    const offTime = controller.player.onTime(next.ask);
    const offView = viewport.on("view", draw);
    const resize = new ResizeObserver(draw);
    if (host.current) resize.observe(host.current);
    return () => {
      next.stop();
      offTime();
      offView();
      resize.disconnect();
    };
  }, [controller, viewport, part, boxOf]);

  return (
    <svg ref={host} aria-hidden="true" data-testid="animation-trail-view" data-part={part} data-shown={shown ? "" : undefined} className="pointer-events-none absolute inset-0 z-[4] size-full overflow-hidden">
      <path ref={halo} fill="none" className="stroke-viewport" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" />
      <path ref={line} data-testid="animation-trail-path" fill="none" className="stroke-fg" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
