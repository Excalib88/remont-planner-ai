// Перекладывает кабели всех цепей заново: tsx scripts/reroute-cables.ts [файл.json]
import { readFileSync, writeFileSync } from "node:fs";
import { Project, routeCircuit } from "../packages/core/src/index.js";
const file = process.argv[2] ?? "examples/kv337/project.json";
const raw = JSON.parse(readFileSync(file, "utf-8")), p = Project.parse(raw);
const tmp = { ...p, cables: [] as Project["cables"] };
for (const c of p.circuits) for (const k of routeCircuit(tmp, c.id)) tmp.cables.push(k);
raw.cables = tmp.cables;
writeFileSync(file, JSON.stringify(raw, null, 1), "utf-8");
console.log(`${file}: кабелей ${p.cables.length} → ${tmp.cables.length}`);
