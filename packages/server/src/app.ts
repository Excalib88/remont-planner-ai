import { createServer, type IncomingMessage, type Server } from "node:http";
import { drawingPackageHtml, toDxf, ffeLibraryCsv, checkProject, panelCalc, panelSvg, cableJournalCsv, panelFrontSvg, waterSchemeSvg, estimate, estimateToCsv, audit, auditHtml, wallTilesHtml, wallTileLayouts, estimateHtml, type Role } from "@rpai/core";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WebSocketServer } from "ws";
import { renderPlanSvg, type Op, type Store } from "@rpai/core";
import { createMcpServer } from "./mcp.js";
import type { ProjectManager } from "./projects.js";

const body = (req: IncomingMessage) => new Promise<string>((res) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => res(s)); });

/** HTTP: /mcp (MCP), /api/project, /api/plan.svg?view=, WebSocket /ws (рассылка проекта при каждой правке). */
export function createApp(store: Store, manager?: ProjectManager): Server {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (url.pathname === "/mcp") {
        const mcp = createMcpServer(store, manager);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on("close", () => { void transport.close(); void mcp.close(); });
        await mcp.connect(transport);
        const raw = req.method === "POST" ? await body(req) : "";
        await transport.handleRequest(req, res, raw ? JSON.parse(raw) : undefined);
        return;
      }
      if (url.pathname === "/api/project") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(store.project)); return; }
      if (url.pathname === "/api/plan.svg") {
        res.setHeader("content-type", "image/svg+xml");
        res.end(renderPlanSvg(store.project, url.searchParams.get("view") ?? "electric", { grid: url.searchParams.has("grid") }));
        return;
      }
      if (url.pathname.startsWith("/api/drawings/")) {
        const role = url.pathname.split("/").pop() as Role;
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(drawingPackageHtml(store.project, role)); return;
      }
      if (url.pathname === "/api/ffe.csv") { res.setHeader("content-type", "text/csv; charset=utf-8"); res.setHeader("content-disposition", 'attachment; filename="product-library.csv"'); res.end(ffeLibraryCsv(store.project)); return; }
      if (url.pathname === "/api/plan.dxf") { res.setHeader("content-type", "application/dxf"); res.setHeader("content-disposition", 'attachment; filename="plan.dxf"'); res.end(toDxf(store.project)); return; }
      if (url.pathname === "/api/norms") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(checkProject(store.project))); return; }
      if (url.pathname === "/api/panel-front.svg") { res.setHeader("content-type", "image/svg+xml"); res.end(panelFrontSvg(panelCalc(store.project))); return; }
      if (url.pathname === "/api/water-scheme.svg") { res.setHeader("content-type", "image/svg+xml"); res.end(waterSchemeSvg(store.project)); return; }
      if (url.pathname === "/api/panel.svg") { res.setHeader("content-type", "image/svg+xml"); res.end(panelSvg(panelCalc(store.project))); return; }
      if (url.pathname === "/api/cables.csv") { res.setHeader("content-type", "text/csv; charset=utf-8"); res.end("\ufeff" + cableJournalCsv(store.project, panelCalc(store.project))); return; }
      if (manager && url.pathname.startsWith("/api/projects")) {
        res.setHeader("content-type", "application/json");
        try {
          const sub = url.pathname.slice("/api/projects".length).replace(/^\//, "");
          const b = req.method === "POST" ? JSON.parse((await body(req)) || "{}") : {};
          if (!sub) { res.end(JSON.stringify({ current: manager.name, title: store.project.name, projects: manager.list().map(({ file: _f, ...x }) => x) })); return; }
          if (sub === "new") manager.create(b.name, b.template ?? "empty");
          else if (sub === "open") manager.open(b.name);
          else if (sub === "saveas") manager.saveAs(b.name);
          else if (sub === "delete") manager.remove(b.name);
          else if (sub === "rename") manager.setTitle(String(b.title ?? ""));
          else if (sub === "import") manager.importJson(typeof b.json === "string" ? b.json : JSON.stringify(b.json), b.name ?? "");
          else if (sub === "export") { res.setHeader("content-type", "application/json"); res.setHeader("content-disposition", `attachment; filename="${encodeURIComponent(manager.name)}.rpai.json"`); res.end(JSON.stringify(store.project, null, 1)); return; }
          else { res.statusCode = 404; res.end("{}"); return; }
          res.end(JSON.stringify({ ok: true, current: manager.name }));
        } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ ok: false, error: (e as Error).message })); }
        return;
      }
      if (manager && url.pathname.startsWith("/api/models")) {
        try {
          if (req.method === "POST") { const b = JSON.parse(await body(req)) as { base64: string }; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ok: true, id: manager.saveModel(Buffer.from(b.base64, "base64")) })); return; }
          const f = manager.modelPath(url.pathname.split("/").pop() ?? ""); if (!f) { res.statusCode = 404; res.end(); return; }
          res.setHeader("content-type", "model/gltf-binary"); res.end(readFileSync(f)); return;
        } catch (e) { res.statusCode = 400; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ok: false, error: (e as Error).message })); return; }
      }
      if (manager && url.pathname.startsWith("/api/presets")) {
        res.setHeader("content-type", "application/json");
        try {
          if (req.method === "GET") { res.end(JSON.stringify(manager.presets())); return; }
          if (req.method === "POST") { res.end(JSON.stringify({ ok: true, preset: manager.savePreset(JSON.parse(await body(req))) })); return; }
          if (req.method === "DELETE") { manager.deletePreset(decodeURIComponent(url.pathname.split("/").pop()!)); res.end(JSON.stringify({ ok: true })); return; }
        } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ ok: false, error: (e as Error).message })); return; }
      }
      if (url.pathname === "/api/audit.html") { res.setHeader("content-type", "text/html; charset=utf-8"); res.end(auditHtml(store.project)); return; }
      if (url.pathname === "/api/audit" || url.pathname === "/api/audit.json") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(audit(store.project))); return; }
      if (url.pathname.startsWith("/api/tile-walls/")) {
        const q = url.searchParams, id = decodeURIComponent(url.pathname.split("/")[3] ?? "").replace(/\.(html|json)$/, "");
        const num = (k: string) => (q.get(k) ? Number(q.get(k)) : undefined);
        const o = { ...(num("w") ? { w: num("w")! } : {}), ...(num("h") ? { h: num("h")! } : {}), ...(num("joint") !== undefined ? { joint: num("joint")! } : {}), ...(num("height") ? { height: num("height")! } : {}), ...(q.get("start") === "corner" ? { start: "corner" as const } : {}), ...(q.get("vstart") === "top" ? { vstart: "top" as const } : {}), ...(num("bond") !== undefined ? { bond: num("bond")! } : {}) };
        try {
          if (url.pathname.endsWith(".json")) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(wallTileLayouts(store.project, id, o))); return; }
          res.setHeader("content-type", "text/html; charset=utf-8"); res.end(wallTilesHtml(store.project, id, o)); return;
        } catch (e) { res.statusCode = 400; res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ok: false, error: (e as Error).message })); return; }
      }
      if (manager && url.pathname.startsWith("/api/estimate")) {
        const q = url.searchParams, o = { wall: (q.get("wall") === "wallpaper" ? "wallpaper" : "paint") as "paint" | "wallpaper", contingencyPct: Number(q.get("contingency") ?? 10), includeWorks: q.get("works") !== "0", includeMaterials: q.get("materials") !== "0" };
        const e = estimate(store.project, manager.prices(), o);
        if (url.pathname.endsWith(".csv")) { res.setHeader("content-type", "text/csv; charset=utf-8"); res.setHeader("content-disposition", 'attachment; filename="smeta.csv"'); res.end("\ufeff" + estimateToCsv(e)); return; }
        if (url.pathname.endsWith(".html")) { res.setHeader("content-type", "text/html; charset=utf-8"); res.end(estimateHtml(store.project, e)); return; }
        res.setHeader("content-type", "application/json"); res.end(JSON.stringify(e)); return;
      }
      if (manager && url.pathname.startsWith("/api/prices")) {
        res.setHeader("content-type", "application/json");
        try {
          if (req.method === "GET") { res.end(JSON.stringify(manager.prices())); return; }
          if (req.method === "POST" && url.pathname.endsWith("/rule")) { res.end(JSON.stringify({ ok: true, rule: manager.addRule(JSON.parse(await body(req))) })); return; }
          if (req.method === "POST") { const b = JSON.parse(await body(req)); manager.setPrice(b.id, Number(b.price)); res.end(JSON.stringify({ ok: true })); return; }
          if (req.method === "DELETE") { manager.resetPrice(decodeURIComponent(url.pathname.split("/").pop()!)); res.end(JSON.stringify({ ok: true })); return; }
        } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ ok: false, error: (e as Error).message })); return; }
      }
      if (url.pathname === "/api/ops" && req.method === "POST") {
        const { ops, label } = JSON.parse(await body(req)) as { ops: Op[]; label?: string };
        try { store.apply(ops, label ?? "правка в окне"); res.end(JSON.stringify({ ok: true })); }
        catch (e) { res.statusCode = 400; res.end(JSON.stringify({ ok: false, error: (e as Error).message })); }
        return;
      }
      if (url.pathname === "/api/undo" && req.method === "POST") { res.end(JSON.stringify({ ok: store.undo() })); return; }
      if (url.pathname === "/api/redo" && req.method === "POST") { res.end(JSON.stringify({ ok: store.redo() })); return; }
      const dist = fileURLToPath(new URL("../../web/dist", import.meta.url));
      if (existsSync(join(dist, "index.html"))) {
        const rel = normalize(url.pathname === "/" ? "/index.html" : url.pathname).replace(/^([/\\]\.\.)+/, "");
        const f = join(dist, rel);
        if (f.startsWith(dist) && existsSync(f)) {
          const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
          res.setHeader("content-type", types[extname(f)] ?? "application/octet-stream");
          res.end(readFileSync(f));
          return;
        }
      }
      if (url.pathname === "/") {
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(VIEWER);
        return;
      }
      res.statusCode = 404; res.end("not found");
    } catch (e) {
      res.statusCode = 500; res.end(String((e as Error).message));
    }
  });
  const wss = new WebSocketServer({ server, path: "/ws" });
  store.subscribe((p, label) => { const m = JSON.stringify({ label, project: p }); for (const c of wss.clients) if (c.readyState === 1) c.send(m); });
  return server;
}

/** Временный просмотрщик (до этапа веб-редактора): план обновляется по WebSocket. */
const VIEWER = `<!doctype html><meta charset="utf-8"><title>remont-planner-ai</title>
<style>body{margin:0;font:14px Arial}header{padding:8px;background:#222;color:#fff;display:flex;gap:8px;align-items:center}img{max-width:100%}</style>
<header><b>remont-planner-ai</b><select id="v"></select><label><input type="checkbox" id="g" checked> сетка</label><span id="s"></span></header>
<div id="p"></div>
<script>
const views=['existing','demolition','rough','electric','finish','furniture'];
const sel=document.getElementById('v');views.forEach(v=>sel.add(new Option(v,v)));sel.value='electric';
const load=()=>fetch('/api/plan.svg?view='+sel.value+(g.checked?'&grid':'')).then(r=>r.text()).then(t=>p.innerHTML=t);
sel.onchange=g.onchange=load;load();
const ws=new WebSocket('ws://'+location.host+'/ws');ws.onmessage=e=>{s.textContent=JSON.parse(e.data).label;load()};
</script>`;
