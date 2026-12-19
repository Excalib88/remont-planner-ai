import type { Project, Room } from "./schema.js";
import { renderPlanSvg, devicePos } from "./render2d.js";
import { DEVICE_INFO, FIXTURES, PIPE_NAME, frameText } from "./devices.js";
import { cableTotals, pipeTotals } from "./electric.js";
import { panelCalc, panelSvg, panelFrontSvg, cableJournalCsv } from "./panel.js";
import { checkProject } from "./norms.js";
import { tileLayout, tileLayoutSvg, type TileOptions } from "./tiles.js";
import { parseTile } from "./devices.js";
import { wallTileSheets } from "./walltiles.js";
import { waterSchemeSvg } from "./watersheme.js";
import { wallPolygon } from "./geometry.js";

export type Role = "electrician" | "plumber" | "tiler" | "doors" | "all";
export const ROLE_NAMES: Record<Role, string> = { electrician: "Электрик", plumber: "Сантехник", tiler: "Плиточник", doors: "Установщик дверей и окон", all: "Полный комплект" };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const table = (head: string[], rows: (string | number)[][]) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(String(c))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

function roomName(p: Project, id?: string) { return p.rooms.find((r) => r.id === id)?.name ?? ""; }
function deviceRoom(p: Project, d: Project["devices"][number]): string {
  if ("wall" in d.host) { if (d.host.room) return roomName(p, d.host.room); const r = p.rooms.find((x) => x.walls.includes((d.host as { wall: string }).wall)); return r?.name ?? ""; }
  return "";
}
const isTileRoom = (r: Room) => r.floorType === "tile" || (!r.floorType && /ванн|санузел|туалет|wc|прихож|кухн/i.test(r.name) && /ванн|санузел|туалет|wc/i.test(r.name));

interface Sheet { title: string; body: string }

function sheetsFor(p: Project, role: Exclude<Role, "all">, tile?: Partial<TileOptions>): Sheet[] {
  const out: Sheet[] = [];
  if (role === "electrician") {
    out.push({ title: "План электрики: розетки, выключатели, светильники, кабельные трассы", body: renderPlanSvg(p, "electric", { grid: false }) });
    const devs = p.devices.filter((d) => !FIXTURES[d.type]);
    const rows = devs.map((d) => { const pos = devicePos(d, new Map(p.walls.map((w) => [w.id, w]))); return [d.id, DEVICE_INFO[d.type]?.name ?? d.type, d.frame ? frameText(d.frame) : "одиночная", deviceRoom(p, d), pos ? Math.round(pos.z) : "", d.circuit ?? "", d.label ?? "", d.note ?? ""]; });
    out.push({ title: "Ведомость точек: тип, рамка, высота от чистого пола, цепь", body: table(["№", "Тип", "Рамка / посты", "Комната", "Высота, мм", "Цепь", "Назначение", "Примечание"], rows) });
    const calc = panelCalc(p);
    out.push({ title: "Однолинейная схема щита", body: panelSvg(calc) });
    out.push({ title: "Щит: компоновка модулей (вид спереди)", body: panelFrontSvg(calc) });
    const ct = cableTotals(p);
    out.push({ title: "Кабельный журнал и расчёт", body: table(["Цепь", "Назначение", "P, кВт", "I, А", "Автомат", "Кривая", "УЗО/диф", "Кабель", "Фаза"], calc.circuits.map((c) => [c.id, c.name, c.kw, c.amps, `${c.breakerA} А`, c.curve, c.rcd, c.cable, c.phase])) + `<p>Ввод: ${calc.phases === 1 ? "1 фаза" : "3 фазы"}, вводной автомат ${calc.mainBreakerA} А, кабель ${calc.mainCable}. Установленная ${calc.totalKw} кВт, расчётная ${calc.demandKw} кВт.</p><p>Кабеля всего: ${ct.totalMeters ?? ""} м (с запасом).</p>` + (calc.warnings.length ? `<ul>${calc.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : "") });
    const f = checkProject(p).filter((x) => x.rule !== "Трассировка");
    out.push({ title: "Замечания по нормам", body: f.length ? table(["Уровень", "Правило", "Замечание"], f.map((x) => [x.severity === "error" ? "ОШИБКА" : x.severity === "warn" ? "внимание" : "заметка", x.rule, x.message])) : "<p>Замечаний нет.</p>" });
  }
  if (role === "plumber") {
    out.push({ title: "План водоснабжения и канализации", body: renderPlanSvg(p, "water", { grid: false }) });
    out.push({ title: "Принципиальная схема водоснабжения и канализации", body: waterSchemeSvg(p) });
    out.push({ title: "План отопления", body: renderPlanSvg(p, "heating", { grid: false }) });
    const walls = new Map(p.walls.map((w) => [w.id, w]));
    const rows: (string | number)[][] = [];
    for (const d of p.devices) { const f = FIXTURES[d.type]; if (!f) continue; const pos = devicePos(d, walls); rows.push([d.id, f.name, deviceRoom(p, d), pos ? `${Math.round(pos.x)}; ${Math.round(pos.y)}` : "", Object.entries(f.needs).map(([s, n]) => `${PIPE_NAME[s]}: Ø${n.d}, h=${n.z} мм`).join("; ") || "—"]); }
    out.push({ title: "Ведомость приборов и точек подключения", body: table(["№", "Прибор", "Комната", "Координаты x; y, мм", "Подключения (диаметр, высота от пола)"], rows) });
    const pt = pipeTotals(p);
    out.push({ title: "Трубы: метраж", body: table(["Система", "Ø, мм", "Метры", "С запасом 10%"], Object.entries(pt.bySystem).map(([s, v]) => [PIPE_NAME[s] ?? s, v.d.join("/"), v.meters, v.withReserve])) + `<p>Фитингов (углы): ≈${pt.fittings}. Трассы условные (по полу в стяжке и вертикали к приборам); уклон канализации 2–3 см/м — по месту.</p>` });
  }
  if (role === "tiler") {
    const rooms = p.rooms.filter((r) => r.outline && isTileRoom(r));
    const sum: (string | number)[][] = [];
    for (const r of rooms) {
      const rt = r.floorTile ? parseTile(r.floorTile) : null, t = tileLayout(p, r.id, { ...(rt ? { w: rt.w, h: rt.h, joint: rt.joint } : {}), ...(r.floorTileStart === "corner" || r.floorTileStart === "door" ? { start: r.floorTileStart } : {}), ...tile });
      out.push({ title: `Раскладка плитки: ${r.name}`, body: tileLayoutSvg(p, t) });
      if (r.wallType === "tile") out.push(...wallTileSheets(p, r.id));
      sum.push([r.name, t.areaM2, `${t.tile.w}×${t.tile.h}`, t.full, t.cut, t.total, t.withReserve]);
    }
    out.push({ title: "Сводка по плитке", body: sum.length ? table(["Комната", "Площадь, м²", "Плитка, мм", "Целых", "Подрезка", "Всего", "С запасом"], sum) : "<p>Нет комнат с плиткой: задайте тип пола «Плитка» в свойствах комнаты.</p>" });
  }
  if (role === "doors") {
    out.push({ title: "План с дверями и окнами", body: renderPlanSvg(p, "finish", { grid: false }) });
    const rows = p.openings.filter((o) => o.kind !== "passage").map((o) => {
      const w = p.walls.find((x) => x.id === o.wall); const rm = p.rooms.filter((r) => r.walls.includes(o.wall)).map((r) => r.name).join(" / ");
      return [o.id, o.kind === "door" ? "Дверь" : "Окно", rm, `${o.width}×${o.height}`, o.sill || "", w ? w.thickness : "", o.kind === "door" ? (o.hinge === "end" ? "петли справа" : "петли слева") : "", w?.material ?? ""];
    });
    out.push({ title: "Ведомость дверей и окон", body: table(["№", "Тип", "Помещения", "Проём Ш×В, мм", "Подоконник, мм", "Толщина стены, мм (глубина коробки)", "Открывание", "Материал стены"], rows) + "<p>Размеры — размеры проёма в стене; размер полотна/коробки = проём минус монтажные зазоры (≈ 20–30 мм по периметру).</p>" });
  }
  return out;
}

const CSS = `@page{size:A3 landscape;margin:10mm}*{box-sizing:border-box}body{font:13px Arial;margin:0;color:#111}.sheet{page-break-after:always;padding:6mm;min-height:270mm;position:relative}.sheet h2{margin:0 0 8px;font-size:18px}.sheet svg{max-width:100%;max-height:230mm;border:1px solid #ccc}table{border-collapse:collapse;width:100%}th,td{border:1px solid #888;padding:4px 8px;text-align:left}th{background:#eee}.tb{position:absolute;right:6mm;bottom:6mm;border:2px solid #000;padding:4px 10px;font-size:12px;background:#fff}.cover{display:flex;flex-direction:column;justify-content:center;min-height:250mm}.cover h1{font-size:40px}`;

/** Печатный комплект чертежей для специалиста (HTML: открыть и «Печать → Сохранить как PDF»). */
export function drawingPackageHtml(p: Project, role: Role, tile?: Partial<TileOptions>): string {
  const roles: Exclude<Role, "all">[] = role === "all" ? ["electrician", "plumber", "tiler", "doors"] : [role];
  const date = new Date().toISOString().slice(0, 10);
  const sheets: string[] = [`<div class="sheet cover"><h1>${esc(p.name)}</h1><h2>Комплект для: ${ROLE_NAMES[role]}</h2><p>Дата: ${date}. Единицы — миллиметры, высоты — от уровня чистого пола. Все размеры уточнять по месту.</p><p>Состав: ${roles.map((r) => ROLE_NAMES[r]).join(", ")}.</p></div>`];
  let n = 1;
  for (const r of roles) for (const s of sheetsFor(p, r, tile)) { n++; sheets.push(`<div class="sheet"><h2>${esc(ROLE_NAMES[r])} · ${esc(s.title)}</h2>${s.body}<div class="tb">${esc(p.name)} · лист ${n} · ${date}</div></div>`); }
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><title>${esc(p.name)} — ${ROLE_NAMES[role]}</title><style>${CSS}</style><body>${sheets.join("")}</body></html>`;
}

/** DXF (R12, ASCII): стены, проёмы, приборы и устройства по слоям; Y инвертирован (в DXF вверх). */
export function toDxf(p: Project): string {
  const L: string[] = [];
  const e = (...a: (string | number)[]) => { for (let i = 0; i < a.length; i += 2) L.push(String(a[i]), String(a[i + 1])); };
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number) => e(0, "LINE", 8, layer, 10, x1, 20, -y1, 30, 0, 11, x2, 21, -y2, 31, 0);
  const circle = (layer: string, x: number, y: number, r: number) => e(0, "CIRCLE", 8, layer, 10, x, 20, -y, 30, 0, 40, r);
  const text = (layer: string, x: number, y: number, h: number, t: string) => e(0, "TEXT", 8, layer, 10, x, 20, -y, 30, 0, 40, h, 1, t);
  e(0, "SECTION", 2, "ENTITIES");
  for (const w of p.walls) { const pts = wallPolygon(w); for (let i = 0; i < pts.length; i++) { const a = pts[i]!, b = pts[(i + 1) % pts.length]!; line("WALLS", a.x, a.y, b.x, b.y); } }
  const wm = new Map(p.walls.map((w) => [w.id, w]));
  for (const o of p.openings) { const w = wm.get(o.wall); if (!w) continue; const L2 = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), dx = (w.b.x - w.a.x) / L2, dy = (w.b.y - w.a.y) / L2; line(o.kind === "window" ? "WINDOWS" : "DOORS", w.a.x + dx * o.offset, w.a.y + dy * o.offset, w.a.x + dx * (o.offset + o.width), w.a.y + dy * (o.offset + o.width)); }
  for (const r of p.rooms) if (r.outline) { const c = r.outline.reduce((s, q) => ({ x: s.x + q.x / r.outline!.length, y: s.y + q.y / r.outline!.length }), { x: 0, y: 0 }); text("ROOMS", c.x - 400, c.y, 150, r.name); }
  for (const r of p.rooms) if (r.outline) for (let i = 0; i < r.outline.length; i++) { const a = r.outline[i]!, b = r.outline[(i + 1) % r.outline.length]!; line("ROOM_OUTLINE", a.x, a.y, b.x, b.y); }
  for (const it of p.items) { const a = ((it.rot ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), k = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => ({ x: it.pos.x + (u! * it.w / 2) * c - (v! * it.d / 2) * s, y: it.pos.y + (u! * it.w / 2) * s + (v! * it.d / 2) * c })); for (let i = 0; i < 4; i++) line("FURNITURE", k[i]!.x, k[i]!.y, k[(i + 1) % 4]!.x, k[(i + 1) % 4]!.y); text("FURNITURE", it.pos.x - it.w / 2 + 20, it.pos.y, 60, it.name); }
  for (const d of p.devices) { const pos = devicePos(d, wm); if (!pos) continue; circle(FIXTURES[d.type] ? (FIXTURES[d.type]!.discipline === "hvac" ? "HEATING" : "PLUMBING") : "ELECTRIC", pos.x, pos.y, FIXTURES[d.type] ? 200 : 60); text("ELECTRIC", pos.x + 80, pos.y, 60, `${DEVICE_INFO[d.type]?.abbr ?? FIXTURES[d.type]?.name ?? d.type}${pos.z ? ` h${Math.round(pos.z)}` : ""}`); }
  for (const k of p.cables) for (let i = 1; i < k.path.length; i++) line("CABLES", k.path[i - 1]!.x, k.path[i - 1]!.y, k.path[i]!.x, k.path[i]!.y);
  for (const k of p.pipes) for (let i = 1; i < k.path.length; i++) line(`PIPE_${k.system.toUpperCase()}`, k.path[i - 1]!.x, k.path[i - 1]!.y, k.path[i]!.x, k.path[i]!.y);
  e(0, "ENDSEC", 0, "EOF");
  return L.join("\n");
}
export { cableJournalCsv };
