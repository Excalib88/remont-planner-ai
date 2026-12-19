import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Store } from "@rpai/core";
import { tools } from "./tools.js";
import type { ProjectManager } from "./projects.js";

export function createMcpServer(store: Store, manager?: ProjectManager): McpServer {
  const server = new McpServer({ name: "remont-planner-ai", version: "0.0.0" });
  for (const t of tools) {
    server.registerTool(
      t.name,
      { description: t.description, inputSchema: t.shape, annotations: { readOnlyHint: !!t.readOnly } },
      async (args: unknown) => {
        try {
          const out = t.run(store, args as never, manager) as Record<string, unknown>;
          const content: { type: "text"; text: string }[] = [{ type: "text", text: JSON.stringify(out, null, 1) }];
          return { content };
        } catch (e) {
          return { isError: true, content: [{ type: "text" as const, text: String((e as Error).message) }] };
        }
      },
    );
  }
  return server;
}
