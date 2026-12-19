import { resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Store } from "@rpai/core";
import { createMcpServer } from "./mcp.js";
import { ProjectManager } from "./projects.js";

const store = new Store();
const manager = new ProjectManager(store, resolve(process.env.RPAI_PROJECTS ?? "projects"), process.env.RPAI_PROJECT ?? resolve("projects", "Мой проект.rpai.json"));
await createMcpServer(store, manager).connect(new StdioServerTransport());
