// `npm run e2e:live`: the Playwright suite against the LIVE site
// (https://gauntlet-home.vercel.app, or BRIDGE_SITE if set).
// Every page and file it loads counts against the shared Vercel request
// budget (CLAUDE.md, "Testing policy"): run it only when the owner asks.
// Extra arguments go to Playwright: `npm run e2e:live -- speed`.
import { spawnSync } from "node:child_process";

const result = spawnSync("npx", ["playwright", "test", ...process.argv.slice(2)], {
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, E2E_LIVE: "1" },
});
process.exit(result.status ?? 1);
