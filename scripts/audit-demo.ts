import { readFileSync } from "node:fs";
import { audit } from "@rpai/core";
const p = JSON.parse(readFileSync(process.argv[2] ?? "examples/kv337/project.json", "utf-8"));
const a = audit(p);
const by = new Map<string, typeof a.findings>();
for (const f of a.findings) { const k = f.room ?? "(без комнаты)"; by.set(k, [...(by.get(k) ?? []), f]); }
console.log(`Ошибок ${a.counts.error}, предупреждений ${a.counts.warn}, рекомендаций ${a.counts.info}; пройдено ${a.passed.length}`);
for (const [room, fs] of by) { console.log(`\n## ${room}`); for (const f of fs) console.log(`- [${f.severity}] ${f.ruleId} ${f.message}`); }
