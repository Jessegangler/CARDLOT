import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The FastAPI backend runs on :8000 in development; /api calls are proxied to it.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://localhost:8000" },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
});
