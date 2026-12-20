import type { Project } from "./schema.js";
import { audit, type AuditFinding } from "./knowledge.js";

const key = (f: AuditFinding) => `${f.ruleId}|${f.message}`;
/** Замечания аудита, появившиеся после правки (ошибки и предупреждения): то, что нельзя оставлять молча. */
export function newConflicts(before: Project, after: Project): AuditFinding[] {
  const had = new Set(audit(before).findings.map(key));
  return audit(after).findings.filter((f) => f.severity !== "info" && !had.has(key(f)));
}
