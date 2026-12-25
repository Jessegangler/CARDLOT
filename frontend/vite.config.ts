import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The FastAPI backend runs on :8000 in development; /api calls are proxied to it. The practice copy runs next to the
// real one, so scripts/start-practice-copy.bat gives it another port, and with it a Vite cache of its own. The browser's own Host header
// is kept (changeOrigin: false) because automatic sign-in (CARDLOT_SIGN_IN=off) uses it to tell this computer's
// browser from one on another device (backend/cardlot/deps.py).
const apiPort = process.env.CARDLOT_API_PORT ?? "8000";

export default defineConfig({
  plugins: [react()],
  cacheDir: `node_modules/.vite-${apiPort}`,
  server: {
    port: 5173,
    proxy: { "/api": { target: `http://localhost:${apiPort}`, changeOrigin: false } },
    // Some tests read the backend's own lists. Only tests: the data folder, with the books, is out there too.
    fs: { allow: process.env.VITEST ? [".", "../backend/cardlot", "../backend/tests"] : ["."] },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
});
