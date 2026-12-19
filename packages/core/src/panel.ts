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

// ---------- вид щита «как в жизни»: корпус, DIN-рейки, модули по 18 мм ----------
interface Mod { kind: "main" | "rcd" | "diff" | "breaker" | "free"; modules: number; label: string; sub: string; amps?: number; circuit?: PanelCircuit; group?: number }
export interface PanelLayout { perRow: number; rows: Mod[][]; usedModules: number; totalModules: number; enclosure: string }

export function panelLayout(c: PanelCalc, reservePct = 20): PanelLayout {
  const seq: Mod[] = [];
  const pole = c.phases === 3 ? 4 : 2;
  seq.push({ kind: "main", modules: pole, label: `${c.mainBreakerA} А`, sub: c.phases === 3 ? "ввод 4P" : "ввод 2P", amps: c.mainBreakerA });
  const rcdList = c.circuits.filter((k) => k.rcd === "RCD");
  for (let i = 0; i < rcdList.length; i += 5) {
    const g = rcdList.slice(i, i + 5), sum = g.reduce((s, k) => s + k.breakerA, 0), rating = [25, 40, 63].find((x) => x >= Math.min(63, Math.max(...g.map((k) => k.breakerA)) * 1.25 + 0)) ?? 63;
    seq.push({ kind: "rcd", modules: pole, label: `УЗО ${Math.max(rating, sum > 63 ? 63 : rating)} А`, sub: "30 мА, тип A", group: i / 5 + 1 });
    for (const k of g) seq.push({ kind: "breaker", modules: 1, label: `${k.curve}${k.breakerA}`, sub: k.id, circuit: k, amps: k.breakerA, group: i / 5 + 1 });
  }
  for (const k of c.circuits.filter((x) => x.rcd === "DIFF")) seq.push({ kind: "diff", modules: 2, label: `АВДТ ${k.curve}${k.breakerA}`, sub: k.id, circuit: k, amps: k.breakerA });
  for (const k of c.circuits.filter((x) => x.rcd === "none")) seq.push({ kind: "breaker", modules: 1, label: `${k.curve}${k.breakerA}`, sub: k.id, circuit: k, amps: k.breakerA });
  const used = seq.reduce((s, m) => s + m.modules, 0), need = Math.ceil(used * (1 + reservePct / 100));
  const perRow = need <= 24 ? 12 : need <= 54 ? 18 : 24;
  const rowsN = Math.ceil(need / perRow), total = rowsN * perRow;
  const rows: Mod[][] = Array.from({ length: rowsN }, () => []);
  let r = 0, left = perRow;
  for (const m of seq) { if (m.modules > left) { rows[r]!.push({ kind: "free", modules: left, label: "", sub: "" }); r++; left = perRow; } if (!rows[r]) rows[r] = []; rows[r]!.push(m); left -= m.modules; }
  if (left > 0) rows[r]!.push({ kind: "free", modules: left, label: "", sub: "" });
  while (rows.length < rowsN) rows.push([{ kind: "free", modules: perRow, label: "", sub: "" }]);
  return { perRow, rows, usedModules: used, totalModules: total, enclosure: `${rowsN} ряд${rowsN > 1 ? (rowsN < 5 ? "а" : "ов") : ""} × ${perRow} модулей (${total} мест, свободно ${total - used})` };
}

export function panelFrontSvg(c: PanelCalc): string {
  const L = panelLayout(c), MW = 36, MH = 170, PAD = 50, GAP = 120; // модуль 18 мм = 36 px
  const innerW = L.perRow * MW, W = innerW + PAD * 2 + 40, H = 90 + L.rows.length * (MH + GAP) + 60;
  const col: Record<string, string> = { main: "#2b5aa8", rcd: "#c62828", diff: "#8e24aa", breaker: "#eceff1", free: "none" };
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial"><rect width="${W}" height="${H}" fill="#f4f1ea"/>`;
  s += `<rect x="14" y="52" width="${W - 28}" height="${H - 66}" rx="10" fill="#d9dde0" stroke="#7b8288" stroke-width="3"/><rect x="26" y="64" width="${W - 52}" height="${H - 90}" rx="6" fill="#eceff1" stroke="#aab1b6"/>`;
  s += `<text x="20" y="30" font-size="18" font-weight="bold" fill="#222">Щит: ${L.enclosure}</text><text x="20" y="46" font-size="12" fill="#555">Занято ${L.usedModules} модулей (по 18 мм). ${c.phases === 1 ? "1 фаза" : "3 фазы"}, ввод ${c.mainBreakerA} А, ${c.mainCable}</text>`;
  L.rows.forEach((row, ri) => {
    const y = 90 + ri * (MH + GAP), x0 = PAD + 20;
    s += `<rect x="${x0 - 10}" y="${y + MH / 2 - 7}" width="${innerW + 20}" height="14" fill="#9aa3a9"/><rect x="${x0 - 10}" y="${y + MH / 2 - 7}" width="${innerW + 20}" height="14" fill="none" stroke="#6d757b"/>`;
    // шины N (синяя) и PE (жёлто-зелёная) сверху
    s += `<rect x="${x0}" y="${y - 28}" width="${innerW}" height="10" fill="#1976d2"/><text x="${x0 + 4}" y="${y - 31}" font-size="10" fill="#1976d2">N</text><rect x="${x0}" y="${y + MH + 18}" width="${innerW}" height="10" fill="#7cb342"/><rect x="${x0}" y="${y + MH + 18}" width="${innerW}" height="3" fill="#fdd835"/><text x="${x0 + 4}" y="${y + MH + 42}" font-size="10" fill="#558b2f">PE</text>`;
    let x = x0;
    for (const m of row) {
      const w = m.modules * MW;
      if (m.kind === "free") { s += `<rect x="${x + 2}" y="${y + 20}" width="${w - 4}" height="${MH - 40}" fill="none" stroke="#b5bcc1" stroke-dasharray="4 4"/>`; x += w; continue; }
      const body = m.kind === "breaker" ? "#fafafa" : "#fff";
      s += `<rect x="${x + 1}" y="${y}" width="${w - 2}" height="${MH}" rx="3" fill="${body}" stroke="#555" stroke-width="1.5"/>`;
      s += `<rect x="${x + 1}" y="${y}" width="${w - 2}" height="26" rx="3" fill="${col[m.kind]}" opacity="${m.kind === "breaker" ? 0.35 : 0.9}"/>`;
      const sw = m.kind === "breaker" ? 14 : 18, cx = x + w / 2;
      s += `<rect x="${cx - sw / 2}" y="${y + 40}" width="${sw}" height="46" rx="2" fill="#2c2f33"/><rect x="${cx - sw / 2 + 2}" y="${y + 42}" width="${sw - 4}" height="20" fill="#444"/>`;
      if (m.kind === "rcd" || m.kind === "diff") s += `<circle cx="${x + w - 12}" cy="${y + 108}" r="5" fill="#ffb300" stroke="#333"/><text x="${x + w - 12}" y="${y + 125}" font-size="8" text-anchor="middle" fill="#333">T</text>`;
      const lab = m.label;
      s += `<text transform="translate(${cx + 4},${y + MH - 8}) rotate(-90)" font-size="${m.modules > 1 ? 12 : 11}" font-weight="bold" fill="${m.kind === "breaker" ? "#222" : "#111"}">${lab}</text>`;
      if (m.circuit) {
        s += `<text x="${cx}" y="${y + MH + 56}" font-size="12" font-weight="bold" text-anchor="middle" fill="#111">${m.circuit.id}</text>`;
        s += `<text transform="translate(${cx + 4},${y + MH + 64}) rotate(60)" font-size="10" fill="#444">${m.circuit.name.slice(0, 18)} · ${m.circuit.kw} кВт</text>`;
      } else if (m.kind === "main" || m.kind === "rcd") s += `<text x="${cx}" y="${y + MH + 56}" font-size="11" text-anchor="middle" fill="#333">${m.sub}</text>`;
      x += w;
    }
  });
  s += `<text x="${PAD + 20}" y="${H - 22}" font-size="11" fill="#666">Синий — нулевая шина N, жёлто-зелёная — PE. Вид условный: подбор по расчёту, окончательно проверяет электрик.</text></svg>`;
  return s;
}
