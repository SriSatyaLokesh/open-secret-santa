import { configDefaults, defineConfig } from "vitest/config";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: { GOOGLE_CLIENT_ID: "test-client-id", GOOGLE_CLIENT_SECRET: "test-secret", TEST_MIGRATIONS: await readD1Migrations("migrations") },
      },
    }),
  ],
  test: { setupFiles: ["test/setup.ts"], exclude: [...configDefaults.exclude, ".claude/**"] },
});
