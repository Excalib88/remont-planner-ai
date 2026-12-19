import type { Project } from "./schema.js";
import { billOfMaterials, type BillLine } from "./quantities.js";

export interface PriceRule { id: string; type: "material" | "work"; name: string; unit: string; price: number; /** RegExp по строке «Раздел|Позиция» ведомости */ match: string; note?: string }

/** Образец прайса, ₽ (ориентир, средняя полоса РФ). Цены правятся в интерфейсе и сохраняются в библиотеке. */
export const DEFAULT_PRICES: PriceRule[] = [
  // материалы
  { id: "m-floor", type: "material", name: "Ламинат/паркетная доска 33 кл.", unit: "м²", price: 1400, match: "^Пол\\|Покрытие" },
  { id: "m-floor-tile", type: "material", name: "Плитка пола (керамогранит)", unit: "м²", price: 2200, match: "^Пол\\|Плитка пола" },
  { id: "m-plinth", type: "material", name: "Плинтус с крепежом", unit: "м.п.", price: 250, match: "^Пол\\|Плинтус" },
  { id: "m-paint", type: "material", name: "Краска интерьерная (с грунтом)", unit: "л", price: 650, match: "^Стены\\|Краска" },
  { id: "m-wallpaper", type: "material", name: "Обои (рулон 10 м)", unit: "рул.", price: 1800, match: "^Стены\\|Обои" },
  { id: "m-tile-wall", type: "material", name: "Плитка стен", unit: "м²", price: 2200, match: "^Стены\\|Плитка стен" },
  { id: "m-newwall", type: "material", name: "Перегородки (блок/ГКЛ с каркасом)", unit: "м.п.", price: 1800, match: "^Стены\\|Новые стены" },
  { id: "m-glue", type: "material", name: "Клей, затирка, грунт (на плитку)", unit: "м²", price: 450, match: "^(Пол\\|Плитка пола|Стены\\|Плитка стен)" },
  { id: "m-door", type: "material", name: "Дверь межкомнатная с коробкой и фурнитурой", unit: "шт.", price: 12000, match: "^Проёмы\\|Двери" },
  { id: "m-window", type: "material", name: "Окно ПВХ (при замене)", unit: "шт.", price: 0, match: "^Проёмы\\|Окна", note: "по умолчанию 0: окна существующие" },
  { id: "m-socket", type: "material", name: "Розетка/пост (механизм + рамка)", unit: "шт.", price: 450, match: "^Электрика\\|Посты розеток" },
  { id: "m-switch", type: "material", name: "Выключатель/пост", unit: "шт.", price: 400, match: "^Электрика\\|Посты выключателей" },
  { id: "m-light", type: "material", name: "Светильник", unit: "шт.", price: 900, match: "^Электрика\\|Светильники" },
  { id: "m-box", type: "material", name: "Подрозетник/коробка", unit: "шт.", price: 40, match: "^Электрика\\|Подрозетники" },
  { id: "m-cable15", type: "material", name: "Кабель ВВГнг(А)-LS 3×1,5", unit: "м", price: 55, match: "^Электрика\\|Кабель .*3×1,5" },
  { id: "m-cable25", type: "material", name: "Кабель ВВГнг(А)-LS 3×2,5", unit: "м", price: 80, match: "^Электрика\\|Кабель .*3×2,5" },
  { id: "m-cable4", type: "material", name: "Кабель ВВГнг(А)-LS 3×4", unit: "м", price: 125, match: "^Электрика\\|Кабель .*3×4" },
  { id: "m-cable6", type: "material", name: "Кабель ВВГнг(А)-LS 3×6", unit: "м", price: 185, match: "^Электрика\\|Кабель .*3×6" },
  { id: "m-cable10", type: "material", name: "Кабель ВВГнг(А)-LS 3×10", unit: "м", price: 300, match: "^Электрика\\|Кабель .*3×10" },
  { id: "m-cable-any", type: "material", name: "Кабель прочий", unit: "м", price: 150, match: "^Электрика\\|Кабель ", note: "срабатывает, если не нашлось точной марки выше" },
  { id: "m-corr", type: "material", name: "Гофра/кабель-канал", unit: "м", price: 25, match: "^Электрика\\|Гофра" },
  { id: "m-breaker", type: "material", name: "Автомат/УЗО в щит", unit: "шт.", price: 650, match: "^Щит\\|Автомат" },
  { id: "m-bath", type: "material", name: "Ванна с экраном и смесителем", unit: "шт.", price: 28000, match: "^Сантехника\\|Ванна" },
  { id: "m-shower", type: "material", name: "Душевая кабина/трап", unit: "шт.", price: 30000, match: "^Сантехника\\|Душевая" },
  { id: "m-toilet", type: "material", name: "Унитаз с инсталляцией", unit: "шт.", price: 24000, match: "^Сантехника\\|Унитаз" },
  { id: "m-sink", type: "material", name: "Раковина со смесителем", unit: "шт.", price: 12000, match: "^Сантехника\\|Раковина" },
  { id: "m-ksink", type: "material", name: "Мойка кухонная со смесителем", unit: "шт.", price: 11000, match: "^Сантехника\\|Мойка" },
  { id: "m-washer", type: "material", name: "Стиральная машина (техника)", unit: "шт.", price: 0, match: "^Сантехника\\|Стиральная", note: "техника: по выбору заказчика" },
  { id: "m-dish", type: "material", name: "Посудомоечная машина (техника)", unit: "шт.", price: 0, match: "^Сантехника\\|Посудомоечная", note: "техника: по выбору заказчика" },
  { id: "m-rad", type: "material", name: "Радиатор отопления с обвязкой", unit: "шт.", price: 8000, match: "^Отопление\\|Радиатор" },
  { id: "m-pipe-cold", type: "material", name: "Труба ХВС (PPR/PEX Ø20)", unit: "м", price: 95, match: "^Сантехника\\|Труба Холодная" },
  { id: "m-pipe-hot", type: "material", name: "Труба ГВС (PPR/PEX Ø20)", unit: "м", price: 115, match: "^Сантехника\\|Труба Горячая" },
  { id: "m-pipe-sewer", type: "material", name: "Труба канализации (Ø50/110)", unit: "м", price: 180, match: "^Сантехника\\|Труба Канализация" },
  { id: "m-pipe-heat", type: "material", name: "Труба отопления", unit: "м", price: 130, match: "^Отопление\\|Труба" },
  { id: "m-fit", type: "material", name: "Фитинги", unit: "шт.", price: 90, match: "^Сантехника\\|Фитинги" },
  // работы
  { id: "w-floor", type: "work", name: "Укладка ламината/паркета с подложкой", unit: "м²", price: 650, match: "^Пол\\|Покрытие" },
  { id: "w-floor-tile", type: "work", name: "Укладка плитки на пол", unit: "м²", price: 2300, match: "^Пол\\|Плитка пола" },
  { id: "w-plinth", type: "work", name: "Монтаж плинтуса", unit: "м.п.", price: 200, match: "^Пол\\|Плинтус" },
  { id: "w-tile-wall", type: "work", name: "Облицовка стен плиткой", unit: "м²", price: 2600, match: "^Стены\\|Плитка стен" },
  { id: "w-walls", type: "work", name: "Подготовка стен (шпаклёвка, грунт) и финиш", unit: "м²", price: 700, match: "^Стены\\|Площадь стен" },
  { id: "w-ceiling", type: "work", name: "Потолок: выравнивание и покраска", unit: "м²", price: 550, match: "^Потолок\\|Площадь" },
  { id: "w-newwall", type: "work", name: "Возведение перегородок", unit: "м.п.", price: 2800, match: "^Стены\\|Новые стены" },
  { id: "w-door", type: "work", name: "Установка двери", unit: "шт.", price: 5500, match: "^Проёмы\\|Двери" },
  { id: "w-point", type: "work", name: "Монтаж розетки/выключателя (штроба, подрозетник)", unit: "шт.", price: 650, match: "^Электрика\\|Посты (розеток|выключателей)" },
  { id: "w-light", type: "work", name: "Монтаж светильника", unit: "шт.", price: 400, match: "^Электрика\\|Светильники" },
  { id: "w-cable", type: "work", name: "Прокладка кабеля (штроба/гофра)", unit: "м", price: 130, match: "^Электрика\\|Гофра" },
  { id: "w-panel", type: "work", name: "Сборка щита (за автомат/модуль)", unit: "шт.", price: 700, match: "^Щит\\|Автомат" },
  { id: "w-fixture", type: "work", name: "Монтаж сантехнического прибора", unit: "шт.", price: 3500, match: "^Сантехника\\|(Ванна|Душевая|Унитаз|Раковина|Мойка|Стиральная|Посудомоечная)" },
  { id: "w-rad", type: "work", name: "Монтаж радиатора", unit: "шт.", price: 3000, match: "^Отопление\\|Радиатор" },
  { id: "w-pipe", type: "work", name: "Прокладка труб (вода, канализация, отопление)", unit: "м", price: 450, match: "^(Сантехника|Отопление)\\|Труба" },
];

export interface EstimateOptions { wall: "paint" | "wallpaper"; contingencyPct: number; includeWorks: boolean; includeMaterials: boolean }
export const DEFAULT_ESTIMATE: EstimateOptions = { wall: "paint", contingencyPct: 10, includeWorks: true, includeMaterials: true };

export interface EstLine { section: string; name: string; qty: number; unit: string; price: number; sum: number; type: "material" | "work"; rule?: string; note?: string; manual?: boolean; extraId?: string }
export interface Estimate { lines: EstLine[]; unpriced: BillLine[]; materials: number; works: number; subtotal: number; contingency: number; total: number; bySection: Record<string, number>; options: EstimateOptions }

const r0 = (n: number) => Math.round(n);

/** Смета: ведомость объёмов × прайс (материалы и работы) + ручные позиции + непредвиденные. prices — эффективный прайс (с правками). */
export function estimate(p: Project, prices: PriceRule[] = DEFAULT_PRICES, o: Partial<EstimateOptions> = {}): Estimate {
  const opt = { ...DEFAULT_ESTIMATE, ...o };
  const bill = billOfMaterials(p), lines: EstLine[] = [], unpriced: BillLine[] = [];
  const rules = prices.map((r) => ({ r, re: new RegExp(r.match) }));
  for (const b of bill) {
    const key = `${b.section}|${b.item}`;
    if (opt.wall === "paint" && /^Стены\|Обои/.test(key)) continue;
    if (opt.wall === "wallpaper" && /^Стены\|Краска/.test(key)) continue;
    let hits = rules.filter((x) => x.re.test(key));
    // точная марка кабеля побеждает общий m-cable-any
    if (hits.some((h) => h.r.id !== "m-cable-any" && h.r.id.startsWith("m-cable"))) hits = hits.filter((h) => h.r.id !== "m-cable-any");
    if (!hits.length) { if (b.qty > 0 && !/^(Комнаты|Потолок\|Площадь|Стены\|Площадь)/.test(key)) unpriced.push(b); else if (/^(Стены\|Площадь|Потолок\|Площадь)/.test(key) && !hits.length) unpriced.push(b); continue; }
    for (const { r } of hits) {
      if ((r.type === "material" && !opt.includeMaterials) || (r.type === "work" && !opt.includeWorks)) continue;
      lines.push({ section: b.section, name: r.name, qty: b.qty, unit: r.unit === b.unit ? r.unit : b.unit, price: r.price, sum: r0(b.qty * r.price), type: r.type, rule: r.id, ...(r.note ? { note: r.note } : {}) });
    }
  }
  for (const x of p.extras) lines.push({ section: x.section, name: x.name, qty: x.qty, unit: x.unit, price: x.price, sum: r0(x.qty * x.price), type: x.type, manual: true, extraId: x.id });
  const sum = (t: "material" | "work") => lines.filter((l) => l.type === t).reduce((s, l) => s + l.sum, 0);
  const materials = sum("material"), works = sum("work"), subtotal = materials + works, contingency = r0((subtotal * opt.contingencyPct) / 100);
  const bySection: Record<string, number> = {};
  for (const l of lines) bySection[l.section] = (bySection[l.section] ?? 0) + l.sum;
  return { lines, unpriced, materials, works, subtotal, contingency, total: subtotal + contingency, bySection, options: opt };
}

export const rub = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 0 }) + " ₽";

export function estimateToCsv(e: Estimate): string {
  const q = (c: string) => `"${c.replace(/"/g, '""')}"`;
  const rows = [["Раздел", "Тип", "Позиция", "Кол-во", "Ед.", "Цена, ₽", "Сумма, ₽"].join(";")];
  for (const l of e.lines) rows.push([l.section, l.type === "material" ? "материал" : "работа", l.name, String(l.qty).replace(".", ","), l.unit, String(l.price), String(l.sum)].map(q).join(";"));
  rows.push(["", "", "Материалы", "", "", "", String(e.materials)].map(q).join(";"), ["", "", "Работы", "", "", "", String(e.works)].map(q).join(";"), ["", "", `Непредвиденные ${e.options.contingencyPct}%`, "", "", "", String(e.contingency)].map(q).join(";"), ["", "", "ИТОГО", "", "", "", String(e.total)].map(q).join(";"));
  return rows.join("\n");
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
/** Печатная смета (HTML → «Печать → PDF»). */
export function estimateHtml(p: Project, e: Estimate): string {
  const secs = [...new Set(e.lines.map((l) => l.section))];
  const body = secs.map((s) => `<tr class="h"><td colspan="7">${esc(s)} — ${rub(e.bySection[s] ?? 0)}</td></tr>` + e.lines.filter((l) => l.section === s).map((l) => `<tr><td>${l.type === "material" ? "мат." : "раб."}</td><td>${esc(l.name)}${l.note ? ` <small>(${esc(l.note)})</small>` : ""}</td><td class="n">${l.qty}</td><td>${esc(l.unit)}</td><td class="n">${rub(l.price)}</td><td class="n">${rub(l.sum)}</td></tr>`).join("")).join("");
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Смета — ${esc(p.name)}</title><style>body{font:13px Arial;margin:20px;color:#111}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px 6px}th{background:#eee}.n{text-align:right;white-space:nowrap}.h td{background:#f1ece0;font-weight:bold}tfoot td{font-weight:bold;font-size:14px}@page{size:A4;margin:12mm}</style><h2>Смета на ремонт: ${esc(p.name)}</h2><p>Дата ${new Date().toISOString().slice(0, 10)}. Цены ориентировочные, из прайса проекта; объёмы посчитаны из модели.</p>
<table><thead><tr><th></th><th>Позиция</th><th>Кол-во</th><th>Ед.</th><th>Цена</th><th>Сумма</th></tr></thead><tbody>${body}</tbody><tfoot><tr><td colspan="5">Материалы</td><td class="n">${rub(e.materials)}</td></tr><tr><td colspan="5">Работы</td><td class="n">${rub(e.works)}</td></tr><tr><td colspan="5">Непредвиденные расходы ${e.options.contingencyPct}%</td><td class="n">${rub(e.contingency)}</td></tr><tr><td colspan="5">ИТОГО</td><td class="n">${rub(e.total)}</td></tr></tfoot></table>${e.unpriced.length ? `<p><b>Позиции без цены:</b> ${e.unpriced.map((b) => esc(b.item)).join("; ")}</p>` : ""}</html>`;
}
