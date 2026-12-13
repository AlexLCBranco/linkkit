import { expect, test, type Page } from "@playwright/test";

import { READY } from "./helpers";

/**
 * LK-2: the app writes its own name "LinkKit", and every other kit app the
 * same way ("BoardKit", "TreeKit"): the K of "kit" is a capital. Before
 * 0.0.120 the tab and the texts said "Linkkit" and "Boardkit".
 *
 * Checks the tab title, the page's visible text and its tooltips/labels,
 * with the map menu and its "+ New" submenu open (beside BoardKit, on the
 * gauntlet, they name it).
 * Fresh browser profile, nothing created.
 *
 *   BRIDGE_SITE=http://localhost:5181 npm run e2e -- appname
 */

const LOWER_K = /\b[A-Z][a-z]+kit\b/g;

/** Every "Xkit" spelling in the visible text, tooltips and labels. */
const lowerKNames = (page: Page) =>
  page.evaluate((src) => {
    const re = new RegExp(src, "g");
    const texts = [document.title, document.body.innerText];
    for (const el of document.querySelectorAll("[title], [aria-label], [placeholder]")) {
      for (const a of ["title", "aria-label", "placeholder"]) texts.push(el.getAttribute(a) ?? "");
    }
    return texts.join("\n").match(re) ?? [];
  }, LOWER_K.source);

test("the tab and the page write LinkKit and BoardKit with a capital K", async ({ page }) => {
  await page.goto("/linkkit/");
  await expect(page.locator("[data-ready]")).toBeVisible(READY);
  await expect(page).toHaveTitle("LinkKit");
  expect(await lowerKNames(page)).toEqual([]);

  await page.getByRole("button", { name: /^Switch map/ }).click();
  await page.getByRole("menuitem", { name: /^\+ New/ }).click();
  await expect(page.getByRole("menuitem", { name: /^Decision tree/ })).toBeVisible();
  expect(await lowerKNames(page)).toEqual([]);
});
