import { expect, test, type Page } from "@playwright/test";

import { fillBracket, type FilledBracket } from "../src/domain/filledBracket";
import { createMapId } from "../src/domain/ids";
import { serializeMap } from "../src/domain/persistence";
import { footballCup, nbaPlayoffs } from "../src/domain/testBrackets";
import { placeBracket } from "../src/features/map/placeBracket";
import { READY } from "./helpers";

/**
 * Filled-in brackets (LK-3): the NBA playoffs with their play-in, played to
 * a champion, a 7 v 8 result changed, undone and reloaded; and a football
 * cup whose best teams wait in the last 16. The gauntlet makes these
 * (`createFilledWhiteboardBracket`); here the same map is put into the
 * storage of a fresh, empty browser profile, and deleted at the end.
 *
 *   BRIDGE_SITE=http://localhost:5181 npm run e2e -- filledBracket
 */

const rows = (page: Page) => page.locator("[data-player-row]");
/** A team's row (not one waiting for the "Loser of" a match). */
const row = (page: Page, team: string) => page.getByRole("button", { name: new RegExp(`^${team}(,|$)`) });
const match = (page: Page, a: string, b: string) => page.locator("[data-box-id]").filter({ has: row(page, a) }).filter({ has: row(page, b) });
const championName = (page: Page) => page.getByText("Champion", { exact: true }).locator("xpath=..").innerText();
const stored = (page: Page, id: string) => page.evaluate((id) => localStorage.getItem(`linkkit:map:${id}`)!, id);
const places = (text: string) =>
  Object.values((JSON.parse(text) as { map: { nodes: Record<string, { id: string; x: number; y: number }> } }).map.nodes).map((n) => [n.id, n.x, n.y]);

/** Puts `filled` in the browser's storage and opens it. */
async function open(page: Page, filled: FilledBracket): Promise<string> {
  const made = fillBracket(createMapId(), { width: 800, height: 600 }, filled);
  if ("refused" in made) throw new Error(made.refused);
  const map = placeBracket(made.map);
  await page.goto("/linkkit/");
  await expect(page.locator("[data-ready]")).toBeVisible(READY);
  await page.evaluate(
    ({ id, name, record }) => {
      localStorage.setItem(`linkkit:map:${id}`, record);
      const registry = JSON.parse(localStorage.getItem("linkkit:registry") ?? "null") as { maps: unknown[] } | null;
      localStorage.setItem("linkkit:registry", JSON.stringify({ version: 1, ...registry, maps: [...(registry?.maps ?? []), { id, name }] }));
      localStorage.setItem("linkkit:active", id);
    },
    { id: map.id, name: map.name, record: JSON.stringify(serializeMap(map)) },
  );
  await page.reload();
  await expect(page.locator("[data-ready]")).toBeVisible(READY);
  await expect(rows(page)).toHaveCount(Object.keys(map.nodes).length * 2);
  return map.id;
}

/** Clicks `winner` in their match against `loser`. */
const pick = (page: Page, winner: string, loser: string) => match(page, winner, loser).getByRole("button", { name: new RegExp(`^${winner}(,|$)`) }).click();

async function remove(page: Page) {
  await page.getByRole("button", { name: /Switch map/ }).click();
  await page.getByRole("menuitem", { name: "This map" }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(rows(page)).toHaveCount(0);
}

test("the NBA playoffs: play to a champion, change the 7 v 8 result, undo, reload", async ({ page }) => {
  const id = await open(page, nbaPlayoffs());
  const before = places(await stored(page, id));
  for (const heading of ["Play-in", "Last spot", "Round 1", "Conference semifinals", "Conference finals", "Finals"]) {
    await expect(page.getByText(heading, { exact: true })).toBeVisible();
  }
  // The last game says whose loser it waits for, and its line is dashed.
  await expect(page.getByText("Loser of Warriors v Grizzlies")).toBeVisible();
  await expect(page.locator("path[data-loser]")).toHaveCount(2);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/nba-start.png` });

  // The play-in: 7 v 8, 9 v 10, then the loser against the winner.
  await pick(page, "Warriors", "Grizzlies");
  await expect(match(page, "Rockets", "Warriors")).toHaveCount(1);
  await pick(page, "Kings", "Mavericks");
  await pick(page, "Grizzlies", "Kings");
  await expect(match(page, "Thunder", "Grizzlies")).toHaveCount(1);
  await pick(page, "Heat", "Hawks");
  await pick(page, "Bulls", "Raptors");
  await pick(page, "Hawks", "Bulls");
  // A pick moves no match: the bracket was stored where the page puts it.
  await page.waitForTimeout(1_500);
  expect(places(await stored(page, id))).toEqual(before);

  // The better seed is at home.
  await expect(match(page, "Thunder", "Grizzlies").locator("[data-winner], div").filter({ hasText: /^Thunder\s*HOME$/ }).first()).toBeVisible();

  const rest: [string, string][] = [
    ["Thunder", "Grizzlies"], ["Nuggets", "Clippers"], ["Lakers", "Wolves"], ["Rockets", "Warriors"],
    ["Celtics", "Hawks"], ["Bucks", "Pacers"], ["Cavaliers", "Magic"], ["Knicks", "Heat"],
    ["Thunder", "Nuggets"], ["Rockets", "Lakers"], ["Celtics", "Bucks"], ["Knicks", "Cavaliers"],
    ["Thunder", "Rockets"], ["Celtics", "Knicks"], ["Thunder", "Celtics"],
  ];
  for (const [winner, loser] of rest) await pick(page, winner, loser);
  await expect.poll(() => championName(page)).toContain("Thunder");
  const played = await rows(page).allInnerTexts();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/nba-played.png` });

  // Resting on seed 8 in round 1 lights the way it took: both play-in games.
  await match(page, "Thunder", "Grizzlies").getByRole("button", { name: /^Grizzlies/ }).hover();
  await expect(page.locator("path[data-loser][data-highlight=teal]")).toHaveCount(1);
  await expect(page.locator("[data-box-id][data-highlight=teal]")).toHaveCount(3);

  // The Grizzlies win 7 v 8 after all: what stood on it goes, the East stays.
  await pick(page, "Grizzlies", "Warriors");
  await expect(page.getByRole("status")).toContainText("Cleared 7 later results");
  await expect(match(page, "Rockets", "Grizzlies")).toHaveCount(1);
  await expect(match(page, "Warriors", "Kings")).toHaveCount(1);
  await expect(match(page, "Celtics", "Knicks")).toHaveCount(1);
  await expect.poll(() => championName(page)).toContain("—");

  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => championName(page)).toContain("Thunder");
  expect(await rows(page).allInnerTexts()).toEqual(played);

  await page.waitForTimeout(1_500); // the save is debounced
  await page.reload();
  await expect(rows(page)).toHaveCount(played.length);
  expect(await rows(page).allInnerTexts()).toEqual(played);
  await expect.poll(() => championName(page)).toContain("Thunder");
  await remove(page);
});

test("undo still works after rounds were hidden and shown again", async ({ page }) => {
  await open(page, nbaPlayoffs());
  await pick(page, "Warriors", "Grizzlies");
  await page.getByRole("button", { name: "Rounds shown" }).click();
  await page.getByRole("menuitemradio", { name: "Round 1", exact: true }).click();
  await expect(rows(page)).toHaveCount(30);
  await page.waitForTimeout(500); // laid out again without them
  await page.keyboard.press("Control+Z");
  await expect(match(page, "Rockets", "Warriors")).toHaveCount(0);
  await remove(page);
});

test("a football cup: the best teams wait in the last 16, a tie's score shows on hover", async ({ page }) => {
  await open(page, footballCup());
  for (const heading of ["Play-offs", "Round of 16", "Quarterfinals", "Semifinals", "Final"]) {
    await expect(page.getByText(heading, { exact: true })).toBeVisible();
  }
  await expect(match(page, "Team 9", "Team 10")).toHaveAttribute("title", "Team 10 won 4-3 over two games");
  await expect(match(page, "Team 9", "Team 10").getByRole("button").first()).toHaveAttribute("title", /^Team 10 won 4-3 over two games\n/);
  await expect(page.getByText("HOME", { exact: true })).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/cup.png` });
  await pick(page, "Team 10", "Team 1");
  await expect(page.getByText("Team 10", { exact: true })).toHaveCount(3);
  await remove(page);
});
