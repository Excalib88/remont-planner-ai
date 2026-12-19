import { defineConfig } from "vite";
export default defineConfig({
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:3333", "/mcp": "http://127.0.0.1:3333", "/ws": { target: "ws://127.0.0.1:3333", ws: true } } },
  build: { outDir: "dist" },
});
