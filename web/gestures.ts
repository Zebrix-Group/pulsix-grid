import type { XY } from "./basic.ts";

type Handlers = {
  pan: (dx: number, dy: number) => void;
  zoom: (by: number, at?: XY) => void;
  fit: () => void;
  pick: (at: XY) => void;
  /** The pointer's place while nothing is held, or nothing once it leaves. */
  hover?: (at?: XY) => void;
};
/** Drag, pinch, wheel, tap and keys for the maps drawn on a 2D canvas. */
export function gestures(el: HTMLCanvasElement, on: Handlers) {
  const point = (e: MouseEvent): XY => {
    const r = el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const pointers = new Map<number, XY>();
  let tap: XY | undefined;
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    el.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, point(e));
    tap = pointers.size === 1 ? point(e) : undefined;
    on.hover?.();
  };
  const move = (e: PointerEvent) => {
    const prev = pointers.get(e.pointerId);
    const next = point(e);
    if (!prev) {
      if (e.pointerType === "mouse") on.hover?.(next);
      return;
    }
    const second = Array.from(pointers).find(([id]) => id !== e.pointerId)?.[1];
    if (second) {
      const dist = ([x, y]: XY) => Math.hypot(x - second[0], y - second[1]);
      if (dist(prev) > 1) on.zoom(dist(next) / dist(prev), second);
    } else {
      on.pan(next[0] - prev[0], next[1] - prev[1]);
      if (tap && Math.hypot(tap[0] - next[0], tap[1] - next[1]) > 5)
        tap = undefined;
    }
    pointers.set(e.pointerId, next);
  };
  const up = (e: PointerEvent) => {
    if (pointers.delete(e.pointerId) && tap && e.type === "pointerup")
      on.pick(point(e));
    tap = undefined;
  };
  const leave = () => on.hover?.();
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    on.zoom(
      Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * 0.003),
      point(e),
    );
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === "Home") on.fit();
    else if (e.key === "+" || e.key === "=") on.zoom(1.5);
    else if (e.key === "-") on.zoom(1 / 1.5);
    else if (e.key === "ArrowLeft") on.pan(60, 0);
    else if (e.key === "ArrowRight") on.pan(-60, 0);
    else if (e.key === "ArrowDown") on.pan(0, -60);
    else if (e.key === "ArrowUp") on.pan(0, 60);
    else return;
    e.preventDefault();
  };
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("pointerleave", leave);
  el.addEventListener("keydown", key);
  return () => {
    el.removeEventListener("wheel", wheel);
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
    el.removeEventListener("pointerleave", leave);
    el.removeEventListener("keydown", key);
  };
}
