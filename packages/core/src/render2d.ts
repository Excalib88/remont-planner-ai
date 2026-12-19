import { wallDir, wallPolygonJoined, polygonArea } from "./geometry.js";
import type { Device, Project, Wall } from "./schema.js";
import { DEVICE_INFO, FIXTURES, PIPE_COLOR, PIPE_NAME, deviceDiscipline, frameText } from "./devices.js";
import { fixtureBox } from "./solid3d.js";

const DEVICE_STYLE: Record<string, { c: string; t: string }> = {
  socket: { c: "#c00", t: "Р" }, socket2: { c: "#c00", t: "Р2" }, switch: { c: "#06c", t: "В" },
  passthrough: { c: "#06c", t: "ПВ" }, tv: { c: "#808", t: "TV" }, lan: { c: "#808", t: "LAN" },
  light_ceiling: { c: "#e90", t: "" }, light_wall: { c: "#e90", t: "Бр" }, panel: { c: "#000", t: "Щ" },
  lowv: { c: "#808", t: "СС" }, pe_box: { c: "#080", t: "УП" },
};

const fmt = (n: number) => n.toFixed(0);

/** 2D-план проекта в SVG для заданного вида (или всех слоёв, если вид не найден). Оси как в проекте: Y вниз. */
export function planElements(p: Project, viewId?: string, opts: { grid?: boolean } = {}): { els: string[]; bounds: { x0: number; y0: number; w: number; h: number } } {
  const view = p.views.find((v) => v.id === viewId);
  const showStage = (s: string) => !view || view.stages.includes(s as never);
  const showDisc = (d: string) => !view || view.disciplines.includes(d as never);
  const els: string[] = [];
  const pts: { x: number; y: number }[] = [];
  const wallById = new Map(p.walls.map((w) => [w.id, w]));

  for (const r of p.rooms) {
    if (!r.outline || !showDisc("arch")) continue;
    const d = r.outline.map((q, i) => `${i ? "L" : "M"}${fmt(q.x)},${fmt(q.y)}`).join("") + "Z";
    els.push(`<path d="${d}" fill="#f6f1e8" stroke="none"/>`);
    pts.push(...r.outline);
  }
  if (opts.grid) {
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    const x0 = Math.floor((Math.min(...xs) - 500) / 1000) * 1000, x1 = Math.max(...xs) + 500;
    const y0 = Math.floor((Math.min(...ys) - 500) / 1000) * 1000, y1 = Math.max(...ys) + 500;
    for (let x = x0; x <= x1; x += 1000) els.push(`<line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="#0001" stroke-width="10"/>`);
    for (let y = y0; y <= y1; y += 1000) els.push(`<line x1="${x0}" y1="${y}" x2="${x1}" y2="${y}" stroke="#0001" stroke-width="10"/>`);
  }
  if (showDisc("arch")) {
    const vis = p.walls.filter((w) => showStage(w.stage));
    const polys = vis.map((w) => ({ w, poly: wallPolygonJoined(w, p.walls) }));
    for (const { w, poly } of polys) {
      pts.push(...poly);
      els.push(`<polygon data-wall="${w.id}" points="${poly.map((q) => `${fmt(q.x)},${fmt(q.y)}`).join(" ")}" fill="none" stroke="#000" stroke-width="20"/>`);
    }
    for (const { w, poly } of polys) {
      els.push(`<polygon data-wall="${w.id}" points="${poly.map((q) => `${fmt(q.x)},${fmt(q.y)}`).join(" ")}" fill="${w.thickness <= 12 ? "#fff" : "#3a3a3a"}" stroke="none"/>`);
    }
    for (const o of p.openings) {
      const w = wallById.get(o.wall);
      if (!w || !showStage(o.stage)) continue;
      const d = wallDir(w);
      const a = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
      const b = { x: a.x + d.x * o.width, y: a.y + d.y * o.width };
      const n = { x: -d.y * (w.thickness / 2 + 1), y: d.x * (w.thickness / 2 + 1) };
      const q = [a, b, { x: b.x - n.x * 2, y: b.y - n.y * 2 }, { x: a.x - n.x * 2, y: a.y - n.y * 2 }];
      // рисуем «вырез» вдоль стены
      const cut = [
        { x: a.x + n.x, y: a.y + n.y }, { x: b.x + n.x, y: b.y + n.y }, { x: b.x - n.x, y: b.y - n.y }, { x: a.x - n.x, y: a.y - n.y },
      ];
      void q;
      els.push(`<polygon data-open="${o.id}" points="${cut.map((c) => `${fmt(c.x)},${fmt(c.y)}`).join(" ")}" fill="${o.kind === "window" ? "#cfe8ff" : "#fff"}" stroke="#000" stroke-width="8"/>`);
      if (o.kind === "door") {
        const hinge = o.hinge === "end" ? b : a, free = o.hinge === "end" ? a : b;
        const nn = { x: -d.y, y: d.x };
        const leaf = { x: hinge.x + nn.x * o.width, y: hinge.y + nn.y * o.width };
        els.push(`<path d="M${fmt(hinge.x)},${fmt(hinge.y)}L${fmt(leaf.x)},${fmt(leaf.y)}A${o.width},${o.width} 0 0 ${o.hinge === "end" ? 1 : 0} ${fmt(free.x)},${fmt(free.y)}" fill="none" stroke="#000" stroke-width="6" stroke-dasharray="40 25"/>`);
      }
    }
    for (const r of p.rooms) {
      if (!r.outline) continue;
      const cx = r.outline.reduce((s, q) => s + q.x, 0) / r.outline.length, cy = r.outline.reduce((s, q) => s + q.y, 0) / r.outline.length;
      els.push(`<text x="${fmt(cx)}" y="${fmt(cy)}" font-size="150" text-anchor="middle" font-family="Arial" font-weight="bold">${esc(r.name)}</text>`);
      els.push(`<text x="${fmt(cx)}" y="${fmt(cy + 190)}" font-size="120" text-anchor="middle" font-family="Arial" fill="#444">${(polygonArea(r.outline) / 1e6).toFixed(2)} м²</text>`);
    }
  }
  if (showDisc("furniture")) {
    for (const it of p.items) {
      if (!showStage(it.stage)) continue;
      const rot = it.rot ?? 0;
      els.push(`<rect data-item="${it.id}" x="${fmt(it.pos.x - it.w / 2)}" y="${fmt(it.pos.y - it.d / 2)}" width="${fmt(it.w)}" height="${fmt(it.d)}" transform="rotate(${rot} ${fmt(it.pos.x)} ${fmt(it.pos.y)})" fill="${it.color ?? "#ddd"}" fill-opacity=".6" stroke="#555" stroke-width="8"/>`);
    }
  }
  for (const pp of p.pipes) {
    if (!showStage(pp.stage) || !showDisc(pp.system.startsWith("heat") ? "hvac" : "water")) continue;
    els.push(`<polyline points="${pp.path.map((q) => `${fmt(q.x)},${fmt(q.y)}`).join(" ")}" fill="none" stroke="${PIPE_COLOR[pp.system]}" stroke-width="${Math.max(18, pp.d * 1.2)}" stroke-linejoin="round"${pp.system === "sewer" ? ' stroke-dasharray="120 60"' : ""}><title>${esc(PIPE_NAME[pp.system]!)} Ø${pp.d}</title></polyline>`);
  }
  for (const dv of p.devices) {
    if (!showStage(dv.stage) || !showDisc(deviceDiscipline(dv.type))) continue;
    const fx = FIXTURES[dv.type];
    if (fx) {
      const b = fixtureBox(p, dv);
      if (b) els.push(`<rect x="${fmt(b.x - b.w / 2)}" y="${fmt(b.y - b.d / 2)}" width="${fmt(b.w)}" height="${fmt(b.d)}" transform="rotate(${(b.rot * 180) / Math.PI} ${fmt(b.x)} ${fmt(b.y)})" fill="${fx.color}" stroke="#334" stroke-width="12" fill-opacity=".9"><title>${esc(fx.name)}</title></rect><text x="${fmt(b.x)}" y="${fmt(b.y + 22)}" font-size="60" text-anchor="middle" font-family="Arial" fill="#223">${esc(fx.name.split(" ")[0]!)}</text>`);
      continue;
    }
    const pos = devicePos(dv, wallById);
    if (!pos) continue;
    const st = DEVICE_STYLE[dv.type] ?? { c: "#000", t: "?" };
    els.push(`<circle data-dev="${dv.id}" cx="${fmt(pos.x)}" cy="${fmt(pos.y)}" r="${dv.type === "light_ceiling" ? 90 : 70}" fill="#fff" stroke="${st.c}" stroke-width="14"><title>${esc(`${DEVICE_INFO[dv.type]?.name ?? dv.type}${dv.frame ? ` (${frameText(dv.frame)})` : ""}, высота ${Math.round(pos.z)} мм${dv.circuit ? `, цепь ${dv.circuit}` : ""}${dv.label ? ` — ${dv.label}` : ""}`)}</title></circle>`);
    if (st.t) els.push(`<text x="${fmt(pos.x)}" y="${fmt(pos.y + 25)}" font-size="70" text-anchor="middle" font-family="Arial" fill="${st.c}">${st.t}</text>`);
  }
  if (showDisc("electric")) for (const c of p.cables) {
    els.push(`<polyline points="${c.path.map((q) => `${fmt(q.x)},${fmt(q.y)}`).join(" ")}" fill="none" stroke="#c00" stroke-width="20"/>`);
  }
  const xs = pts.length ? pts.map((q) => q.x) : [0, 5000], ys = pts.length ? pts.map((q) => q.y) : [0, 4000];
  const m = 600;
  const x0 = Math.min(...xs) - m, y0 = Math.min(...ys) - m, w = Math.max(...xs) - Math.min(...xs) + 2 * m, h = Math.max(...ys) - Math.min(...ys) + 2 * m;
  return { els, bounds: { x0, y0, w, h } };
}

export function renderPlanSvg(p: Project, viewId?: string, opts: { grid?: boolean } = {}): string {
  const { els, bounds: { x0, y0, w, h } } = planElements(p, viewId, opts);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmt(x0)} ${fmt(y0)} ${fmt(w)} ${fmt(h)}" width="${fmt(w / 8)}" height="${fmt(h / 8)}"><rect x="${fmt(x0)}" y="${fmt(y0)}" width="${fmt(w)}" height="${fmt(h)}" fill="#fff"/>${els.join("")}</svg>`;
}

export function devicePos(d: Device, walls: Map<string, Wall>): { x: number; y: number; z: number } | null {
  if ("pos" in d.host) return d.host.pos;
  const w = walls.get(d.host.wall);
  if (!w) return null;
  const dir = wallDir(w);
  return { x: w.a.x + dir.x * d.host.offset, y: w.a.y + dir.y * d.host.offset, z: d.host.z };
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
