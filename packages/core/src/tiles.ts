import type { Project, Pt, Room } from "./schema.js";
import { polygonArea } from "./geometry.js";

export interface TileOptions {
  w: number; h: number; joint: number;
  /** center — раскладка от центра комнаты; corner — от левого верхнего угла; door — от оси первой двери комнаты. */
  start: "center" | "corner" | "door";
  /** Поворот раскладки: 0 — прямая, 45 — по диагонали (учитывается как запас). */
  angle: 0 | 45;
  reservePct: number;
  /** Цена-независимый шаг: плитка в упаковке, шт. */
  pack?: number;
}
export const DEFAULT_TILE: TileOptions = { w: 600, h: 600, joint: 2, start: "center", angle: 0, reservePct: 10 };

export interface TileCell { x: number; y: number; w: number; h: number; full: boolean; cutW: number; cutH: number }
export interface TileLayout {
  room: string; name: string; tile: TileOptions; cells: TileCell[];
  full: number; cut: number; total: number; withReserve: number; areaM2: number; tileAreaM2: number; packs?: number;
  origin: Pt; outline: Pt[];
}

/** Площадь пересечения многоугольника с прямоугольником (Sutherland–Hodgman). */
function clipPoly(poly: Pt[], x0: number, y0: number, x1: number, y1: number): Pt[] {
  const edges: [(p: Pt) => boolean, (a: Pt, b: Pt) => Pt][] = [
    [(p) => p.x >= x0, (a, b) => ({ x: x0, y: a.y + ((b.y - a.y) * (x0 - a.x)) / (b.x - a.x) })],
    [(p) => p.x <= x1, (a, b) => ({ x: x1, y: a.y + ((b.y - a.y) * (x1 - a.x)) / (b.x - a.x) })],
    [(p) => p.y >= y0, (a, b) => ({ y: y0, x: a.x + ((b.x - a.x) * (y0 - a.y)) / (b.y - a.y) })],
    [(p) => p.y <= y1, (a, b) => ({ y: y1, x: a.x + ((b.x - a.x) * (y1 - a.y)) / (b.y - a.y) })],
  ];
  let out = poly;
  for (const [inside, cross] of edges) {
    const inp = out; out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i]!, b = inp[(i + 1) % inp.length]!;
      if (inside(b)) { if (!inside(a)) out.push(cross(a, b)); out.push(b); } else if (inside(a)) out.push(cross(a, b));
    }
    if (!out.length) return [];
  }
  return out;
}

export function tileLayout(p: Project, roomId: string, o: Partial<TileOptions> = {}): TileLayout {
  const opt = { ...DEFAULT_TILE, ...o };
  const r: Room | undefined = p.rooms.find((x) => x.id === roomId);
  if (!r?.outline) throw new Error(`Комната ${roomId} не найдена или без контура`);
  const poly = r.outline;
  const xs = poly.map((q) => q.x), ys = poly.map((q) => q.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const sx = opt.w + opt.joint, sy = opt.h + opt.joint;
  let ox = minX, oy = minY;
  if (opt.start === "center") { ox = (minX + maxX) / 2 - opt.w / 2; oy = (minY + maxY) / 2 - opt.h / 2; }
  if (opt.start === "door") {
    const door = p.openings.find((d) => d.kind === "door" && (d.room === roomId || r.walls.includes(d.wall)));
    const w = door && p.walls.find((x) => x.id === door.wall);
    if (door && w) { const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), t = (door.offset + door.width / 2) / L; ox = w.a.x + (w.b.x - w.a.x) * t - opt.w / 2; oy = w.a.y + (w.b.y - w.a.y) * t - opt.h / 2; }
  }
  // сдвигаем начало к левому/верхнему краю комнаты, не меняя раскладку
  ox -= Math.ceil((ox - minX) / sx) * sx; oy -= Math.ceil((oy - minY) / sy) * sy;
  const cells: TileCell[] = []; let full = 0, cut = 0;
  for (let y = oy; y < maxY; y += sy) for (let x = ox; x < maxX; x += sx) {
    const cp = clipPoly(poly, x, y, x + opt.w, y + opt.h); if (cp.length < 3) continue;
    const a = Math.abs(polygonArea(cp)); if (a < 1) continue;
    const isFull = a >= opt.w * opt.h - 1;
    const bx = cp.map((q) => q.x), by = cp.map((q) => q.y);
    cells.push({ x, y, w: opt.w, h: opt.h, full: isFull, cutW: Math.max(...bx) - Math.min(...bx), cutH: Math.max(...by) - Math.min(...by) });
    isFull ? full++ : cut++;
  }
  const area = polygonArea(poly) / 1e6, total = full + cut, k = opt.angle === 45 ? 1.15 : 1;
  const withReserve = Math.ceil(total * k * (1 + opt.reservePct / 100));
  return { room: r.id, name: r.name, tile: opt, cells, full, cut, total, withReserve, areaM2: +area.toFixed(2), tileAreaM2: +((opt.w * opt.h) / 1e6).toFixed(3), ...(opt.pack ? { packs: Math.ceil(withReserve / opt.pack) } : {}), origin: { x: ox, y: oy }, outline: poly };
}

export function tileLayoutSvg(p: Project, t: TileLayout): string {
  const xs = t.outline.map((q) => q.x), ys = t.outline.map((q) => q.y);
  const x0 = Math.min(...xs) - 300, y0 = Math.min(...ys) - 300, W = Math.max(...xs) - Math.min(...xs) + 600, H = Math.max(...ys) - Math.min(...ys) + 600;
  const poly = t.outline.map((q) => `${q.x},${q.y}`).join(" ");
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${W} ${H}" font-family="Arial"><defs><clipPath id="c"><polygon points="${poly}"/></clipPath></defs><rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="#fff"/>`;
  s += `<g clip-path="url(#c)">`;
  for (const c of t.cells) s += `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" fill="${c.full ? "#e8f3f5" : "#ffe3b8"}" stroke="#58747a" stroke-width="6"/>`;
  s += `</g><polygon points="${poly}" fill="none" stroke="#222" stroke-width="30"/>`;
  for (const c of t.cells) if (!c.full) { const cx = Math.max(c.x, Math.min(...xs)), cy = Math.max(c.y, Math.min(...ys)); s += `<text x="${cx + 20}" y="${cy + 70}" font-size="60" fill="#a35a00">${Math.round(c.cutW)}×${Math.round(c.cutH)}</text>`; }
  // размеры: первая и последняя плитка по ряду
  s += `<text x="${x0 + 60}" y="${y0 + 110}" font-size="70" font-weight="bold">${t.name}: плитка ${t.tile.w}×${t.tile.h}, шов ${t.tile.joint} мм, старт «${({ center: "от центра", corner: "от угла", door: "от двери" })[t.tile.start]}»</text>`;
  s += `<text x="${x0 + 60}" y="${y0 + 200}" font-size="60">целых ${t.full}, подрезка ${t.cut}, всего ${t.total}, с запасом ${t.tile.reservePct}% — ${t.withReserve} шт. (${t.areaM2} м²)</text></svg>`;
  return s;
}
