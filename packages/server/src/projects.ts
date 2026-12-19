import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync, copyFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILTIN_PRESETS, Preset, Project, Store, createProject } from "@rpai/core";

const EXT = ".rpai.json";
export interface ProjectInfo { name: string; file: string; mtime: number; title: string; walls: number; rooms: number; current: boolean }

export const cleanName = (s: string) => s.replace(/[^\p{L}\p{N}_\- ]/gu, "").trim().slice(0, 60);

/** Несколько проектов в папке, автосохранение текущего, шаблоны, библиотека пресетов мебели. */
export class ProjectManager {
  file: string;
  constructor(public store: Store, public dir: string, initialFile: string) {
    mkdirSync(dir, { recursive: true });
    this.file = resolve(initialFile);
    if (existsSync(this.file)) store.replace(Project.parse(JSON.parse(readFileSync(this.file, "utf-8"))), "загружен проект");
    else this.writeNow();
    store.subscribe((p) => this.write(p));
  }
  private write(p: Project) { writeFileSync(this.file + ".tmp", JSON.stringify(p, null, 1)); renameSync(this.file + ".tmp", this.file); }
  private writeNow() { this.write(this.store.project); }
  private path(name: string) { return join(this.dir, cleanName(name) + EXT); }
  get name() { return basename(this.file).replace(EXT, "").replace(/\.json$/, ""); }

  list(): ProjectInfo[] {
    const files = new Set(readdirSync(this.dir).filter((f) => f.endsWith(EXT)).map((f) => join(this.dir, f)));
    files.add(this.file);
    return [...files].filter(existsSync).map((f) => {
      let title = "", walls = 0, rooms = 0;
      try { const j = JSON.parse(readFileSync(f, "utf-8")); title = j.name ?? ""; walls = j.walls?.length ?? 0; rooms = j.rooms?.length ?? 0; } catch { /* битый файл */ }
      return { name: basename(f).replace(EXT, "").replace(/\.json$/, ""), file: f, mtime: statSync(f).mtimeMs, title, walls, rooms, current: resolve(f) === this.file };
    }).sort((a, b) => b.mtime - a.mtime);
  }

  private demo(): Project | null {
    const f = resolve(dirname(fileURLToPath(import.meta.url)), "../../../examples/kv337/project.json");
    return existsSync(f) ? Project.parse(JSON.parse(readFileSync(f, "utf-8"))) : null;
  }

  create(name: string, template: "empty" | "demo" | "copy" = "empty"): string {
    const n = cleanName(name); if (!n) throw new Error("Название проекта пустое");
    const f = this.path(n); if (existsSync(f)) throw new Error(`Проект «${n}» уже есть`);
    this.writeNow();
    const base = template === "demo" ? this.demo() : template === "copy" ? this.store.project : null;
    const p: Project = { ...(base ?? createProject(n)), name: n };
    this.file = f; this.store.replace(p, "новый проект"); return n;
  }
  open(name: string): void {
    const f = this.path(name); if (!existsSync(f)) throw new Error(`Проект «${name}» не найден`);
    this.writeNow(); const p = Project.parse(JSON.parse(readFileSync(f, "utf-8")));
    this.file = f; this.store.replace(p);
  }
  saveAs(name: string): string { return this.create(name, "copy"); }
  remove(name: string): void {
    const f = this.path(name); if (resolve(f) === this.file) throw new Error("Текущий проект удалить нельзя — сначала откройте другой");
    if (!existsSync(f)) throw new Error("Проект не найден"); copyFileSync(f, f + ".bak"); unlinkSync(f);
  }
  importJson(json: string, name: string): string { const p = Project.parse(JSON.parse(json)); const n = cleanName(name || p.name) || "Импорт"; const f = this.path(n); if (existsSync(f)) throw new Error(`Проект «${n}» уже есть`); this.writeNow(); this.file = f; this.store.replace({ ...p, name: n }, "импорт проекта"); return n; }
  setTitle(title: string): void { this.store.rename(title); }

  // ---- библиотека пресетов ----
  private get presetFile() { return join(this.dir, "furniture-presets.json"); }
  userPresets(): Preset[] { try { return z_arr(JSON.parse(readFileSync(this.presetFile, "utf-8"))); } catch { return []; } }
  presets(): { builtin: Preset[]; user: Preset[] } { return { builtin: BUILTIN_PRESETS, user: this.userPresets() }; }
  savePreset(raw: unknown): Preset {
    const r = raw as Record<string, unknown>; const p = Preset.parse({ ...r, id: r.id || `u${Date.now().toString(36)}` });
    const all = this.userPresets().filter((x) => x.id !== p.id); all.push(p); writeFileSync(this.presetFile, JSON.stringify(all, null, 1)); return p;
  }
  deletePreset(id: string): void { writeFileSync(this.presetFile, JSON.stringify(this.userPresets().filter((x) => x.id !== id), null, 1)); }
}
const z_arr = (a: unknown): Preset[] => (Array.isArray(a) ? a.map((x) => Preset.parse(x)) : []);
