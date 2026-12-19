// Добавляет шторы на окна, где их ещё нет: tsx scripts/add-curtains.ts [файл.json]
import { readFileSync, writeFileSync } from "node:fs";
import { Project, curtainItems } from "../packages/core/src/index.js";
const file = process.argv[2] ?? "examples/kv337/project.json";
const raw = JSON.parse(readFileSync(file, "utf-8")), p = Project.parse(raw);
const add = curtainItems(p);
raw.items.push(...add);
writeFileSync(file, JSON.stringify(raw, null, 1), "utf-8");
console.log(`${file}: добавлено штор ${add.length}`);
for (const c of add) console.log(" ", c.id, c.name, c.pos, c.w);
