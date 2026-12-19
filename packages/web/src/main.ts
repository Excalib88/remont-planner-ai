import { tileTexture } from "./textures.js";
import { TEX_LIB, CAT_LABEL } from "./textureLib.js";
import { thumb } from "./thumbs.js";
import { mount3d, type View3D } from "./view3d.js";
import {
  routeCircuit, routePipes, FIXTURES, FLOOR_TYPES, TILE_SIZES, DOOR_STYLES, BASE_TYPES, SOCKET_STYLES, FRAMES, WALL_TYPES, inferKind, BUILTIN_PRESETS, type Preset, CEILING_TYPES, lightingDevices, cableTotals, billOfMaterials, billToCsv, angleDeg, calibrationFactor, constrainOrtho, dist, gridStep, hitWall, openingOffset, planElements, planLayers, polygonArea,
  rectCorners, snapPoint, DEVICE_INFO, frameText, wallDir, wallLength, wallPolygon, withLength, type Op, type Project, type Pt,
} from "@rpai/core";

type Tool = "select" | "wall" | "rect" | "door" | "window" | "socket" | "switch" | "light" | "item" | "fixture" | "calib";
const TOOLS: { id: Tool; name: string; key: string; hint: string }[] = [
  { id: "select", name: "Выбор", key: "V", hint: "Клик — выбрать, перетаскивание узла — двигать (соседние стены тянутся), Del — удалить" },
  { id: "wall", name: "Стена", key: "W", hint: "Клик — точка. Цифры + Enter — длина. Shift — строго ортогонально. Esc/ПКМ-клик — закончить, ПКМ-перетаскивание или Пробел+мышь — двигать вид, клик в начало — замкнуть" },
  { id: "rect", name: "Контур", key: "R", hint: "Два клика по диагонали — четыре стены" },
  { id: "door", name: "Дверь", key: "D", hint: "Наведите на стену и кликните" },
  { id: "window", name: "Окно", key: "O", hint: "Наведите на стену и кликните" },
  { id: "socket", name: "Розетка", key: "S", hint: "Клик по стене" },
  { id: "switch", name: "Выключатель", key: "I", hint: "Клик по стене" },
  { id: "light", name: "Светильник", key: "L", hint: "Клик в комнате (потолок)" },
  { id: "item", name: "Предмет", key: "P", hint: "Выберите предмет в списке и кликните" },
  { id: "fixture", name: "Сантехника/батарея", key: "H", hint: "Выберите прибор в списке и кликните по стене. Стояк (riser) ставится кликом в любом месте. Затем «Проложить трубы»" },
  { id: "calib", name: "Масштаб подложки", key: "K", hint: "Две точки на подложке с известным расстоянием, затем введите его в мм" },
];
let presets: Preset[] = [...BUILTIN_PRESETS];
let userPresets: Preset[] = [];
async function loadPresets() { try { const r = (await (await fetch("/api/presets")).json()) as { builtin: Preset[]; user: Preset[] }; userPresets = r.user; presets = [...r.user, ...r.builtin]; } catch { /* офлайн */ } bar(); }
const presetById = (id: string) => presets.find((x) => x.id === id) ?? presets[0]!;
const STAGES = ["existing", "demolition", "rough", "finish", "furniture"];
const VIEWS = ["all", "existing", "demolition", "rough", "electric", "water", "heating", "finish", "furniture"];

const $ = <T extends Element>(s: string) => document.querySelector(s) as T;
const svg = $<SVGSVGElement>("#c");
let project: Project | null = null;
let tool: Tool = "select";
let mode3d = false;
let v3d: View3D | null = null;
(window as unknown as { __tile: (c: string, w: number, h: number, j: number) => string }).__tile = (c, w, h, j) => ((tileTexture(c, w, h, j).image as HTMLCanvasElement).toDataURL());
(window as unknown as { __goto: (...a: number[]) => void }).__goto = (...a) => (v3d?.goto as (...x: number[]) => void)(...a);
const st3 = { opacity: 1, heights: true, cables: true, furniture: true, pipes: true, ceilings: false, lights: false };
let view = "all";
let hiddenLayers: string[] = [];
try { hiddenLayers = JSON.parse(localStorage.getItem("rpai.hide") ?? "[]"); } catch { /* пусто */ }
let layersOpen = true;
const st = { grid: true, snap: true, thickness: 100, stage: "rough", openW: 900, winW: 1500, item: "bed160", fixture: "toilet", underlayOpacity: 0.5, showUnder: true };
let cam = { tx: 60, ty: 60, s: 0.08 };
let sel: { c: string; id: string } | null = null;
let chain: Pt[] = [];           // точки строящейся ломаной / углы контура
let typed = "";
let mouse: Pt = { x: 0, y: 0 };
let snapKind = "none";
let shift = false;
let drag: { ids: { id: string; end: "a" | "b" }[]; to: Pt } | null = null;
let calibPts: Pt[] = [];
let under: { src: string; w: number; h: number; x: number; y: number; scale: number } | null = null;
const used = new Set<string>();

try { const u = localStorage.getItem("rpai.under"); if (u) under = JSON.parse(u); } catch { /* пусто */ }
const saveUnder = () => { try { localStorage.setItem("rpai.under", JSON.stringify(under)); } catch { /* большой файл */ } };

// ---------- связь с сервером ----------
async function post(path: string, body?: unknown) {
  const r = await fetch(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!j.ok && j.error) flash(j.error);
  return j;
}
const send = (ops: Op[], label: string) => post("/api/ops", { ops, label });
function flash(m: string) { $("#hint").textContent = m; setTimeout(updateHint, 3000); }
function connect() {
  const ws = new WebSocket(`ws://${location.host}/ws`);
  ws.onmessage = (e) => { project = JSON.parse(e.data).project; project!.walls.forEach((w) => used.add(w.id)); drawPlan(); drawOver(); panel(); showTotals(); v3d?.update(project!); };
  ws.onclose = () => setTimeout(connect, 1000);
}
function nid(prefix: string, coll: { id: string }[]): string {
  for (let n = coll.length + 1; ; n++) { const id = `${prefix}${n}`; if (!used.has(id) && !coll.some((e) => e.id === id)) { used.add(id); return id; } }
}

// ---------- камера ----------
const toWorld = (cx: number, cy: number): Pt => ({ x: (cx - cam.tx) / cam.s, y: (cy - cam.ty) / cam.s });
function evPt(e: MouseEvent): Pt { const r = svg.getBoundingClientRect(); return toWorld(e.clientX - r.left, e.clientY - r.top); }
function fit() {
  if (!project) return;
  const { bounds: b } = planElements(project, view);
  const r = svg.getBoundingClientRect();
  cam.s = Math.min(r.width / b.w, r.height / b.h) * 0.95;
  cam.tx = -b.x0 * cam.s + (r.width - b.w * cam.s) / 2; cam.ty = -b.y0 * cam.s + (r.height - b.h * cam.s) / 2;
  applyCam();
}

// ---------- отрисовка ----------
svg.innerHTML = `<g id="cam"><g id="under"></g><g id="grid"></g><g id="plan"></g><g id="over"></g></g>`;
const g = (id: string) => svg.querySelector("#" + id) as SVGGElement;
function applyCam() { g("cam").setAttribute("transform", `translate(${cam.tx} ${cam.ty}) scale(${cam.s})`); drawGrid(); drawUnder(); drawOver(); }
const px = (n: number) => n / cam.s;

function drawUnder() {
  g("under").innerHTML = under && st.showUnder
    ? `<image href="${under.src}" x="${under.x}" y="${under.y}" width="${under.w * under.scale}" height="${under.h * under.scale}" opacity="${st.underlayOpacity}" preserveAspectRatio="none"/>` : "";
}
function drawGrid() {
  if (!st.grid) { g("grid").innerHTML = ""; return; }
  const r = svg.getBoundingClientRect(), a = toWorld(0, 0), b = toWorld(r.width, r.height);
  const step = gridStep(cam.s), major = step * 10;
  let out = "";
  for (let x = Math.floor(a.x / step) * step; x <= b.x; x += step) out += `<line x1="${x}" y1="${a.y}" x2="${x}" y2="${b.y}" stroke="${x % major === 0 ? "#00000038" : "#0000001a"}" stroke-width="${px(x % major === 0 ? 1.2 : 0.7)}"/>`;
  for (let y = Math.floor(a.y / step) * step; y <= b.y; y += step) out += `<line x1="${a.x}" y1="${y}" x2="${b.x}" y2="${y}" stroke="${y % major === 0 ? "#00000038" : "#0000001a"}" stroke-width="${px(y % major === 0 ? 1.2 : 0.7)}"/>`;
  // метки на крупных линиях
  if (cam.s * major > 40) {
    for (let x = Math.ceil(a.x / major) * major; x <= b.x; x += major) out += `<text x="${x + px(3)}" y="${a.y + px(12)}" font-size="${px(10)}" fill="#666">${x}</text>`;
    for (let y = Math.ceil(a.y / major) * major; y <= b.y; y += major) out += `<text x="${a.x + px(3)}" y="${y - px(3)}" font-size="${px(10)}" fill="#666">${y}</text>`;
  }
  g("grid").innerHTML = out;
}
function drawPlan() { if (!project) return; g("plan").innerHTML = planElements(project, view, { hide: hiddenLayers }).els.join(""); drawLayers(); }
function setHidden(h: string[]) { hiddenLayers = h; try { localStorage.setItem("rpai.hide", JSON.stringify(h)); } catch { /* пусто */ } drawPlan(); }
function drawLayers() {
  let box = document.querySelector<HTMLDivElement>("#layers");
  if (!box) { box = document.createElement("div"); box.id = "layers"; box.style.cssText = "position:fixed;right:12px;top:118px;width:250px;max-height:62vh;overflow:auto;background:#fffffff2;border:1px solid #888;border-radius:6px;padding:8px;font:12px Arial;color:#111;z-index:20;box-shadow:0 2px 8px #0003"; document.body.appendChild(box); }
  if (!project || mode3d) { box.style.display = "none"; return; }
  box.style.display = "block";
  const ls = planLayers(project);
  box.innerHTML = `<div style="display:flex;gap:6px;align-items:center;margin-bottom:4px"><b style="flex:1;cursor:pointer" id="lyt">Слои ${layersOpen ? "▾" : "▸"}</b>${layersOpen ? `<button id="lya" title="Показать все слои">все</button><button id="lyn" title="Скрыть все слои">ничего</button>` : ""}</div>`
    + (layersOpen ? ls.map((l) => `<label title="${l.about}" style="display:flex;gap:6px;align-items:center;padding:2px 0;cursor:pointer"><input type="checkbox" data-ly="${l.id}" ${hiddenLayers.includes(l.id) ? "" : "checked"}><span style="width:16px;height:10px;background:${l.color};border:1px solid #0006;flex:none"></span><span style="flex:1">${l.name}</span><span style="color:#888">${l.count}</span></label><div style="color:#777;font-size:11px;margin:0 0 3px 44px">${l.about}</div>`).join("") : "");
  box.querySelector<HTMLElement>("#lyt")!.onclick = () => { layersOpen = !layersOpen; drawLayers(); };
  if (layersOpen) {
    box.querySelector<HTMLButtonElement>("#lya")!.onclick = () => setHidden([]);
    box.querySelector<HTMLButtonElement>("#lyn")!.onclick = () => setHidden(ls.map((l) => l.id));
    box.querySelectorAll<HTMLInputElement>("[data-ly]").forEach((c) => (c.onchange = () => setHidden(c.checked ? hiddenLayers.filter((x) => x !== c.dataset.ly) : [...hiddenLayers, c.dataset.ly!])));
  }
}

function previewPoint(): Pt {
  let p = mouse;
  const a = chain[chain.length - 1];
  const sn = snapPoint(p, project!, { radius: px(12), grid: st.snap && st.grid ? gridStep(cam.s) : undefined, nodes: st.snap });
  p = sn.p; snapKind = sn.kind;
  if (a && (tool === "wall")) {
    if (sn.kind !== "node" || shift) p = constrainOrtho(a, p, { force: shift });
    if (typed) p = withLength(a, p, Number(typed));
  }
  return p;
}

function drawOver() {
  if (!project) return;
  let o = "";
  // выделение
  if (sel?.c === "walls") {
    const w = project.walls.find((x) => x.id === sel!.id);
    if (w) {
      const poly = wallPolygon(w);
      o += `<polygon points="${poly.map((q) => `${q.x},${q.y}`).join(" ")}" fill="#ffd54a88" stroke="#e69500" stroke-width="${px(2)}"/>`;
      for (const q of [w.a, w.b]) o += `<circle data-handle="1" cx="${q.x}" cy="${q.y}" r="${px(6)}" fill="#fff" stroke="#e69500" stroke-width="${px(2)}"/>`;
    }
  } else if (sel) {
    const e = el(sel.c, sel.id);
    if (e && sel.c === "items") o += `<rect x="${e.pos.x - e.w / 2}" y="${e.pos.y - e.d / 2}" width="${e.w}" height="${e.d}" fill="none" stroke="#e69500" stroke-width="${px(3)}"/>`;
  }
  if (drag) o += `<line x1="${drag.to.x}" y1="${drag.to.y}" x2="${drag.to.x}" y2="${drag.to.y}" />`;
  // черновик стены
  if (tool === "wall" || tool === "rect") {
    const p = previewPoint();
    const a = chain[chain.length - 1];
    if (tool === "wall") {
      for (let i = 0; i + 1 < chain.length; i++) o += wallGhost(chain[i]!, chain[i + 1]!);
      if (a) o += wallGhost(a, p) + label(a, p);
    } else if (chain[0]) {
      const c = rectCorners(chain[0], p);
      for (let i = 0; i < 4; i++) o += wallGhost(c[i]!, c[(i + 1) % 4]!);
      o += `<text x="${(chain[0].x + p.x) / 2}" y="${(chain[0].y + p.y) / 2}" font-size="${px(13)}" text-anchor="middle" fill="#06c">${Math.round(Math.abs(p.x - chain[0].x))} × ${Math.round(Math.abs(p.y - chain[0].y))}</text>`;
    }
    o += `<circle cx="${p.x}" cy="${p.y}" r="${px(5)}" fill="none" stroke="${snapKind === "node" ? "#d00" : snapKind === "grid" ? "#06c" : "#666"}" stroke-width="${px(2)}"/>`;
  }
  if ((tool === "door" || tool === "window" || tool === "socket" || tool === "switch") && mouse) {
    const h = hitWall(project, mouse, px(14));
    if (h) {
      const w = project.walls.find((x) => x.id === h.wall)!, d = wallDir(w);
      const wd = tool === "door" ? st.openW : tool === "window" ? st.winW : 0;
      const off = wd ? openingOffset(wallLength(w), h.offset, wd) : h.offset;
      const a = { x: w.a.x + d.x * off, y: w.a.y + d.y * off };
      if (wd) o += wallGhost(a, { x: a.x + d.x * wd, y: a.y + d.y * wd }, w.thickness + px(6), "#0a0");
      else o += `<circle cx="${a.x}" cy="${a.y}" r="${px(7)}" fill="#fff" stroke="#c00" stroke-width="${px(2)}"/>`;
    }
  }
  if (tool === "calib") for (const q of calibPts) o += `<circle cx="${q.x}" cy="${q.y}" r="${px(5)}" fill="#e0f" />`;
  if (tool === "calib" && calibPts[0]) o += `<line x1="${calibPts[0].x}" y1="${calibPts[0].y}" x2="${mouse.x}" y2="${mouse.y}" stroke="#e0f" stroke-width="${px(2)}"/>`;
  g("over").innerHTML = o;
  const cur = `x ${Math.round(mouse.x)}  y ${Math.round(mouse.y)}  привязка: ${snapKind}  сетка ${gridStep(cam.s)} мм  масштаб ${(cam.s * 1000).toFixed(0)} px/м`;
  $("#st").textContent = cur + (project ? `  |  стен ${project.walls.length}  проёмов ${project.openings.length}  точек ${project.devices.length}` : "");
}
function wallGhost(a: Pt, b: Pt, t = st.thickness, color = "#06c"): string {
  const poly = wallPolygon({ a, b, thickness: t });
  return `<polygon points="${poly.map((q) => `${q.x},${q.y}`).join(" ")}" fill="${color}44" stroke="${color}" stroke-width="${px(1.5)}"/>`;
}
function label(a: Pt, b: Pt): string {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const t = `${typed ? typed + "▮ " : ""}${Math.round(dist(a, b))} мм · ${Math.round(angleDeg(a, b))}° · ${st.thickness}`;
  return `<text x="${mx}" y="${my - px(10)}" font-size="${px(13)}" text-anchor="middle" fill="#06c" stroke="#fff" stroke-width="${px(3)}" paint-order="stroke">${t}</text>`;
}
const el = (c: string, id: string) => (project as any)?.[c]?.find((x: { id: string }) => x.id === id);

// ---------- действия ----------
function addWalls(points: Pt[], closed: boolean) {
  const ops: Op[] = [];
  const n = closed ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) ops.push({ op: "add", collection: "walls", element: { id: nid("w", project!.walls), a: points[i]!, b: points[(i + 1) % points.length]!, thickness: st.thickness, stage: st.stage } as never });
  if (ops.length) void send(ops, `стен: ${ops.length}`);
}
function commitWall(p: Pt) {
  const a = chain[chain.length - 1];
  if (!a) { chain = [p]; return; }
  if (dist(a, p) < 1) return;
  const closing = chain.length >= 2 && dist(chain[0]!, p) < 1;
  addWalls([a, p], false);
  typed = "";
  if (closing) { chain = []; return; }
  chain.push(p);
}

svg.addEventListener("pointermove", (e) => {
  mouse = evPt(e);
  if (pan) { const dx = e.clientX - pan.x, dy = e.clientY - pan.y; if (pan.right && !pan.moved && Math.hypot(dx, dy) < 4) return; cam.tx += dx; cam.ty += dy; pan = { ...pan, x: e.clientX, y: e.clientY, moved: true }; svg.style.cursor = "grabbing"; applyCam(); return; }
  if (drag) { const sn = snapPoint(mouse, project!, { radius: px(10), grid: st.snap && st.grid ? gridStep(cam.s) : undefined }); drag.to = sn.p; previewDrag(); return; }
  drawOver();
});
let pan: { x: number; y: number; right?: boolean; moved?: boolean } | null = null;
svg.addEventListener("pointerdown", (e) => {
  svg.setPointerCapture(e.pointerId);
  if (e.button === 1 || (e.button === 0 && spaceDown)) { pan = { x: e.clientX, y: e.clientY }; return; }
  if (e.button === 2) { pan = { x: e.clientX, y: e.clientY, right: true, moved: false }; return; }
  if (e.button !== 0 || !project) return;
  mouse = evPt(e);
  if (tool === "select") {
    const t = e.target as SVGElement;
    if (t.dataset.handle && sel?.c === "walls") {
      const w = el("walls", sel.id);
      const end: "a" | "b" = dist(mouse, w.a) < dist(mouse, w.b) ? "a" : "b";
      const pt: Pt = w[end];
      drag = { ids: project.walls.flatMap((x) => (["a", "b"] as const).filter((k) => dist(x[k], pt) < 1).map((k) => ({ id: x.id, end: k }))), to: pt };
      return;
    }
    sel = t.dataset.wall ? { c: "walls", id: t.dataset.wall } : t.dataset.open ? { c: "openings", id: t.dataset.open } : t.dataset.dev ? { c: "devices", id: t.dataset.dev } : t.dataset.item ? { c: "items", id: t.dataset.item } : null;
    drawOver(); panel(); return;
  }
  if (tool === "wall") { commitWall(previewPoint()); drawOver(); return; }
  if (tool === "rect") {
    const p = previewPoint();
    if (!chain[0]) chain = [p];
    else { const c = rectCorners(chain[0], p); if (c[0]!.x !== c[2]!.x && c[0]!.y !== c[2]!.y) addWalls(c, true); chain = []; }
    drawOver(); return;
  }
  if (tool === "door" || tool === "window") {
    const h = hitWall(project, mouse, px(14)); if (!h) return;
    const w = el("walls", h.wall), wd = tool === "door" ? st.openW : st.winW;
    void send([{ op: "add", collection: "openings", element: { id: nid("o", project.openings), wall: h.wall, kind: tool, offset: openingOffset(wallLength(w), h.offset, wd), width: wd, height: tool === "door" ? 2100 : 1400, sill: tool === "door" ? 0 : 900, stage: st.stage, hinge: "start" } as never }], tool === "door" ? "дверь" : "окно");
    return;
  }
  if (tool === "socket" || tool === "switch") {
    const h = hitWall(project, mouse, px(14)); if (!h) return;
    void send([{ op: "add", collection: "devices", element: { id: nid("d", project.devices), type: tool, host: { wall: h.wall, offset: h.offset, z: tool === "socket" ? 300 : 900 }, stage: "rough" } as never }], tool === "socket" ? "розетка" : "выключатель");
    return;
  }
  if (tool === "fixture") {
    if (st.fixture === "riser") { const q = previewPoint0(); void send([{ op: "add", collection: "devices", element: { id: nid("d", project.devices), type: "riser", host: { pos: { ...q, z: 0 } }, label: "Стояк/коллектор", stage: "existing" } as never }], "стояк"); return; }
    const h = hitWall(project, mouse, px(14)); if (!h) return;
    const room = project.rooms.find((r) => r.outline && r.walls.includes(h.wall))?.id;
    void send([{ op: "add", collection: "devices", element: { id: nid("d", project.devices), type: st.fixture, host: { wall: h.wall, offset: h.offset, z: 300, ...(room ? { room } : {}) }, stage: "rough" } as never }], FIXTURES[st.fixture]!.name);
    return;
  }
  if (tool === "light") {
    const p = previewPoint0();
    void send([{ op: "add", collection: "devices", element: { id: nid("d", project.devices), type: "light_ceiling", host: { pos: { ...p, z: 2700 } }, stage: "rough" } as never }], "светильник");
    return;
  }
  if (tool === "item") {
    const pr = presetById(st.item), p = previewPoint0();
    void send([{ op: "add", collection: "items", element: { id: nid("i", project.items), name: pr.name, pos: p, w: pr.w, d: pr.d, h: pr.h, z: pr.z, color: pr.color, ...(pr.model ? { kind: `glb:${pr.model}` } : pr.kind ? { kind: pr.kind } : {}), stage: "furniture" } as never }], `предмет ${pr.name}`);
    return;
  }
  if (tool === "calib") {
    calibPts.push(mouse);
    if (calibPts.length === 2 && under) {
      const v = Number(prompt("Реальное расстояние между точками, мм:", "3000"));
      if (v > 0) {
        const f = calibrationFactor(calibPts[0]!, calibPts[1]!, v), A = calibPts[0]!;
        under = { ...under, scale: under.scale * f, x: A.x - (A.x - under.x) * f, y: A.y - (A.y - under.y) * f };
        saveUnder(); drawUnder();
      }
      calibPts = [];
    }
    drawOver();
  }
});
function previewPoint0(): Pt { return snapPoint(mouse, project!, { radius: px(10), grid: st.snap && st.grid ? gridStep(cam.s) : undefined, nodes: false }).p; }
function previewDrag() {
  if (!drag || !project) return;
  const tmp: Project = { ...project, walls: project.walls.map((w) => { const hit = drag!.ids.filter((x) => x.id === w.id); return hit.length ? { ...w, ...Object.fromEntries(hit.map((h) => [h.end, drag!.to])) } : w; }) } as Project;
  g("plan").innerHTML = planElements(tmp, view, { hide: hiddenLayers }).els.join("");
}
svg.addEventListener("pointerup", () => {
  if (pan?.right && !pan.moved) { chain = []; typed = ""; drawOver(); } // ПКМ без движения — закончить стену
  if (pan) svg.style.cursor = tool === "select" ? "default" : "crosshair";
  pan = null;
  if (drag && project) {
    const d = drag; drag = null;
    const byWall = new Map<string, Record<string, Pt>>();
    for (const h of d.ids) byWall.set(h.id, { ...(byWall.get(h.id) ?? {}), [h.end]: d.to });
    void send([...byWall].map(([id, patch]) => ({ op: "update", collection: "walls", id, patch }) as Op), "перенос узла");
  }
});
svg.addEventListener("dblclick", () => { if (tool === "wall") { chain = []; drawOver(); } });
svg.addEventListener("contextmenu", (e) => e.preventDefault());
svg.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = svg.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top, w = toWorld(cx, cy);
  cam.s = Math.max(0.005, Math.min(2, cam.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
  cam.tx = cx - w.x * cam.s; cam.ty = cy - w.y * cam.s; applyCam();
}, { passive: false });

let spaceDown = false;
window.addEventListener("keyup", (e) => { if (e.key === "Shift") { shift = false; drawOver(); } if (e.code === "Space") spaceDown = false; });
window.addEventListener("keydown", (e) => {
  if ((e.target as HTMLElement).closest("input,select,textarea")) return;
  if (mode3d && v3d) {
    const k = e.key, f = e.shiftKey;
    const map: Record<string, () => void> = {
      w: () => v3d!.move(1, 0, f), W: () => v3d!.move(1, 0, f), s: () => v3d!.move(-1, 0, f), S: () => v3d!.move(-1, 0, f),
      a: () => v3d!.move(0, -1, f), A: () => v3d!.move(0, -1, f), d: () => v3d!.move(0, 1, f), D: () => v3d!.move(0, 1, f),
      f: () => v3d!.fly(), F: () => v3d!.fly(),
      ArrowUp: () => v3d!.move(1, 0, f), ArrowDown: () => v3d!.move(-1, 0, f), ArrowLeft: () => v3d!.move(0, -1, f), ArrowRight: () => v3d!.move(0, 1, f),
      q: () => v3d!.turn(-4), Q: () => v3d!.turn(-4), e: () => v3d!.turn(4), E: () => v3d!.turn(4),
      "+": () => v3d!.zoom(1.12), "=": () => v3d!.zoom(1.12), "-": () => v3d!.zoom(1 / 1.12), _: () => v3d!.zoom(1 / 1.12),
      PageUp: () => v3d!.zoom(1.12), PageDown: () => v3d!.zoom(1 / 1.12), Home: () => v3d!.home(),
    };
    if (map[k]) { e.preventDefault(); map[k]!(); return; }
  }
  if (e.key === "Shift") { shift = true; drawOver(); }
  if (e.code === "Space") { spaceDown = true; e.preventDefault(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); void post("/api/undo"); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); void post("/api/redo"); return; }
  if (tool === "wall" && chain.length && /^[0-9]$/.test(e.key)) { typed += e.key; drawOver(); return; }
  if (tool === "wall" && chain.length && e.key === "Backspace") { typed = typed.slice(0, -1); drawOver(); return; }
  if (tool === "wall" && chain.length && e.key === "Enter" && typed) { commitWall(previewPoint()); drawOver(); return; }
  if (e.key === "Escape") { chain = []; typed = ""; calibPts = []; sel = null; drawOver(); panel(); return; }
  if (e.key === "Delete" && sel) { del(); return; }
  const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
  if (t) setTool(t.id);
});
function del() {
  if (!sel || !project) return;
  const ops: Op[] = [];
  if (sel.c === "walls") for (const o of project.openings) if (o.wall === sel.id) ops.push({ op: "remove", collection: "openings", id: o.id });
  ops.push({ op: "remove", collection: sel.c as never, id: sel.id });
  void send(ops, "удаление"); sel = null; panel(); drawOver();
}

// ---------- 3D и кабели ----------
function toggle3d() {
  mode3d = !mode3d;
  const host = $<HTMLElement>("#v3"); host.style.display = mode3d ? "block" : "none"; svg.style.display = mode3d ? "none" : "block";
  if (mode3d) { const first = !v3d; if (!v3d) v3d = mount3d(host); v3d.resize(); if (project) v3d.update(project); if (first) v3d.fly(true); }
  else v3d?.fly(false);
  bar(); drawLayers();
}
function routeAll() {
  if (!project) return;
  const ops: Op[] = [];
  for (const c of project.cables) ops.push({ op: "remove", collection: "cables", id: c.id });
  const tmp = { ...project, cables: [] as Project["cables"] };
  for (const c of project.circuits) for (const k of routeCircuit(tmp, c.id)) { ops.push({ op: "add", collection: "cables", element: k as never }); tmp.cables.push(k); }
  void send(ops, `кабели: ${tmp.cables.length}`);
}
function routePipesUi() {
  if (!project) return;
  try {
    const pipes = routePipes(project);
    void send([...project.pipes.map((x) => ({ op: "remove", collection: "pipes", id: x.id }) as Op), ...pipes.map((x) => ({ op: "add", collection: "pipes", element: x as never }) as Op)], `трубы: ${pipes.length}`);
  } catch (err) { flash((err as Error).message); }
}
function showTotals() {
  if (!project) return;
  const t = cableTotals(project);
  const el2 = document.getElementById("tot");
  if (el2) el2.textContent = project.cables.length ? ` кабеля всего ${t.totalMeters} м` : "";
}

function showBill() {
  if (!project) return;
  const lines = billOfMaterials(project);
  let sec = "";
  const rows = lines.map((l) => `${l.section !== sec ? `<tr><th colspan="4" style="text-align:left;background:#ddd">${(sec = l.section)}</th></tr>` : ""}<tr><td>${l.item}</td><td style="text-align:right"><b>${l.qty}</b></td><td>${l.unit}</td><td style="color:#666">${l.note ?? ""}</td></tr>`).join("");
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;inset:5% 10%;background:#fff;border:2px solid #222;z-index:9;overflow:auto;padding:12px;box-shadow:0 0 30px #0008";
  box.innerHTML = `<div style="display:flex;gap:8px;margin-bottom:8px"><b style="font-size:16px;flex:1">Ведомость материалов и объёмов</b><button id="csv">Скачать CSV</button><button id="cl">Закрыть</button></div><table style="border-collapse:collapse;width:100%" border="1" cellpadding="3">${rows}</table><p style="color:#666">Объёмы считаются из модели. Мокрые комнаты (санузел, ванная) — плитка, остальные — напольное покрытие. Запасы: пол и плитка 10%, кабель 10% + 15 см на каждый конец.</p>`;
  document.body.appendChild(box);
  box.querySelector<HTMLButtonElement>("#cl")!.onclick = () => box.remove();
  box.querySelector<HTMLButtonElement>("#csv")!.onclick = () => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + billToCsv(lines)], { type: "text/csv;charset=utf-8" })); a.download = "vedomost.csv"; a.click();
  };
}

// ---------- панели ----------
function setTool(t: Tool) { tool = t; chain = []; typed = ""; calibPts = []; bar(); updateHint(); drawOver(); svg.style.cursor = t === "select" ? "default" : "crosshair"; }
function updateHint() { $("#hint").textContent = TOOLS.find((x) => x.id === tool)!.hint; }
function bar() {
  const b = $("#bar");
  b.innerHTML = TOOLS.map((t) => `<button data-tool="${t.id}" class="${t.id === tool ? "on" : ""}" title="${t.key}">${t.name} <small>${t.key}</small></button>`).join("")
    + `<span class="sep"></span>
    <label>Толщина <input id="th" type="number" value="${st.thickness}" step="10" style="width:60px"></label>
    <label>Стадия <select id="stg">${STAGES.map((s) => `<option ${s === st.stage ? "selected" : ""}>${s}</option>`).join("")}</select></label>
    <label>Дверь <input id="dw" type="number" value="${st.openW}" step="50" style="width:60px"></label>
    <label>Окно <input id="ww" type="number" value="${st.winW}" step="100" style="width:60px"></label>
    <label>Прибор <select id="fx">${Object.entries(FIXTURES).map(([k, f]) => `<option value="${k}" ${k === st.fixture ? "selected" : ""}>${f.name}</option>`).join("")}</select></label>
    <label>Предмет <select id="it">${[...new Set(presets.map((x) => x.category))].map((c) => `<optgroup label="${c}">${presets.filter((x) => x.category === c).map((x) => `<option value="${x.id}" ${x.id === st.item ? "selected" : ""}>${x.name}</option>`).join("")}</optgroup>`).join("")}</select></label><button id="pr" title="Библиотека пресетов мебели: добавить свои">Пресеты</button><button id="pj" title="Проекты: создать, открыть, сохранить как, импорт/экспорт">Проекты</button>
    <span class="sep"></span>
    <label>Вид <select id="vw">${VIEWS.map((s) => `<option value="${s}" ${s === view ? "selected" : ""}>${s === "all" ? "Всё вместе" : project?.views.find((v) => v.id === s)?.name ?? s}</option>`).join("")}</select></label>
    <label><input id="gr" type="checkbox" ${st.grid ? "checked" : ""}> сетка</label>
    <label><input id="sn" type="checkbox" ${st.snap ? "checked" : ""}> привязка</label>
    <span class="sep"></span>
    <button id="und">↶</button><button id="red">↷</button><button id="fit">Вписать</button>
    <span class="sep"></span>
    <span class="sep"></span><button id="m3" class="${mode3d ? "on" : ""}">3D</button>${mode3d ? `<span style="color:#ffd54a">3D: полёт как в играх (F или 🎮 — вкл/выкл): зажать ПКМ и двигать мышь — смотреть, WASD — лететь туда, куда смотрите, Пробел/C — вверх/вниз, Shift — быстро, колесо — скорость. Без полёта: мышь — вращать, колесо — масштаб, ПКМ — сдвиг</span><label>стены <input id="w3" type="range" min="0.1" max="1" step="0.1" value="${st3.opacity}" style="width:60px"></label><label><input id="h3" type="checkbox" ${st3.heights ? "checked" : ""}> высоты</label><label><input id="c3" type="checkbox" ${st3.cables ? "checked" : ""}> кабели</label><label><input id="f3" type="checkbox" ${st3.furniture ? "checked" : ""}> мебель</label><label><input id="p3" type="checkbox" ${st3.pipes ? "checked" : ""}> трубы</label><label><input id="cl3" type="checkbox" ${st3.ceilings ? "checked" : ""}> потолки</label><label><input id="li3" type="checkbox" ${st3.lights ? "checked" : ""}> свет включён</label>` : ""}<button id="rt">Проложить кабели</button><button id="nm" title="Проверка по нормам">Нормы</button><button id="lt" title="Расставить потолочные светильники по нормам освещённости">Свет</button><button id="pn" title="Щит: вид и редактирование цепей">Щит</button><select id="dp" title="Чертежи для специалиста"><option value="">Чертежи ▾</option><option value="electrician">Электрик</option><option value="plumber">Сантехник</option><option value="tiler">Плиточник</option><option value="doors">Двери и окна</option><option value="all">Полный комплект</option><option value="dxf">DXF плана</option><option value="panel">Схема щита (SVG)</option><option value="water">Схема воды (SVG)</option><option value="csv">Кабельный журнал (CSV)</option><option value="ffe">Ведомость мебели (CSV, Skills for Architects)</option></select><button id="rp">Проложить трубы</button><button id="bm">Ведомость</button><button id="au" title="Аудит планировки по базе знаний: проходы, зазоры, нормы, эргономика">Аудит</button><button id="es" title="Смета: объёмы × цены, работы и материалы">Смета</button><span id="tot"></span>
    <label>Подложка <input id="uf" type="file" accept="image/*"></label>
    <label>прозр. <input id="uo" type="range" min="0.1" max="1" step="0.05" value="${st.underlayOpacity}" style="width:70px"></label>
    <label><input id="us" type="checkbox" ${st.showUnder ? "checked" : ""}> показать</label>`;
  b.querySelectorAll<HTMLButtonElement>("[data-tool]").forEach((x) => (x.onclick = () => setTool(x.dataset.tool as Tool)));
  const on = (id: string, f: (el: any) => void) => { ($(id) as any).onchange = ($(id) as any).oninput = (e: Event) => f(e.target); };
  on("#th", (x) => (st.thickness = Number(x.value) || 100)); on("#stg", (x) => (st.stage = x.value));
  on("#dw", (x) => (st.openW = Number(x.value) || 900)); on("#ww", (x) => (st.winW = Number(x.value) || 1500)); on("#it", (x) => (st.item = x.value)); on("#fx", (x) => (st.fixture = x.value));
  on("#vw", (x) => { view = x.value; drawPlan(); }); on("#gr", (x) => { st.grid = x.checked; drawGrid(); }); on("#sn", (x) => (st.snap = x.checked));
  on("#uo", (x) => { st.underlayOpacity = Number(x.value); drawUnder(); }); on("#us", (x) => { st.showUnder = x.checked; drawUnder(); });
  $<HTMLButtonElement>("#m3").onclick = toggle3d;
  if (mode3d) { on("#w3", (x) => { st3.opacity = Number(x.value); v3d?.setOpts({ wallsOpacity: st3.opacity }); }); on("#h3", (x) => { st3.heights = x.checked; v3d?.setOpts({ heights: x.checked }); }); on("#c3", (x) => { st3.cables = x.checked; v3d?.setOpts({ cables: x.checked }); }); on("#f3", (x) => { st3.furniture = x.checked; v3d?.setOpts({ furniture: x.checked }); }); on("#p3", (x) => { st3.pipes = x.checked; v3d?.setOpts({ pipes: x.checked }); }); on("#cl3", (x) => { st3.ceilings = x.checked; v3d?.setOpts({ ceilings: x.checked }); }); on("#li3", (x) => { st3.lights = x.checked; v3d?.setOpts({ lights: x.checked }); }); }
  $<HTMLButtonElement>("#rt").onclick = routeAll; $<HTMLButtonElement>("#rp").onclick = routePipesUi;
$<HTMLButtonElement>("#lt").onclick = () => { if (!project) return; const d = lightingDevices(project); if (!d.length) { flash("Светильники уже есть во всех комнатах"); return; } void send(d.map((e) => ({ op: "add", collection: "devices", element: e as never }) as Op), `свет: ${d.length}`); };
const modal = (html: string) => { const w = document.createElement("div"); w.style.cssText = "position:fixed;inset:30px;background:#fff;border:2px solid #333;z-index:99;overflow:auto;padding:12px;font:13px Arial;color:#111"; w.innerHTML = `<button style="float:right" data-close>Закрыть</button>` + html; document.body.appendChild(w); w.querySelector<HTMLButtonElement>("[data-close]")!.onclick = () => w.remove(); return w; };
const jpost = async (u: string, b: unknown) => { const r = await fetch(u, { method: "POST", body: JSON.stringify(b) }); const j = await r.json(); if (!j.ok) throw new Error(j.error); return j; };
$<HTMLButtonElement>("#au").onclick = () => { window.open("/api/audit.html", "_blank"); };
$<HTMLButtonElement>("#es").onclick = async () => {
  const w = modal("<div id=esb></div>");
  const opt = { wall: "paint", contingency: 10, works: true, materials: true, ...JSON.parse(localStorage.getItem("rpai.est") ?? "{}") };
  const qs = () => `wall=${opt.wall}&contingency=${opt.contingency}&works=${opt.works ? 1 : 0}&materials=${opt.materials ? 1 : 0}`;
  type L = { section: string; name: string; qty: number; unit: string; price: number; sum: number; type: string; rule?: string; manual?: boolean; extraId?: string; note?: string };
  const draw = async () => {
    localStorage.setItem("rpai.est", JSON.stringify(opt));
    const e = (await (await fetch("/api/estimate?" + qs())).json()) as { lines: L[]; unpriced: { item: string }[]; materials: number; works: number; contingency: number; total: number; bySection: Record<string, number> };
    const rub = (n: number) => Math.round(n).toLocaleString("ru-RU") + " ₽";
    const secs = [...new Set(e.lines.map((l) => l.section))];
    w.querySelector("#esb")!.innerHTML = `<h3>Смета: ${project?.name ?? ""}</h3>
      <div style="margin-bottom:8px">Стены: <select id="eo1"><option value="paint" ${opt.wall === "paint" ? "selected" : ""}>краска</option><option value="wallpaper" ${opt.wall === "wallpaper" ? "selected" : ""}>обои</option></select>
      · Непредвиденные <input id="eo2" type="number" value="${opt.contingency}" style="width:50px">% · <label><input type="checkbox" id="eo3" ${opt.materials ? "checked" : ""}> материалы</label> <label><input type="checkbox" id="eo4" ${opt.works ? "checked" : ""}> работы</label>
      · <a href="/api/estimate.csv?${qs()}">CSV</a> · <a href="/api/estimate.html?${qs()}" target="_blank">печать / PDF</a></div>
      <div style="font-size:16px;margin:6px 0">Материалы <b>${rub(e.materials)}</b> · Работы <b>${rub(e.works)}</b> · Непредвиденные <b>${rub(e.contingency)}</b> · <span style="background:#ffe8a3;padding:2px 8px">ИТОГО ${rub(e.total)}</span></div>
      <p style="color:#666;margin:2px 0">Цены — образец прайса, ориентировочные. Исправьте цену в клетке — она сохранится в библиотеке и применится во всех проектах. Объёмы считаются из модели.</p>
      <table style="border-collapse:collapse;width:100%" border="1" cellpadding="3">${secs.map((sec) => `<tr style="background:#f1ece0"><td colspan="7"><b>${sec}</b> — ${rub(e.bySection[sec] ?? 0)}</td></tr>` + e.lines.filter((l) => l.section === sec).map((l) => `<tr><td>${l.type === "material" ? "мат." : "раб."}</td><td>${l.name}${l.note ? ` <small style="color:#888">(${l.note})</small>` : ""}</td><td align="right">${l.manual ? `<input data-xq="${l.extraId}" value="${l.qty}" style="width:60px">` : l.qty}</td><td>${l.unit}</td><td align="right"><input data-pr="${l.rule ?? ""}" data-xp="${l.extraId ?? ""}" value="${l.price}" style="width:70px;text-align:right"></td><td align="right">${rub(l.sum)}</td><td>${l.manual ? `<button data-xd="${l.extraId}">✕</button>` : ""}</td></tr>`).join("")).join("")}</table>
      ${e.unpriced.length ? `<p style="color:#a60"><b>Без цены в прайсе:</b> ${e.unpriced.map((b) => b.item).join("; ")}</p>` : ""}
      <h4>Добавить свою позицию</h4><input id="xn" placeholder="Название (вывоз мусора, доставка…)" style="width:260px"> <input id="xq" value="1" style="width:50px"> <input id="xu" value="шт." style="width:50px"> <input id="xp" placeholder="цена" style="width:80px"> <select id="xt"><option value="work">работа</option><option value="material">материал</option></select> <button id="xa">Добавить</button> <span id="xe" style="color:#c00"></span>`;
    const g = <T extends HTMLElement>(sel: string) => w.querySelector<T>(sel)!;
    g<HTMLSelectElement>("#eo1").onchange = (ev) => { opt.wall = (ev.target as HTMLSelectElement).value; void draw(); };
    g<HTMLInputElement>("#eo2").onchange = (ev) => { opt.contingency = Number((ev.target as HTMLInputElement).value) || 0; void draw(); };
    g<HTMLInputElement>("#eo3").onchange = (ev) => { opt.materials = (ev.target as HTMLInputElement).checked; void draw(); };
    g<HTMLInputElement>("#eo4").onchange = (ev) => { opt.works = (ev.target as HTMLInputElement).checked; void draw(); };
    w.querySelectorAll<HTMLInputElement>("[data-pr]").forEach((i) => (i.onchange = async () => {
      const price = Number(i.value.replace(",", "."));
      if (i.dataset.xp) await send([{ op: "update", collection: "extras", id: i.dataset.xp, patch: { price } }], "смета");
      else await jpost("/api/prices", { id: i.dataset.pr, price });
      await draw();
    }));
    w.querySelectorAll<HTMLInputElement>("[data-xq]").forEach((i) => (i.onchange = async () => { await send([{ op: "update", collection: "extras", id: i.dataset.xq!, patch: { qty: Number(i.value.replace(",", ".")) } }], "смета"); await draw(); }));
    w.querySelectorAll<HTMLButtonElement>("[data-xd]").forEach((b) => (b.onclick = async () => { await send([{ op: "remove", collection: "extras", id: b.dataset.xd! }], "смета"); await draw(); }));
    g<HTMLButtonElement>("#xa").onclick = async () => {
      const name = g<HTMLInputElement>("#xn").value.trim(), price = Number(g<HTMLInputElement>("#xp").value.replace(",", "."));
      if (!name || !(price >= 0)) { g("#xe").textContent = "Нужны название и цена"; return; }
      await send([{ op: "add", collection: "extras", element: { id: nid("x", project!.extras ?? []), name, qty: Number(g<HTMLInputElement>("#xq").value.replace(",", ".")) || 1, unit: g<HTMLInputElement>("#xu").value || "шт.", price, type: g<HTMLSelectElement>("#xt").value, section: "Прочее" } as never }], "смета");
      await draw();
    };
  };
  await draw();
};
$<HTMLButtonElement>("#pj").onclick = async () => {
  const w = modal("<div id=pjb></div>");
  const draw = async () => {
    const d = (await (await fetch("/api/projects")).json()) as { current: string; title: string; projects: { name: string; title: string; mtime: number; walls: number; rooms: number; current: boolean }[] };
    w.querySelector("#pjb")!.innerHTML = `<h3>Проекты</h3><p>Текущий: <b>${d.current}</b> · название: <input id="pt" value="${d.title}" style="width:240px"> <button id="ptb">Переименовать</button> — сохраняется автоматически после каждой правки.</p>
      <table style="border-collapse:collapse;width:100%"><tr><th>Файл</th><th>Название</th><th>Стен</th><th>Комнат</th><th>Изменён</th><th></th></tr>${d.projects.map((p) => `<tr style="${p.current ? "background:#ffe8a3" : ""}"><td>${p.name}</td><td>${p.title}</td><td>${p.walls}</td><td>${p.rooms}</td><td>${new Date(p.mtime).toLocaleString("ru")}</td><td>${p.current ? "открыт" : `<button data-o="${p.name}">Открыть</button> <button data-d="${p.name}">Удалить</button>`}</td></tr>`).join("")}</table>
      <h4>Новый проект</h4><input id="pn1" placeholder="Название" style="width:220px"> <select id="pn2"><option value="empty">Пустой</option><option value="demo">Демо-квартира</option><option value="copy">Копия текущего</option></select> <button id="pn3">Создать и открыть</button>
      <h4>Файл</h4><button id="pe">Скачать JSON</button> · Импорт: <input type="file" id="pi" accept=".json"> <span id="pm" style="color:#c00"></span>`;
    const err = (e: unknown) => ((w.querySelector("#pm") as HTMLElement).textContent = (e as Error).message);
    w.querySelectorAll<HTMLButtonElement>("[data-o]").forEach((b) => (b.onclick = async () => { try { await jpost("/api/projects/open", { name: b.dataset.o }); await draw(); fit(); } catch (e) { err(e); } }));
    w.querySelectorAll<HTMLButtonElement>("[data-d]").forEach((b) => (b.onclick = async () => { if (!confirm(`Удалить проект «${b.dataset.d}»? Останется копия .bak рядом с файлом.`)) return; try { await jpost("/api/projects/delete", { name: b.dataset.d }); await draw(); } catch (e) { err(e); } }));
    (w.querySelector("#ptb") as HTMLButtonElement).onclick = async () => { await jpost("/api/projects/rename", { title: (w.querySelector("#pt") as HTMLInputElement).value }); await draw(); };
    (w.querySelector("#pn3") as HTMLButtonElement).onclick = async () => { try { await jpost("/api/projects/new", { name: (w.querySelector("#pn1") as HTMLInputElement).value, template: (w.querySelector("#pn2") as HTMLSelectElement).value }); await draw(); fit(); } catch (e) { err(e); } };
    (w.querySelector("#pe") as HTMLButtonElement).onclick = () => window.open("/api/projects/export", "_blank");
    (w.querySelector("#pi") as HTMLInputElement).onchange = async (ev) => { const f = (ev.target as HTMLInputElement).files?.[0]; if (!f) return; try { await jpost("/api/projects/import", { json: await f.text(), name: f.name.replace(/\.rpai\.json$|\.json$/g, "") }); await draw(); fit(); } catch (e) { err(e); } };
  };
  await draw();
};
$<HTMLButtonElement>("#pr").onclick = () => {
  const w = modal("<div id=prb></div>");
  const KS = Object.keys(KINDS);
  const draw = () => {
    const cats = [...new Set(presets.map((x) => x.category))];
    w.querySelector("#prb")!.innerHTML = `<h3>Пресеты мебели</h3><p>Выбранный в списке «Предмет» пресет ставится кликом по плану. Свои пресеты сохраняются в библиотеку и доступны во всех проектах.</p>
      <h4>Новый пресет</h4><div id="pf">Название <input data-p="name" style="width:200px"> Группа <input data-p="category" value="Своё" style="width:100px"> Вид 3D <select data-p="kind">${KS.map((k) => `<option value="${k}">${KINDS[k]}</option>`).join("")}</select><br>Ш <input data-p="w" value="800" style="width:60px"> Г <input data-p="d" value="600" style="width:60px"> В <input data-p="h" value="750" style="width:60px"> Низ над полом <input data-p="z" value="0" style="width:60px"> Цвет <input type="color" data-p="color" value="#b58a5b"> 3D-модель .glb <input type="file" id="pm" accept=".glb" style="width:150px"> <button id="pa">Сохранить пресет</button> <button id="pfs" title="Взять размеры, вид и цвет выбранного на плане предмета">Из выбранного на плане предмета</button> <span id="pe2" style="color:#c00"></span></div>
      ${cats.map((c) => `<h4>${c}</h4><div style="display:flex;flex-wrap:wrap;gap:6px">${presets.filter((x) => x.category === c).map((x) => `<div style="border:1px solid #999;padding:4px 8px;width:226px"><img src="${thumb(x.id + x.w + x.d + x.h + x.color + (x.kind ?? ""), x.model ? "box" : (x.kind ?? inferKind(x.name, x.z, x.h)), x.w, x.d, x.h, x.color)}" width="220" height="170" style="display:block"><span style="display:inline-block;width:12px;height:12px;background:${x.color};border:1px solid #333"></span> <b>${x.name}</b>${x.model ? " <small>(своя модель .glb)</small>" : ""}<div style="color:#555">${x.w}×${x.d}×${x.h}${x.z ? `, z${x.z}` : ""} · ${KINDS[x.kind ?? ""] ?? x.kind ?? "ящик"}</div><button data-use="${x.id}">Выбрать</button>${userPresets.some((u) => u.id === x.id) ? ` <button data-del="${x.id}">Удалить</button>` : ""}</div>`).join("")}</div>`).join("")}`;
    const val = (k: string) => (w.querySelector(`[data-p="${k}"]`) as HTMLInputElement).value;
    (w.querySelector("#pa") as HTMLButtonElement).onclick = async () => { try { const mf = (w.querySelector("#pm") as HTMLInputElement).files?.[0]; let model: string | undefined; if (mf) { const buf = new Uint8Array(await mf.arrayBuffer()); let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000)); model = (await jpost("/api/models", { base64: btoa(bin) })).id; } await jpost("/api/presets", { ...(model ? { model } : {}), name: val("name"), category: val("category") || "Своё", kind: val("kind"), w: +val("w"), d: +val("d"), h: +val("h"), z: +val("z"), color: val("color") }); await loadPresets(); draw(); } catch (e) { (w.querySelector("#pe2") as HTMLElement).textContent = (e as Error).message; } };
    (w.querySelector("#pfs") as HTMLButtonElement).onclick = () => { const it = sel?.c === "items" ? el("items", sel.id) : null; if (!it) { (w.querySelector("#pe2") as HTMLElement).textContent = "Сначала выберите предмет на плане (инструмент «Выбор»)"; return; } const set = (k: string, v: string | number) => ((w.querySelector(`[data-p="${k}"]`) as HTMLInputElement).value = String(v)); set("name", it.name); set("w", it.w); set("d", it.d); set("h", it.h); set("z", it.z ?? 0); set("color", it.color ?? "#cccccc"); set("kind", it.kind ?? inferKind(it.name, it.z, it.h)); };
    w.querySelectorAll<HTMLButtonElement>("[data-use]").forEach((b) => (b.onclick = () => { st.item = b.dataset.use!; tool = "item"; bar(); updateHint(); w.remove(); }));
    w.querySelectorAll<HTMLButtonElement>("[data-del]").forEach((b) => (b.onclick = async () => { await fetch("/api/presets/" + encodeURIComponent(b.dataset.del!), { method: "DELETE" }); await loadPresets(); draw(); }));
  };
  draw();
};
$<HTMLButtonElement>("#nm").onclick = async () => {
  const f = (await (await fetch("/api/norms")).json()) as { severity: string; rule: string; message: string }[];
  const w = document.createElement("div"); w.style.cssText = "position:fixed;inset:40px;background:#fff;border:2px solid #333;z-index:99;padding:12px;overflow:auto;font:13px Arial;color:#111";
  w.innerHTML = `<button style="float:right" id="nmc">Закрыть</button><h3>Проверка по нормам (${f.length})</h3>` + (f.length ? f.map((x) => `<div style="margin:4px 0;padding:4px;border-left:4px solid ${x.severity === "error" ? "#c62828" : x.severity === "warn" ? "#ef6c00" : "#1976d2"}"><b>${x.severity === "error" ? "ОШИБКА" : x.severity === "warn" ? "внимание" : "заметка"}</b> · ${x.message}<div style="color:#666">${x.rule}</div></div>`).join("") : "Замечаний нет.");
  document.body.appendChild(w); w.querySelector<HTMLButtonElement>("#nmc")!.onclick = () => w.remove();
};
$<HTMLButtonElement>("#pn").onclick = () => {
  const w = document.createElement("div"); w.style.cssText = "position:fixed;inset:20px;background:#fff;border:2px solid #333;z-index:99;overflow:auto;font:12px Arial;color:#111";
  w.innerHTML = `<div id="pv" style="padding:8px;background:#f4f1ea"></div><div style="padding:8px;border-top:1px solid #999"><button id="pc" style="float:right">Закрыть</button><h3 style="margin:0 0 6px">Цепи щита</h3><div id="pt"></div><p><button id="pa">+ Цепь</button> <a href="/api/panel.svg" target="_blank">однолинейная схема</a> · <a href="/api/cables.csv">журнал CSV</a></p></div>`;
  document.body.appendChild(w);
  const draw = async () => {
    w.querySelector("#pv")!.innerHTML = (await (await fetch("/api/panel-front.svg?" + Date.now())).text()).replace("<svg ", `<svg style="width:100%;height:auto" `);
    const cs = project?.circuits ?? [];
    w.querySelector("#pt")!.innerHTML = `<table style="border-collapse:collapse;width:100%"><tr><th>Цепь</th><th>Название</th><th>кВт</th><th>А</th><th>Кривая</th><th>Кабель</th><th></th></tr>${cs.map((c) => `<tr data-c="${c.id}"><td>${c.id}</td><td><input data-k="name" value="${c.name}" style="width:90px"></td><td><input data-k="kw" value="${c.kw}" style="width:38px"></td><td><select data-k="breakerA">${[6, 10, 16, 20, 25, 32, 40, 50, 63].map((a) => `<option ${a === c.breakerA ? "selected" : ""}>${a}</option>`).join("")}</select></td><td><select data-k="curve">${["B", "C", "D"].map((a) => `<option ${a === c.curve ? "selected" : ""}>${a}</option>`).join("")}</select></td><td><select data-k="cable">${["ВВГнг(А)-LS 3×1,5", "ВВГнг(А)-LS 3×2,5", "ВВГнг(А)-LS 3×4", "ВВГнг(А)-LS 3×6", "ВВГнг(А)-LS 3×10"].map((a) => `<option ${a === c.cable ? "selected" : ""}>${a}</option>`).join("")}</select></td><td><button data-x="${c.id}">✕</button></td></tr>`).join("")}</table>`;
    w.querySelectorAll<HTMLElement>("[data-k]").forEach((i) => ((i as HTMLInputElement).onchange = async () => { const id = i.closest("tr")!.dataset.c!, k = i.dataset.k!, v = (i as HTMLInputElement).value; await send([{ op: "update", collection: "circuits", id, patch: { [k]: k === "kw" || k === "breakerA" ? Number(v) : v } }], "щит"); await draw(); }));
    w.querySelectorAll<HTMLButtonElement>("[data-x]").forEach((b) => (b.onclick = async () => { await send([{ op: "remove", collection: "circuits", id: b.dataset.x! }], "щит"); await draw(); }));
  };
  w.querySelector<HTMLButtonElement>("#pc")!.onclick = () => w.remove();
  w.querySelector<HTMLButtonElement>("#pa")!.onclick = async () => { const id = nid("К", project!.circuits); await send([{ op: "add", collection: "circuits", element: { id, name: "Новая линия", kw: 2, breakerA: 16, curve: "C", cable: "ВВГнг(А)-LS 3×2,5" } as never }], "щит"); await draw(); };
  void draw();
};
$<HTMLSelectElement>("#dp").onchange = (ev) => {
  const v = (ev.target as HTMLSelectElement).value; (ev.target as HTMLSelectElement).value = ""; if (!v) return;
  window.open(v === "dxf" ? "/api/plan.dxf" : v === "panel" ? "/api/panel.svg" : v === "water" ? "/api/water-scheme.svg" : v === "csv" ? "/api/cables.csv" : v === "ffe" ? "/api/ffe.csv" : `/api/drawings/${v}`, "_blank");
}; $<HTMLButtonElement>("#bm").onclick = showBill; showTotals();
  $<HTMLButtonElement>("#und").onclick = () => void post("/api/undo"); $<HTMLButtonElement>("#red").onclick = () => void post("/api/redo"); $<HTMLButtonElement>("#fit").onclick = fit;
  $<HTMLInputElement>("#uf").onchange = (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { const im = new Image(); im.onload = () => { const a = toWorld(0, 0); under = { src: String(rd.result), w: im.width, h: im.height, x: a.x + 500, y: a.y + 500, scale: 10000 / im.width }; saveUnder(); drawUnder(); }; im.src = String(rd.result); };
    rd.readAsDataURL(f);
  };
}
const FIELDS: Record<string, [string, string][]> = {
  walls: [["thickness", "Толщина, мм"], ["height", "Высота, мм"], ["stage", "Стадия"], ["material", "Материал"], ["loadBearing", "Несущая"]],
  openings: [["width", "Ширина"], ["height", "Высота"], ["sill", "Подоконник"], ["offset", "Отступ"], ["kind", "Тип"], ["hinge", "Петли"]],
  devices: [["label", "Название"], ["circuit", "Цепь"], ["stage", "Стадия"]],
  items: [["name", "Название"], ["w", "Ширина"], ["d", "Глубина"], ["h", "Высота"], ["rot", "Поворот"], ["z", "Над полом"]],
};
function panel() {
  const s = $("#side");
  if (!project) { s.textContent = "нет связи с сервером"; return; }
  let h = `<h4>Проект: ${project.name}</h4><div>Комнат: ${project.rooms.length} (клик по комнате — пол и обои)</div>`
    + project.rooms.map((r) => `<div class="rm" data-room="${r.id}" style="cursor:pointer;${sel?.c === "rooms" && sel.id === r.id ? "background:#ffe8a3" : ""}" title="Клик — материалы комнаты (пол, обои, цвет)">· ${r.name}${r.outline ? ` — ${(polygonArea(r.outline) / 1e6).toFixed(2)} м²` : ""}</div>`).join("");
  const e = sel && el(sel.c, sel.id);
  if (sel && e) {
    h += `<h4>${sel.c} / ${sel.id}</h4>`;
    if (sel.c === "walls") h += `<div>Длина: ${Math.round(wallLength(e))} мм</div>`;
    if (sel.c === "devices") {
      const inf = DEVICE_INFO[e.type];
      h += `<div style="background:#fff;border:1px solid #ccc;padding:6px;margin:4px 0"><b>${inf?.abbr ?? "?"} — ${inf?.name ?? e.type}</b>${e.frame ? `<div>Рамка: ${frameText(e.frame)}</div>` : ""}<div style="margin-top:4px;color:#333">${inf?.about ?? ""}</div></div>`;
    }
    if (sel.c === "devices") h += `<div>Высота: <input data-f="z" value="${e.host.z ?? ""}" style="width:70px"> мм (${e.type})</div>`;
    for (const [k, lbl] of FIELDS[sel.c] ?? []) h += `<div><label>${lbl}: <input data-f="${k}" value="${e[k] ?? ""}" style="width:110px"></label></div>`;
    h += materialBlock(sel.c, e);
    if (sel.c !== "rooms") h += `<p><button id="del">Удалить</button></p>`;
  }
  h += `<h4>Условные обозначения</h4>` + Object.values(DEVICE_INFO).map((i) => `<div title="${i.about}"><b>${i.abbr}</b> — ${i.name}</div>`).join("");
  s.innerHTML = h;
  s.querySelectorAll<HTMLInputElement>("[data-f]").forEach((i) => (i.onchange = () => {
    if (!sel) return;
    const k = i.dataset.f!, num = i.value !== "" && !isNaN(Number(i.value)) ? Number(i.value) : i.value;
    const patch = sel.c === "devices" && k === "z" ? { host: { ...e.host, z: num } } : { [k]: num };
    void send([{ op: "update", collection: sel.c as never, id: sel.id, patch }], "свойства");
  }));
  const d = s.querySelector<HTMLButtonElement>("#del"); if (d) d.onclick = del;
  s.querySelectorAll<HTMLElement>("[data-room]").forEach((n) => (n.onclick = () => { sel = { c: "rooms", id: n.dataset.room! }; panel(); drawOver(); }));
  s.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-m]").forEach((i) => (i.onchange = () => {
    if (!sel) return; const k = i.dataset.m!;
    void send([{ op: "update", collection: sel.c as never, id: sel.id, patch: { [k]: i.value } }], "материал");
  }));
  s.querySelectorAll<HTMLInputElement>("[data-up]").forEach((i) => (i.onchange = async () => {
    const f = i.files?.[0]; if (!f || !sel || !project) return;
    const data = await shrinkImage(f, 1024), id = nid("t", project.textures), field = i.dataset.up!, c = sel.c, eid = sel.id;
    const patch: Record<string, string> = { [field]: id };
    const typeField = field === "floorTexture" ? "floorType" : field === "wallTexture" ? "wallType" : null; if (typeField) patch[typeField] = "custom";
    void send([{ op: "add", collection: "textures", element: { id, name: f.name, data } as never }, { op: "update", collection: c as never, id: eid, patch }], `текстура ${f.name}`);
  }));
}
const KINDS: Record<string, string> = { toilet_wall: "Унитаз подвесной + инсталляция", sink_pedestal: "Раковина «тюльпан»", sink_wall: "Раковина подвесная", sink_vessel: "Тумба + накладная раковина", sink_counter: "Тумба + врезная раковина", chair: "Стул", armchair: "Кресло", stool: "Табурет/барный стул", table_round: "Стол круглый", bookshelf: "Стеллаж", kitchen_hob: "Кухня: модуль с плитой", kitchen_sink: "Кухня: мойка", dishwasher: "Посудомоечная машина", bath: "Ванна", toilet: "Унитаз", sink: "Раковина", shower: "Душевая", radiator: "Радиатор", bed: "Кровать", sofa: "Диван", table: "Стол", desk: "Письменный стол", side_table: "Журнальный столик", nightstand: "Тумба", wardrobe: "Шкаф", kitchen_base: "Кухня, низ", wall_cabinet: "Кухня, верх / навесной", fridge: "Холодильник", oven: "Духовка", microwave: "СВЧ", hood: "Вытяжка", tv: "Телевизор", tv_stand: "ТВ-тумба", mirror: "Зеркало", pouf: "Пуф", washer: "Стиральная машина", box: "Простой ящик" };
function shrinkImage(f: File, max: number): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image(); const u = URL.createObjectURL(f);
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res(c.toDataURL("image/jpeg", 0.85)); };
    img.onerror = () => rej(new Error("не картинка")); img.src = u;
  });
}
function opts(m: Record<string, string>, cur: string) { return Object.entries(m).map(([k, v]) => `<option value="${k}" ${k === cur ? "selected" : ""}>${v}</option>`).join(""); }
const libOpts = (cats: string[], cur: string) => cats.map((c) => `<optgroup label="${CAT_LABEL[c]}">${TEX_LIB.filter((t) => t.cat === c).map((t) => `<option value="lib:${t.id}" ${cur === `lib:${t.id}` ? "selected" : ""}>${t.name}</option>`).join("")}</optgroup>`).join("");
function materialBlock(c: string, e: any): string {
  const color = (k: string, def: string, lbl: string) => `<div><label>${lbl}: <input type="color" data-m="${k}" value="${e[k] ?? def}"></label></div>`;
  const upl = (k: string, lbl: string) => `<div><label>${lbl}: <input type="file" accept="image/*" data-up="${k}" style="width:150px"></label>${e[k] ? " ✓ загружена" : ""}</div>`;
  if (c === "rooms") return `<h4>Материалы 3D</h4>
    <div><b>Пол</b></div><div><select data-m="floorType">${opts(FLOOR_TYPES, e.floorType ?? "laminate")}${libOpts(["floor"], e.floorType ?? "")}</select></div>${(e.floorType ?? "") === "tile" ? `<div>Плитка: <select data-m="floorTile">${opts(TILE_SIZES, e.floorTile ?? "600x600x3")}</select></div><div>Старт раскладки: <select data-m="floorTileStart">${opts({ center: "от центра комнаты", corner: "от угла", door: "от двери" }, e.floorTileStart ?? "center")}</select></div>` : ""}${color("floorColor", "#c8a27a", "Цвет пола")}${upl("floorTexture", "Своя текстура пола")}
    <div style="margin-top:6px"><b>Стены</b></div><div><select data-m="wallType">${opts(WALL_TYPES, e.wallType ?? "paint")}${libOpts(["wall"], e.wallType ?? "")}</select></div>${(e.wallType ?? "") === "tile" ? `<div>Плитка: <select data-m="wallTile">${opts(TILE_SIZES, e.wallTile ?? "300x600x2")}</select></div><div>По горизонтали: <select data-m="wallTileStart">${opts({ center: "от центра стены", corner: "от угла" }, e.wallTileStart ?? "center")}</select></div><div>По вертикали: <select data-m="wallTileV">${opts({ floor: "целый ряд от пола", top: "целый ряд сверху" }, e.wallTileV ?? "floor")}</select></div><div>Ряды: <select data-m="wallTileBond">${opts({ "0": "прямая раскладка", "0.5": "кирпичная (смещение 50%)" }, e.wallTileBond ?? "0")}</select></div>` : ""}${(e.wallType ?? "") === "tile" ? `<div><a href="/api/tile-walls/${e.id}.html" target="_blank">Листы плитки по стенам (печать)</a></div>` : ""}${color("wallColor", "#ece8df", "Цвет стен/обоев")}${upl("wallTexture", "Свои обои/текстура стен")}
    <div style="margin-top:6px"><b>Плинтус</b></div><div><select data-m="baseType">${opts(BASE_TYPES, e.baseType ?? "flat80")}</select></div>${color("baseColor", "#f4f2ec", "Цвет плинтуса")}
    <div style="margin-top:6px"><b>Потолок</b></div><div><select data-m="ceilingType">${opts(CEILING_TYPES, e.ceilingType ?? "paint")}</select></div>${color("ceilingColor", "#f7f7f4", "Цвет потолка")}`;
  if (c === "openings" && e.kind === "door") return `<h4>Дверь в 3D</h4><div><select data-m="style">${opts(DOOR_STYLES, e.style ?? "flat")}</select></div>${color("color", "#e8e3d8", "Цвет полотна")}`;
  if (c === "devices" && e.type !== "light_ceiling" && e.type !== "light_wall" && e.type !== "panel" && !/^(sink|kitchen_sink|toilet|bath|shower|washer|dishwasher|radiator|riser|lowv|pe_box)$/.test(e.type)) return `<h4>Вид механизма</h4><div>Серия: <select data-m="style">${opts(SOCKET_STYLES, e.style ?? "white")}</select></div><div>Рамка: <select data-m="frame">${opts(FRAMES, e.frame ?? "")}</select></div>`;
  if (c === "items") return `<h4>Вид и цвет в 3D</h4><div><select data-m="kind">${opts(KINDS, e.kind ?? inferKind(e.name, e.z, e.h))}</select></div>${color("color", "#cccccc", "Цвет")}<div>Материал: <select data-m="texture"><option value="">— цветом —</option>${libOpts(["fabric", "wood"], e.texture ?? "")}</select></div>${upl("texture", "Или своя текстура")}<div style="color:#777;font-size:11px">Фото-текстуры: ambientCG, CC0</div>`;
  return "";
}

bar(); updateHint(); applyCam(); void loadPresets();
fetch("/api/project").then((r) => r.json()).then((p) => { project = p; p.walls.forEach((w: { id: string }) => used.add(w.id)); drawPlan(); fit(); panel(); connect(); });
window.addEventListener("resize", () => { applyCam(); v3d?.resize(); });
