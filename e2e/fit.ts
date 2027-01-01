import type { Page } from "@playwright/test";

/**
 * LK-4: what does not fit in the window, read from the boxes on screen.
 * Each trouble is one line; none = all fits. (The gauntlet's `e2e/fit.ts`,
 * GT-166, for LinkKit's page.)
 *
 * Everything round the map counts: header, tips line, warnings, the things
 * floating over the map, menus and dialogs. What lies on the map itself does
 * not: a map bigger than the window scrolls, as it always did.
 */
export const misfits = (page: Page) =>
  page.evaluate(() => {
    const out = new Set<string>();
    const [W, H] = [document.documentElement.clientWidth, window.innerHeight];
    const SLACK = 2;
    /** Stand on the page at the same time: none may lie over another. */
    const STANDING = [
      "header",
      "main",
      '[role="alert"]',
      '[aria-live="polite"]:not([role="status"])',
    ].join(", ");
    /** Float over the map: none may lie over another. */
    const FLOATING = [
      'main div:has(> [aria-label="Zoom out"])', // the zoom pill
      '[role="toolbar"][aria-label="Selected boxes"]',
      '[title*="· built"]', // the version
      '[role="status"]:has([aria-label="Dismiss"])', // a short message
    ].join(", ");
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}"`;

    const wide = Math.max(document.scrollingElement!.scrollWidth, document.body.scrollWidth) - W;
    if (wide > 1) out.add(`the page scrolls sideways by ${wide}px`);

    const unseen = (el: Element) =>
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
      !!el.closest(".react-flow, [data-ready], svg, [hidden], option, style, script, .sr-only, [inert]") ||
      // Words kept for screen readers only.
      getComputedStyle(el).clipPath === "inset(50%)";
    /** What an element's scrolling and clipping parents let through, and
        whether one of them scrolls down. */
    const clip = (el: Element) => {
      const c = { l: -1e9, t: -1e9, r: 1e9, b: 1e9, down: false };
      for (let p: Element | null = el; p && p !== document.documentElement && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        const r = p.getBoundingClientRect();
        if (s.overflowX !== "visible") Object.assign(c, { l: Math.max(c.l, r.left), r: Math.min(c.r, r.right) });
        if (s.overflowY !== "visible") Object.assign(c, { t: Math.max(c.t, r.top), b: Math.min(c.b, r.bottom) });
        if (/auto|scroll/.test(s.overflowY) && p.scrollHeight > p.clientHeight + 1) c.down = true;
        if (s.position === "fixed") break;
      }
      return c;
    };
    /** The floating box an element is in (a menu, a dialog, the pill). */
    const layer = (el: Element) => {
      for (let p: Element | null = el; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.position === "fixed" || (s.position === "absolute" && s.zIndex !== "auto")) return p;
      }
      return null;
    };

    const texts: { el: Element; layer: Element | null; l: number; t: number; r: number; b: number }[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement!;
      if (!n.textContent!.trim() || unseen(el)) continue;
      const c = clip(el);
      let dots = false;
      for (let p: Element | null = el; p && !dots && p !== document.body; p = p.parentElement) dots = getComputedStyle(p).textOverflow === "ellipsis";
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 1) continue;
        const b = { el, layer: layer(el), l: Math.max(r.left, c.l), t: Math.max(r.top, c.t), r: Math.min(r.right, c.r), b: Math.min(r.bottom, c.b) };
        const inRow = r.top < c.b && r.bottom > c.t;
        if ((r.right > c.r + SLACK || r.left < c.l - SLACK) && inRow && !dots) out.add(`cut: ${name(el)}`);
        if (b.r - b.l < 1 || b.b - b.t < 1) continue;
        if (b.r > W + 1 || b.l < -1) out.add(`past the window's side: ${name(el)}`);
        // The letters are lower than their line.
        const lead = (b.b - b.t) * 0.2;
        texts.push({ ...b, t: b.t + lead, b: b.b - lead });
      }
    }
    texts.sort((a, b) => a.t - b.t);
    texts.forEach((a, i) => {
      for (let j = i + 1; j < texts.length && texts[j]!.t < a.b; j++) {
        const b = texts[j]!;
        if (a.el === b.el || a.layer !== b.layer) continue;
        if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > SLACK && Math.min(a.b, b.b) - Math.max(a.t, b.t) > SLACK) out.add(`text over text: ${name(a.el)} and ${name(b.el)}`);
      }
    });

    for (const el of document.querySelectorAll("body *")) {
      if (unseen(el) || el.matches("input, textarea")) continue;
      if (el.clientWidth && el.scrollWidth > el.clientWidth + SLACK && /auto|scroll/.test(getComputedStyle(el).overflowX)) out.add(`scrolls sideways: ${name(el)}`);
    }

    // LinkKit's page never scrolls (only the map, a menu or a dialog does),
    // so every control is on screen, or in something that scrolls down.
    const pageScrolls = document.scrollingElement!.scrollHeight > H + 1;
    const controls = [...document.querySelectorAll('button, a[href], input, select, textarea, [role="menuitem"], [role="slider"]')]
      .filter((el) => !unseen(el) && getComputedStyle(el).pointerEvents !== "none")
      .map((el) => ({ el, layer: layer(el), r: el.getBoundingClientRect(), c: clip(el) }))
      .filter(({ r }) => r.width && r.height);
    for (const { el, r, c } of controls) {
      if (r.right > W + 1 || r.left < -1 || r.right > c.r + SLACK || r.left < c.l - SLACK) out.add(`control out of reach sideways: ${name(el)}`);
      const middle = (r.top + r.bottom) / 2;
      if (!pageScrolls && !c.down && (middle > Math.min(H, c.b) - 4 || middle < Math.max(0, c.t) + 4)) out.add(`control out of reach, up or down: ${name(el)}`);
    }
    controls.forEach((a, i) => {
      for (const b of controls.slice(i + 1)) {
        if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el) || a.c.down || b.c.down) continue;
        if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 3 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 3) out.add(`controls on each other: ${name(a.el)} and ${name(b.el)}`);
      }
    });

    for (const group of [STANDING, FLOATING]) {
      const standing = [...document.querySelectorAll(group)].filter((e) => e.checkVisibility()).map((e) => ({ e, r: e.getBoundingClientRect() }));
      standing.forEach((a, i) => {
        if (a.r.left < -1 || a.r.right > W + 1 || a.r.top < -1 || a.r.bottom > H + 1) out.add(`past the window: ${name(a.e)}`);
        for (const b of standing.slice(i + 1)) {
          if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
          if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) out.add(`over each other: ${name(a.e)} and ${name(b.e)}`);
        }
      });
    }

    // The header is two lines at most, and the map keeps most of the window.
    const header = document.querySelector("header");
    if (header) {
      const middles = [...header.querySelectorAll("button")].filter((b) => !unseen(b)).map((b) => b.getBoundingClientRect()).map((r) => (r.top + r.bottom) / 2);
      const lines = middles.sort((a, b) => a - b).filter((m, i) => i === 0 || m - middles[i - 1]! > 12).length;
      if (lines > 2) out.add(`the header is ${lines} lines`);
      const map = document.querySelector("main")!.getBoundingClientRect();
      if (map.height < H * 0.4) out.add(`the map has only ${Math.round(map.height)} of ${H}px`);
    }

    // A menu, a panel or a dialog is whole in the window.
    for (const el of document.querySelectorAll('[role="menu"], [role="dialog"], [role="alertdialog"]')) {
      if (!el.checkVisibility()) continue;
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1) out.add(`past the window: ${el.getAttribute("role")} ${name(el)}`);
    }
    return [...out];
  });
