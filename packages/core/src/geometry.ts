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

const near = (a: Pt, b: Pt, eps = 1) => Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;

/** Контур стены с достроенными углами: в узле, где сходятся неколлинеарные стены, конец удлиняется на половину толщины соседа. */
export function wallPolygonJoined(w: Wall, all: Wall[]): Pt[] {
  const d = wallDir(w);
  const ext = (end: Pt) => {
    let e = 0;
    for (const o of all) {
      if (o.id === w.id) continue;
      if (!(near(o.a, end) || near(o.b, end))) continue;
      const od = wallDir(o);
      if (Math.abs(od.x * d.y - od.y * d.x) < 0.1) continue; // коллинеарны
      e = Math.max(e, o.thickness / 2);
    }
    return e;
  };
  const ea = ext(w.a), eb = ext(w.b);
  return wallPolygon({
    a: { x: w.a.x - d.x * ea, y: w.a.y - d.y * ea },
    b: { x: w.b.x + d.x * eb, y: w.b.y + d.y * eb },
    thickness: w.thickness,
  });
}
