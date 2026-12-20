// Применяет к проекту решатели: двери, расстановка спален, кухонная линия; перекладывает трубы и кабели.
// tsx scripts/apply-design.ts <project.json> [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { renderPlanSvg, Project, optimizeDoors, solveRoom, optimizeKitchenRun, routePipes, routeCircuit, audit, type Item } from "@rpai/core";
const file = process.argv[2] ?? "examples/kv337/project.json", write = process.argv.includes("--write");
const raw = JSON.parse(readFileSync(file, "utf-8")); let p = Project.parse(raw); const orig = p;
const log = (s: string) => console.log(s);

// 1) кухня: углу нужна заглушка 350 (плита не ближе 300 мм к углу), посудомойка узкая 450 — иначе в 3,9 м линии не уместить рабочие зоны
const patchItem = (id: string, f: (i: Item) => Item) => { p = { ...p, items: p.items.map((i) => (i.id === id ? f(i) : i)) }; };
patchItem("i31", (i) => ({ ...i, d: 350, pos: { ...i.pos, y: 175 } })); patchItem("i24", (i) => ({ ...i, d: 350, pos: { ...i.pos, y: 175 } }));
patchItem("i22", (i) => ({ ...i, d: 450 })); patchItem("i73", (i) => ({ ...i, d: 450 }));
const k = optimizeKitchenRun(p, "kg"); p = k.project; log(`кухня: ${k.order.join(" → ")}; штраф ${k.before.toFixed(0)} → ${k.after.toFixed(0)}`);
// 2) расстановка комнат
// кровать Артура: изголовье на юг (тумба i38 стоит у южного торца) — лицо явно на север
patchItem("i37", (i) => (i.faceTo ? i : { ...i, faceTo: { x: 4850, y: 9000 } }));
// Спальня Артура (2,77×3,8 м, проходная между дверями o20 и o27, окно на юге): решатель расходится на тумбах, поэтому раскладка закреплена руками по его же результату
const setP = (id: string, x: number, y: number, rot: number, faceTo?: { x: number; y: number }) => patchItem(id, (i) => ({ ...i, pos: { x, y }, rot, ...(faceTo ? { faceTo } : {}) }));
setP("i4", 3285, 10550, 270, { x: 4285, y: 10550 }); setP("i37", 5100, 9255, 0, { x: 5100, y: 11000 }); setP("i38", 4300, 8455, 0); setP("i39", 3180, 11585, 0);
setP("i40", 4615, 11495, 180, { x: 3615, y: 11495 }); setP("i41", 4495, 11495, 180);
for (const [room, movable] of [["art", undefined]] as const) { const r = solveRoom(p, { room, starts: 30, ...(movable ? { movable: [...movable] } : {}) }); p = r.project; log(`${room}: штраф ${r.before.toFixed(0)} → ${r.after.toFixed(0)}; ${r.moves.map((m) => m.name + "→" + m.to.x + "," + m.to.y + " " + m.theta + "°").join("; ")}`); }
// мастер-спальня 2,87×3,0 м: кровать 1,8 м оставляет по 600 мм с каждой стороны ровно, а до восточной стены 870 мм — туалетный столик
// делаем консолью глубиной 220 мм у восточной стены (проход вдоль неё остаётся 650 мм), зеркало над ней
patchItem("i46", (i) => ({ ...i, name: "Консоль-туалетный столик", pos: { x: 2760, y: 10875 }, w: 220, d: 750, rot: 0, faceTo: { x: 1000, y: 10875 } })); patchItem("i47", (i) => ({ ...i, pos: { x: 2845, y: 10875 }, w: 40, d: 600, rot: 0 }));
patchItem("i42", (i) => ({ ...i, pos: { x: 1000, y: 9750 } }));
// 3) двери
const d = optimizeDoors(p); p = d.project; for (const c of d.changes) log(`дверь ${c.id}: ${c.before.hinge}/${c.before.room} → ${c.after.hinge}/${c.after.room} (${c.costBefore} → ${c.costAfter}) ${c.why.join("; ")}`);
// розетка «у стола» Артура переезжает вместе со столом: южная стена, справа от окна (стол у окна, под ним розетку не поставить)
p = { ...p, devices: p.devices.map((d) => (d.id === "d52" ? { ...d, host: { ...(d.host as object), wall: "w24", offset: 2070, z: 850 } as typeof d.host } : d)) };
// 4) трубы: заново для приборов, у которых сдвинулись подключения
const moved = new Set(k.devicesMoved), np = routePipes(p); const pipes = [...p.pipes];
for (const n of np) if (n.fixture && moved.has(n.fixture)) { const i = pipes.findIndex((o) => o.fixture === n.fixture && o.system === n.system); if (i >= 0) pipes[i] = { ...n, id: pipes[i]!.id }; else pipes.push({ ...n, id: `p_${n.fixture}_${n.system}` }); }
p = { ...p, pipes };
// 5) кабели по оптимальному порядку
const tmp = { ...p, cables: [] as Project["cables"] }; for (const c of p.circuits) for (const kb of routeCircuit(tmp, c.id)) tmp.cables.push(kb); log(`кабели: ${orig.cables.reduce((s, c) => s + c.path.length, 0)} → ${tmp.cables.length} трасс`); p = { ...p, cables: tmp.cables };
const a = audit(p); log(`аудит: ошибок ${a.counts.error}, предупреждений ${a.counts.warn}, рекомендаций ${a.counts.info}`); for (const f of a.findings.filter((x) => x.severity !== "info")) log(`  [${f.severity}] ${f.ruleId} ${f.message}`);
if (process.argv.includes("--svg")) {
  const crop = (svg: string, x: number, y: number, w: number, h: number) => svg.replace(/viewBox="[^"]*"/, `viewBox="${x} ${y} ${w} ${h}"`).replace(/width="[^"]*"/, `width="${Math.round(w / 5)}"`).replace(/height="[^"]*"/, `height="${Math.round(h / 5)}"`);
  const dir = "C:/Projects/tools/floorplan-run/kv337/", R: Record<string, number[]> = { kg: [-300, -300, 4800, 4800], amal: [2800, 8100, 3100, 4200], art: [4200, -300, 3300, 4400], mst: [-200, 8100, 3300, 3400] };
  for (const [k, r] of Object.entries(R)) { writeFileSync(dir + `new_${k}.svg`, crop(renderPlanSvg(p, "furniture"), r[0]!, r[1]!, r[2]!, r[3]!)); writeFileSync(dir + `old_${k}.svg`, crop(renderPlanSvg(orig, "furniture"), r[0]!, r[1]!, r[2]!, r[3]!)); }
}
if (write) {
  const byId = <T extends { id: string }>(l: T[]) => new Map(l.map((x) => [x.id, x]));
  const im = byId(p.items), dm = byId(p.devices), om = byId(p.openings);
  raw.items = raw.items.map((i: any) => { const n = im.get(i.id)!; const o = { ...i, pos: n.pos, w: n.w, d: n.d, rot: n.rot }; if (n.faceTo) o.faceTo = n.faceTo; return o; });
  raw.devices = raw.devices.map((x: any) => ({ ...x, host: dm.get(x.id)!.host }));
  raw.openings = raw.openings.map((x: any) => { const n = om.get(x.id)!; const o = { ...x }; if (n.hinge) o.hinge = n.hinge; if (n.room) o.room = n.room; return o; });
  raw.pipes = p.pipes; raw.cables = p.cables;
  writeFileSync(file, JSON.stringify(raw, null, 1) + "\n", "utf-8"); log("записано " + file);
}
