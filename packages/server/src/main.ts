import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { Store } from "@rpai/core";
import { createApp } from "./app.js";
import { ProjectManager } from "./projects.js";

const dir = resolve(process.env.RPAI_PROJECTS ?? "projects");
mkdirSync(dir, { recursive: true });
let file = process.env.RPAI_PROJECT ?? resolve(dir, "Мой проект.rpai.json");
// перенос старого одиночного файла проекта в папку проектов
if (!process.env.RPAI_PROJECT && existsSync("project.rpai.json") && !existsSync(file)) { file = resolve(dir, "Квартира.rpai.json"); if (!existsSync(file)) copyFileSync("project.rpai.json", file); }
const port = Number(process.env.PORT ?? 3333);
const store = new Store();
const manager = new ProjectManager(store, dir, file);
createApp(store, manager).listen(port, "127.0.0.1", () => console.log(`проект ${manager.file}\nпапка проектов ${dir}\nокно:  http://localhost:${port}/\nMCP:   http://localhost:${port}/mcp`));
