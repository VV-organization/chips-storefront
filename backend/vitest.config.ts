import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.spec.ts", "src/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "src/**/*.integration.spec.ts"],
    setupFiles: ["src/test-support/isolated-environment.ts"],
    globals: false,
    restoreMocks: true,
  },
});
