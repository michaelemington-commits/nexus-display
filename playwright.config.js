import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "test",
  timeout: 40000,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:4173", viewport: { width: 1200, height: 1152 } },
  webServer: {
    command: "python3 -m http.server 4173 --bind 127.0.0.1",
    port: 4173,
    reuseExistingServer: false
  }
});
