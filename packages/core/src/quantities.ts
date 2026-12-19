import { polygonArea } from "./geometry.js";
import { cableTotals, pipeTotals } from "./electric.js";
import { FIXTURES, PIPE_NAME } from "./devices.js";
import type { Project, Pt } from "./schema.js";

export interface BillLine { section: string; item: string; qty: number; unit: string; note?: string }

const WET = /санузел|ванн|туалет|душ/i;
const perimeter = (o: Pt[]) => o.reduce((s, q, i) => s + Math.hypot(o[(i + 1) % o.length]!.x - q.x, o[(i + 1) % o.length]!.y - q.y), 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface BillOptions { floorReservePct: number; tileReservePct: number; paintLayers: number; paintCoverageM2PerL: number; ceilingH?: number }
export const DEFAULT_BILL: BillOptions = { floorReservePct: 10, tileReservePct: 10, paintLayers: 2, paintCoverageM2PerL: 8 };

/** Ведомость объёмов из модели. Пол: плитка в мокрых комнатах (по названию), ламинат/паркет в остальных. Стены: периметр × высота минус проёмы. */
export function billOfMaterials(p: Project, o: Partial<BillOptions> = {}): BillLine[] {
  const opt = { ...DEFAULT_BILL, ...o };
  const lines: BillLine[] = [];
  const add = (section: string, item: string, qty: number, unit: string, note?: string) => lines.push({ section, item, qty: r2(qty), unit, ...(note ? { note } : {}) });

  let tileFloor = 0, dryFloor = 0, plinth = 0, wallArea = 0, wetWallArea = 0, ceiling = 0;
  for (const r of p.rooms) {
    if (!r.outline) continue;
    const area = polygonArea(r.outline) / 1e6, per = perimeter(r.outline) / 1000;
    const wet = WET.test(r.name);
    // проёмы в стенах комнаты: берём проёмы, привязанные к комнате или к её стенам
    const ops = p.openings.filter((x) => x.room === r.id || (!x.room && r.walls.includes(x.wall)));
    const doors = ops.filter((x) => x.kind !== "window");
    const h = (r.walls.map((id) => p.walls.find((w) => w.id === id)?.height).find(Boolean) ?? 2700) / 1000;
    const openArea = ops.reduce((s, x) => s + (x.width * x.height) / 1e6, 0);
    const doorWidths = doors.reduce((s, x) => s + x.width / 1000, 0);
    const wa = Math.max(0, per * h - openArea);
    if (wet) { tileFloor += area; wetWallArea += wa; } else { dryFloor += area; wallArea += wa; plinth += Math.max(0, per - doorWidths); }
    ceiling += area;
    add("Комнаты", `${r.name}: пол / периметр / стены`, area, "м²", `периметр ${r2(per)} м, стены за вычетом проёмов ${r2(wa)} м²`);
  }
  add("Пол", "Покрытие пола (ламинат/паркет/ковролин) с запасом", dryFloor * (1 + opt.floorReservePct / 100), "м²", `чистая площадь ${r2(dryFloor)} м²`);
  add("Пол", "Плитка пола (мокрые комнаты) с запасом", tileFloor * (1 + opt.tileReservePct / 100), "м²", `чистая площадь ${r2(tileFloor)} м²`);
  add("Пол", "Плинтус", plinth, "м.п.", "периметр сухих комнат минус двери");
  add("Стены", "Площадь стен сухих комнат (обои/краска)", wallArea, "м²");
  add("Стены", "Краска, при покраске", (wallArea * opt.paintLayers) / opt.paintCoverageM2PerL, "л", `${opt.paintLayers} слоя, ${opt.paintCoverageM2PerL} м²/л`);
  add("Стены", "Обои, при оклейке (рулон 10,05×0,53 м)", wallArea / (10.05 * 0.53 * 0.85), "рул.", "с учётом подгонки рисунка, коэффициент 0,85");
  add("Стены", "Плитка стен мокрых комнат (до потолка) с запасом", wetWallArea * (1 + opt.tileReservePct / 100), "м²", `чистая площадь ${r2(wetWallArea)} м²`);
  add("Потолок", "Площадь потолков", ceiling, "м²");

  // перегородки и стены
  const walls = p.walls.filter((w) => w.stage !== "existing");
  const newLen = walls.reduce((s, w) => s + Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) / 1000, 0);
  if (walls.length) add("Стены", "Новые стены/перегородки (по оси)", newLen, "м.п.", `${walls.length} шт.`);
  add("Проёмы", "Двери", p.openings.filter((x) => x.kind === "door").length, "шт.");
  add("Проёмы", "Окна", p.openings.filter((x) => x.kind === "window").length, "шт.");
  add("Проёмы", "Проходы без полотна", p.openings.filter((x) => x.kind === "passage").length, "шт.");

  // электрика
  const count = (t: string[]) => p.devices.filter((d) => t.includes(d.type)).reduce((s, d) => s + (d.frame ? d.frame.split("+").length : 1) * (d.type === "socket2" && !d.frame ? 2 : 1), 0);
  add("Электрика", "Посты розеток (всех видов)", count(["socket", "socket2", "tv", "lan"]), "шт.");
  add("Электрика", "Посты выключателей", count(["switch", "passthrough"]), "шт.");
  add("Электрика", "Светильники потолочные/настенные", p.devices.filter((d) => d.type.startsWith("light")).length, "шт.");
  add("Электрика", "Подрозетники/коробки", p.devices.filter((d) => !d.type.startsWith("light") && d.type !== "panel").length, "шт.");
  const ct = cableTotals(p);
  for (const [name, v] of Object.entries(ct.byCable)) add("Электрика", `Кабель ${name}`, v.withReserve, "м", `по трассам ${v.meters} м + запас 10%`);
  add("Электрика", "Гофра/кабель-канал (по длине кабелей)", ct.totalMeters, "м");
  // сантехника и отопление
  const fx = new Map<string, number>();
  for (const d of p.devices) if (FIXTURES[d.type] && d.type !== "riser") fx.set(d.type, (fx.get(d.type) ?? 0) + 1);
  for (const [t, n] of fx) add(t === "radiator" ? "Отопление" : "Сантехника", FIXTURES[t]!.name, n, "шт.");
  const pt = pipeTotals(p);
  for (const [sys, v] of Object.entries(pt.bySystem)) add(sys.startsWith("heat") ? "Отопление" : "Сантехника", `Труба ${PIPE_NAME[sys]} (Ø ${v.d.join("/")} мм)`, v.withReserve, "м", `по трассам ${v.meters} м + запас 10%`);
  if (pt.fittings) add("Сантехника", "Фитинги: углы/отводы (по изгибам трасс)", pt.fittings, "шт.");
  for (const c of p.circuits) add("Щит", `Автомат ${c.id} ${c.curve}${c.breakerA} А (${c.name})`, 1, "шт.");
  return lines;
}

export const billToCsv = (lines: BillLine[]): string =>
  "Раздел;Позиция;Количество;Ед.;Примечание\n" + lines.map((l) => [l.section, l.item, String(l.qty).replace(".", ","), l.unit, l.note ?? ""].map((c) => `"${c.replace(/"/g, '""')}"`).join(";")).join("\n");
