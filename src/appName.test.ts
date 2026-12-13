import { describe, expect, it } from "vitest";

import indexHtml from "../index.html?raw";

/**
 * LK-2: the owner's apps are written with a capital K ("LinkKit",
 * "BoardKit", "TreeKit"), never with a small k. Addresses, storage keys and
 * file names stay all lower case ("linkkit:…"), which this does not match.
 */
const LOWER_K = /\b[A-Z][a-z]+kit\b/g;

/** Every TypeScript file's text, by path. CSS is left out: vitest stubs
    CSS modules even as ?raw, and CSS shows no text. */
const sources = import.meta.glob<string>("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

describe("app names", () => {
  it("the tab title is LinkKit", () => {
    expect(indexHtml).toMatch(/<title>LinkKit<\/title>/);
  });

  it("no source file writes an app name with a small k", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
    const found = Object.entries(sources).flatMap(([path, text]) =>
      // "\n" and "\t" in a string hide the name from \b: read them as spaces.
      (text.replace(/\\[nt]/g, " ").match(LOWER_K) ?? []).map((m) => `${path}: ${m}`),
    );
    expect(found).toEqual([]);
  });
});
