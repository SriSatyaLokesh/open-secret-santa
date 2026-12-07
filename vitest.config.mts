import { defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        // the pool's bundled workerd is older than the deploy compat date
        compatibilityDate: "2026-08-15",
        bindings: { TEST_MIGRATIONS: await readD1Migrations("migrations") },
      },
    }),
  ],
  test: { setupFiles: ["test/setup.ts"] },
});
