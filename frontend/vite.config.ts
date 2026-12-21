import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The FastAPI backend runs on :8000 in development; /api calls are proxied to it. The browser's own Host header
// is kept (changeOrigin: false) because automatic sign-in (CARDLOT_SIGN_IN=off) uses it to tell this computer's
// browser from one on another device (backend/cardlot/routes/auth.py).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:8000", changeOrigin: false } },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
});
