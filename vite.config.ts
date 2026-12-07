import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  build: { outDir: "../dist", emptyOutDir: true },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./web", import.meta.url)) } },
  // Trailing slashes matter: "/api" would also proxy the module /api.ts.
  server: { proxy: { "/api/": "http://localhost:8787", "/auth/": "http://localhost:8787" } },
});
