import fs from "node:fs";
import path from "node:path";
import { chromium, defineConfig, devices } from "@playwright/test";

const PORT = process.env.PORT ?? "3000";
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${PORT}`;

function resolveChromiumExecutable(): string | undefined {
  const defaultExec = chromium.executablePath();
  if (fs.existsSync(defaultExec)) {
    return undefined;
  }

  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) {
    const msPlaywrightDir = path.join(localAppData, "ms-playwright");
    if (fs.existsSync(msPlaywrightDir)) {
      const candidates = fs
        .readdirSync(msPlaywrightDir)
        .filter(
          (name) => name.startsWith("chromium_headless_shell-") || name.startsWith("chromium-")
        )
        .sort()
        .reverse();

      for (const dir of candidates) {
        const headlessExe = path.join(
          msPlaywrightDir,
          dir,
          "chrome-headless-shell-win64",
          "chrome-headless-shell.exe"
        );
        if (fs.existsSync(headlessExe)) return headlessExe;

        const chromeExe = path.join(msPlaywrightDir, dir, "chrome-win64", "chrome.exe");
        if (fs.existsSync(chromeExe)) return chromeExe;
      }
    }
  }

  const systemChrome = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
  if (fs.existsSync(systemChrome)) {
    return systemChrome;
  }

  return undefined;
}

const fallbackExecutablePath = resolveChromiumExecutable();

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(fallbackExecutablePath
          ? { launchOptions: { executablePath: fallbackExecutablePath } }
          : {}),
      },
    },
  ],
  webServer: {
    command: `pnpm exec next start -H 127.0.0.1 -p ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
  },
});
