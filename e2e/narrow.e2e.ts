import { appendFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { createBracket, pasteNames, pickWinner, matchGrid, firstRoundSlots } from "../src/domain/bracket";
import { mapFromBoard } from "../src/domain/bridge";
import { exampleTree } from "../src/domain/example";
import { fillBracket } from "../src/domain/filledBracket";
import { asMapId, createMapId } from "../src/domain/ids";
import { layoutMap } from "../src/domain/layout";
import { moveNodes, renameMap, setHideCut, setNodeNotes, setNodesStatus, setPage } from "../src/domain/map";
import { CENTERED, placeOnPage } from "../src/domain/page";
import { serializeStored } from "../src/domain/persistence";
import { BUILT_IN_TEMPLATES, builtInMap, serializeTemplates, templateOf } from "../src/domain/templates";
import { nbaPlayoffs } from "../src/domain/testBrackets";
import { build } from "../src/domain/testMaps";
import { trashBoxes } from "../src/domain/trash";
import { createTree } from "../src/domain/tree";
import type { LinkMap, NodeId } from "../src/domain/types";
import { layoutOptions, PAGE_MARGIN } from "../src/features/map/layoutConfig";
import { placeBracket } from "../src/features/map/placeBracket";
import { misfits } from "./fit";
import { READY } from "./helpers";

/**
 * LK-4: LinkKit at every window the owner uses (docs/NARROW.md): his
 * 1280 x 1024 monitor, half of it, half of the big screen, two between, and
 * the big window. Nothing sideways, nothing over anything, every control in
 * reach (`e2e/fit.ts`). The window is made smaller and bigger under one open
 * page, as the owner does. The one public page ("LinkKit moved", on the old
 * address) is walked from a phone to a very wide screen.
 *
 * Throwaway maps in a fresh browser profile. Pictures of every scene:
 * NARROW_LOOK=<folder>.
 *
 *   BRIDGE_SITE=http://localhost:5181 npm run e2e -- narrow
 */
test.use({ actionTimeout: 5_000 });

const SIZES: [number, number][] = [[1900, 870], [1536, 890], [1366, 890], [1280, 890], [1280, 650], [960, 870], [960, 650], [640, 870], [640, 650]];
const PUBLIC_WIDTHS = [360, 390, 430, 600, 768, 1024, 1280, 1366, 1536, 1920, 2560];
const PUBLIC_SIZES = PUBLIC_WIDTHS.flatMap((w): [number, number][] => [[w, 640], [w, 870]]);
const LOOK = process.env.NARROW_LOOK;
const PAGE = { width: 1200, height: 700 };
const LONG = "Everything the move to the new flat in Lisbon depends on";

/** One scene at every size: `open` shows it, `close` takes it away. */
async function everySize(page: Page, name: string, open?: () => Promise<unknown>, close: () => Promise<unknown> = () => escape(page), sizes = SIZES) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(width / 2, height - 4);
    await page.waitForTimeout(60);
    const at = `${name} at ${width} x ${height}`;
    try {
      await open?.();
    } catch (e) {
      expect.soft(String(e).slice(0, 400), `${at} opens`).toBe("");
      if (LOOK) appendFileSync(`${LOOK}/troubles.txt`, `${at} | DID NOT OPEN ${String(e).slice(0, 200)}\n`);
    }
    // Opened all the way: a menu or dialog grows into its place.
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
    await expect.configure({ soft: true }).poll(() => misfits(page), { message: at, timeout: LOOK ? 1_000 : 4_000 }).toEqual([]);
    if (LOOK) {
      appendFileSync(`${LOOK}/troubles.txt`, (await misfits(page)).map((t) => `${name} | ${width}x${height} | ${t}\n`).join(""));
      await page.screenshot({ path: `${LOOK}/${name} ${width}x${height}.png` });
    }
    if (open) await close();
  }
}

/** Closes whatever is open: menus close one level per Escape. */
async function escape(page: Page) {
  const open = page.locator('[role="menu"], [role="dialog"], [role="alertdialog"]');
  for (let i = 0; i < 5 && (await open.count()); i++) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(120);
  }
  await expect(open).toHaveCount(0);
}

/** Where Tidy up would put the boxes, near enough. */
function placed(map: LinkMap): LinkMap {
  const sizes = new Map((Object.keys(map.nodes) as NodeId[]).map((id) => [id, { width: 150, height: 40 }]));
  const layout = layoutMap(map, sizes, layoutOptions(map.arrowLength, map.direction, new Map(), map.kind));
  const { positions, page } = placeOnPage(layout, PAGE, PAGE_MARGIN, CENTERED);
  return setPage(moveNodes(map, positions), page);
}
const idOf = (map: LinkMap, name: string) => Object.values(map.nodes).find((n) => n.name === name)!.id;

/** Puts `maps` in the browser's storage; the first one opens. */
async function start(page: Page, maps: readonly LinkMap[], extra: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1900, height: 870 });
  await page.goto("/linkkit/");
  await expect(page.locator("[data-ready]")).toBeVisible(READY);
  const entries: Record<string, string> = Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, JSON.stringify(v)]));
  for (const map of maps) entries[`linkkit:map:${map.id}`] = JSON.stringify(serializeStored(map, 1));
  entries["linkkit:registry"] = JSON.stringify({ version: 1, maps: maps.map((m) => ({ id: m.id, name: m.name })) });
  entries["linkkit:active"] = maps[0]!.id;
  await page.evaluate((entries) => {
    localStorage.clear();
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, entries);
  await page.reload();
  await expect(page.locator("[data-ready]")).toBeVisible(READY);
}

const header = (page: Page, name: string | RegExp) => page.locator("header").getByRole("button", { name }).first();
/** Opens the map menu, then each submenu of `path`. */
async function menu(page: Page, ...path: string[]) {
  await header(page, /^Switch map/).click();
  for (const item of path) await page.getByRole("menuitem", { name: new RegExp(`^${item.replace(/[+()]/g, "\\$&")}`) }).click();
}
const boxNamed = (page: Page, name: string) => page.locator("main [data-box-id]").filter({ hasText: name }).first();
const tips = async (page: Page, open: boolean) => {
  const button = page.getByRole("button", { name: "Tips" });
  if ((await button.getAttribute("aria-expanded")) !== String(open)) await button.click();
};

const freeMap = () => {
  const names = ["Sign the lease", "Find a flat", "Save the deposit", "Sell the car", "Get a visa", "Book the movers", "Pack the kitchen", "Change the address", "Cancel the gym", "Open a bank account"];
  const arrows = names.slice(1).map((n, i): [string, string] => [names[Math.floor(i / 3)]!, n]);
  const map = renameMap(placed(build(names, arrows)), LONG);
  return trashBoxes(setNodeNotes({ ...map, id: createMapId() }, idOf(map, "Get a visa"), "Ask the consulate.\nBring two photos."), [idOf(map, "Cancel the gym")], Date.now() - 86_400_000);
};
const tree = () => {
  const map = placed(exampleTree(PAGE));
  const last = Object.keys(map.nodes).at(-1) as NodeId;
  return renameMap(setHideCut(setNodesStatus(map, [last], "cut"), false), LONG);
};
const fromTemplate = (kind: LinkMap["kind"]) => placed(builtInMap(BUILT_IN_TEMPLATES.filter((t) => t.kind === kind).at(-1)!, PAGE));

test("LK-4: a free map, its menus, panels and windows fit every window", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  const more = Array.from({ length: 24 }, (_, i) => renameMap({ ...placed(exampleTree(PAGE)), id: createMapId() }, i === 3 ? `${LONG}, and what comes after it` : `Plan ${i + 1}`));
  const saved = Array.from({ length: 14 }, (_, i) => templateOf(more[i]!, `t${i}`, 1, `My template ${i + 1}`));
  await start(page, [freeMap(), ...more], { "linkkit:templates": serializeTemplates(saved) });

  await everySize(page, "free map");
  await tips(page, true);
  await everySize(page, "free map, tips open");
  await tips(page, false);
  await everySize(page, "one box picked", () => boxNamed(page, "Get a visa").click(), () => page.keyboard.press("Escape"));
  await everySize(page, "several boxes picked", async () => {
    await boxNamed(page, "Get a visa").click();
    await page.keyboard.press("Control+a");
    await expect(page.getByRole("toolbar", { name: "Selected boxes" })).toBeVisible();
  }, () => page.keyboard.press("Escape"));
  await everySize(page, "colours of several boxes", async () => {
    await boxNamed(page, "Get a visa").click();
    await page.keyboard.press("Control+a");
    await page.getByRole("toolbar", { name: "Selected boxes" }).getByRole("button", { name: "Colour", exact: true }).click();
    await expect(page.getByRole("menu")).toBeVisible();
  }, async () => {
    await escape(page);
    await page.keyboard.press("Escape");
  });

  await everySize(page, "map menu", () => menu(page));
  await everySize(page, "map menu, All maps", () => menu(page, "All maps"));
  await everySize(page, "map menu, New", () => menu(page, "+ New"));
  await everySize(page, "map menu, New, Bracket", () => menu(page, "+ New", "Bracket"));
  await everySize(page, "map menu, New, what is it", async () => {
    await menu(page, "+ New");
    await page.getByRole("menuitem", { name: /^Flowchart/ }).getByLabel("What is this?").hover();
    await page.waitForTimeout(400);
  });
  await everySize(page, "map menu, This map", () => menu(page, "This map"));
  await everySize(page, "map menu, Backup", () => menu(page, "Backup"));
  await everySize(page, "Arrows", () => header(page, /^Arrows/).click());
  await everySize(page, "Align", () => header(page, /^Align/).click());
  await everySize(page, "Export", () => header(page, /^Export/).click());
  await everySize(page, "Import Mermaid", async () => {
    await header(page, /^Export/).click();
    await page.getByRole("menuitem", { name: /^Import Mermaid/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
  await everySize(page, "Keyboard shortcuts", () => header(page, "Keyboard shortcuts").click());
  await everySize(page, "Recently deleted", () => header(page, "Recently deleted").click());
  await everySize(page, "Empty the trash", async () => {
    await header(page, "Recently deleted").click();
    await page.getByRole("button", { name: "Empty trash" }).click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
  });
  await everySize(page, "templates", async () => {
    await menu(page, "+ New", "From a template");
    await expect(page.getByRole("dialog")).toBeVisible();
  });
  await everySize(page, "Save as a template", async () => {
    await menu(page, "This map", "Save as a template");
    await expect(page.getByRole("dialog")).toBeVisible();
  });
  await everySize(page, "a box's menu", () => boxNamed(page, "Get a visa").click({ button: "right" }));
  await everySize(page, "a box's link", async () => {
    await boxNamed(page, "Get a visa").click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Add link/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
  await everySize(page, "Notes", async () => {
    await boxNamed(page, "Get a visa").click();
    await page.keyboard.press("n");
    await expect(page.getByRole("textbox", { name: "Notes" })).toBeVisible();
  });
});

test("LK-4: trees, flowcharts and brackets fit every window", async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await start(page, [tree()]);
  await everySize(page, "tree");
  await tips(page, true);
  await everySize(page, "tree, tips open");
  await tips(page, false);
  await everySize(page, "tree, a box picked", () => page.locator("main [data-box-id]").first().click(), () => page.keyboard.press("Escape"));
  await everySize(page, "tree, a box's menu", () => page.locator("main [data-box-id]").nth(1).click({ button: "right" }));
  await everySize(page, "tree, delete a branch", async () => {
    await page.locator("main [data-box-id]").nth(1).click();
    await page.keyboard.press("Delete");
    await expect(page.getByRole("alertdialog")).toBeVisible();
  }, async () => {
    await page.getByRole("button", { name: "Cancel" }).click();
    await page.keyboard.press("Escape");
  });

  const board = {
    lists: { rent: { id: "rent", title: "Rent" }, buy: { id: "buy", title: "Buy" } },
    cards: { a: { id: "a", title: "Near the office" }, b: { id: "b", title: "Ask the bank" } },
    listOrder: ["rent", "buy"],
    cardOrder: { rent: ["a"], buy: ["b"] },
    trash: [],
    trashedLists: [],
  };
  const linked = placed(mapFromBoard(createTree(createMapId(), LONG, PAGE).map, "move", LONG, board).map);
  const others = Array.from({ length: 12 }, (_, i) => `b${i}`);
  await start(page, [linked, tree()], {
    "boardkit:registry": { version: 1, boards: [{ id: "move", name: LONG }, ...others.map((id) => ({ id, name: `Board ${id}` }))], activeBoardId: "move" },
    ...Object.fromEntries(["move", ...others].map((id) => [`boardkit:board:${id}`, { version: 2, rev: 1, board }])),
  });
  await expect(page.locator("header").getByText("Open in BoardKit")).toBeVisible();
  await everySize(page, "map shared with BoardKit");
  await tips(page, true);
  await everySize(page, "map shared with BoardKit, tips open");
  await tips(page, false);
  await everySize(page, "pick a BoardKit board", async () => {
    await menu(page, "+ New", "From a BoardKit board");
    await expect(page.getByRole("alertdialog").or(page.getByRole("dialog"))).toBeVisible();
  });
  await everySize(page, "unlink from BoardKit", async () => {
    await menu(page, "This map", "Unlink from BoardKit");
    await expect(page.getByRole("alertdialog").or(page.getByRole("dialog"))).toBeVisible();
  });

  await start(page, [renameMap(fromTemplate("steps"), LONG)]);
  await everySize(page, "flowchart");

  let bracket = createBracket(createMapId(), LONG, PAGE, 16).map;
  const names = ["Alcaraz", "Sinner", "Djokovic", "Zverev", "Medvedev", "Fritz", "Ruud", "Rune", "Shelton", "Draper", "Musetti", "Paul", "De Minaur", "Tsitsipas", "Khachanov", "Fonseca"];
  bracket = pasteNames(bracket, firstRoundSlots(bracket)[0]!.player, names.join("\n")).map;
  for (let round = 0; round < 3; round++) for (const id of matchGrid(bracket)[round]!) bracket = pickWinner(bracket, id, 0)!.map;
  await start(page, [placeBracket(bracket)]);
  await everySize(page, "bracket");
  await everySize(page, "bracket, Rounds", () => header(page, "Rounds shown").click());
  await everySize(page, "bracket, a short message", async () => {
    await page.locator("main [data-player-row]").nth(1).click();
    await expect(page.getByRole("button", { name: "Undo" }).last()).toBeVisible();
  }, () => page.keyboard.press("Control+z"));
  await everySize(page, "bracket, several picked", async () => {
    await page.keyboard.press("Control+a");
    await expect(page.getByRole("toolbar", { name: "Selected boxes" })).toBeVisible();
  }, () => page.keyboard.press("Escape"));

  const nba = fillBracket(createMapId(), { width: 800, height: 600 }, nbaPlayoffs());
  if ("refused" in nba) throw new Error(nba.refused);
  await start(page, [placeBracket(nba.map)]);
  await tips(page, true);
  await everySize(page, "the NBA playoffs");
});

test("LK-4: every warning fits every window", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const map = tree();
  const lost = { id: asMapId("gone"), name: LONG };
  await start(page, [map]);
  // A map that can't be found, and one that was damaged and repaired.
  const withLost = async () => {
    await page.evaluate(
      ({ id, lost, name }) => {
        localStorage.setItem("linkkit:registry", JSON.stringify({ version: 1, maps: [{ id, name }, lost] }));
      },
      { id: map.id, lost, name: map.name },
    );
    await page.reload();
    await expect(page.getByText("A map couldn't be found")).toBeVisible(READY);
  };
  await withLost();
  await everySize(page, "a map is missing");
  await page.getByRole("button", { name: "Dismiss" }).click();

  await page.evaluate((id) => {
    const stored = JSON.parse(localStorage.getItem(`linkkit:map:${id}`)!);
    stored.map.name = 42;
    localStorage.setItem(`linkkit:map:${id}`, JSON.stringify(stored));
  }, map.id);
  await page.reload();
  await expect(page.getByTestId("backup-hold")).toBeVisible(READY);
  await everySize(page, "a damaged map");

  // Storage is full: every save fails from here on.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
  });
  await page.locator("main [data-box-id]").nth(1).click();
  await page.keyboard.press("1");
  await expect(page.getByText("Changes aren't being saved")).toBeVisible();
  await page.keyboard.press("Escape");
  await everySize(page, "saving fails, and a damaged map");
});

/** The old address, answered by the local site: the page there is public. */
const OLD_ADDRESS = "http://linkkit-lake.vercel.app";

test("LK-4: the public \"LinkKit moved\" page fits every screen, from a phone up", async ({ page, baseURL }) => {
  await page.route(`${OLD_ADDRESS}/**`, async (route) => {
    const url = new URL(route.request().url());
    const answer = await route.fetch({ url: new URL(url.pathname + url.search, baseURL).href });
    await route.fulfill({ response: answer });
  });
  await page.goto(`${OLD_ADDRESS}/linkkit/`);
  await expect(page.getByRole("heading", { name: "LinkKit moved" })).toBeVisible(READY);
  await everySize(page, "moved", undefined, undefined, PUBLIC_SIZES);
  // On a phone both buttons are big enough for a finger.
  await page.setViewportSize({ width: 360, height: 640 });
  for (const control of [page.getByRole("link"), page.getByRole("button")]) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  }
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export everything saved here" }).click();
  await download;
  await expect(page.getByRole("status")).toBeVisible();
  await everySize(page, "moved, after the download", undefined, undefined, PUBLIC_SIZES);
});
