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
  // Privacy sweeps make many D1 calls; the 5s default flakes on a busy machine.
  test: { testTimeout: 20_000, setupFiles: ["test/setup.ts"], exclude: [...configDefaults.exclude, ".claude/**"] },
});
