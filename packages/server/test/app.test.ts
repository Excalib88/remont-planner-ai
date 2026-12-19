import { describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Store } from "@rpai/core";
import { createApp } from "../src/app.js";

describe("HTTP-сервер", () => {
  it("MCP по HTTP меняет проект, окно получает правку по WebSocket", async () => {
    const store = new Store();
    const server = createApp(store);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const ws = new WebSocket(base.replace("http", "ws") + "/ws");
    await new Promise((r) => ws.on("open", r));
    const got = new Promise<{ label: string }>((r) => ws.on("message", (m) => r(JSON.parse(String(m)))));

    const client = new Client({ name: "t", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp")));
    await client.callTool({ name: "add_wall", arguments: { a: { x: 0, y: 0 }, b: { x: 2000, y: 0 }, thickness: 200 } });

    expect((await got).label).toBe("стена w1");
    const proj = await (await fetch(base + "/api/project")).json();
    expect(proj.walls).toHaveLength(1);
    expect((await fetch(base + "/api/plan.svg")).headers.get("content-type")).toContain("svg");
    await client.close(); ws.close(); server.close();
  });
});
