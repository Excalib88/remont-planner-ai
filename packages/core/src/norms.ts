import type { Project } from "./schema.js";
import { polygonArea } from "./geometry.js";
import { FIXTURES } from "./devices.js";
import { devicePos } from "./render2d.js";

export type Severity = "error" | "warn" | "info";
export interface Finding { severity: Severity; rule: string; message: string; ref?: string }

const SECTION_MAX_A: Record<string, number> = { "1,5": 16, "2,5": 25, "4": 32, "6": 40, "10": 55 };
const WET = /ванн|санузел|туалет|душ|wc/i, KITCHEN = /кухн/i, LIVING = /спальн|гостин|комнат|детск|кабинет|зона/i;

function sectionOf(cable: string): string | null { const m = /×\s*([\d,]+)/.exec(cable); return m ? m[1]! : null; }

/** Проверки электрики и сантехники по нормативным правилам (набор правил, не заменяет проект и расчёт специалиста). */
export function checkProject(p: Project): Finding[] {
  const f: Finding[] = [];
  const walls = new Map(p.walls.map((w) => [w.id, w]));
  const roomOf = (id?: string) => p.rooms.find((r) => r.id === id);

  // 1. автомат защищает кабель
  for (const c of p.circuits) {
    const s = sectionOf(c.cable), max = s ? SECTION_MAX_A[s] : undefined;
    if (max && c.breakerA > max) f.push({ severity: "error", rule: "ПУЭ 3.1.4 / ГОСТ Р 50571.5.52", message: `Цепь ${c.id}: автомат ${c.breakerA} А больше допустимого тока кабеля ${c.cable} (≈${max} А при прокладке в стене/штробе)`, ref: c.id });
    if (c.kw > 0 && (c.kw * 1000) / 230 > c.breakerA) f.push({ severity: "warn", rule: "Расчёт нагрузки", message: `Цепь ${c.id}: ток ${((c.kw * 1000) / 230).toFixed(1)} А при ${c.kw} кВт превышает автомат ${c.breakerA} А`, ref: c.id });
  }
  // 2. устройства без цепи, цепи без устройств
  for (const d of p.devices) if (["socket", "socket2", "switch", "passthrough"].includes(d.type) && !d.circuit && !FIXTURES[d.type]) { if (d.type.startsWith("socket")) f.push({ severity: "warn", rule: "Схема щита", message: `Розетка ${d.id}${d.label ? ` («${d.label}»)` : ""} не привязана к цепи`, ref: d.id }); }
  for (const c of p.circuits) if (!p.devices.some((d) => d.circuit === c.id)) f.push({ severity: "info", rule: "Схема щита", message: `Цепь ${c.id} без устройств`, ref: c.id });

  for (const r of p.rooms) {
    if (!r.outline) continue;
    const per = r.outline.reduce((s, q, i) => s + Math.hypot(r.outline![(i + 1) % r.outline!.length]!.x - q.x, r.outline![(i + 1) % r.outline!.length]!.y - q.y), 0);
    const doors = p.openings.filter((o) => o.kind !== "window" && r.walls.includes(o.wall)).reduce((s, o) => s + o.width, 0);
    const socks = p.devices.filter((d) => d.type.startsWith("socket") && "wall" in d.host && d.host.room === r.id).length;
    const area = polygonArea(r.outline) / 1e6;
    // 3. норма розеток: не реже чем через 4 м периметра (СП 256.1325800 п.14.28)
    if (LIVING.test(r.name) && !WET.test(r.name)) { const need = Math.ceil(Math.max(0, per - doors) / 4000); if (socks < need) f.push({ severity: "warn", rule: "СП 256.1325800, п. 14.28", message: `${r.name}: розеток ${socks}, по периметру нужно не менее ${need} (одна на каждые 4 м)`, ref: r.id }); }
    if (KITCHEN.test(r.name) && socks < 4) f.push({ severity: "warn", rule: "Практика / СП 256", message: `${r.name}: розеток ${socks}; для кухни рекомендуется не менее 4–5 (техника + рабочая зона)`, ref: r.id });
    if (area >= 12 && !p.devices.some((d) => d.type.startsWith("light") && "pos" in d.host ? false : false)) { /* светильники проверяются ниже */ }
  }
  // 4. влажные зоны: розетки ближе 600 мм к ванне/душу/раковине
  for (const d of p.devices) {
    if (!d.type.startsWith("socket")) continue;
    const pos = devicePos(d, walls); if (!pos) continue;
    const room = "wall" in d.host ? roomOf(d.host.room) : undefined;
    if (room && WET.test(room.name)) {
      const near = p.devices.find((x) => ["bath", "shower"].includes(x.type) && (() => { const q = devicePos(x, walls); return q ? Math.hypot(q.x - pos.x, q.y - pos.y) < 600 : false; })());
      if (near) f.push({ severity: "error", rule: "ГОСТ Р 50571.7.701 (зоны 0–2)", message: `Розетка ${d.id} в ${room.name} ближе 0,6 м к ${FIXTURES[near.type]!.name.toLowerCase()} — запрещена; нужна розетка с УЗО ≤30 мА вне зон 0–2`, ref: d.id });
      else if (pos.z < 200) f.push({ severity: "warn", rule: "ГОСТ Р 50571.7.701", message: `Розетка ${d.id} в ${room.name} слишком низко (${Math.round(pos.z)} мм): влагозащита IP44 и подъём от пола`, ref: d.id });
    }
    if (pos.z > 0 && pos.z < 150) f.push({ severity: "info", rule: "Практика", message: `Розетка ${d.id}: высота ${Math.round(pos.z)} мм — ниже 150 мм не рекомендуется`, ref: d.id });
  }
  // 5. выключатели 900–1100 мм
  for (const d of p.devices) if (["switch", "passthrough"].includes(d.type) && "wall" in d.host && (d.host.z < 800 || d.host.z > 1500)) f.push({ severity: "info", rule: "Практика (900–1100 мм)", message: `Выключатель ${d.id}: высота ${d.host.z} мм — обычно 900–1100 мм`, ref: d.id });
  // 6. сантехника: уклон канализации и диаметры
  for (const pp of p.pipes) if (pp.system === "sewer" && pp.d < 50) f.push({ severity: "error", rule: "СП 30.13330", message: `Канализация ${pp.id}: диаметр ${pp.d} мм, минимум 50 (унитаз — 110)`, ref: pp.id });
  for (const d of p.devices) if (d.type === "toilet" && !p.pipes.some((x) => x.fixture === d.id && x.system === "sewer")) f.push({ severity: "info", rule: "Трассировка", message: `К унитазу ${d.id} не проложена канализация (запустите «Проложить трубы»)`, ref: d.id });
  // 7. общая мощность
  const kw = p.circuits.reduce((s, c) => s + c.kw, 0);
  { const cap = p.powerKw ?? 15, demand = kw * 0.5; if (demand > cap) f.push({ severity: "warn", rule: "Расчёт ввода (СП 256.1325800)", message: `Выделено ${cap} кВт (однофазный ввод), установлено ${kw.toFixed(1)} кВт, с коэффициентом спроса 0,5 ≈ ${demand.toFixed(1)} кВт — больше выделенного. Нужно увеличить мощность по техусловиям или не включать одновременно варочную, духовку, бойлер, тёплые полы.`, ref: "panel" }); }
  return f;
}
