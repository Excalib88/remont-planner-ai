import type { Pt } from "./schema.js";

/** Растр свободного пола комнаты: клетка свободна, если её центр внутри контура комнаты и не внутри препятствия. Нужен для проверок проходимости и «свободного пятна». */
export interface Grid { x0: number; y0: number; step: number; nx: number; ny: number; free: Uint8Array }

export function pointInPoly(pt: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c; }
  return c;
}

export function makeGrid(outline: Pt[], blockers: Pt[][], step = 50): Grid {
  const xs = outline.map((q) => q.x), ys = outline.map((q) => q.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), nx = Math.ceil((Math.max(...xs) - x0) / step), ny = Math.ceil((Math.max(...ys) - y0) / step);
  const free = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) free[j * nx + i] = pointInPoly({ x: x0 + (i + 0.5) * step, y: y0 + (j + 0.5) * step }, outline) ? 1 : 0;
  for (const b of blockers) {
    const bx = b.map((q) => q.x), by = b.map((q) => q.y);
    const i0 = Math.max(0, Math.floor((Math.min(...bx) - x0) / step)), i1 = Math.min(nx - 1, Math.ceil((Math.max(...bx) - x0) / step));
    const j0 = Math.max(0, Math.floor((Math.min(...by) - y0) / step)), j1 = Math.min(ny - 1, Math.ceil((Math.max(...by) - y0) / step));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (pointInPoly({ x: x0 + (i + 0.5) * step, y: y0 + (j + 0.5) * step }, b)) free[j * nx + i] = 0;
  }
  return { x0, y0, step, nx, ny, free };
}

export const cellOf = (g: Grid, pt: Pt): [number, number] => [Math.floor((pt.x - g.x0) / g.step), Math.floor((pt.y - g.y0) / g.step)];

/** Расстояние от центра свободной клетки до ближайшей занятой (мм); у занятых — 0. Приближённое (хэмфер 3-4), с запасом в безопасную сторону. */
export function distanceField(g: Grid): Float32Array {
  const { nx, ny, step } = g, INF = 1e9, d = new Float32Array(nx * ny);
  for (let k = 0; k < d.length; k++) d[k] = g.free[k] ? INF : 0;
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= ny ? 0 : d[j * nx + i]!);
  const a = step, b = step * Math.SQRT2;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (!d[k]) continue; d[k] = Math.min(d[k]!, at(i - 1, j) + a, at(i, j - 1) + a, at(i - 1, j - 1) + b, at(i + 1, j - 1) + b); }
  for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; if (!d[k]) continue; d[k] = Math.min(d[k]!, at(i + 1, j) + a, at(i, j + 1) + a, at(i + 1, j + 1) + b, at(i - 1, j + 1) + b); }
  return d;
}

/** Клетки, достижимые из `from` по клеткам, у которых расстояние до препятствий не меньше `minR` (то есть по проходу шириной ≥ 2·minR). */
export function reach(g: Grid, dist: Float32Array, minR: number, from: [number, number][]): Uint8Array {
  const seen = new Uint8Array(g.nx * g.ny), q: number[] = [];
  const ok = (i: number, j: number) => i >= 0 && j >= 0 && i < g.nx && j < g.ny && dist[j * g.nx + i]! >= minR && !seen[j * g.nx + i];
  for (const [i, j] of from) { // старт в ближайшей подходящей клетке рядом с заданной (точка у двери может лежать вплотную к стене)
    let best: [number, number] | null = null, bd = 1e9;
    for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) if (ok(i + di, j + dj) && di * di + dj * dj < bd) { bd = di * di + dj * dj; best = [i + di, j + dj]; }
    if (best) { seen[best[1] * g.nx + best[0]] = 1; q.push(best[1] * g.nx + best[0]); }
  }
  while (q.length) {
    const k = q.pop()!, i = k % g.nx, j = (k - i) / g.nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (ok(i + di, j + dj)) { seen[(j + dj) * g.nx + i + di] = 1; q.push((j + dj) * g.nx + i + di); }
  }
  return seen;
}

/** Сторона наибольшего свободного квадрата (мм) — «пятно», где можно встать или поиграть. */
export function largestSquare(g: Grid): number {
  const { nx, ny } = g, s = new Int16Array(nx * ny); let best = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (!g.free[k]) continue; s[k] = i && j ? Math.min(s[k - 1]!, s[k - nx]!, s[k - nx - 1]!) + 1 : 1; if (s[k]! > best) best = s[k]!; }
  return best * g.step;
}

/** Доля свободного пола (0…1) от площади комнаты. */
export function freeShare(g: Grid, roomCells?: number): number {
  let f = 0, all = 0; for (let k = 0; k < g.free.length; k++) { f += g.free[k]!; }
  all = roomCells ?? f; return all ? f / all : 0;
}
