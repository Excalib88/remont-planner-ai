// Подбор расстановки мебели и дверей: tsx scripts/solve-room.ts <project.json> <roomId> [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { Project, solveRoom, optimizeDoors } from "@rpai/core";
const [file, room, ...flags] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(file!, "utf-8")), p = Project.parse(raw);
const t0 = Date.now(), r = solveRoom(p, { room: room!, starts: Number(process.env.STARTS ?? 10), ...(process.env.MOVABLE ? { movable: process.env.MOVABLE.split(",") } : {}) });
console.log(`штраф ${r.before.toFixed(0)} → ${r.after.toFixed(0)} за ${Date.now() - t0} мс`);
console.log("было:\n " + r.detailBefore.join("\n ")); console.log("стало:\n " + r.detailAfter.join("\n "));
for (const m of r.moves) console.log(`  ${m.id} «${m.name}» (${m.from.x},${m.from.y}) → (${m.to.x},${m.to.y}) поворот ${m.theta}°`);
void optimizeDoors;
if (flags.includes("--write")) { const byId = new Map(r.project.items.map((i) => [i.id, i])); raw.items = raw.items.map((i: any) => { const n = byId.get(i.id)!; return { ...i, pos: n.pos, rot: n.rot, ...(n.faceTo ? { faceTo: n.faceTo } : {}) }; }); writeFileSync(file!, JSON.stringify(raw, null, 1), "utf-8"); console.log("записано"); }
