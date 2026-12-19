import type { Project } from "./schema.js";
import { FIXTURES, PIPE_COLOR } from "./devices.js";
import { pathLength } from "./electric.js";

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
function roomOf(p: Project, d: Project["devices"][number]): string {
  if (!("wall" in d.host)) return ""; const h = d.host as { wall: string; room?: string };
  return p.rooms.find((r) => r.id === h.room)?.name ?? p.rooms.find((r) => r.walls.includes(h.wall))?.name ?? "";
}

/** Принципиальная схема водоснабжения: узел ввода (краны, фильтры, счётчик, редуктор) → коллектор → линии к приборам; ниже — канализация и отопление. */
export function waterSchemeSvg(p: Project): string {
  const fx = p.devices.filter((d) => FIXTURES[d.type] && d.type !== "riser" && FIXTURES[d.type]!.discipline === "water");
  const rad = p.devices.filter((d) => d.type === "radiator");
  const rowH = 54, top = 90;
  const sec = (sys: "cold" | "hot") => fx.filter((d) => FIXTURES[d.type]!.needs[sys]);
  const cold = sec("cold"), hot = sec("hot"), sew = fx.filter((d) => FIXTURES[d.type]!.needs.sewer);
  const len = (id: string, sys: string) => { const pp = p.pipes.find((x) => x.fixture === id && x.system === sys); return pp ? (pathLength(pp.path) / 1000).toFixed(1) + " м" : "—"; };
  const H = top + (Math.max(cold.length, 1) + Math.max(hot.length, 1) + Math.max(sew.length, 1) + (rad.length ? 1 : 0)) * rowH + 260, W = 1180;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial" font-size="12"><rect width="${W}" height="${H}" fill="#fff"/><text x="20" y="30" font-size="18" font-weight="bold">Схема водоснабжения и канализации (принципиальная)</text><text x="20" y="50" fill="#555">Без масштаба. Диаметры — наружные, мм. Длины — по трассам из модели.</text>`;
  const box = (x: number, y: number, w: number, h: number, t: string, fill = "#f4f6f8", sub = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}" stroke="#333"/><text x="${x + w / 2}" y="${y + h / 2 + (sub ? -2 : 4)}" text-anchor="middle" font-size="11">${esc(t)}</text>${sub ? `<text x="${x + w / 2}" y="${y + h / 2 + 12}" text-anchor="middle" font-size="9" fill="#666">${esc(sub)}</text>` : ""}`;
  let y = top;
  const block = (sys: "cold" | "hot", list: typeof fx, name: string) => {
    const h = Math.max(list.length, 1) * rowH, c = PIPE_COLOR[sys]!, midY = y + h / 2;
    s += `<text x="20" y="${y - 8}" font-weight="bold" fill="${c}">${name}</text>`;
    s += `<line x1="20" y1="${midY}" x2="60" y2="${midY}" stroke="${c}" stroke-width="5"/><text x="20" y="${midY - 8}" font-size="10">стояк ${sys === "cold" ? "ХВС" : "ГВС"}</text>`;
    const nodes = sys === "cold" ? ["Кран шар.", "Фильтр грубый", "Счётчик", "Фильтр тонкий", "Редуктор"] : ["Кран шар.", "Фильтр", "Счётчик", "Обратный клап."];
    let x = 60;
    for (const n of nodes) { s += `<line x1="${x}" y1="${midY}" x2="${x + 14}" y2="${midY}" stroke="${c}" stroke-width="5"/>` + box(x + 14, midY - 18, 70, 36, n, "#eef3fb"); x += 84; }
    s += `<line x1="${x}" y1="${midY}" x2="${x + 20}" y2="${midY}" stroke="${c}" stroke-width="5"/>`;
    const cx = x + 20; s += `<rect x="${cx}" y="${y + 4}" width="16" height="${Math.max(h - 8, 30)}" rx="3" fill="${c}" opacity=".85"/><text x="${cx + 8}" y="${y - 2}" text-anchor="middle" font-size="9">коллектор</text>`;
    list.forEach((d, i) => { const yy = y + i * rowH + rowH / 2, f = FIXTURES[d.type]!, need = f.needs[sys]!; s += `<line x1="${cx + 16}" y1="${yy}" x2="${cx + 150}" y2="${yy}" stroke="${c}" stroke-width="3"/><circle cx="${cx + 60}" cy="${yy}" r="6" fill="#fff" stroke="#333"/><text x="${cx + 60}" y="${yy - 9}" text-anchor="middle" font-size="9">кран</text><text x="${cx + 105}" y="${yy - 5}" font-size="10" text-anchor="middle">Ø${need.d} · ${len(d.id, sys)}</text>` + box(cx + 150, yy - 18, 230, 36, `${f.name} (${roomOf(p, d) || "—"})`, "#fff", `подвод на высоте ${need.z} мм`); });
    if (!list.length) s += `<text x="${cx + 40}" y="${midY + 4}" fill="#999">нет приборов</text>`;
    y += h + 30;
  };
  block("cold", cold, "ХВС — холодная вода");
  block("hot", hot, "ГВС — горячая вода (от стояка/бойлера)");
  s += `<text x="20" y="${y - 8}" font-weight="bold" fill="#555">Канализация</text><line x1="20" y1="${y + 20}" x2="520" y2="${y + 20}" stroke="#777" stroke-width="6" stroke-dasharray="14 6"/><text x="22" y="${y + 12}" font-size="10">к стояку Ø110, уклон 2–3 см/м</text>`;
  sew.forEach((d, i) => { const f = FIXTURES[d.type]!, n = f.needs.sewer!, yy = y + i * rowH + rowH / 2 + 20; s += `<line x1="${60 + (i % 6) * 70}" y1="${y + 20}" x2="${60 + (i % 6) * 70}" y2="${yy}" stroke="#777" stroke-width="3"/><line x1="${60 + (i % 6) * 70}" y1="${yy}" x2="560" y2="${yy}" stroke="#777" stroke-width="3"/>` + box(560, yy - 18, 360, 36, `${f.name} (${roomOf(p, d) || "—"})`, "#fff", `слив Ø${n.d} · ${len(d.id, "sewer")}`); });
  y += Math.max(sew.length, 1) * rowH + 50;
  if (rad.length) { s += `<text x="20" y="${y}" font-weight="bold" fill="#e76f00">Отопление</text><text x="20" y="${y + 18}">Радиаторов: ${rad.length} · ${rad.map((d) => roomOf(p, d)).filter(Boolean).join(", ")}</text>`; }
  s += `<text x="20" y="${H - 14}" fill="#777">Схема предварительная; узел ввода и диаметры согласуются с сантехником и управляющей компанией.</text></svg>`;
  return s;
}
