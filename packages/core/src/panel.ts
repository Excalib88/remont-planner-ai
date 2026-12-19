import type { Circuit, Project } from "./schema.js";

const BREAKERS = [6, 10, 16, 20, 25, 32, 40, 50, 63];
const CABLES: [number, string, number][] = [[16, "ВВГнг(А)-LS 3×1,5", 1.5], [25, "ВВГнг(А)-LS 3×2,5", 2.5], [32, "ВВГнг(А)-LS 3×4", 4], [40, "ВВГнг(А)-LS 3×6", 6], [55, "ВВГнг(А)-LS 3×10", 10]];

export interface PanelCircuit extends Circuit { amps: number; section: number; rcd: "RCD" | "DIFF" | "none"; group: number; phase: "L1" | "L2" | "L3" }
export interface PanelCalc {
  totalKw: number; demandKw: number; demandFactor: number; phases: 1 | 3; mainBreakerA: number; mainCable: string;
  circuits: PanelCircuit[]; warnings: string[];
}

/** Подбирает автомат и кабель по мощности цепи (cosφ=0,95 для бытовой нагрузки, 230 В). */
export function sizeCircuit(kw: number): { breakerA: number; cable: string; amps: number } {
  const amps = (kw * 1000) / (230 * 0.95);
  const breakerA = BREAKERS.find((b) => b >= amps * 1.1) ?? 63;
  const cable = (CABLES.find(([max]) => max >= breakerA) ?? CABLES[CABLES.length - 1]!)[1];
  return { breakerA, cable, amps: +amps.toFixed(1) };
}

export function panelCalc(p: Project): PanelCalc {
  const warnings: string[] = [];
  const total = p.circuits.reduce((s, c) => s + c.kw, 0);
  // коэффициент спроса для квартиры (СП 256 табл. 7.1 — упрощённо): чем больше мощность, тем меньше одновременность
  const demandFactor = total <= 6 ? 1 : total <= 12 ? 0.8 : total <= 20 ? 0.65 : 0.55;
  const demandKw = +(total * demandFactor).toFixed(2);
  const phases: 1 | 3 = demandKw > 11 ? 3 : 1;
  const iMain = phases === 1 ? (demandKw * 1000) / (230 * 0.95) : (demandKw * 1000) / (Math.sqrt(3) * 400 * 0.95);
  const mainBreakerA = BREAKERS.find((b) => b >= iMain * 1.1) ?? 63;
  const mainCable = (CABLES.find(([max]) => max >= mainBreakerA) ?? CABLES[CABLES.length - 1]!)[1].replace("3×", phases === 3 ? "5×" : "3×");
  if (iMain > 63) warnings.push(`Расчётный ток ввода ${iMain.toFixed(0)} А больше 63 А — нужна консультация с энергосбытом по мощности и вводному автомату`);
  const phaseLoad: Record<string, number> = { L1: 0, L2: 0, L3: 0 };
  const circuits = p.circuits.map((c, i): PanelCircuit => {
    const need = sizeCircuit(c.kw), phase = (phases === 1 ? "L1" : (["L1", "L2", "L3"] as const).reduce((a, b) => (phaseLoad[a]! <= phaseLoad[b]! ? a : b)));
    phaseLoad[phase]! += c.kw;
    const wet = /ванн|санузел|туалет|душ|стир|посудом|бойлер/i.test(c.name);
    if (c.breakerA < need.breakerA) warnings.push(`${c.id}: автомат ${c.breakerA} А мал для ${c.kw} кВт (нужно ≥ ${need.breakerA} А)`);
    return { ...c, amps: need.amps, section: +/×\s*([\d,]+)/.exec(c.cable)?.[1]!.replace(",", ".")! || 0, rcd: wet || /розет|кухн|техн/i.test(c.name) ? "DIFF" : /свет/i.test(c.name) ? "none" : "RCD", group: i + 1, phase };
  });
  return { totalKw: +total.toFixed(2), demandKw, demandFactor, phases, mainBreakerA, mainCable, circuits, warnings };
}

/** Однолинейная схема щита (SVG): ввод → счётчик → вводной автомат → УЗО/дифы → линии. */
export function panelSvg(c: PanelCalc, title = "Однолинейная схема щита"): string {
  const perRow = 9, colW = 130, rows = Math.max(1, Math.ceil(c.circuits.length / perRow)), rowH = 360;
  const W = 40 + perRow * colW + 40, H = 90 + rows * rowH + 50;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial" font-size="12"><rect width="${W}" height="${H}" fill="#fff"/>`;
  s += `<text x="20" y="28" font-size="18" font-weight="bold">${title}</text><text x="20" y="48" fill="#444">Σ ${c.totalKw} кВт, с учётом спроса ${c.demandKw} кВт (Кс=${c.demandFactor}); ввод ${c.phases === 1 ? "1 фаза 230 В" : "3 фазы 400 В"}</text>`;
  s += `<rect x="20" y="58" width="140" height="44" fill="#eef" stroke="#223"/><text x="26" y="76">Вводной автомат</text><text x="26" y="94" font-weight="bold">${c.mainBreakerA} А ${c.phases === 1 ? "2P" : "4P"}</text><text x="172" y="84" fill="#444">Ввод: ${c.mainCable}</text>`;
  c.circuits.forEach((k, i) => {
    const row = Math.floor(i / perRow), col = i % perRow, y0 = 130 + row * rowH, cx = 60 + col * colW;
    if (col === 0) s += `<line x1="20" y1="${y0}" x2="${W - 20}" y2="${y0}" stroke="#c62828" stroke-width="3"/><text x="22" y="${y0 - 6}" fill="#c62828">шина ${c.phases === 1 ? "L" : "L1/L2/L3"}</text>`;
    s += `<line x1="${cx}" y1="${y0}" x2="${cx}" y2="${y0 + 40}" stroke="#222"/><rect x="${cx - 30}" y="${y0 + 40}" width="60" height="64" fill="#fff" stroke="#222"/>`;
    s += `<text x="${cx}" y="${y0 + 62}" text-anchor="middle" font-weight="bold">${k.breakerA} А</text><text x="${cx}" y="${y0 + 78}" text-anchor="middle">кривая ${k.curve}</text><text x="${cx}" y="${y0 + 95}" text-anchor="middle" fill="#a00">${k.rcd === "DIFF" ? "диф 30 мА" : k.rcd === "RCD" ? "+ УЗО" : ""}</text>`;
    s += `<line x1="${cx}" y1="${y0 + 104}" x2="${cx}" y2="${y0 + 135}" stroke="#222"/><text x="${cx}" y="${y0 + 152}" text-anchor="middle" font-weight="bold">${k.id}</text><text x="${cx}" y="${y0 + 168}" text-anchor="middle">${k.kw} кВт</text>`;
    s += `<text x="${cx}" y="${y0 + 186}" text-anchor="middle" fill="#333" font-size="11">${k.name.slice(0, 22)}</text><text x="${cx}" y="${y0 + 202}" text-anchor="middle" fill="#666" font-size="10">${k.cable.replace("ВВГнг(А)-LS ", "ВВГнг ")}</text>`;
  });
  const u = c.circuits.filter((k) => k.rcd === "RCD").map((k) => k.id);
  if (u.length) s += `<text x="20" y="${H - 30}" fill="#a00">УЗО 30 мА общее на: ${u.join(", ")} (номинал ≥ суммарного тока группы)</text>`;
  s += `<text x="20" y="${H - 10}" fill="#666">Схема предварительная, проверяется и утверждается электриком / проектировщиком.</text></svg>`;
  return s;
}

export function cableJournalCsv(p: Project, calc: PanelCalc): string {
  const byCircuit = new Map<string, number>();
  for (const k of p.cables) byCircuit.set(k.circuit, (byCircuit.get(k.circuit) ?? 0) + k.path.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - k.path[i]!.x, q.y - k.path[i]!.y, q.z - k.path[i]!.z), 0) / 1000);
  const rows = [["Цепь", "Назначение", "P, кВт", "I, А", "Автомат", "Кривая", "УЗО/диф", "Кабель", "Длина, м", "Фаза"]];
  for (const c of calc.circuits) rows.push([c.id, c.name, String(c.kw), String(c.amps), `${c.breakerA} А`, c.curve, c.rcd, c.cable, (byCircuit.get(c.id) ?? 0).toFixed(1), c.phase]);
  return rows.map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(";")).join("\n");
}
