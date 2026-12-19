import { ELEMENT_SCHEMAS, Project, type Collection } from "./schema.js";

type Any = Record<string, unknown> & { id: string };

/** Элементарные операции над проектом. Каждая обратима. */
export type Op =
  | { op: "add"; collection: Collection; element: Any }
  | { op: "update"; collection: Collection; id: string; patch: Record<string, unknown> }
  | { op: "remove"; collection: Collection; id: string };

export class OpError extends Error {}

function coll(p: Project, c: Collection): Any[] {
  return p[c] as unknown as Any[];
}

/** Применяет операцию, возвращает новый проект и обратную операцию. Исходный проект не меняется. */
export function applyOp(project: Project, op: Op): { project: Project; inverse: Op } {
  const list = coll(project, op.collection);
  const schema = ELEMENT_SCHEMAS[op.collection];
  const idx = list.findIndex((e) => e.id === (op.op === "add" ? op.element.id : op.id));
  const put = (next: Any[]): Project => ({ ...project, [op.collection]: next }) as Project;

  if (op.op === "add") {
    if (idx >= 0) throw new OpError(`${op.collection}/${op.element.id} уже существует`);
    const parsed = schema.safeParse(op.element);
    if (!parsed.success) throw new OpError(`Неверный элемент: ${parsed.error.message}`);
    return { project: put([...list, parsed.data as unknown as Any]), inverse: { op: "remove", collection: op.collection, id: op.element.id } };
  }
  if (idx < 0) throw new OpError(`${op.collection}/${op.id} не найден`);
  const cur = list[idx]!;
  if (op.op === "remove") {
    return { project: put(list.filter((_, i) => i !== idx)), inverse: { op: "add", collection: op.collection, element: cur } };
  }
  if ("id" in op.patch && op.patch.id !== cur.id) throw new OpError("id менять нельзя");
  const parsed = schema.safeParse({ ...cur, ...op.patch });
  if (!parsed.success) throw new OpError(`Неверный элемент: ${parsed.error.message}`);
  const prevPatch: Record<string, unknown> = {};
  for (const k of Object.keys(op.patch)) prevPatch[k] = cur[k];
  const next = list.map((e, i) => (i === idx ? (parsed.data as unknown as Any) : e));
  return { project: put(next), inverse: { op: "update", collection: op.collection, id: op.id, patch: prevPatch } };
}
