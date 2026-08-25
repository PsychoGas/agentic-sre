import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    hookTimeout: 30_000,
    testTimeout: 60_000,
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
  },
  server: {
    deps: {
      // vitest's builtin list predates node:sqlite
      external: [/^node:/],
    },
  },
});
