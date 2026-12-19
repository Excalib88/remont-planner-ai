import { resolve } from "node:path";
import { createApp } from "./app.js";
import { openStore } from "./persist.js";

const file = resolve(process.env.RPAI_PROJECT ?? "project.rpai.json");
const port = Number(process.env.PORT ?? 3333);
const store = openStore(file);
createApp(store).listen(port, "127.0.0.1", () => console.log(`проект ${file}\nокно:  http://localhost:${port}/\nMCP:   http://localhost:${port}/mcp`));
