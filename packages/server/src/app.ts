import { createServer, type IncomingMessage, type Server } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WebSocketServer } from "ws";
import { renderPlanSvg, type Store } from "@rpai/core";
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
