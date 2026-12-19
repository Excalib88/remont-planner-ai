import type { Pt, Wall } from "./schema.js";

export const dist = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);
export const wallLength = (w: Pick<Wall, "a" | "b">): number => dist(w.a, w.b);

/** Единичное направление a→b. */
export function wallDir(w: Pick<Wall, "a" | "b">): Pt {
  const l = wallLength(w);
  return l === 0 ? { x: 0, y: 0 } : { x: (w.b.x - w.a.x) / l, y: (w.b.y - w.a.y) / l };
}

/** Четыре угла стены с учётом толщины (ось по центру). */
export function wallPolygon(w: Pick<Wall, "a" | "b" | "thickness">): Pt[] {
  const d = wallDir(w);
  const n = { x: -d.y * (w.thickness / 2), y: d.x * (w.thickness / 2) };
  return [
    { x: w.a.x + n.x, y: w.a.y + n.y },
    { x: w.b.x + n.x, y: w.b.y + n.y },
    { x: w.b.x - n.x, y: w.b.y - n.y },
    { x: w.a.x - n.x, y: w.a.y - n.y },
  ];
}

/** Площадь многоугольника (формула Гаусса), мм². */
export function polygonArea(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!, b = p[(i + 1) % p.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}
