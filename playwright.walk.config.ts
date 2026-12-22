import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  workers: 1,
  outputDir: "test-results/walk",
  use: { ...base.use, trace: "off", video: "on", launchOptions: { slowMo: 600 } },
});
