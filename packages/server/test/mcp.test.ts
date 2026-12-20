import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Store } from "@rpai/core";
import { createMcpServer } from "../src/mcp.js";

async function connect() {
  const store = new Store();
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await createMcpServer(store).connect(st);
  const client = new Client({ name: "t", version: "0" });
  await client.connect(ct);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: { text: string }[] };
    return { error: !!r.isError, data: r.isError ? r.content[0]!.text : JSON.parse(r.content[0]!.text) };
  };
  return { store, call, client };
}

describe("MCP", () => {
  it("публикует инструменты", async () => {
    const { client } = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["add_wall", "place_device", "render", "undo"]));
  });
  it("агент строит комнату, ставит розетку и видит её в плане", async () => {
    const { call, store } = await connect();
    const loop = await call("add_wall_loop", { name: "Комната", thickness: 100, points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }] });
    expect(loop.data.walls).toHaveLength(4);
    const door = await call("add_opening", { wall: "w1", kind: "door", offset: 500, width: 900, hinge: "start" });
    expect(door.error).toBe(false);
    const sock = await call("place_device", { type: "socket", wall: "w2", offset: 1500, z: 300 });
    expect(sock.data.id).toBe("d1");
    const svg = (await call("render", { view: "electric" })).data.svg as string;
    expect(svg).toContain("<circle");
    expect(store.project.devices).toHaveLength(1);
  });
  it("ошибки возвращаются как isError и не портят проект", async () => {
    const { call, store } = await connect();
    expect((await call("add_wall", { a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } })).error).toBe(false);
    expect((await call("add_opening", { wall: "w1", kind: "door", offset: 900, width: 900 })).error).toBe(true);
    expect((await call("place_device", { type: "socket", wall: "нет", offset: 0 })).error).toBe(true);
    expect(store.project.openings).toHaveLength(0);
  });
  it("undo/redo через MCP", async () => {
    const { call, store } = await connect();
    await call("add_wall", { a: { x: 0, y: 0 }, b: { x: 1000, y: 0 } });
    await call("undo");
    expect(store.project.walls).toHaveLength(0);
    await call("redo");
    expect(store.project.walls).toHaveLength(1);
  });
  it("удаление стены убирает её проёмы", async () => {
    const { call, store } = await connect();
    await call("add_wall", { a: { x: 0, y: 0 }, b: { x: 3000, y: 0 } });
    await call("add_opening", { wall: "w1", kind: "window", offset: 500, width: 1000 });
    await call("delete_element", { collection: "walls", id: "w1" });
    expect(store.project.walls).toHaveLength(0);
    expect(store.project.openings).toHaveLength(0);
    await call("undo");
    expect(store.project.openings).toHaveLength(1);
  });
});

describe("MCP: конфликты и оптимизаторы", () => {
  const room = async () => {
    const c = await connect();
    await c.call("add_wall_loop", { name: "Спальня", thickness: 100, points: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 4000 }, { x: 0, y: 4000 }] });
    return c;
  };
  it("предмет, поставленный в стену или в другой предмет, сразу возвращает conflicts", async () => {
    const { call } = await room();
    const a = await call("place_item", { name: "Кровать 160×200", x: 2000, y: 2000, w: 1600, d: 2000, h: 500 });
    expect(a.data.conflicts).toBeUndefined();
    const b = await call("place_item", { name: "Шкаф", x: 2000, y: 2200, w: 1500, d: 600, h: 2400 });
    expect(b.data.conflicts.items.map((x: { rule: string }) => x.rule)).toContain("PASS-04");
  });
  it("правка без последствий не добавляет conflicts; чтение не проверяется", async () => {
    const { call } = await room();
    const a = await call("place_item", { name: "Кровать 160×200", x: 2000, y: 1400, w: 1600, d: 2000, h: 500 });
    expect(a.data.conflicts).toBeUndefined(); expect((await call("get_project_summary")).data.conflicts).toBeUndefined();
  });
  it("optimize_doors и solve_room_layout: без apply проект не меняется, с apply — меняется", async () => {
    const { call, store } = await room();
    await call("add_opening", { wall: "w1", kind: "door", offset: 1500, width: 800, hinge: "start", room: "r1" });
    await call("place_item", { name: "Тумба-шкаф", x: 1600, y: 700, w: 200, d: 200, h: 1800 });
    const before = JSON.stringify(store.project.openings);
    const dry = await call("optimize_doors", { apply: false }); expect(dry.data.changes.length).toBe(1); expect(JSON.stringify(store.project.openings)).toBe(before);
    const real = await call("optimize_doors", { apply: true }); expect(real.data.applied).toBe(true); expect(JSON.stringify(store.project.openings)).not.toBe(before);
    await call("place_item", { name: "Кровать 160×200", x: 2000, y: 2000, w: 1600, d: 2000, h: 500 });
    const solved = await call("solve_room_layout", { room: "r1", apply: true, starts: 2 }); expect(solved.data.costAfter).toBeLessThanOrEqual(solved.data.costBefore);
  });
});
