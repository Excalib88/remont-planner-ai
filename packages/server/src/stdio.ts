import { resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMcpServer } from "./mcp.js";
import { openStore } from "./persist.js";

const store = openStore(resolve(process.env.RPAI_PROJECT ?? "project.rpai.json"));
await createMcpServer(store).connect(new StdioServerTransport());
