import { defineConfig } from "@playwright/test";

/**
 * End-to-end checks of Linkkit (and Boardkit next to it, for the bridge
 * tests). Kept apart from vitest: these drive the real app in a real
 * browser, so they are slow.
 *
 * Each run gets a fresh, empty browser profile, so the owner's own maps and
 * boards (in their everyday browser) are never in reach. Edge is used
 * because it ships with Windows: no browser download needed.
 *
 * Local by default. The live site's Vercel requests are a shared budget
 * (CLAUDE.md, "Testing policy"), so `npm run e2e` only runs against a site
 * on this computer, and fails with a message when none is given:
 *
 *   BRIDGE_SITE=http://localhost:5181 npm run e2e -- speed   # bash
 *   $env:BRIDGE_SITE="http://localhost:5181"; npm run e2e    # PowerShell
 *
 * Linkkit-only tests run against the dev server (port 5181). The bridge and
 * boardname tests need Boardkit on the same site: run them against
 * gauntlet's local copy (`node scripts/local-e2e.mjs` in gauntlet).
 *
 * The live site only with the separate command, and only when the owner
 * asks for it:
 *
 *   npm run e2e:live            # https://gauntlet-home.vercel.app
 */

const LIVE_SITE = "https://gauntlet-home.vercel.app";
const live = process.env.E2E_LIVE === "1";
const site = process.env.BRIDGE_SITE ?? (live ? LIVE_SITE : undefined);

function isLocal(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host.endsWith(".localhost")
  );
}

if (!live) {
  const problem = !site
    ? "npm run e2e runs only against a site on this computer, and none was given."
    : !isLocal(site)
      ? `BRIDGE_SITE=${site} is not on this computer; npm run e2e is local only.`
      : undefined;
  if (problem) {
    // A plain message and exit, not a throw: a stack trace would bury it.
    console.error(
      [
        problem,
        "Start a local site (the dev server is http://localhost:5181) and set BRIDGE_SITE to it:",
        '  PowerShell: $env:BRIDGE_SITE="http://localhost:5181"; npm run e2e',
        "  bash:       BRIDGE_SITE=http://localhost:5181 npm run e2e",
        "The live site needs `npm run e2e:live`, only when the owner asks for it.",
      ].join("\n"),
    );
    process.exit(1);
  }
}

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  timeout: 5 * 60_000,
  expect: { timeout: 5_000 },
  reporter: "list",
  use: {
    baseURL: site,
    channel: "msedge",
    // Never a visible window, unless asked for (HEADED=1 or --headed).
    headless: !process.env.HEADED,
    viewport: { width: 1400, height: 900 },
  },
});
