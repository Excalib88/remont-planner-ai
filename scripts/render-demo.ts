import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { Store, hitWall, renderPlanSvg, routeCircuit, routePipes, type Project } from "../packages/core/src/index.js";
import { importLegacy } from "../packages/importers/src/index.js";

const src = JSON.parse(readFileSync("examples/kv337/project.legacy.json", "utf-8"));
const { project, warnings } = importLegacy(src);
console.log("warnings:", warnings.length);
const store = new Store(project);

/** Прибор у стены: точка (x,y) возле стены комнаты. */
const fixtures: [string, string, number, number][] = [
  ["bath", "wcm", 1500, 4330], ["toilet", "wcm", 2870, 5300], ["sink", "wcm", 0, 5600], ["washer", "wcm", 1000, 6430],
  ["bath", "wcd", 6000, 4110], ["sink", "wcd", 4950, 5400], ["toilet", "wcd", 5500, 6050],
  ["kitchen_sink", "kg", 0, 2500], ["dishwasher", "kg", 0, 3150],
  ["radiator", "kg", 1280, 0], ["radiator", "kg", 3200, 0], ["radiator", "art", 5850, 0],
  ["radiator", "mst", 1300, 11250], ["radiator", "amal", 4300, 12050], ["radiator", "cab", 1300, 13150],
];
const ops: Parameters<Store["apply"]>[0] = [];
let n = 0;
for (const [type, room, x, y] of fixtures) {
  const h = hitWall(store.project, { x, y }, 250);
  if (!h) { console.log("нет стены для", type, room, x, y); continue; }
  ops.push({ op: "add", collection: "devices", element: { id: `f${++n}`, type, host: { wall: h.wall, offset: h.offset, z: 300, room }, stage: "rough" } as never });
}
ops.push({ op: "add", collection: "devices", element: { id: "riser1", type: "riser", host: { pos: { x: 250, y: 4555, z: 0 } }, label: "Стояк (шахта)", stage: "existing" } as never });
store.apply(ops, "сантехника");
for (const c of store.project.circuits) store.apply(routeCircuit(store.project, c.id).map((k) => ({ op: "add" as const, collection: "cables" as const, element: k as never })), `кабели ${c.id}`);
store.apply(routePipes(store.project).map((k) => ({ op: "add" as const, collection: "pipes" as const, element: k as never })), "трубы");

mkdirSync("examples/kv337/out", { recursive: true });
const out: Project = store.project;
writeFileSync("examples/kv337/project.json", JSON.stringify(out, null, 1));
for (const v of ["electric", "furniture", "rough", "water", "heating"]) writeFileSync(`examples/kv337/out/plan_${v}.svg`, renderPlanSvg(out, v, { grid: true }));
console.log("кабелей", out.cables.length, "труб", out.pipes.length);
