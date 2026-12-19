import { dist, wallDir, wallLength } from "./geometry.js";
import type { Project, Pt } from "./schema.js";

/** Шаг сетки по масштабу (px на мм): подбирается так, чтобы ячейка была не меньше ~10 px. */
export function gridStep(pxPerMm: number): number {
  for (const s of [10, 50, 100, 500, 1000, 5000]) if (s * pxPerMm >= 10) return s;
  return 10000;
}

export const snapGrid = (p: Pt, step: number): Pt => ({ x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step });

export interface Snap { p: Pt; kind: "node" | "mid" | "grid" | "none"; wall?: string }

/** Привязка: узлы стен, середины, затем сетка. radius — в мм. */
export function snapPoint(p: Pt, project: Pick<Project, "walls">, o: { radius: number; grid?: number; nodes?: boolean }): Snap {
  if (o.nodes !== false) {
    let best: Snap | null = null, bd = o.radius;
    for (const w of project.walls) {
      const m = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
      for (const [q, kind] of [[w.a, "node"], [w.b, "node"], [m, "mid"]] as const) {
        const d = dist(p, q);
        if (d < bd) { bd = d; best = { p: { ...q }, kind, wall: w.id }; }
      }
    }
    if (best) return best;
  }
  if (o.grid) return { p: snapGrid(p, o.grid), kind: "grid" };
  return { p, kind: "none" };
}

/** Угол к ортогонали: если луч from→p в пределах tolerance градусов от оси (или force), выравнивает. */
export function constrainOrtho(from: Pt, p: Pt, o: { force?: boolean; tolerance?: number } = {}): Pt {
  const dx = p.x - from.x, dy = p.y - from.y;
  const ang = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI);
  const tol = o.tolerance ?? 4;
  const horiz = Math.min(ang, 180 - ang) <= tol, vert = Math.abs(ang - 90) <= tol;
  if (o.force) return Math.abs(dx) >= Math.abs(dy) ? { x: p.x, y: from.y } : { x: from.x, y: p.y };
  if (horiz) return { x: p.x, y: from.y };
  if (vert) return { x: from.x, y: p.y };
  return p;
}

/** Точка на расстоянии length от from в направлении towards (длина вводится с клавиатуры). */
export function withLength(from: Pt, towards: Pt, length: number): Pt {
  const l = dist(from, towards) || 1;
  return { x: from.x + ((towards.x - from.x) / l) * length, y: from.y + ((towards.y - from.y) / l) * length };
}

export const angleDeg = (from: Pt, to: Pt): number => (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;

/** Четыре угла прямоугольника по диагонали (оси стен). */
export function rectCorners(a: Pt, b: Pt): Pt[] {
  return [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }];
}

/** Ближайшая к точке стена и положение вдоль неё (offset от a), если точка не дальше maxDist от оси. */
export function hitWall(project: Pick<Project, "walls">, p: Pt, maxDist: number): { wall: string; offset: number; dist: number } | null {
  let best: { wall: string; offset: number; dist: number } | null = null;
  for (const w of project.walls) {
    const d = wallDir(w), L = wallLength(w);
    const t = (p.x - w.a.x) * d.x + (p.y - w.a.y) * d.y;
    if (t < 0 || t > L) continue;
    const dd = Math.abs((p.x - w.a.x) * -d.y + (p.y - w.a.y) * d.x);
    const lim = Math.max(maxDist, w.thickness / 2);
    if (dd <= lim && (!best || dd < best.dist)) best = { wall: w.id, offset: t, dist: dd };
  }
  return best;
}

/** Растягивает/сдвигает проём так, чтобы он целиком лежал на стене, центр — в offset. */
export function openingOffset(wallLen: number, center: number, width: number): number {
  return Math.max(0, Math.min(wallLen - width, center - width / 2));
}

/** Калибровка подложки по двум точкам: во сколько раз нужно умножить масштаб, чтобы расстояние стало real мм. */
export const calibrationFactor = (a: Pt, b: Pt, realMm: number): number => realMm / (dist(a, b) || 1);
