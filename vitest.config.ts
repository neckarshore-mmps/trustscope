import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // next-auth imports "next/server" without an extension; Node cannot resolve that, Vite can.
    server: { deps: { inline: ["next-auth"] } },
    include: [
      "lib/**/*.test.ts",
      "app/**/*.test.ts",
      "config/**/*.test.ts",
      "scripts/**/*.test.ts",
    ],
  },
});
