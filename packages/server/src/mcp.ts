import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { newConflicts, type Store } from "@rpai/core";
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
          const before = t.readOnly ? null : store.project;
          const out = t.run(store, args as never, manager) as Record<string, unknown>;
          // после каждой правки проверяем планировку: новые ошибки и предупреждения возвращаем в ответе, чтобы агент их сразу исправил
          if (before && store.project !== before && out && typeof out === "object") { const c = newConflicts(before, store.project); if (c.length) out.conflicts = { note: "Правка внесла новые замечания аудита — исправьте их до следующего шага (solve_room_layout, optimize_doors, update_element) или откатите undo.", items: c.map((f) => ({ rule: f.ruleId, severity: f.severity, room: f.room, message: f.message, fix: f.fix })) }; }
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
