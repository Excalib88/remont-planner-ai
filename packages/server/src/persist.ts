import { existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { Project, Store } from "@rpai/core";

/** Загружает проект из файла (или создаёт пустой) и сохраняет после каждой правки. */
export function openStore(file: string): Store {
  const store = existsSync(file) ? new Store(Project.parse(JSON.parse(readFileSync(file, "utf-8")))) : new Store();
  store.subscribe((p) => {
    writeFileSync(file + ".tmp", JSON.stringify(p, null, 1));
    renameSync(file + ".tmp", file);
  });
  return store;
}
