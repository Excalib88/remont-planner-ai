import { createServer, type IncomingMessage, type Server } from "node:http";
import { drawingPackageHtml, toDxf, checkProject, panelCalc, panelSvg, cableJournalCsv, panelFrontSvg, waterSchemeSvg, type Role } from "@rpai/core";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WebSocketServer } from "ws";
import { renderPlanSvg, type Op, type Store } from "@rpai/core";
import { createMcpServer } from "./mcp.js";

const body = (req: IncomingMessage) => new Promise<string>((res) => { let s = ""; req.on("data", (c) => (s += c)); req.on("end", () => res(s)); });

/** HTTP: /mcp (MCP), /api/project, /api/plan.svg?view=, WebSocket /ws (рассылка проекта при каждой правке). */
export function createApp(store: Store): Server {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (url.pathname === "/mcp") {
        const mcp = createMcpServer(store);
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
      if (url.pathname === "/api/plan.dxf") { res.setHeader("content-type", "application/dxf"); res.setHeader("content-disposition", 'attachment; filename="plan.dxf"'); res.end(toDxf(store.project)); return; }
      if (url.pathname === "/api/norms") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(checkProject(store.project))); return; }
      if (url.pathname === "/api/panel-front.svg") { res.setHeader("content-type", "image/svg+xml"); res.end(panelFrontSvg(panelCalc(store.project))); return; }
      if (url.pathname === "/api/water-scheme.svg") { res.setHeader("content-type", "image/svg+xml"); res.end(waterSchemeSvg(store.project)); return; }
      if (url.pathname === "/api/panel.svg") { res.setHeader("content-type", "image/svg+xml"); res.end(panelSvg(panelCalc(store.project))); return; }
      if (url.pathname === "/api/cables.csv") { res.setHeader("content-type", "text/csv; charset=utf-8"); res.end("\ufeff" + cableJournalCsv(store.project, panelCalc(store.project))); return; }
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
