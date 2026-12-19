import { applyOp, type Op } from "./ops.js";
import { createProject } from "./project.js";
import type { Project } from "./schema.js";

interface Entry { label: string; forward: Op[]; inverse: Op[] }

/** Хранилище проекта: транзакции (несколько операций = один шаг), undo/redo, подписка на изменения. */
export class Store {
  private past: Entry[] = [];
  private future: Entry[] = [];
  private listeners = new Set<(p: Project, label: string) => void>();
  constructor(public project: Project = createProject("Новый проект")) {}

  /** Атомарно применяет операции; при ошибке проект не меняется. */
  apply(ops: Op[], label = "правка"): Project {
    let p = this.project;
    const inverse: Op[] = [];
    for (const op of ops) {
      const r = applyOp(p, op);
      p = r.project;
      inverse.unshift(r.inverse);
    }
    this.project = p;
    this.past.push({ label, forward: ops, inverse });
    this.future = [];
    this.emit(label);
    return p;
  }

  undo(): boolean {
    const e = this.past.pop();
    if (!e) return false;
    this.project = e.inverse.reduce((p, op) => applyOp(p, op).project, this.project);
    this.future.push(e);
    this.emit(`отмена: ${e.label}`);
    return true;
  }

  redo(): boolean {
    const e = this.future.pop();
    if (!e) return false;
    this.project = e.forward.reduce((p, op) => applyOp(p, op).project, this.project);
    this.past.push(e);
    this.emit(`повтор: ${e.label}`);
    return true;
  }

  /** Подменяет проект целиком (открыт другой файл): история правок сбрасывается. */
  replace(project: Project, label = "открыт проект"): void { this.project = project; this.past = []; this.future = []; this.emit(label); }
  /** Меняет название проекта без записи в историю undo. */
  rename(name: string): void { this.project = { ...this.project, name }; this.emit("название проекта"); }

  history(): string[] { return this.past.map((e) => e.label); }
  subscribe(fn: (p: Project, label: string) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private emit(label: string) { for (const l of this.listeners) l(this.project, label); }
}
