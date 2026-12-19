import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { renderPlanSvg } from "../packages/core/src/index.js";
import { importLegacy } from "../packages/importers/src/index.js";
const src = JSON.parse(readFileSync("examples/kv337/project.legacy.json", "utf-8"));
const { project, warnings } = importLegacy(src);
console.log("warnings:", warnings.length, warnings.slice(0, 5));
mkdirSync("examples/kv337/out", { recursive: true });
writeFileSync("examples/kv337/project.json", JSON.stringify(project, null, 1));
for (const v of ["electric", "furniture", "rough"]) writeFileSync(`examples/kv337/out/plan_${v}.svg`, renderPlanSvg(project, v, { grid: true }));
