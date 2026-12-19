import type { Project, Pt, Room } from "./schema.js";
import { DEVICE_INFO, parseTile } from "./devices.js";
import { polygonArea } from "./geometry.js";

/** Раскладка плитки по стенам: каждая стена контура комнаты — отдельный лист-развёртка (вид изнутри комнаты). */
export interface WallTileOptions {
  w: number; h: number; joint: number;
  /** Высота облицовки от пола, мм (по умолчанию — высота стены). */
  height?: number;
  /** Горизонтальный старт: center — плитка по центру стены, corner — от левого угла (вид изнутри). */
  start: "center" | "corner";
  /** Вертикальный старт: floor — целый ряд от пола, top — целый ряд сверху, подрезка внизу. */
  vstart: "floor" | "top";
  /** Смещение рядов: 0 — прямая, 0.5 — «кирпичная», 0.333 — на треть. */
  bond: number;
  reservePct: number;
}
export const DEFAULT_WALL_TILE: WallTileOptions = { w: 300, h: 600, joint: 2, start: "center", vstart: "floor", bond: 0, reservePct: 10 };

export interface WallCell { u: number; v: number; w: number; h: number; full: boolean; cutW: number; cutH: number; notch?: boolean }
export interface WallOpening { kind: string; u0: number; u1: number; v0: number; v1: number; label: string }
export interface WallMark { abbr: string; type: string; u: number; v: number; label: string }
export interface WallTileSheet {
  room: string; roomName: string; index: number; count: number; length: number; height: number;
  a: Pt; b: Pt; flipped: boolean; tile: WallTileOptions;
  cells: WallCell[]; openings: WallOpening[]; marks: WallMark[];
  full: number; cut: number; total: number; withReserve: number; areaM2: number;
  edgeLeft: number; edgeRight: number; edgeTop: number; edgeBottom: number;
  cutSizes: Record<string, number>;
}

const roomWallHeight = (p: Project, r: Room) => Math.max(...r.walls.map((id) => p.walls.find((w) => w.id === id)?.height ?? 2700), 2400);

export function wallTileLayouts(p: Project, roomId: string, o: Partial<WallTileOptions> = {}): WallTileSheet[] {
  const r = p.rooms.find((x) => x.id === roomId);
  if (!r?.outline) throw new Error(`Комната ${roomId} не найдена или без контура`);
  const rt = parseTile(r.wallTile, "300x600x2");
  const opt: WallTileOptions = { ...DEFAULT_WALL_TILE, w: rt.w, h: rt.h, joint: rt.joint, ...(r.wallTileStart === "corner" ? { start: "corner" as const } : {}), ...(r.wallTileV === "top" ? { vstart: "top" as const } : {}), ...(r.wallTileBond ? { bond: Number(r.wallTileBond) || 0 } : {}), ...o };
  const poly = r.outline, area = polygonArea(poly) > 0, H = Math.min(opt.height ?? roomWallHeight(p, r), roomWallHeight(p, r));
  const sheets: WallTileSheet[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 300) continue;
    const dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
    // смотрим на стену изнутри: вправо = (-fy, fx), где f — направление взгляда (к стене)
    const inx = area ? -dy : dy, iny = area ? dx : -dx, fx = -inx, fy = -iny, rx = -fy, ry = fx, flipped = dx * rx + dy * ry < 0; // inx/iny — внутрь комнаты
    const U = (t: number) => (flipped ? L - t : t);
    const openings: WallOpening[] = [], marks: WallMark[] = [];
    const proj = (w: { a: Pt; b: Pt }, off: number) => { const wl = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), wx = (w.b.x - w.a.x) / wl, wy = (w.b.y - w.a.y) / wl; return { t: (w.a.x + wx * off - a.x) * dx + (w.a.y + wy * off - a.y) * dy, s: wx * dx + wy * dy, px: w.a.x + wx * off, py: w.a.y + wy * off }; };
    const onEdge = (w: { a: Pt; b: Pt; thickness: number }) => {
      const wl = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), wx = (w.b.x - w.a.x) / wl, wy = (w.b.y - w.a.y) / wl;
      if (Math.abs(wx * dy - wy * dx) > 0.02) return false;
      const dist = Math.abs((w.a.x - a.x) * -dy + (w.a.y - a.y) * dx); return dist <= w.thickness / 2 + 60;
    };
    for (const op of p.openings) {
      const w = p.walls.find((x) => x.id === op.wall); if (!w || !onEdge(w)) continue;
      const pr = proj(w, op.offset), t0 = pr.t, t1 = pr.t + pr.s * op.width, lo = Math.min(t0, t1), hi = Math.max(t0, t1);
      if (hi < 0 || lo > L) continue;
      if (op.room && op.room !== roomId && !r.walls.includes(op.wall)) continue;
      const u0 = Math.min(U(lo), U(hi)), u1 = Math.max(U(lo), U(hi));
      openings.push({ kind: op.kind, u0: Math.max(0, u0), u1: Math.min(L, u1), v0: op.kind === "window" ? op.sill : 0, v1: Math.min(H, (op.kind === "window" ? op.sill : 0) + op.height), label: `${op.kind === "window" ? "Окно" : op.kind === "door" ? "Дверь" : "Проём"} ${op.width}×${op.height}${op.kind === "window" ? `, подоконник ${op.sill}` : ""}` });
    }
    for (const d of p.devices) {
      if (!("wall" in d.host)) continue; const w = p.walls.find((x) => x.id === (d.host as { wall: string }).wall); if (!w || !onEdge(w)) continue;
      const h = d.host as { wall: string; offset: number; z: number; room?: string }; if (h.room && h.room !== roomId) continue;
      const info = DEVICE_INFO[d.type]; if (!info || !["socket", "socket2", "switch", "passthrough", "tv", "lan", "light_wall", "pe_box", "lowv"].includes(d.type)) continue;
      const pr = proj(w, h.offset); if (pr.t < -30 || pr.t > L + 30 || h.z > H) continue;
      marks.push({ abbr: info.abbr, type: d.type, u: U(pr.t), v: h.z, label: `${info.name}${d.frame ? ` (${d.frame})` : ""}` });
    }
    // сетка плитки
    const sx = opt.w + opt.joint, sy = opt.h + opt.joint, x0 = opt.start === "center" ? L / 2 - opt.w / 2 : 0;
    const cells: WallCell[] = []; let full = 0, cut = 0; const cutSizes: Record<string, number> = {};
    const rows = Math.ceil((H + opt.joint) / sy) + 1;
    for (let j = 0; j < rows; j++) {
      const v = opt.vstart === "floor" ? j * sy : H - opt.h - j * sy, shift = j % 2 ? opt.bond * sx : 0;
      const k0 = Math.floor((0 - x0 - shift) / sx) - 1;
      for (let u = x0 + shift + k0 * sx; u < L; u += sx) {
        const cu0 = Math.max(u, 0), cu1 = Math.min(u + opt.w, L), cv0 = Math.max(v, 0), cv1 = Math.min(v + opt.h, H);
        if (cu1 - cu0 < 1 || cv1 - cv0 < 1) continue;
        let cw = cu1 - cu0, ch = cv1 - cv0, inOp = false, over = false, notch = false;
        for (const op of openings) {
          const ow = Math.min(cu1, op.u1) - Math.max(cu0, op.u0), oh = Math.min(cv1, op.v1) - Math.max(cv0, op.v0);
          if (ow < 1 || oh < 1) continue;
          if (ow >= cw - 1 && oh >= ch - 1) { inOp = true; break; }
          over = true; if (oh >= ch - 1) cw -= ow; else if (ow >= cw - 1) ch -= oh; else notch = true;
        }
        if (inOp) continue;
        const isFull = !over && cw >= opt.w - 1 && ch >= opt.h - 1;
        cells.push({ u, v, w: opt.w, h: opt.h, full: isFull, cutW: Math.round(cw), cutH: Math.round(ch), ...(notch ? { notch } : {}) });
        if (isFull) full++; else { cut++; const key = `${Math.round(cw)}×${Math.round(ch)}${notch ? " (Г-образная)" : ""}`; cutSizes[key] = (cutSizes[key] ?? 0) + 1; }
      }
    }
    const total = full + cut, bottom = cells.filter((c) => c.v <= 0.5 + 0).map((c) => c.cutH);
    const leftCells = cells.filter((c) => c.v >= 0 && c.v < opt.h && c.u < sx).sort((m, n) => m.u - n.u), rightCells = cells.filter((c) => c.v >= 0 && c.v < opt.h).sort((m, n) => n.u - m.u);
    const top = cells.filter((c) => c.v + c.h >= H - 1).map((c) => c.cutH);
    sheets.push({
      room: r.id, roomName: r.name, index: sheets.length + 1, count: 0, length: Math.round(L), height: H, a, b, flipped, tile: opt, cells, openings, marks,
      full, cut, total, withReserve: Math.ceil(total * (1 + opt.reservePct / 100)), areaM2: +((L * H) / 1e6).toFixed(2),
      edgeLeft: Math.round(leftCells[0]?.cutW ?? 0), edgeRight: Math.round(rightCells[0]?.cutW ?? 0), edgeTop: Math.round(top.length ? Math.min(...top) : 0), edgeBottom: Math.round(bottom.length ? Math.min(...bottom) : 0), cutSizes,
    });
  }
  sheets.forEach((s) => (s.count = sheets.length));
  return sheets;
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/** SVG листа: развёртка стены в мм, плитка, подрезка с размерами, проёмы, розетки/выключатели с координатами, мини-план комнаты. */
export function wallTileSheetSvg(p: Project, s: WallTileSheet): string {
  const m = 260, W = s.length + m * 2, Hh = s.height + m * 2 + 260, oy = (v: number) => m + 160 + (s.height - v); // v вверх → y вниз
  const fs = Math.max(34, Math.round(s.length / 70));
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${Hh}" font-family="Arial" width="100%"><rect width="${W}" height="${Hh}" fill="#fff"/>`;
  o += `<text x="${m}" y="${m - 90}" font-size="${fs * 1.5}" font-weight="bold">${esc(s.roomName)} · стена ${s.index} из ${s.count}: ${s.length} × ${s.height} мм</text>`;
  o += `<text x="${m}" y="${m - 30}" font-size="${fs}" fill="#444">Плитка ${s.tile.w}×${s.tile.h}, шов ${s.tile.joint} мм · старт ${s.tile.start === "center" ? "по центру стены" : "от левого угла"}, ряд ${s.tile.vstart === "floor" ? "от пола" : "сверху вниз"}${s.tile.bond ? `, смещение рядов ${Math.round(s.tile.bond * 100)}%` : ""} · вид изнутри комнаты</text>`;
  o += `<defs><clipPath id="wc${s.index}"><rect x="${m}" y="${oy(s.height)}" width="${s.length}" height="${s.height}"/></clipPath><pattern id="h${s.index}" width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="40" height="40" fill="#ffe3b8"/><line x1="0" y1="0" x2="0" y2="40" stroke="#e0a85a" stroke-width="6"/></pattern></defs>`;
  o += `<g clip-path="url(#wc${s.index})">`;
  for (const c of s.cells) {
    const u0 = Math.max(c.u, 0), v0 = Math.max(c.v, 0), u1 = Math.min(c.u + c.w, s.length), v1 = Math.min(c.v + c.h, s.height);
    o += `<rect x="${m + u0}" y="${oy(v1)}" width="${u1 - u0}" height="${v1 - v0}" fill="${c.full ? "#e8f3f5" : `url(#h${s.index})`}" stroke="#58747a" stroke-width="${Math.max(2, s.tile.joint)}"/>`;
    if (!c.full && (u1 - u0 > fs * 2.2 || v1 - v0 > fs * 2.2)) o += `<text x="${m + (u0 + u1) / 2}" y="${oy((v0 + v1) / 2) + fs / 3}" font-size="${fs * 0.8}" text-anchor="middle" fill="#8a4a00">${Math.round(u1 - u0)}×${Math.round(v1 - v0)}</text>`;
  }
  o += `</g>`;
  for (const op of s.openings) {
    o += `<rect x="${m + op.u0}" y="${oy(op.v1)}" width="${op.u1 - op.u0}" height="${op.v1 - op.v0}" fill="${op.kind === "window" ? "#dff0fb" : "#f2ede4"}" stroke="#111" stroke-width="8" stroke-dasharray="40 20"/>`;
    o += `<text x="${m + (op.u0 + op.u1) / 2}" y="${oy((op.v0 + op.v1) / 2)}" font-size="${fs}" text-anchor="middle">${esc(op.label)}</text>`;
  }
  for (const k of s.marks) {
    const x = m + k.u, y = oy(k.v), r = 42;
    o += `<rect x="${x - r}" y="${y - r}" width="${r * 2}" height="${r * 2}" fill="#fff" stroke="#c00" stroke-width="7"/><text x="${x}" y="${y + fs * 0.35}" font-size="${fs * 0.9}" text-anchor="middle" fill="#c00" font-weight="bold">${esc(k.abbr)}</text>`;
    o += `<text x="${x + r + 10}" y="${y - 6}" font-size="${fs * 0.8}" fill="#900">${Math.round(k.u)} ; ${Math.round(k.v)}</text>`;
  }
  o += `<rect x="${m}" y="${oy(s.height)}" width="${s.length}" height="${s.height}" fill="none" stroke="#111" stroke-width="12"/>`;
  // размеры
  const by = oy(0) + 110;
  o += `<line x1="${m}" y1="${by}" x2="${m + s.length}" y2="${by}" stroke="#222" stroke-width="6"/><text x="${m + s.length / 2}" y="${by + fs * 1.3}" font-size="${fs * 1.1}" text-anchor="middle">${s.length}</text>`;
  o += `<line x1="${m - 110}" y1="${oy(s.height)}" x2="${m - 110}" y2="${oy(0)}" stroke="#222" stroke-width="6"/><text transform="translate(${m - 130} ${oy(s.height / 2)}) rotate(-90)" font-size="${fs * 1.1}" text-anchor="middle">${s.height}</text>`;
  o += `<text x="${m}" y="${by + fs * 3}" font-size="${fs}" fill="#333">Крайние плитки: слева ${s.edgeLeft}, справа ${s.edgeRight} мм · верхний ряд ${s.edgeTop} мм${s.tile.vstart === "top" ? `, нижний ряд (под плинтус) ${s.edgeBottom} мм` : ""}</text>`;
  // мини-план
  const xs = s.a ? p.rooms.find((r) => r.id === s.room)!.outline!.map((q) => q.x) : [], ys = p.rooms.find((r) => r.id === s.room)!.outline!.map((q) => q.y);
  const bx0 = Math.min(...xs), by0 = Math.min(...ys), sc = Math.min(520 / (Math.max(...xs) - bx0 || 1), 400 / (Math.max(...ys) - by0 || 1)), px = W - m - 560, py = 40;
  const pts = p.rooms.find((r) => r.id === s.room)!.outline!.map((q) => `${px + (q.x - bx0) * sc},${py + (q.y - by0) * sc}`).join(" ");
  o += `<polygon points="${pts}" fill="#f6f6f2" stroke="#555" stroke-width="5"/><line x1="${px + (s.a.x - bx0) * sc}" y1="${py + (s.a.y - by0) * sc}" x2="${px + (s.b.x - bx0) * sc}" y2="${py + (s.b.y - by0) * sc}" stroke="#d00" stroke-width="14"/>`;
  o += `<text x="${px}" y="${py + 440}" font-size="${fs * 0.85}" fill="#d00">красным — эта стена${s.flipped ? "" : ""}</text></svg>`;
  return o;
}

export function wallTileSummary(s: WallTileSheet): string {
  const cuts = Object.entries(s.cutSizes).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} — ${n} шт.`).join("; ") || "нет";
  return `<p>Целых <b>${s.full}</b>, подрезка <b>${s.cut}</b>, всего <b>${s.total}</b>, с запасом ${s.tile.reservePct}% — <b>${s.withReserve} шт.</b> (площадь стены ${s.areaM2} м²).</p><p>Размеры подрезки: ${esc(cuts)}.</p>`;
}

/** Листы для комплекта плиточника: по листу на каждую стену комнаты. */
export function wallTileSheets(p: Project, roomId: string, o: Partial<WallTileOptions> = {}): { title: string; body: string }[] {
  return wallTileLayouts(p, roomId, o).map((s) => ({ title: `Плитка на стене ${s.index}/${s.count}: ${s.roomName}`, body: wallTileSheetSvg(p, s) + wallTileSummary(s) }));
}

export function wallTilesHtml(p: Project, roomId: string, o: Partial<WallTileOptions> = {}): string {
  const sheets = wallTileLayouts(p, roomId, o);
  const sum = sheets.reduce((n, s) => n + s.withReserve, 0), body = sheets.map((s) => `<div class="sheet"><h2>${esc(s.roomName)} · стена ${s.index}/${s.count}</h2>${wallTileSheetSvg(p, s)}${wallTileSummary(s)}</div>`).join("");
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Плитка по стенам — ${esc(sheets[0]?.roomName ?? "")}</title><style>body{font-family:Arial;margin:0}.sheet{page-break-after:always;padding:14mm}h2{margin:0 0 6px}@page{size:A4 landscape;margin:8mm}@media print{.sheet{padding:0}}</style><body><div class="sheet"><h1>${esc(p.name)}: плитка на стенах — ${esc(sheets[0]?.roomName ?? "")}</h1><p>Листов: ${sheets.length}. Всего плиток с запасом: <b>${sum}</b> шт. Размеры в миллиметрах, вид изнутри комнаты. Оранжевое — подрезка (размер указан), пунктир — проёмы, красные квадраты — розетки и выключатели (расстояние от левого края; высота от пола).</p></div>${body}</body></html>`;
}

/** Привязка текстуры плитки в 3D к листу: размеры, смещение сетки по горизонтали (мм от начала ребра) и вертикали. */
export function wallTileAnchor(p: Project, roomId: string, edge: number): { w: number; h: number; joint: number; tLeft: number; vstart: "floor" | "top"; bond: number; flipped: boolean; H: number } | null {
  const r = p.rooms.find((x) => x.id === roomId); if (!r?.outline) return null;
  const rt = parseTile(r.wallTile, "300x600x2"), start = r.wallTileStart === "corner" ? "corner" : "center", vstart = r.wallTileV === "top" ? "top" : "floor", bond = Number(r.wallTileBond) || 0;
  const poly = r.outline, area = polygonArea(poly) > 0, a = poly[edge]!, b = poly[(edge + 1) % poly.length]!, L = Math.hypot(b.x - a.x, b.y - a.y), dx = (b.x - a.x) / L, dy = (b.y - a.y) / L;
  const inx = area ? -dy : dy, iny = area ? dx : -dx, fx = -inx, fy = -iny, flipped = dx * -fy + dy * fx < 0, x0 = start === "center" ? L / 2 - rt.w / 2 : 0;
  return { ...rt, tLeft: flipped ? L - x0 - rt.w : x0, vstart, bond, flipped, H: roomWallHeight(p, r) };
}
